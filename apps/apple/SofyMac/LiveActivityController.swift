import Foundation

/// Mac 上没有灵动岛和锁屏实时活动（macOS 26 会把 iPhone 上的实时活动显示在菜单栏，不用另做）。
/// 和 iPhone 那份同名同接口，共用的 store 和界面不用分开写。
@MainActor
final class LiveActivityController {
    func start(companion: Companion, worldName: String, state: SofyActivityAttributes.ContentState) {}
    func update(_ state: SofyActivityAttributes.ContentState, alert: Bool = false) {}
    func end() {}
}
