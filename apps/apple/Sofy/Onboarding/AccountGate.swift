import SwiftUI
import UserNotifications
import WidgetKit
import os
import SofyCore
import SofyLog

private let gateLog = Logger.sofy("account")

/// 打开 App 先到哪：没登录先登录，登录后先同意把数据交给第三方 AI（App Store 5.1.2(i)），
/// 新用户再走一遍"认识一下"，都过了才是首页。
/// 离线演示（没配后端）不需要账号，直接进首页。
@MainActor
@Observable
final class AccountGate {
    static let shared = AccountGate()

    enum Stage: Equatable {
        case signIn, consent, intro, home
    }

    private(set) var stage: Stage = .home
    /// 后端地址；nil 是离线演示。
    let baseURL: URL?

    private static let introDoneKey = "introDone"
    /// 这台设备上当前账号同意过的那一版说明（ConsentPage.version）。退出登录、删号时清掉，换号要重新确认。
    private static let consentKey = "aiConsentVersion"

    private init() {
        baseURL = RealityConnection.fromLaunchArguments()?.baseURL
        #if DEBUG
        // 截图、调界面用：-onboarding 从登录页重新走一遍（只是忘掉 token，不删号）。
        if ProcessInfo.processInfo.arguments.contains("-onboarding") {
            SofyAccount.forget()
            UserDefaults.standard.removeObject(forKey: Self.introDoneKey)
            UserDefaults.standard.removeObject(forKey: Self.consentKey)
        }
        #endif
        refresh()
        #if DEBUG
        // 自测用：-autoTestLogin 且包里带了测试号暗号时，没登录就直接登进测试号，不用在模拟器里点。
        if ProcessInfo.processInfo.arguments.contains("-autoTestLogin"), stage == .signIn, let baseURL, let code = AccountSignIn.bundledTestCode {
            Task {
                guard let issued = await gateLog.attempt("auto test login", { try await AccountSignIn.testAccount(code: code, baseURL: baseURL) }) else { return }
                // 自测的测试号不停在同意页。
                UserDefaults.standard.set(ConsentPage.version, forKey: Self.consentKey)
                signedIn(AccountSignIn.Issued(token: issued.token, switched: true, returning: true))
            }
        }
        #endif
    }

    /// 按现在的账号状态重新决定该显示哪一页。连接被后端判定失效、换成了临时账号时，回到前台会落回登录页。
    func refresh() {
        var next: Stage = if baseURL == nil {
            .home
        } else if !SofyAccount.isSignedIn {
            .signIn
        } else if UserDefaults.standard.string(forKey: Self.consentKey) != ConsentPage.version {
            // 刚登录的、换了设备的、说明改了版的：先看清交给谁、交什么，点同意才往下。
            .consent
        } else if !UserDefaults.standard.bool(forKey: Self.introDoneKey) {
            .intro
        } else {
            .home
        }
        #if DEBUG
        // 截图、调界面用：-introLab 不管登没登录都停在引导页（只看样子，"完成"存不上）。
        if ProcessInfo.processInfo.arguments.contains("-introLab"), baseURL != nil { next = .intro }
        #endif
        guard next != stage else { return }
        withAnimation(Motion.page) { stage = next }
    }

    /// 登录成功：存下 token。登过的老账号跳过引导。
    /// 交给第三方 AI 的同意不跟着登录走：这台设备没记过当前这一版，就先停在同意页（ConsentPage），点了才往下
    /// （App Store 5.1.1(i)/5.1.2(i)：登录按钮下面一行小字不算明确同意，退回 之前登录后单独一步的做法）。
    func signedIn(_ issued: AccountSignIn.Issued) {
        SofyAccount.adopt(token: issued.token)
        if issued.returning == true { UserDefaults.standard.set(true, forKey: Self.introDoneKey) }
        refresh()
    }

    /// 同意了：后端已经记下，这台设备也记一份。
    func consented() {
        UserDefaults.standard.set(ConsentPage.version, forKey: Self.consentKey)
        refresh()
    }

    func introFinished() {
        UserDefaults.standard.set(true, forKey: Self.introDoneKey)
        refresh()
    }

    /// 清空数据之后：登录还在，引导页、名字这些回到新号的样子，从"认识一下"重新开始。
    func dataWiped() {
        UserDefaults.standard.removeObject(forKey: Self.introDoneKey)
        UserDefaults.standard.removeObject(forKey: StarterDeck.focusesKey)
        UserAvatarStore.shared.forget()
        refresh()
    }

    /// 退出登录、删号之后：扔掉 token 和这台设备上关于他的东西，回到登录页。
    func signedOut() {
        SofyAccount.forget()
        UserDefaults.standard.removeObject(forKey: Self.introDoneKey)
        UserDefaults.standard.removeObject(forKey: Self.consentKey)
        UserDefaults.standard.removeObject(forKey: StarterDeck.focusesKey)
        // 名字、头像、给 Sofy 起的名字只扔这台上的，服务端那份留着，登回来就有。
        UserAvatarStore.shared.forget()
        refresh()
    }
}

/// 清空数据、删号时，这台设备上关于他的东西：小组件、排着的本机提醒、语音、文件、拍下的卡、头像。
/// 对话缓存和首页状态由 AccountController.disconnect 清。
@MainActor
enum LocalUserData {
    static func erase() {
        WidgetStore.erase()
        WidgetCenter.shared.reloadAllTimelines()
        let notifications = UNUserNotificationCenter.current()
        notifications.removeAllPendingNotificationRequests()
        notifications.removeAllDeliveredNotifications()
        FileManager.default.removeIfPresent(VoiceNotes.directory, log: gateLog)
        FileManager.default.removeIfPresent(URL.cachesDirectory.appending(path: "SofyFiles"), log: gateLog)
        PageSnapshots.shared.removeAll()
        UserAvatarStore.shared.forget()
    }
}

/// 根视图：按 AccountGate 的结论在登录、引导、首页之间切换。
/// 冷启动时上面先盖一层开屏（LaunchSplash），底下的页面照常排好、照常去连，开屏收起时已经是填好的样子。
struct GatedRoot: View {
    @State private var gate = AccountGate.shared
    @State private var launch = LaunchCoordinator.shared
    @AppStorage("sofy-name") private var storedName = "Sofy"
    @Environment(\.scenePhase) private var scenePhase

    init() {
        LaunchCoordinator.shared.prepare(for: AccountGate.shared.stage)
    }

    var body: some View {
        ZStack {
            switch gate.stage {
            case .signIn:
                if let baseURL = gate.baseURL {
                    SignInFlow(baseURL: baseURL)
                        .onboardingColumn()
                        .transition(.opacity)
                }
            case .consent:
                if let baseURL = gate.baseURL {
                    ConsentPage(baseURL: baseURL)
                        .onboardingColumn()
                        .transition(.opacity)
                }
            case .intro:
                if let baseURL = gate.baseURL {
                    IntroFlow(baseURL: baseURL)
                        .onboardingColumn()
                        .transition(.opacity.combined(with: .offset(y: 24)))
                }
            case .home:
                HomeView(stores: launch.homeStores())
                    .transition(.opacity)
                // 定位、日历、健康不在进首页时成批问，用到时才弹系统授权（工具页、健康数据页、后端的 location.here）。
                // App Store 5.1.1(iv)：系统弹窗前的说明页不能有「跳过」「下次再说」，那页（AccessPage）整页拿掉。
            }
            if launch.isSplashing {
                LaunchSplash(stage: gate.stage, home: launch.preparedHome, homeName: homeName)
                    .transition(.opacity)
                    .zIndex(1)
            }
        }
        .onChange(of: scenePhase) {
            if scenePhase == .active { gate.refresh() }
        }
        // 离开首页（退出登录、删号）就扔掉这份首页数据，下次进首页重新建，和原来跟着 HomeView 走一样。
        .onChange(of: gate.stage) {
            if gate.stage != .home { launch.releaseHomeStores() }
        }
    }
}

private extension GatedRoot {
    /// 和 HomeView 里顶栏显示的名字同一个算法。
    var homeName: String {
        let trimmed = storedName.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? "Sofy" : trimmed
    }
}

private extension View {
    /// 登录、同意、引导、权限这几页是照手机竖屏排的。Mac 的窗口宽，铺满了按钮横跨整个窗口、一行字读不完，
    /// 所以收成窗口中间一列。
    @ViewBuilder func onboardingColumn() -> some View {
        #if os(macOS)
        self
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
            .background(Color.canvas.ignoresSafeArea())
        #else
        self
        #endif
    }
}
