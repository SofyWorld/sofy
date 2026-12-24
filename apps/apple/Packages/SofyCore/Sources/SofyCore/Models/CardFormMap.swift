import Foundation
import SofyWire

// 一张卡用哪种样子、填什么数据（纯函数，CardFormTests 测）。
// 1. 后端在卡面版式（WireCard.layout）里给了样子信封（common.md：form、background、title、label、data）就照信封；
// 2. 没给就把现有的内容块映射到最接近的一种（一个「/ 30」的大数是环形进度、几步是步骤、几行时间是时间线……）；
// 3. 都套不上是 nil，卡走兜底版（ThingFace 原来的通用内容层）。

extension CardForm {
    /// 现有的卡面内容块能映射到哪种样子。有图优先：
    /// 1. 有横的真照片（photo）→ 3.1.1 照片铺满；关键数字（大数块）在的时候数字优先，不盖掉。
    /// 2. 有竖的封面（cover：书、电影、专辑、商品）→ 6.1.10 条目卡。
    /// 3. 有黏土物件、又没有关键数字和成串的内容 → 3.1.3 物件当主角。
    /// 4. 都没有才落到文字样子（大字、步骤、时间线、要点、几列、键值、引语）。
    /// 地图（1.7.6）、短片（4.1.2）、节目（5.1.2）要坐标和媒体地址，现在的 CardBody 里没有，只走信封。
    public static func mapped(_ wire: WireCard, photo: String? = nil, cover: String? = nil, now: Date = .now, calendar: Calendar = .current) -> CardForm? {
        let blocks = wire.blocks
        let keyNumber = blocks.contains { if case .figure = $0 { true } else if case .goal(let goal) = $0 { goal.daysLeft != nil } else { false } }
        if let photo, !keyNumber {
            return CardForm(id: "3.1.1", body: .photo(Photo(image: photo)))
        }
        if !keyNumber, let entry = entry(wire, cover: cover) {
            return CardForm(id: "6.1.10", body: .entry(entry))
        }
        if !keyNumber, let object = wire.object?.name, blocks.allSatisfy(\.isPlain) {
            return CardForm(id: "3.1.3", body: .cutout(object))
        }
        guard let first = blocks.first else {
            // 只有一句话：两行四个字以内放成大字（2.1.1）；有钟点的是提醒，留给通用的钟点标题。
            guard wire.event == nil, wire.remind == nil, ThingFace.width(wire.title) <= Self.headlineChars else { return nil }
            return CardForm(id: "2.1.1", body: .headline(Headline(text: wire.title)))
        }
        switch first {
        case .figure(let value, let unit, _):
            if let ring = ring(value: value, unit: unit) { return CardForm(id: "1.1.2", body: .ring(ring)) }
            return CardForm(id: "2.1.2", body: .figure(Figure(kind: figureKind(value))))
        case .steps(let steps):
            guard !steps.isEmpty else { return nil }
            let current = steps.firstIndex { $0.done != true } ?? steps.count - 1
            let first = min(max(current - 1, 0), max(steps.count - Self.stepsShown, 0))
            return CardForm(id: "2.3.1", body: .steps(Steps(steps: steps.map(\.text), current: current, first: first)))
        case .rows(let rows):
            guard rows.count >= 2 else { return nil }
            let minute = calendar.component(.hour, from: now) * 60 + calendar.component(.minute, from: now)
            let today = wire.at.map { calendar.isDate($0, inSameDayAs: now) } ?? true
            return CardForm(id: "2.3.2", body: .timeline(timeline(rows, minute: today ? minute : -1)))
        case .list(let items):
            guard items.count >= 2 else { return nil }
            let points = items.prefix(Self.pointsShown).map { Point(text: $0.text, detail: $0.detail?.trimmed.nonEmpty) }
            return CardForm(id: "2.2.1", body: .points(Points(items: points, highlight: 0)))
        case .facts(let facts):
            guard facts.count >= 2 else { return nil }
            if let columns = columns(facts) { return CardForm(id: "1.2.1", body: .columns(columns)) }
            return CardForm(id: "2.2.3", body: .pairs(Pairs(rows: facts.prefix(Self.pairsShown).map { Pair(key: $0.label, value: $0.value) })))
        case .quote(let who, let text):
            guard let source = who.trimmed.nonEmpty else { return nil }
            return CardForm(id: "2.1.4", body: .quote(Quote(text: text, source: source)))
        case .books:
            // 有封面的书在上面已经是条目卡；没封面的不硬做。
            return nil
        case .text, .goal:
            return nil
        }
    }

    /// 条目卡：书块里第一本有封面的，或者卡面取到的竖封面配这张卡的标题。
    static func entry(_ wire: WireCard, cover: String?) -> Entry? {
        for block in wire.blocks {
            guard case .books(let books) = block, let book = books.first, let image = book.cover?.trimmed.nonEmpty else { continue }
            let meta = [book.year, book.author].compactMap { $0?.trimmed.nonEmpty }.joined(separator: "，")
            return Entry(cover: image, name: book.title, score: book.rating, meta: meta,
                         oneLine: book.note?.trimmed.nonEmpty ?? wire.detail ?? "", synopsis: book.note)
        }
        guard let cover else { return nil }
        return Entry(cover: cover, name: wire.title, meta: "", oneLine: wire.detail ?? "")
    }

    /// 大字一行四个字，两行。
    static let headlineChars = 8.0
    static let stepsShown = 3
    static let pointsShown = 4
    static let pairsShown = 4
    static let columnsShown = 4

    /// 「18」「/ 30」这种做了几个、一共几个的大数。
    static func ring(value: String, unit: String?) -> Ring? {
        guard let done = Int(value.trimmed), let unit = unit?.trimmed, unit.hasPrefix("/") else { return nil }
        guard let total = Int(String(unit.dropFirst()).trimmed), total >= 2, done >= 0, done <= total else { return nil }
        return Ring(done: done, total: total, itemName: "")
    }

    /// 钟点（08:30）、号码（3-2-0918）还是普通的数。
    static func figureKind(_ value: String) -> Figure.Kind {
        let text = value.trimmed
        if minutes(text) != nil { return .clock }
        if text.contains("-"), text.allSatisfy({ $0.isNumber || $0 == "-" }) { return .code }
        return .score
    }

    /// 时间行按现在几点分成过去的、正在的、接下来的：开始了的最后一件是「正在」，都没开始就是第一件。minute 是 -1 时都算接下来。
    static func timeline(_ rows: [WireCardBlock.Row], minute: Int) -> Timeline {
        let started = rows.indices.filter { index in minutes(rows[index].time).map { $0 <= minute } ?? false }
        let current = started.last ?? 0
        let events = rows.prefix(Self.pointsShown).enumerated().map { index, row in
            let state: Event.State = minute < 0 ? (index == 0 ? .now : .next) : index < current ? .past : index == current ? .now : .next
            return Event(time: row.time, text: row.title, state: state, detail: row.detail?.trimmed.nonEmpty)
        }
        return Timeline(events: events)
    }

    /// 两到四个都是数的事实，并排成几列（名字三个字以内）。值带 ¥ 的按钱写。
    static func columns(_ facts: [WireCardBlock.Fact]) -> Columns? {
        guard (2...Self.columnsShown).contains(facts.count) else { return nil }
        var items: [Column] = []
        var money = false
        for fact in facts {
            guard ThingFace.width(fact.label) <= 3, let parsed = number(fact.value) else { return nil }
            money = money || parsed.money
            items.append(Column(label: fact.label, value: parsed.value))
        }
        return Columns(items: items, format: money ? .money : .integer)
    }

    /// 「¥1,420」「186」「64%」里的数。
    static func number(_ text: String) -> (value: Double, money: Bool)? {
        var digits = text.trimmed
        let money = digits.hasPrefix("¥") || digits.hasPrefix("￥")
        digits.removeAll { "¥￥,，% ".contains($0) }
        guard let value = Double(digits) else { return nil }
        return (value, money)
    }

    /// 「07:00」是一天里第几分钟。
    static func minutes(_ text: String) -> Int? {
        let parts = text.trimmed.split(separator: ":")
        guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]), (0..<24).contains(hour), (0..<60).contains(minute) else { return nil }
        return hour * 60 + minute
    }

    /// 「1 小时」「30 分钟」「15 分」是几分钟。
    static func duration(_ text: String) -> Int? {
        let digits = text.prefix { $0.isNumber || $0 == "." }
        guard let value = Double(digits), value > 0 else { return nil }
        let unit = String(text.dropFirst(digits.count)).trimmed
        if unit.hasPrefix("小时") || unit.hasPrefix("h") { return Int(value * 60) }
        if unit.hasPrefix("分") || unit.hasPrefix("m") || unit.isEmpty { return Int(value) }
        return nil
    }
}

private extension WireCardBlock {
    /// 一段话：物件当主角时它挪到左下角说，不算成串的内容。
    var isPlain: Bool { if case .text = self { true } else { false } }
}
