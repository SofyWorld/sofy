import Foundation
import SofyWire

extension WidgetAttention {
    /// 交给 Sofy 的：这一周在小组件最前面挂过或者被点过的卡（有 key 的；提醒、在追的事不算）。
    func report(snapshot: WidgetSnapshot, now: Date) -> [WireCardAttention] {
        // 此刻最前面那张：开始在现在之前的最后一段。
        let lead = faces.last(where: { $0.from <= now }).flatMap { $0.id.isEmpty ? nil : $0 }
        var byKey: [String: WireCardAttention] = [:]
        var order: [String] = []
        let seenIDs = Set(faces.map(\.id) + taps.map(\.id))
        for card in snapshot.cards where seenIDs.contains(card.id) {
            guard let key = card.key else { continue }
            let mine = taps.filter { $0.id == card.id && $0.title == card.title }
            let entry = WireCardAttention(key: key, title: card.title, shownMinutes: Int(shown(card, until: now) / 60),
                                          taps: mine.count, flips: 0, lastTapAt: mine.last?.at, after: mine.last?.after?.rawValue,
                                          leading: lead?.id == card.id && lead?.title == card.title)
            if byKey[key] == nil { order.append(key) }
            byKey[key] = entry
        }
        return order.compactMap { byKey[$0] }
    }
}
