#if os(iOS)
import ActivityKit
#endif
import Foundation

/// 灵动岛和锁屏上的实时活动。App 在前台时由 App 自己更新；以后后端通过推送更新，
/// 这样 App 不在前台时，主持人的动态也能出现在岛上。
struct SofyActivityAttributes: Codable, Hashable {
    struct ContentState: Codable, Hashable {
        var mood: SofyMood
        /// 角色此刻在做什么或刚说了什么，一两句。
        var headline: String
        /// SF Symbols 名，剧情动态时带一个小图标。
        var symbol: String?
        var place: String?
    }

    var companion: Companion
    /// 这次去的世界，比如"长安"。
    var worldName: String
}

extension SofyMood: Codable {}

#if os(iOS)
extension SofyActivityAttributes: ActivityAttributes {}
#endif
