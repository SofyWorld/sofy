import Foundation
import Observation
import SofyWire

/// 今天：现在要他知道的事（首页右上角拉起的抽屉）。数据是主控台还摆着的卡加上对话里的卡，和还没到点的提醒；
/// 摆哪几张由 TodayPicker 定。双击置顶，置顶的排最前，记在这台手机上。
/// 从 HubStore 拆出来：shelf、reminders 和取提醒归这里，HubStore 只剩近期各期和卡的详情、反馈。
@MainActor
@Observable
public final class TodayStore {
    /// 主控台上还摆着的卡（服务端连上时先发的那份）：比对话最近一页更早写的卡也在里面。
    public private(set) var shelf: [WireItem] = [] {
        didSet { onWidgetDataChange() }
    }
    /// 还没到点的提醒；nil 表示还在取。
    public private(set) var reminders: [WireReminder]? {
        didSet { onWidgetDataChange() }
    }
    /// 主控台的卡到过没有（本机缓存重放的也算，离线演示一开始就算）：没到过的时候先摆骨架，不摆空态。
    public private(set) var shelfArrived: Bool
    /// 置顶的卡（ThingCard.id），后置顶的在前。存在这台手机上。
    public private(set) var pins: [String]

    /// 数据变了：小组件的摘要跟着重写（WidgetPublisher）。
    @ObservationIgnored var onWidgetDataChange: () -> Void = {}
    /// 现在几点：测试里拨钟。
    @ObservationIgnored var now: () -> Date = Date.init
    /// 按哪个时区算「今天」：测试里钉住，不跟着本机当时的时区走（时区换到东京，下午三点 UTC 的卡就算到了明天）。
    @ObservationIgnored var calendar: Calendar = .current

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let chat: ChatStore
    @ObservationIgnored private let services: StoreServices
    @ObservationIgnored private let motion: StoreMotion
    @ObservationIgnored private let demo: OfflineDemo

    static let pinsKey = "sofy-today-pins"

    public init(connection: ConnectionController, chat: ChatStore, services: StoreServices, motion: StoreMotion, demo: OfflineDemo = OfflineDemo()) {
        self.connection = connection
        self.chat = chat
        self.services = services
        self.motion = motion
        self.demo = demo
        pins = services.defaults.stringArray(forKey: Self.pinsKey) ?? []
        shelfArrived = !connection.isLive
    }

    // MARK: 给界面看的

    /// 主控台用的流：还摆着的卡里对话那一页没有的（更早写的）排在前面，再接对话。同一个 key 的卡只认后面那张。
    public var hubFeed: [FeedItem] {
        let present = Set(chat.feed.map(\.id))
        return shelf.filter { !present.contains($0.id) }.sorted { $0.seq < $1.seq }.map { FeedItem(wire: $0, words: services.words) } + chat.feed
    }

    /// 今天抽屉里的卡，置顶的在前。套不进五层的（缺了最要紧的那句话，ThingCard.face 是 nil）不摆。
    /// 输入没变就用上次排好的（首页右上角、抽屉打开那一下都会读，每次重排要解析每张卡面，抽屉开关卡顿）。
    public var cards: [ThingCard] {
        let key = CardsKey(feed: hubFeed, reminders: reminders ?? [], pins: pins, minute: Int(now().timeIntervalSince1970 / 60))
        if let cached = cardsCache, cached.key == key { return cached.cards }
        let picked = TodayPicker.cards(feed: key.feed, reminders: key.reminders, pins: key.pins, now: now(), calendar: calendar).filter { $0.face != nil }
        cardsCache = (key, picked)
        return picked
    }

    /// 一件在追的事给过的卡（key 新的在前），长期里点开它时挂在「相关」（兴趣、工作夹子里的事以前一张卡都不挂）。
    public func cards(keys: [String]) -> [ThingCard] {
        TodayPicker.linked(keys: keys, feed: hubFeed, now: now())
    }

    private struct CardsKey: Equatable {
        let feed: [FeedItem]
        let reminders: [WireReminder]
        let pins: [String]
        let minute: Int
    }

    @ObservationIgnored private var cardsCache: (key: CardsKey, cards: [ThingCard])?

    // MARK: 他的动作

    /// 双击一张卡：没置顶的置顶（排到最前），置顶的取消。
    public func togglePin(_ id: String) {
        motion.feel(.tap)
        motion.animate(.removal) {
            if let index = pins.firstIndex(of: id) { pins.remove(at: index) } else { pins.insert(id, at: 0) }
        }
        services.defaults.set(pins, forKey: Self.pinsKey)
    }

    /// 打开今天时取还没到点的提醒。
    public func requestUpcoming() {
        guard connection.isLive else {
            reminders = demo.reminders
            return
        }
        connection.post(.listUpcoming)
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    // 本机缓存先摆过一份，连上后服务端的新一份多半一样：一样就不动，不重画。
    public func applyShelf(_ items: [WireItem]) {
        if !shelfArrived { shelfArrived = true }
        if shelf != items { shelf = items }
    }

    public func applyUpcoming(_ list: [WireReminder]) { if reminders != list { reminders = list } }

    /// 撤掉一条：摆着的同一条也拿掉（对话那边由 ChatStore 拿掉）。
    public func remove(_ itemId: String) {
        motion.animate(.removal) { shelf.removeAll { $0.id == itemId } }
    }

    // MARK: 换号

    /// 换号时清掉：摆着的卡、置顶都是上一个号的，提醒重新取。
    public func clear() {
        shelf = []
        reminders = nil
        pins = []
        services.defaults.removeObject(forKey: Self.pinsKey)
    }
}
