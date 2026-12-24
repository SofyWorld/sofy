import Foundation
import WidgetKit
import os
import SofyLog

private let attentionLog = Logger.sofy("widget")

/// 小组件上每张卡挂了多久、点没点、点进去以后聊没聊。小组件和 App 都只经过这里，存在 App Group。
///
/// 系统不告诉小组件他什么时候真看了，能知道的是哪张卡在最前面挂了多久（时间线排的，见 SnapshotTimeline），
/// 夜里那段不算（他在睡觉）。点一下是确定看了；点进去以后聊了，说明他在意。
/// 这些不在这里变成规则：App 连上时原样交给 Sofy（card_attention），她排今天时看得到哪张卡他看腻了、哪张他点进去聊了。
struct WidgetAttention: Codable, Equatable, Sendable {
    /// 从 from 起，小组件最前面那张是它，直到下一段开始。
    struct Face: Codable, Equatable, Sendable {
        var id: String
        var title: String
        var key: String?
        var from: Date
    }

    /// 他点了小组件上的一张卡（进 App）。
    struct Tap: Codable, Equatable, Sendable {
        var id: String
        var title: String
        var key: String?
        var at: Date
        var after: After?
    }

    /// 点完以后他做了什么。
    enum After: String, Codable, Sendable {
        /// 进 App 以后十分钟内跟 Sofy 说了话。
        case chatted
        /// 老版本小组件上能直接按「做完了」，留着这一档，那几天的记录还读得出来。
        case done
    }

    var faces: [Face] = []
    var taps: [Tap] = []

    init() {}

    private enum CodingKeys: String, CodingKey { case faces, taps }

    /// 老版本还记了翻页（flips），不再读它；少了哪样都照样读得出来。
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        faces = try container.decodeIfPresent([Face].self, forKey: .faces) ?? []
        taps = try container.decodeIfPresent([Tap].self, forKey: .taps) ?? []
    }

    /// 夜里这段不算他在看：0 点到 7 点。没有他的作息时按常人的来，宁可少算。
    static let nightEnds = 7
    /// 点进去以后多久之内说的话算接着这张卡聊。
    static let followWindow: TimeInterval = 10 * 60
    /// 记录留一周。
    static let memory: TimeInterval = 7 * 24 * 3600

    // MARK: 算

    /// 这张卡（同一个 id、同一句标题；Sofy 改写了就是新的）在小组件最前面挂了多久，只算醒着的时候。
    func shown(_ card: WidgetSnapshot.Card, until now: Date) -> TimeInterval {
        var total: TimeInterval = 0
        for (index, face) in faces.enumerated() where face.id == card.id && face.title == card.title {
            let end = min(index + 1 < faces.count ? faces[index + 1].from : now, now)
            if end > face.from { total += Self.awake(from: face.from, to: end) }
        }
        return total
    }

    /// from 到 to 之间醒着的秒数（去掉每天 0 点到 7 点）。
    static func awake(from start: Date, to end: Date) -> TimeInterval {
        let calendar = Calendar.current
        var total: TimeInterval = 0
        var day = calendar.startOfDay(for: start)
        while day < end {
            guard let wake = calendar.date(byAdding: .hour, value: nightEnds, to: day),
                  let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            let from = max(start, wake), to = min(end, next)
            if to > from { total += to.timeIntervalSince(from) }
            day = next
        }
        return total
    }

    // MARK: 记

    /// 时间线排好了：从 now 起最前面依次是这些（nil 是那段空着）。之前排过、还没到的作废。
    mutating func plan(_ leads: [(date: Date, card: WidgetSnapshot.Card?)], now: Date) {
        faces.removeAll { $0.from >= now }
        for (date, card) in leads {
            let last = faces.last
            if let card {
                if last?.id == card.id && last?.title == card.title { continue }
                faces.append(Face(id: card.id, title: card.title, key: card.key, from: date))
            } else if last != nil && last?.id != "" {
                faces.append(Face(id: "", title: "", key: nil, from: date))
            }
        }
        prune(now: now)
    }

    mutating func tap(_ card: WidgetSnapshot.Card, at now: Date) {
        taps.append(Tap(id: card.id, title: card.title, key: card.key, at: now, after: nil))
        prune(now: now)
    }

    /// 他刚跟 Sofy 说了话：十分钟内点过的那张算接着聊了。
    mutating func chatted(at now: Date) {
        guard let index = taps.lastIndex(where: { $0.after == nil && now.timeIntervalSince($0.at) < Self.followWindow }) else { return }
        taps[index].after = .chatted
    }

    private mutating func prune(now: Date) {
        let cutoff = now.addingTimeInterval(-Self.memory)
        // 跨过一周那条线的那一段还在算，留着它的开头。
        if let firstKept = faces.firstIndex(where: { $0.from >= cutoff }), firstKept > 1 {
            faces.removeFirst(firstKept - 1)
        }
        taps.removeAll { $0.at < cutoff }
    }
}

extension WidgetStore {
    static var attentionURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?.appendingPathComponent("widget-attention.json")
    }

    private static let attentionEncoder = JSONEncoder()
    private static let attentionDecoder = JSONDecoder()

    static func attention() -> WidgetAttention {
        guard let url = attentionURL, let bytes = Data.readIfPresent(url, log: attentionLog) else { return WidgetAttention() }
        // 格式对不上就从头记：这只是看了多久的账，丢了不要紧。
        return attentionLog.attempt("decode widget attention") { try attentionDecoder.decode(WidgetAttention.self, from: bytes) } ?? WidgetAttention()
    }

    static func updateAttention(_ change: (inout WidgetAttention) -> Void) {
        guard let url = attentionURL else { return }
        var attention = attention()
        change(&attention)
        do {
            try attentionEncoder.encode(attention).write(to: url, options: .atomic)
        } catch {
            assertionFailure("小组件的观看记录写不进 App Group：\(error)")
        }
    }

    /// 他点了小组件上的一张卡（sofy://card/<id>）。
    static func noteTap(cardID: String) {
        guard let card = read()?.cards.first(where: { $0.id == cardID }) else { return }
        updateAttention { $0.tap(card, at: .now) }
        // 他回到桌面时，小组件上已经是下一张了。
        WidgetCenter.shared.reloadTimelines(ofKind: Kind.now)
    }
}
