import ActivityKit
import Foundation
import os
import SofyLog

private let liveActivityLog = Logger.sofy("live-activity")

/// 管理灵动岛和锁屏上的实时活动。同一时间只有一个：进世界时开始，回现实时结束。
@MainActor
final class LiveActivityController {
    /// 只记 id：`Activity` 不能跨并发域传递，更新时在后台按 id 找到它。
    private var currentID: String?
    private var companion: Companion?

    init() {
        // 上次 App 被杀掉时没来得及结束的活动，这次启动时清掉，免得岛上挂着过期的人。
        Task.detached {
            for leftover in Activity<SofyActivityAttributes>.activities {
                await leftover.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    func start(companion: Companion, worldName: String, state: SofyActivityAttributes.ContentState) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        end()
        do {
            let activity = try Activity.request(
                attributes: SofyActivityAttributes(companion: companion, worldName: worldName),
                content: ActivityContent(state: state, staleDate: nil)
            )
            currentID = activity.id
            self.companion = companion
        } catch {
            liveActivityLog.error("live activity not started: \(error.logReason, privacy: .public)")
        }
    }

    /// alert 为真时，App 不在前台的话灵动岛会自动展开一下，用于剧情里发生的事。
    func update(_ state: SofyActivityAttributes.ContentState, alert: Bool = false) {
        guard let id = currentID, let companion else { return }
        let alertConfiguration = alert
            // 名字已经按语言取好了，剧情那句是后端写的：都是现成的字，不进字符串表（字面量插值会生成 "%@" 这种空键）。
            ? AlertConfiguration(title: LocalizedStringResource(stringLiteral: companion.name),
                                 body: LocalizedStringResource(stringLiteral: state.headline), sound: .default)
            : nil
        Task.detached {
            await Self.activity(id)?.update(ActivityContent(state: state, staleDate: nil), alertConfiguration: alertConfiguration)
        }
    }

    func end() {
        guard let id = currentID else { return }
        currentID = nil
        companion = nil
        Task.detached {
            await Self.activity(id)?.end(nil, dismissalPolicy: .immediate)
        }
    }

    private nonisolated static func activity(_ id: String) -> Activity<SofyActivityAttributes>? {
        Activity<SofyActivityAttributes>.activities.first { $0.id == id }
    }
}
