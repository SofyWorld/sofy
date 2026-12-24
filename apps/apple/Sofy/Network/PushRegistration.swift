import Observation
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif
import UserNotifications
import os
import SofyLog

private let pushLog = Logger.sofy("push")

/// 远程推送：Sofy 没开着 App 的时候也能找到他（每天最多一次）。
/// 通知权限在第一次约好下一次时才问（LocalNudges），问到了就向系统注册，拿到设备 token 交给后端。
@MainActor
final class PushRegistration {
    static let shared = PushRegistration()

    /// 设备 token（十六进制）。拿到或者变了就通知订阅者。
    private(set) var token: String?
    var onToken: ((String) -> Void)?

    /// 上次拿到的 token，跨启动记着：权限在两次打开之间被关掉、这次拿不到 token 时，关通知要靠它告诉后端忘掉哪个。
    var lastToken: String? { token ?? UserDefaults.standard.string(forKey: Self.lastTokenKey) }
    private static let lastTokenKey = "pushLastToken"

    /// 调试包走 APNs 的沙盒环境，TestFlight 和正式包走生产环境。
    static var environment: String {
        #if DEBUG
        "sandbox"
        #else
        "production"
        #endif
    }

    /// 已经有通知权限就注册（每次启动都注册一次，token 可能变）。
    func registerIfAuthorized() async {
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        #if os(iOS)
        guard [.authorized, .provisional, .ephemeral].contains(status) else { return }
        UIApplication.shared.registerForRemoteNotifications()
        #else
        guard [.authorized, .provisional].contains(status) else { return }
        NSApplication.shared.registerForRemoteNotifications()
        #endif
    }

    func received(_ deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        guard hex != token else { return }
        token = hex
        UserDefaults.standard.set(hex, forKey: Self.lastTokenKey)
        // token 不进日志：只记一声拿到了。
        pushLog.info("device token received")
        onToken?(hex)
    }
}

#if os(iOS)
/// 系统的推送注册回调只走 AppDelegate。
final class SofyAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-hitchProbe") { HitchProbe.shared.start() }
        #endif
        // 崩溃、卡顿和每天的性能数（MetricKit）先存在本机，登录后交给后端（Diagnostics.swift）。
        Diagnostics.shared.start()
        // 点通知时要知道点的是哪条：手表的数不对劲那条直接打开那个数（推送里带 open: "metric/sleep"）。
        UNUserNotificationCenter.current().delegate = self
        #if DEBUG
        // 测点通知：-demoOpen metric/sleep 一打开就走点通知的那条路。
        let arguments = ProcessInfo.processInfo.arguments
        if let index = arguments.firstIndex(of: "-demoOpen"), index + 1 < arguments.count {
            HubRoute.shared.open(arguments[index + 1])
        }
        #endif
        #if DEBUG
        // 测推送用：-requestPush 一打开就问通知权限，不用先约一次练习。
        if ProcessInfo.processInfo.arguments.contains("-requestPush") {
            Task {
                await pushLog.attempt("request notification permission") {
                    try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
                }
                await PushRegistration.shared.registerIfAuthorized()
            }
            return true
        }
        #endif
        Task { await PushRegistration.shared.registerIfAuthorized() }
        return true
    }

    /// 「交给 Sofy」交给后台传的那几屏传完了，系统叫醒 App 收尾（ScreenUploader）。
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        guard identifier == ScreenUploader.sessionIdentifier else {
            completionHandler()
            return
        }
        BackgroundUploadWake.woke(completionHandler)
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Task { @MainActor in PushRegistration.shared.received(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        pushLog.error("register for remote notifications failed: \(error.logReason, privacy: .public)")
    }

    // 这两个用带完成回调的写法，在主线程上回调：async 版本的完成回调会从后台线程交回给系统，
    // UIKit 要求在主线程，点通知打开 App 时直接闪退（EXC_CRASH SIGABRT，栈顶就是 didReceive）。

    /// 开着 App 时也照常弹横幅（不然只有锁屏能看到）。
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async { completionHandler([.banner, .sound]) }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping @Sendable () -> Void) {
        let open = response.notification.request.content.userInfo["open"] as? String
        Task { @MainActor in
            if let open { HubRoute.shared.open(open) }
            completionHandler()
        }
    }
}
#endif

/// 点通知要去的地方：open 是 "metric/sleep" 时打开主控台、停在长期、推进睡眠的走势页。
/// 首页看到 pending 就弹主控台，长期页拿到数以后推进去，推完清掉。
@MainActor @Observable
final class HubRoute {
    static let shared = HubRoute()

    /// 要推进去的那块数（WireMetric.id）。
    var pendingMetric: String?

    /// 要打开今天（小组件上点了一张卡，或者点了大号、中号的空白处）。
    var pendingNow = false
    /// 小组件上点的那张卡（ThingCard.id）：今天打开后推进它的详情，推完清掉。
    var pendingCard: String?
    /// Mac 菜单里的「设置…」（⌘,）、左栏底下的头像栏：弹出设置（MacHomeView）。
    var pendingSettings = 0
    /// 回到对话看回话（小组件的空白处、灵动岛「交给 Sofy」的「打开」）：收起主控台，不弹键盘。
    var pendingChat = 0
    /// 小组件上点了「跟 Sofy 说」：收起主控台，回到对话，键盘弹起。
    var pendingTalk = 0
    /// 小组件上点了「说话」：直接开始语音。
    var pendingVoice = 0

    /// 用相机扫了电脑上的登录码（https://app.example.com/pair/<码>）：打开主控台，推进「登录电脑」那页让他点一下。
    var pendingComputerCode: String?

    func open(_ target: String) {
        if target.hasPrefix("metric/") { pendingMetric = String(target.dropFirst("metric/".count)) }
        if target == "now" { pendingNow = true }
        if target.hasPrefix("card/") {
            pendingCard = String(target.dropFirst("card/".count))
            pendingNow = true
        }
        if target == "chat" { pendingChat &+= 1 }
        if target == "talk" { pendingTalk &+= 1 }
        if target == "voice" { pendingVoice &+= 1 }
        if target.hasPrefix("pair/") {
            let code = ComputerSignIn.clean(String(target.dropFirst("pair/".count)))
            if code.count == ComputerSignIn.codeLength { pendingComputerCode = code }
        }
    }

    /// 小组件的链接：sofy://chat、sofy://talk、sofy://voice、sofy://now、sofy://card/<id>、sofy://metric/<id>。
    func open(_ url: URL) {
        if let code = ComputerSignIn.code(in: url) {
            pendingComputerCode = code
            return
        }
        guard url.scheme == "sofy", let host = url.host() else { return }
        let path = url.pathComponents.filter { $0 != "/" }
        // 他在小组件上点了一张卡：记一笔，Sofy 知道哪张卡他点进来看了（WidgetAttention）。
        if host == "card", !path.isEmpty { WidgetStore.noteTap(cardID: path.joined(separator: "/")) }
        open(([host] + path).joined(separator: "/"))
    }
}
