import Foundation
import SofyWire

/// store 碰到的这台设备上的东西：存小设置的 UserDefaults、对话和主控台的本机缓存、本机提醒、小组件那边的记录，和给人看的字。
/// 正式跑用 App 里的 `.live`；测试换成不落盘、不碰 App Group、不弹系统权限的一份（SofyCoreTests 里的 `FakeServices`）。
@MainActor
public struct StoreServices {
    /// 存这台设备上的小设置：说过话没有、收起过的几期、通知开没开、用量提醒说过没有。
    public var defaults: UserDefaults
    /// store 要说的话换成给人看的字（App 的字表）。
    public var words: StoreWords

    /// 首页对话的本机缓存（FeedCache），按账号存最近一页。
    public var loadFeed: @MainActor (_ account: String) -> [WireItem]
    public var saveFeed: @MainActor (_ items: [WireItem], _ account: String) -> Void
    public var clearFeed: @MainActor (_ account: String) -> Void

    /// 主控台的本机缓存（HubCache）：服务端发来的卡、近期一期、长期，原样存最近一份。
    public var keepHubFrame: @MainActor (_ frame: Data, _ account: String) -> Void
    public var loadHubFrames: @MainActor (_ account: String) -> [Data]
    public var clearHub: @MainActor (_ account: String) -> Void

    /// 长期计划约好的下一步，在这台手机上排本机提醒（LocalNudges）；换号时撤掉。
    public var syncNudge: @MainActor (WireCard) -> Void
    public var clearNudges: @MainActor () -> Void

    /// 小组件那边（WidgetStore）：他刚从小组件点进来就说了话。
    public var noteWidgetChat: @MainActor () -> Void
    /// 从别的 App 交过来、还没发出去的屏幕截图（ScreenInbox）；发了以后按 id 删掉。
    public var pendingScreens: @MainActor () -> [PendingScreen]
    public var markScreensSent: @MainActor (_ ids: Set<String>) -> Void
    /// 小组件放没放在桌面上、每张卡在小组件上的观看记录。
    public var widgetAttention: @MainActor () async -> (placed: Bool, cards: [WireCardAttention])

    public init(defaults: UserDefaults, words: StoreWords,
                loadFeed: @escaping @MainActor (String) -> [WireItem], saveFeed: @escaping @MainActor ([WireItem], String) -> Void,
                clearFeed: @escaping @MainActor (String) -> Void,
                keepHubFrame: @escaping @MainActor (Data, String) -> Void, loadHubFrames: @escaping @MainActor (String) -> [Data],
                clearHub: @escaping @MainActor (String) -> Void,
                syncNudge: @escaping @MainActor (WireCard) -> Void, clearNudges: @escaping @MainActor () -> Void,
                noteWidgetChat: @escaping @MainActor () -> Void,
                pendingScreens: @escaping @MainActor () -> [PendingScreen], markScreensSent: @escaping @MainActor (Set<String>) -> Void,
                widgetAttention: @escaping @MainActor () async -> (placed: Bool, cards: [WireCardAttention])) {
        self.defaults = defaults
        self.words = words
        self.loadFeed = loadFeed
        self.saveFeed = saveFeed
        self.clearFeed = clearFeed
        self.keepHubFrame = keepHubFrame
        self.loadHubFrames = loadHubFrames
        self.clearHub = clearHub
        self.syncNudge = syncNudge
        self.clearNudges = clearNudges
        self.noteWidgetChat = noteWidgetChat
        self.pendingScreens = pendingScreens
        self.markScreensSent = markScreensSent
        self.widgetAttention = widgetAttention
    }
}

/// 操作按钮上「交给 Sofy」当场没传上去、存在本机的一张屏幕截图，已经解成待发的照片。
public struct PendingScreen: Equatable, Sendable {
    /// 这一屏的 id（ScreenInbox 起的）：发的时候当 clientId，发了以后按它删。
    public let id: String
    public let photo: DraftPhoto

    public init(id: String, photo: DraftPhoto) {
        self.id = id
        self.photo = photo
    }
}
