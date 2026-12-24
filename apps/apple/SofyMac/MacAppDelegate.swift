import AppKit
import UserNotifications
import os
import SofyLog

private let macPushLog = Logger.sofy("push")

/// Mac 上的推送注册和点通知（iPhone 那份是 PushRegistration.swift 里的 SofyAppDelegate）。
final class MacAppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    /// 关了主窗口不退出：菜单栏和快捷键还要用。
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    /// 点 Dock 上的图标、窗口都关了：重新开主窗口。AppKit 把这个回调标在了主线程上。
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { MacSofy.shared.showMainWindow() }
        return true
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
        Task { await PushRegistration.shared.registerIfAuthorized() }
        QuickCapture.shared.registerHotKey()
        // 有菜单栏常驻时，SwiftUI 有时启动不开主窗口，这里补开一次。
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(500))
            if MacSofy.shared.mainWindow == nil { MacSofy.shared.showMainWindow() }
        }
        #if DEBUG
        MacSnapshot.scheduleIfRequested()
        MacDriver.start()
        QuickCapture.shared.showIfRequested()
        #endif
    }

    func application(_ application: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Task { @MainActor in PushRegistration.shared.received(deviceToken) }
    }

    func application(_ application: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        macPushLog.error("register for remote notifications failed: \(error.logReason, privacy: .public)")
    }

    /// 开着 Sofy 时也照常弹横幅。
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let open = response.notification.request.content.userInfo["open"] as? String else { return }
        await MainActor.run {
            NSApp.activate()
            HubRoute.shared.open(open)
        }
    }
}
