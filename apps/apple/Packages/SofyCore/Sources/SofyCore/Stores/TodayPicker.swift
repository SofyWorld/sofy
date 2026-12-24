import Foundation
import SofyWire

/// 今天抽屉里摆哪几张、什么顺序（纯规则，TodayStore 用，测试直接测）。
/// - 卡：放在主控台「今天」那一格的（shelf 是 now），没过期，同一个 key 只留最新一张；日程、到点、更新时间有一样落在今天才算今天的。
///   没置顶的过了今天就不摆了：「没置顶的晚上自动清掉」。
/// - 提醒：一次性的、今天到点的也摆进来；重复的提醒是某件事每天那一步，不单独摆。
///   卡上已经带着同一分钟的钟点，就不再单摆一张一样的。
/// - 一件事一天只摆一张：在追的事的卡（goal-<id>）和它的周小结（week-<id>）是同一件事，留在追的那张。
/// - 顺序：置顶的在最前（后置顶的在前），再按钟点先后，没钟点的新的在前。
enum TodayPicker {
    static func cards(feed: [FeedItem], reminders: [WireReminder], pins: [String], now: Date, calendar: Calendar = .current) -> [ThingCard] {
        painted(ordered(feed: feed, reminders: reminders, pins: pins, now: now, calendar: calendar), now: now)
    }

    /// 一件在追的事给过的卡（WireGoal.cards，新的在前），长期里点开它时挂在「相关」：不管是不是今天、在不在主控台，
    /// 流里同一个 key 只认最后一张；手机上还没拉到的、套不进五层的不摆。
    static func linked(keys: [String], feed: [FeedItem], now: Date) -> [ThingCard] {
        guard !keys.isEmpty else { return [] }
        var latest: [String: ThingCard] = [:]
        for item in feed.reversed() {
            guard case .card(let card) = item.kind, let key = card.key, keys.contains(key), latest[key] == nil else { continue }
            latest[key] = ThingCard(card: card, itemId: item.id, pinned: false, now: now)
        }
        return painted(keys.compactMap { latest[$0] }, now: now).filter { $0.face != nil }
    }

    /// 一屏的底色混排（ThingGround.balance）：红最多一张，全一个色时换掉几张。铺照片的卡不参与。
    static func painted(_ cards: [ThingCard], now: Date = .now) -> [ThingCard] {
        let faces = cards.map { $0.computedFace(now: now) }
        let photo = faces.map { face in if case .color = face?.ground ?? .color(.paper) { false } else { true } }
        let grounds = ThingGround.balance(cards.map(\.ground), photo: photo)
        let balanced = zip(zip(cards, grounds), faces).map { pair, face in
            var (card, ground) = pair
            // 底色只在纯色底的卡上换；换了要重算五层（色底来自 card.ground），没换就用刚算好的。
            card.resolvedFace = .some(ground == card.ground ? face : { card.ground = ground; return card.computedFace(now: now) }())
            card.ground = ground
            return card
        }
        return separatedFaces(balanced)
    }

    /// 最后按真画出来的底再隔一遍同色：模板的底色是后端定的（不看 card.ground），后端排的时候也不知道 App 会把提醒插在哪
    static func separatedFaces(_ cards: [ThingCard]) -> [ThingCard] {
        let drawn: [ThingGround?] = cards.map { card in if case .color(let ground) = card.resolvedFace??.ground { ground } else { nil } }
        let separated = ThingGround.separated(drawn.map { $0 ?? .paper }, photo: drawn.map { $0 == nil })
        return cards.enumerated().map { index, card in
            guard let before = drawn[index], separated[index] != before, var face = card.resolvedFace ?? nil else { return card }
            var changed = card
            face.ground = .color(separated[index])
            changed.resolvedFace = .some(face)
            return changed
        }
    }

    private static func ordered(feed: [FeedItem], reminders: [WireReminder], pins: [String], now: Date, calendar: Calendar) -> [ThingCard] {
        let pinned = Set(pins)
        var seenKeys = Set<String>()
        var picked: [(card: ThingCard, at: Date?, order: Int)] = []
        for (order, item) in feed.enumerated().reversed() {
            guard case .card(let card) = item.kind, card.shelf == .now else { continue }
            if let key = card.key {
                if seenKeys.contains(key) { continue }
                seenKeys.insert(key)
            }
            if let until = card.keepUntil, until <= now { continue }
            let id = "card-\(item.id)"
            let when = card.event?.start ?? card.remind?.at ?? card.at
            let isToday = [card.event?.start, card.remind?.at, card.at, card.updatedAt].contains { $0.map { calendar.isDate($0, inSameDayAs: now) } ?? false }
                || (card.event.map { $0.start <= now && $0.end > now } ?? false)
            guard isToday || pinned.contains(id) else { continue }
            picked.append((ThingCard(card: card, itemId: item.id, pinned: pinned.contains(id), now: now, calendar: calendar), when, order))
        }
        let cardMinutes = Set(picked.compactMap { $0.at.map(minute) })
        for reminder in reminders where reminder.repeats == nil && reminder.at > now && calendar.isDate(reminder.at, inSameDayAs: now)
            && !cardMinutes.contains(minute(reminder.at)) {
            let id = "reminder-\(reminder.id)"
            picked.append((ThingCard(reminder: reminder, pinned: pinned.contains(id), now: now, calendar: calendar), reminder.at, Int.max))
        }
        picked = onePerThing(picked)
        return picked.sorted { lhs, rhs in
            let left = pins.firstIndex(of: lhs.card.id), right = pins.firstIndex(of: rhs.card.id)
            switch (left, right) {
            case let (left?, right?): return left < right
            case (.some, nil): return true
            case (nil, .some): return false
            case (nil, nil): break
            }
            switch (lhs.at, rhs.at) {
            case let (left?, right?) where left != right: return left < right
            case (.some, nil): return true
            case (nil, .some): return false
            default: return lhs.order > rhs.order
            }
        }.map(\.card)
    }

    /// 卡是哪件事：在追的事和它的小结按 goal 的 id 认，别的卡各是各的。
    /// 同一对的对阵、比分算一件事：有了结果，之前的预告、猜的比分不再并排摆着。
    static func thingKey(_ card: ThingCard) -> String {
        guard case .card(_, let wire) = card.source else { return card.id }
        if let pair = matchPair(wire) { return "match:" + pair }
        guard let key = wire.key else { return card.id }
        for prefix in ["goal-", "week-"] where key.hasPrefix(prefix) { return "goal:" + key.dropFirst(prefix.count) }
        return card.id
    }

    /// 卡上的两方（排好的积木里 faceoff / score 的 a、b），名字排好序连起来；不是两方的卡是 nil。和后端 shelf.ts 的 matchPair 一个意思。
    static func matchPair(_ wire: WireCard) -> String? {
        let layout = wire.compose?["layout"] ?? wire.compose
        guard let block = layout?["blocks"]?.array?.first(where: { ["faceoff", "score"].contains($0["type"]?.string ?? "") }) else { return nil }
        let names = [block["a"]?["name"]?.string, block["b"]?["name"]?.string].compactMap { $0?.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty }
        return names.count == 2 ? names.sorted().joined(separator: "|") : nil
    }

    /// 同一件事有好几张时只留一张：置顶的优先，再是在追的那张（goal-），再是新的。
    private static func onePerThing(_ picked: [(card: ThingCard, at: Date?, order: Int)]) -> [(card: ThingCard, at: Date?, order: Int)] {
        func rank(_ entry: (card: ThingCard, at: Date?, order: Int)) -> (Int, Int, Int) {
            let isGoal = if case .card(_, let wire) = entry.card.source, wire.key?.hasPrefix("goal-") == true { 1 } else { 0 }
            return (entry.card.pinned ? 1 : 0, isGoal, entry.order)
        }
        var best: [String: (card: ThingCard, at: Date?, order: Int)] = [:]
        for entry in picked {
            let key = thingKey(entry.card)
            if let kept = best[key], rank(kept) >= rank(entry) { continue }
            best[key] = entry
        }
        let kept = Set(best.values.map(\.card.id))
        return picked.filter { kept.contains($0.card.id) }
    }

    private static func minute(_ date: Date) -> Int { Int(date.timeIntervalSince1970 / 60) }
}

extension ThingCard {
    /// 对话流里的一张卡：标题照旧，中间是钟点或那两行「在哪、什么时候、为什么」，右下有按钮放按钮，没有放它的物件。
    public init(card: WireCard, itemId: String, pinned: Bool, now: Date = .now, calendar: Calendar = .current) {
        let topic = ThingTopic.guess(card.title, card.detail)
        let middle: ThingMiddle = if let start = card.event?.start ?? card.remind?.at { .time(start) }
            else if let detail = card.detail?.trimmed, !detail.isEmpty { .lines([detail]) }
            else { .none }
        let action = card.actions.first(where: \.primary) ?? card.actions.first
        // 替谁追的：卡上那件事挂了人（目标块的 who），左下角那句话里写上他。
        let person = card.blocks.lazy.compactMap { block -> String? in
            if case .goal(let goal) = block { goal.who?.trimmed.nonEmpty } else { nil }
        }.first
        self.init(id: "card-\(itemId)", title: card.title, topic: topic, person: person, middle: middle,
                  ground: ThingGround.pick(.init(card: card, now: now, calendar: calendar)),
                  corner: action.map { .action(.card($0)) } ?? .object(card.object?.name), quote: card.detail, pinned: pinned,
                  source: .card(itemId: itemId, card: card))
    }

    /// 一次性的提醒：中间是钟点，右下一只铃铛。
    init(reminder: WireReminder, pinned: Bool, now: Date = .now, calendar: Calendar = .current) {
        let purpose = ThingGround.Purpose(timedToday: reminder.at > now && calendar.isDate(reminder.at, inSameDayAs: now))
        self.init(id: "reminder-\(reminder.id)", title: reminder.text, topic: ThingTopic.guess(reminder.text), middle: .time(reminder.at),
                  ground: ThingGround.pick(purpose),
                  corner: .object("bell"), pinned: pinned, source: .reminder(reminder))
    }
}
