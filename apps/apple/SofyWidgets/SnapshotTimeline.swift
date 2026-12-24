import SwiftUI
import WidgetKit

/// 一个时刻的小组件：那一刻的摘要，和这一刻轮到第几批卡。
struct SnapshotEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
    /// 轮到第几批（一批是这块小组件一次放得下的几张）。
    var page = 0

    /// 这一刻摆的那几张：从第 page 批起，放得下几张摆几张；卡不够一批时有几张摆几张，不重复。
    func cards(_ capacity: Int) -> [WidgetSnapshot.Card] {
        let all = snapshot.cards
        guard !all.isEmpty, capacity > 0 else { return [] }
        let start = (page * capacity) % all.count
        return (0..<min(capacity, all.count)).map { all[(start + $0) % all.count] }
    }

    static let placeholder = SnapshotEntry(date: .now, snapshot: .empty)
}

enum SnapshotTimeline {
    /// 轮播：隔这么久换下一批。
    static let carousel: TimeInterval = 60
    /// 一次排这么多格，排完系统再来要。
    static let span = 60

    /// 每种尺寸一次放几张：小号、锁屏一张，中号两张（今天页的一排），大号四张（两排）。
    static func capacity(_ family: WidgetFamily) -> Int {
        switch family {
        case .systemMedium: 2
        case .systemLarge, .systemExtraLarge: 4
        default: 1
        }
    }

    /// 卡放得下一批就不轮，等 App 换了卡再叫重画；放不下就每分钟换一批。第几批按钟算，他点开 App 再回来不会又从头开始。
    static func entries(family: WidgetFamily, now: Date = .now) -> Timeline<SnapshotEntry> {
        let snapshot = WidgetStore.read() ?? .empty
        let capacity = capacity(family)
        let pages = Int((Double(snapshot.cards.count) / Double(capacity)).rounded(.up))
        guard pages > 1 else {
            let entry = SnapshotEntry(date: now, snapshot: snapshot)
            WidgetStore.updateAttention { $0.plan([(now, entry.cards(capacity).first)], now: now) }
            return Timeline(entries: [entry], policy: .never)
        }
        let start = Int(now.timeIntervalSince1970 / carousel)
        let entries = (0..<span).map { step in
            SnapshotEntry(date: now.addingTimeInterval(Double(step) * carousel), snapshot: snapshot, page: (start + step) % pages)
        }
        WidgetStore.updateAttention { $0.plan(entries.map { ($0.date, $0.cards(capacity).first) }, now: now) }
        return Timeline(entries: entries, policy: .atEnd)
    }
}

struct SnapshotProvider: TimelineProvider {
    func placeholder(in context: Context) -> SnapshotEntry { .placeholder }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        completion(SnapshotEntry(date: .now, snapshot: WidgetStore.read() ?? .empty))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        completion(SnapshotTimeline.entries(family: context.family))
    }
}
