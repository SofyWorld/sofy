import UserNotifications
import os
import SofyWire
import SofyLog

private let nudgeLog = Logger.sofy("nudges")

/// 在追的事约好的下一次：到点在这台手机上弹一条本机通知，Sofy 的一句话。
/// 不走推送服务，约好时间的那一刻就排在系统里，App 没开也会弹。通知权限在第一次约好下一次时才问。
/// 同一张卡（同一个 key）重排会替换旧的，约的时间没了就撤掉。
@MainActor
enum LocalNudges {
    static func sync(_ card: WireCard) {
        guard let key = card.key else { return }
        let id = "sofy-\(key)"
        let center = UNUserNotificationCenter.current()
        guard let remind = card.remind, remind.at > .now else {
            center.removePendingNotificationRequests(withIdentifiers: [id])
            return
        }
        Task {
            guard await authorized(center) else { return }
            let content = UNMutableNotificationContent()
            content.title = "Sofy"
            content.body = remind.text
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, remind.at.timeIntervalSinceNow), repeats: false)
            await nudgeLog.attempt("schedule local nudge") { try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) }
        }
    }

    /// 换号、退出时：这台上排着的、Sofy 约好的本机提醒都撤掉，别的通知不动。
    static func removeAll() {
        let center = UNUserNotificationCenter.current()
        Task {
            let ids = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix("sofy-") }
            center.removePendingNotificationRequests(withIdentifiers: ids)
        }
    }

    private static func authorized(_ center: UNUserNotificationCenter) async -> Bool {
        switch await center.notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: return true
        case .notDetermined:
            let granted = await nudgeLog.attempt("request notification permission") { try await center.requestAuthorization(options: [.alert, .sound]) } ?? false
            // 同意了就顺手注册远程推送：Sofy 主动找他的那一句，App 没开时也能收到。
            if granted { await PushRegistration.shared.registerIfAuthorized() }
            return granted
        default: return false
        }
    }
}
