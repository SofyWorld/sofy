#if os(iOS)
import ActivityKit
#endif
import Foundation
import os
import SofyLog
import SofyCore
import SofyWire

private let screenActivityLog = Logger.sofy("screen-activity")

/// 灵动岛上「交给 Sofy」的那个实时活动（样子在 SofyWidgets/ScreenLiveActivity.swift）。同一时间只留一个：按第二下时先收掉上一个。
/// 开始以后由后端推送更新、收掉（apns.ts sendLiveActivity），App 这边只管开头和传不上去时收掉。
struct ScreenActivity: Sendable {
    let id: String
    let push: ScreenHandoff.ActivityPush?

    /// 等推送 token 最多等多久。拿不到就不带 token，回话改走普通推送。
    private static let tokenWait: Duration = .seconds(2)

    /// 他关了实时活动、Mac 上，返回 nil。
    @MainActor
    static func start() async -> ScreenActivity? {
        #if os(iOS)
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
        await endAll()
        let activity: Activity<ScreenActivityAttributes>
        do {
            activity = try Activity.request(
                attributes: ScreenActivityAttributes(),
                content: ActivityContent(state: .init(phase: .looking, reply: "", startedAt: .now), staleDate: nil),
                pushType: .token
            )
        } catch {
            screenActivityLog.error("screen activity not started: \(error.localizedDescription, privacy: .public)")
            return nil
        }
        let token = await firstPushToken(of: activity)
        return ScreenActivity(id: activity.id, push: token.map { ScreenHandoff.ActivityPush(token: $0, environment: PushRegistration.environment) })
        #else
        return nil
        #endif
    }

    /// 传不上去时收掉这一个。Activity 不能跨并发域，所以不在主线程上按 id 找。
    func end() async {
        await Self.end(id: id)
    }

    /// 按 id 收掉（后台传完才知道没传成，手里只有 id）。
    static func end(id: String) async {
        #if os(iOS)
        await Activity<ScreenActivityAttributes>.activities.first { $0.id == id }?.end(nil, dismissalPolicy: .immediate)
        #endif
    }

    /// 按第二下时先收掉上一个，岛上只留一个。
    private nonisolated static func endAll() async {
        #if os(iOS)
        for previous in Activity<ScreenActivityAttributes>.activities {
            await previous.end(nil, dismissalPolicy: .immediate)
        }
        #endif
    }

    #if os(iOS)
    /// 推送 token 是请求以后系统异步发下来的，一般几百毫秒。Activity 不能跨并发域传，所以就在这里每 0.1 秒看一眼，最多等 tokenWait。
    private static func firstPushToken(of activity: Activity<ScreenActivityAttributes>) async -> String? {
        let deadline = ContinuousClock.now + tokenWait
        while ContinuousClock.now < deadline {
            if let data = activity.pushToken { return data.map { String(format: "%02x", $0) }.joined() }
            do {
                try await Task.sleep(for: .milliseconds(100))
            } catch {
                return nil
            }
        }
        return nil
    }
    #endif
}
