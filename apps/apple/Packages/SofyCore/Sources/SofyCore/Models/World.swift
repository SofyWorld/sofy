import Foundation
import SofyWire

/// 一个故事世界的一次进入：谁主持、在哪、工具箱和剧本。
/// 主持人照后端的样子存（WireHost）：画成谁、世界是什么颜色由 App 那边按它换算（HostCharacter、World.color），这里不碰界面。
public struct World: Identifiable, Equatable, Sendable {
    public struct Tool: Identifiable, Equatable, Sendable {
        public let symbol: String
        public let title: String
        public var id: String { title }

        public init(symbol: String, title: String) {
            self.symbol = symbol
            self.title = title
        }
    }

    /// 剧情里发生的一件事：从胶囊里冒出来，重要的话在对话里留一行，可能给你一件东西。
    public struct Event: Sendable {
        public let symbol: String
        public let text: String
        public var gives: Tool?

        public init(symbol: String, text: String, gives: Tool? = nil) {
            self.symbol = symbol
            self.text = text
            self.gives = gives
        }
    }

    public let id: String
    /// 世界的名字，灵动岛展开时显示，比如"长安"。
    public let name: String
    public let host: WireHost
    /// 地点，越短越好：换场景时会短暂出现在顶部胶囊里。
    public var place: String
    /// 时间、天气这类补充，只写进对话里的场景分隔线，不上胶囊。
    public var moment: String?
    public var tools: [Tool]
    public let enteredAt: Date

    /// Sofy 送你过去时说的话。
    public let sendOff: String
    public let opening: String
    public let replies: [String]
    /// 按顺序在主持人每次回话之后发生。
    public var events: [Event]
    /// 连着后端时，这个世界在服务端的完整样子（角色、这一集的进度）。离线演示里是 nil。
    public var detail: WireWorld?

    public init(id: String, name: String, host: WireHost, place: String, moment: String?, tools: [Tool], enteredAt: Date,
                sendOff: String, opening: String, replies: [String], events: [Event], detail: WireWorld? = nil) {
        self.id = id
        self.name = name
        self.host = host
        self.place = place
        self.moment = moment
        self.tools = tools
        self.enteredAt = enteredAt
        self.sendOff = sendOff
        self.opening = opening
        self.replies = replies
        self.events = events
        self.detail = detail
    }

    public static func == (lhs: World, rhs: World) -> Bool {
        lhs.id == rhs.id && lhs.place == rhs.place && lhs.moment == rhs.moment && lhs.tools == rhs.tools && lhs.detail == rhs.detail
    }
}

extension World {
    /// 由后端的世界构造。演示用的台词字段留空，故事全由主持人现场讲。
    public init(live wire: WireWorld, enteredAt: Date) {
        self.init(
            id: wire.id,
            name: wire.title,
            host: wire.host,
            place: wire.scene,
            moment: wire.time.isEmpty ? nil : wire.time,
            tools: wire.character?.inventory.map { Tool(symbol: $0.symbol, title: $0.name) } ?? [],
            enteredAt: enteredAt,
            sendOff: "",
            opening: "",
            replies: [],
            events: [],
            detail: wire
        )
    }

    /// 服务端还在生成这个世界。
    public var isPreparing: Bool { detail?.status == "creating" }
    public var failed: Bool { detail?.status == "failed" }
}

/// 胶囊展开时显示的一条动态：主持人的状态、剧情里发生的事，或者换了地方。
public struct HostActivity: Identifiable, Equatable, Sendable {
    public enum Kind: Sendable { case status, event, place }
    public let id = UUID()
    public let kind: Kind
    public var symbol: String?
    public let text: String

    public init(kind: Kind, symbol: String? = nil, text: String) {
        self.kind = kind
        self.symbol = symbol
        self.text = text
    }
}

/// 世界页的数据：留下来的世界和推荐。
public struct WorldHub: Equatable, Sendable {
    public var worlds: [WireWorldSummary]
    public var catalog: [WireCatalogEntry]

    public init(worlds: [WireWorldSummary], catalog: [WireCatalogEntry]) {
        self.worlds = worlds
        self.catalog = catalog
    }
}

// MARK: 离线演示的世界（故事入口藏着，这几段只在离线演示里走到，台词没进字表）

extension World {
    /// 从现实里的一件事来：晏子陪你演练一场难谈的续租。
    public static func rehearsal(now: Date = .now) -> World {
        World(
            id: "rehearsal",
            name: "续租演练",
            host: WireHost(id: "yan-zi", name: "晏子", identity: "齐国大夫", costume: "yan-zi", color: "#8C6A3F"),
            place: "房东家客厅",
            moment: "周三下午",
            tools: [
                Tool(symbol: "doc.text", title: "租房合同"),
                Tool(symbol: "chart.bar", title: "周边租金截图"),
            ],
            enteredAt: now,
            sendOff: "好。我有个朋友叫晏子，出使楚国的时候被人当面刁难，一句没输过。让他扮房东，输了不算数，回来我们复盘。",
            opening: "（晏子整了整衣冠，往主位上一坐）今天我是你房东。合同下月到期，明年租金涨一成。你怎么说？",
            replies: [
                "一成多吗？这条街上的两居，哪家没涨。你要嫌贵，下个月有人排着队等。",
                "（他眯起眼）依据？好，你说周边便宜，你拿出来给我看。",
                "续两年……这倒可以谈。两年里你一次都不拖欠？那你说个数。",
            ],
            events: [
                Event(symbol: "hand.raised", text: "晏子把合同推到你面前"),
            ]
        )
    }

    /// Sofy 自己的经历：它刚从长安回来，邀请你去看上元节的灯。
    public static func changan(now: Date = .now) -> World {
        World(
            id: "changan",
            name: "长安",
            host: WireHost(id: "li-bai", name: "李白", identity: "诗人", costume: "li-bai", color: "#3B7F78"),
            place: "长安朱雀大街",
            moment: "上元夜",
            tools: [
                Tool(symbol: "circle.circle", title: "三百文钱"),
            ],
            enteredAt: now,
            sendOff: "我前几天刚从长安回来，上元节的灯你应该去看看。我让李白带你，他认得每一条街。",
            opening: "（他举着酒葫芦冲你招手）来得正好！今夜金吾不禁，城门不关，走，先去看灯。",
            replies: [
                "（他挤开人群，回头冲你笑）前面是东市，猜灯谜的、卖胡饼的都在那儿。你想先去哪边？",
                "好！那边的灯楼有二十丈高，点着五万盏灯。站稳了，人多。",
                "（他把酒葫芦递给你）尝一口。今夜不醉，明年这灯可就又要等一年。",
            ],
            events: [
                Event(symbol: "gift", text: "李白买了一盏兔子灯塞给你", gives: Tool(symbol: "lamp.table", title: "兔子灯")),
                Event(symbol: "sparkles", text: "灯楼一下子全亮了"),
            ]
        )
    }
}

extension WireWorldSummary {
    /// 离线演示的任意门存档：一叠三张，各是一种世界的颜色。
    public static let samples: [WireWorldSummary] = [
        WireWorldSummary(id: "demo-changan", title: "长安上元夜", genreName: "长安",
                         host: WireHost(id: "li-bai", name: "李白", identity: "诗人", costume: "li-bai", color: "#DD5B32",
                                         outfit: WireOutfit(hat: "futou", prop: "lantern")),
                         characterName: "落第的书生", scene: "东市灯谜摊前", episodeIndex: 2, phase: "playing"),
        WireWorldSummary(id: "demo-wuxia", title: "江湖夜雨", genreName: "武侠",
                         host: WireHost(id: "sima-qian", name: "司马迁", identity: "太史公", costume: "generic", color: "#8b3a2f",
                                         outfit: WireOutfit(hat: "douli", prop: "sword")),
                         characterName: "镖师", scene: "渡口的茶棚", episodeIndex: 1, phase: "playing"),
        WireWorldSummary(id: "demo-city", title: "霓虹城", genreName: "现代都市",
                         host: WireHost(id: "holmes", name: "福尔摩斯", identity: "侦探", costume: "generic", color: "#E2367C",
                                         outfit: WireOutfit(prop: "umbrella")),
                         characterName: "夜班记者", scene: "便利店门口", episodeIndex: 3, phase: "playing"),
    ]
}
