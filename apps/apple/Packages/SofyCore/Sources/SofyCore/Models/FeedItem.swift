import CoreGraphics
import Foundation
import SofyWire

/// 对话流里的一条，界面只认这个。后端传来的条目在 `FeedItem+Wire.swift` 里映射过来。
public struct FeedItem: Identifiable, Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
        case timestamp(String)
        /// 进入或切换场景时，对话里居中的一行地点，像章节标题。
        case scene(String)
        case sofy([Block])
        /// 世界里的主持人说的话。
        case host(String)
        case user(String)
        /// 需要用户拍板的地方，放在气泡下方的胶囊按钮。
        case choices([Choice])
        /// 系统动作（设了提醒、加了日程），只占一行小灰字。
        case systemNote(symbol: String, text: String)
        /// 拍一拍那一行：他拍了 Sofy，或者 Sofy 拍回他。
        case nudge(fromSofy: Bool)
        /// Sofy 这一轮查资料、读网页的过程（连着的几行"查了""看了"并成一条），默认收着，点开才看。
        case steps([Step])
        /// 邀请卡：通往一个故事世界。去过之后就是那个世界的存档。
        case invite(WireInvite)
        /// 从世界回来后留下的旅程卡片。
        case journey(WireJourney)
        /// 第一版的草稿卡：替他写好的一段话。现在不再产生，老对话里还有。
        case draft(WireDraft)
        /// Sofy 整理好递给他的一份资料，点开全屏读。
        case document(WireFile, summary: String?)
        /// Sofy 递给他的一张卡（AUI）。日程、计划、整理也都是卡。
        case card(WireCard)
        /// Sofy 排的一张卡（卡片 1.6），见 PageCard.swift。
        case page(WirePage)
        /// 同一轮连着出的几张卡（CardBody.group），排成能左右滑的一组。每张带着它在对话流里那一条的 id。
        case cardGroup([GroupedCard])
    }

    public struct GroupedCard: Equatable, Identifiable, Sendable {
        public let id: String
        public let card: WireCard

        public init(id: String, card: WireCard) {
            self.id = id
            self.card = card
        }
    }

    /// Sofy 气泡里的长内容分段。
    public enum Block: Equatable, Sendable {
        case heading(String)
        case paragraph(String)
        case numbered([String])
        case source(symbol: String, title: String)

        /// 纯文字（举报时带上下文用）。
        public var plainText: String {
            switch self {
            case .heading(let text), .paragraph(let text): text
            case .numbered(let items): items.joined(separator: "\n")
            case .source(_, let title): title
            }
        }
    }

    public struct Step: Equatable, Sendable {
        public let symbol: String
        public let text: String

        public init(symbol: String, text: String) {
            self.symbol = symbol
            self.text = text
        }

        /// 只算过程、不算结果的小字：查了什么、看了哪页。设了提醒、记住了这类是办成的事，照样一行露出来。
        public static let processSymbols: Set<String> = ["magnifyingglass", "doc.text"]
    }

    public struct Choice: Identifiable, Equatable, Sendable {
        public enum Emphasis: Sendable { case primary, secondary }
        public let id: String
        public let title: String
        public let emphasis: Emphasis
        /// 方案的一句说明：几个方案挑一个带走时才有，有它就画成一排票根（TicketPicker）。
        public var detail: String?

        public init(id: String, title: String, emphasis: Emphasis, detail: String? = nil) {
            self.id = id
            self.title = title
            self.emphasis = emphasis
            self.detail = detail
        }
    }

    /// 来自后端的条目用服务端的 id；本地生成的（乐观插入、原型里的模拟）用随机 id。
    public var id: String
    public var kind: Kind
    /// 他随这句话发的照片。
    public var photos: [FeedPhoto]
    /// 他随这句话发的文件。
    public var files: [WireFile]
    /// 气泡角上的表情：他的话上是 Sofy 点的（偶尔才有），Sofy 的话上是他长按点的。
    public var reaction: String?
    /// 他按住说的语音：几秒、本机录音按发送时的 clientId 找。text 是转出来的字。
    public var voice: VoiceClip?

    public init(id: String = UUID().uuidString, kind: Kind, photos: [FeedPhoto] = [], files: [WireFile] = [], reaction: String? = nil,
                voice: VoiceClip? = nil) {
        self.id = id
        self.kind = kind
        self.photos = photos
        self.files = files
        self.reaction = reaction
        self.voice = voice
    }

    public var speaker: Speaker? {
        switch kind {
        case .sofy, .choices, .systemNote, .steps, .invite, .draft, .document, .card, .page, .cardGroup: .sofy
        case .host: .host
        case .user: .user
        case .timestamp, .scene, .journey, .nudge: nil
        }
    }

    public enum Speaker: Sendable { case sofy, host, user }
}

/// 对话里的一张照片：刚发出去时用手机里的那张，同步回来的按 id 从服务端取。
public struct FeedPhoto: Equatable, Sendable {
    public var remoteId: String?
    public var local: CGImage?
    public let width: Int
    public let height: Int

    public init(remoteId: String?, local: CGImage?, width: Int, height: Int) {
        self.remoteId = remoteId
        self.local = local
        self.width = width
        self.height = height
    }
}

extension Array where Element == FeedItem {
    /// 连着的几行查资料小字并成一条 `.steps`，挪到这一轮 Sofy 那句话的上面：先查，后答。
    /// 服务端的顺序是"她那条气泡（先占位）→ 查了 → 查了"，照原样排，过程就跑到答案下面去了。
    /// 同一组（group 一样）、在对话里挨着的两张以上的卡并成一条，排成能左右滑的一组；只有一张的照旧是一张卡。
    public func groupingCards() -> [FeedItem] {
        var grouped: [FeedItem] = []
        grouped.reserveCapacity(count)
        for item in self {
            guard case .card(let card) = item.kind, let group = card.group, let last = grouped.last else {
                grouped.append(item)
                continue
            }
            switch last.kind {
            case .card(let previous) where previous.group == group:
                grouped[grouped.count - 1].kind = .cardGroup([.init(id: last.id, card: previous), .init(id: item.id, card: card)])
            case .cardGroup(let members) where members.first?.card.group == group:
                grouped[grouped.count - 1].kind = .cardGroup(members + [.init(id: item.id, card: card)])
            default:
                grouped.append(item)
            }
        }
        return grouped
    }

    public func foldingSteps() -> [FeedItem] {
        var folded: [FeedItem] = []
        folded.reserveCapacity(count)
        items: for item in self {
            guard case .systemNote(let symbol, let text) = item.kind, FeedItem.Step.processSymbols.contains(symbol) else {
                folded.append(item)
                continue
            }
            let step = FeedItem.Step(symbol: symbol, text: text)
            // 接到这一轮已有的那一组上：紧挨着，或者中间只隔着她这一句话。
            for offset in [1, 2] where folded.count >= offset {
                let index = folded.count - offset
                if case .steps(let steps) = folded[index].kind,
                   offset == 1 || { if case .sofy = folded[index + 1].kind { true } else { false } }() {
                    folded[index].kind = .steps(steps + [step])
                    continue items
                }
            }
            let group = FeedItem(id: item.id, kind: .steps([step]))
            if let last = folded.last, case .sofy = last.kind {
                folded.insert(group, at: folded.count - 1)
            } else {
                folded.append(group)
            }
        }
        return folded
    }
}

/// 一条语音消息。录音只存在他自己手机上（VoiceNotes），服务端只记秒数和转出来的字。
public struct VoiceClip: Equatable, Sendable {
    public let seconds: Int
    /// 发送时的 clientId：本机录音按它命名。别的设备上同步来的没有录音，只看字。
    public let clientId: String?

    public init(seconds: Int, clientId: String?) {
        self.seconds = seconds
        self.clientId = clientId
    }
}
