import Foundation
import SofyWire

/// 规则排的近期卡面：模型没排、排的没过检查、卡后来又改过时，按这张卡数据的形状
/// 排一份和模型交回的一样的排版描述，交给同一个 ComposedCard 画。两边是一套积木、一个渲染器，打磨渲染器两边一起变好；
/// 规则这边也用上标志、地图、号码、比分板、物件和贴纸。face 是卡面的名字，-collageLab 拿它和世界样本集的 expect 对。
@MainActor
struct RuleLayout {
    let face: String
    let layout: ComposedLayout

    typealias Block = ComposedLayout.Block

    @MainActor init(_ card: WireCard) {
        let built = Self.build(card)
        face = built.face
        layout = built.layout
    }

    /// 到点的事画成时刻票根要的几样（从删掉的主控台 DeskEvent 收过来，只留卡面用到的）。
    private struct Clock {
        let title: String
        /// 宋体大字：时间、取件码、几号。
        let time: String
        /// 大字是钟点（不是几号、取件码、「全天」）。
        let isClock: Bool
        let unit: String?
        /// 没有日子的事（只有一个取件码）是 .distantFuture。
        let date: Date
        /// 说明：和标题一样就不放。
        let support: String?

        init?(card: WireCard) {
            guard let face = EventFace(card: card) else { return nil }
            title = card.title
            time = face.time
            isClock = face.isClock
            unit = face.unit
            date = face.date ?? card.at ?? .distantFuture
            support = card.detail.flatMap { $0.isEmpty || $0 == card.title ? nil : $0 }
        }
    }

    // MARK: 读数据

    private struct Data {
        let card: WireCard
        let tone: TaskTone
        let slots: JSONValue?
        let template: String?
        let assets: [(name: String, key: String, url: URL)]
        let event: Clock?

        var kind: String { tone == .sport ? "move" : tone.rawValue }
        func text(_ key: String) -> String? { slots?[key]?.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        func list(_ key: String) -> [JSONValue] { slots?[key]?.arrayValue ?? [] }
        func number(_ key: String) -> Double? { slots?[key]?.numberValue }
        /// 取到的图里头一张是这几类的序号（find 的类型：org、person、place……）。
        func image(_ types: [String]) -> Int? { assets.firstIndex { asset in types.contains { asset.key.hasPrefix("\($0)|") } } }
        func images(_ types: [String]) -> [Int] { assets.indices.filter { index in types.contains { assets[index].key.hasPrefix("\($0)|") } } }
        /// 卡角的黏土物件：Sofy 写卡时配的，没配就按字猜一件（ClayObject.guess，和近期、小组件同一个猜法）。
        var hasObject: String? { card.object?.name ?? ClayObject.guess(card.title, card.detail)?.rawValue }
        var words: String { [card.title, card.detail].compactMap { $0 }.joined(separator: " ") }
    }

    private static let covers = ["art", "style", "series", "film", "book", "music", "podcast", "game", "screen", "video", "page", "product", "dish", "species", "app"]

    @MainActor private static func build(_ card: WireCard) -> (face: String, layout: ComposedLayout) {
        let event = Clock(card: card)
        // 哪一类：有版式的按 Sofy 选的类型，事卡按它的类型色，其余按内容猜（和小组件同一个分法）。
        let tone = card.layoutTone ?? EventFace(card: card)?.tone ?? TaskTone.guess(card.title, card.detail)
        let data = Data(card: card, tone: tone, slots: card.layoutSlots, template: card.layoutTemplate, assets: card.layoutAssetList, event: event)
        // 预警和结果只从消息和没版式的卡里认：数字、打卡、步骤卡里的「完成」「做完」不是一个结果。
        let free = data.template == nil || data.template == "news"
        if free, let alert = alert(data) { return ("预警", alert) }
        // 有钟点的事不是结果：标题里的「8:05」是起飞时间，不是比分。在追的事是还没做成的目标（「3 月跑完半马」），也不是结果。
        if free, data.event == nil, !card.isGoal, let result = result(data) { return ("结果印章", result) }
        if let event = data.event { return clock(data, event) }
        if let shaped = byTemplate(data) { return shaped }
        return plain(data)
    }

    private static func make(_ data: Data, size: String, paper: ComposedLayout.Paper, _ blocks: [Block?], stickers: [ComposedLayout.Sticker] = [], object: Bool = true) -> ComposedLayout {
        var list = enrich(blocks.compactMap { $0 }, data)
        // 没有图的卡，卡角放它的黏土物件（Sofy 写卡时配的），画这件事里一眼认得出的东西。
        if object, let name = data.hasObject, !list.contains(where: { ["image", "images", "map", "faceoff", "score"].contains($0.type) }) {
            list.append(Block(type: "object", text: name))
        }
        return ComposedLayout(size: size, kind: data.kind, paper: paper, blocks: list, stickers: stickers.isEmpty ? nil : stickers)
    }

    /// 卡上有的料都排上：写卡时给的 facts 排成一行、was/now 排成前后对比、
    /// act 放在最后；大字已经写了的钟点、金额，标题里不再说一遍。
    private static func enrich(_ blocks: [Block], _ data: Data) -> [Block] {
        var list = blocks
        let types = Set(list.map(\.type))
        if let display = list.first(where: { $0.type == "display" })?.text, let index = list.firstIndex(where: { $0.type == "title" }), let title = list[index].text, title.contains(display), title != display {
            list[index].text = without(display, in: title)
        }
        if let was = data.text("was"), let now = data.text("now"), !types.contains("change") {
            let at = (list.firstIndex { $0.type == "title" } ?? list.count - 1) + 1
            list.insert(Block(type: "change", a: .init(num: was), b: .init(num: now)), at: min(at, list.count))
        }
        let facts = data.list("facts").compactMap { fact in fact["v"]?.stringValue.map { ComposedLayout.Item(label: fact["label"]?.stringValue, v: $0) } }
        if facts.count >= 2, !types.contains("facts") {
            let at = list.firstIndex { $0.type == "source" } ?? list.count
            list.insert(Block(type: "facts", items: Array(facts.prefix(3))), at: at)
        }
        if let act = data.text("act"), !types.contains("act") {
            // 说明和要做的那一下说的是一回事，留按钮那句，不说两遍。
            list.removeAll { $0.type == "body" && ($0.text ?? "").contains(act) || $0.type == "body" && act.contains($0.text ?? "\u{0}") }
            list.append(Block(type: "act", text: act))
        }
        // 前后对比写了现在的数，大字再写一遍就重了：留对比，拿掉大字。
        if let now = list.first(where: { $0.type == "change" })?.b?.num {
            list.removeAll { $0.type == "display" && $0.text == now }
        }
        // 那一排事实已经说了的，说明不再说（「菜鸟驿站南门，晚上 9 点关门」和「21:00 关门 · 南门」）。
        if let facts = list.first(where: { $0.type == "facts" })?.items, facts.count >= 2 {
            list.removeAll { block in
                guard block.type == "body", let text = block.text else { return false }
                return facts.contains { fact in [fact.v, fact.label].compactMap { $0 }.contains { $0.count >= 2 && text.contains($0) } }
            }
        }
        // 前后对比里已经写了现在的那个数，标题不再说（「延误到 10:20」→「延误」）。
        if let now = list.first(where: { $0.type == "change" })?.b?.num, let index = list.firstIndex(where: { $0.type == "title" }), let title = list[index].text, title.contains(now) {
            list[index].text = without(now, in: title).replacingOccurrences(of: #"[到至为]$"#, with: "", options: .regularExpression)
        }
        return list
    }

    private static func source(_ data: Data) -> Block? {
        let line = [data.text("source"), data.text("when")].compactMap { $0 }.joined(separator: "，")
        return line.isEmpty ? nil : Block(type: "source", text: line)
    }

    private static func thumb(_ data: Data, _ types: [String]) -> Block? {
        data.image(types).map { Block(type: "image", image: $0, role: "thumb") }
    }

    // MARK: 预警、结果

    private static let alertWords = /预警|异常|延误|取消|超时|报错|余额不足|电量|没电|新设备|陌生设备|扣款|停水|停电|封路|封闭/

    private static func alert(_ data: Data) -> ComposedLayout? {
        guard data.card.title.firstMatch(of: alertWords) != nil else { return nil }
        let why = data.text("why") ?? data.list("points").first?.stringValue ?? data.card.detail
        var layout = make(data, size: "wide", paper: .field, [
            Block(type: "eyebrow", text: data.text("source") ?? "要留意"),
            Block(type: "title", text: data.card.title),
            why.map { Block(type: "body", text: $0) },
            source(data).flatMap { data.text("source") == nil ? $0 : nil },
        ], object: false)
        // 预警一律是镉朱色场，不管它属于哪一块生活。
        layout.kind = "move"
        return layout
    }

    private static let score = /(\d{1,3})\s*[:：比]\s*(\d{1,3})/
    private static let resultStamp: [(Regex<Substring>, String)] = [(/赢了|获胜|胜/, "赢了"), (/输了|落败|负/, "输了"), (/到账/, "到账"), (/签收/, "签收"), (/出分|成绩/, "出分"), (/上线|发布了/, "上线"), (/(?:完成|做完|跑完|读完)了/, "完成"), (/正常|通过/, "通过")]

    private static func result(_ data: Data) -> ComposedLayout? {
        let title = data.card.title
        let stamp = resultStamp.first { title.firstMatch(of: $0.0) != nil }?.1
        let match = title.firstMatch(of: score)
        guard stamp != nil || (match != nil && data.template == "news") else { return nil }
        let teams = data.images(["org"])
        var blocks: [Block?] = [data.text("source").map { Block(type: "eyebrow", text: $0) }]
        if let match, teams.count >= 2 {
            blocks.append(Block(type: "score", text: data.text("when"), a: .init(name: data.assets[teams[0]].name, num: String(match.1), image: teams[0]), b: .init(name: data.assets[teams[1]].name, num: String(match.2), image: teams[1])))
            blocks.append(Block(type: "title", text: data.text("head") ?? title))
        } else if let match {
            blocks.append(Block(type: "display", text: "\(match.1):\(match.2)", face: "numeral"))
            blocks.append(Block(type: "title", text: title))
        } else if let money = Self.money(in: title) {
            blocks.append(Block(type: "display", text: money, face: "numeral"))
            blocks.append(Block(type: "title", text: Self.without(money, in: title)))
        } else {
            blocks.append(Block(type: "title", text: title))
        }
        blocks.append((data.list("points").first?.stringValue ?? data.card.detail).map { Block(type: "body", text: $0) })
        return make(data, size: "wide", paper: .white, blocks, stickers: stamp.map { [ComposedLayout.Sticker(type: "stamp", text: $0)] } ?? [])
    }

    // MARK: 到点的事

    /// 标题里的两队（「RED 对 SKY」「T1 vs BLU」）：两边都是 2 到 5 个大写字母或数字。
    static func sides(in title: String) -> (String, String)? {
        guard let match = title.firstMatch(of: /^([A-Z0-9]{2,5})\b.*?(?:对|碰|vs|VS|×)\s*([A-Z0-9]{2,5})\b/) else { return nil }
        return (String(match.1), String(match.2))
    }

    private static func clock(_ data: Data, _ event: Clock) -> (face: String, layout: ComposedLayout) {
        // 没有日子的事（只有一个取件码）不贴票根：日子这时是 .distantFuture，贴出来是「1月1日 星期一」。
        let ticket: ComposedLayout.Sticker? = event.date == .distantFuture ? nil
            : ComposedLayout.Sticker(type: "ticket", top: event.date.formatted(.dateTime.month().day()), bottom: event.date.formatted(.dateTime.weekday(.wide)))
        let teams = data.images(["org"])
        if let sides = Self.sides(in: event.title) ?? (teams.count >= 2 ? (data.assets[teams[0]].name, data.assets[teams[1]].name) : nil) {
            let logo = { (name: String) in data.assets.firstIndex { $0.name.lowercased() == name.lowercased() || $0.key.lowercased().hasSuffix("|\(name.lowercased())") } }
            return ("对阵", make(data, size: "wide", paper: .field, [
                Block(type: "when"),
                Block(type: "faceoff", a: .init(name: sides.0, image: logo(sides.0)), b: .init(name: sides.1, image: logo(sides.1)), mid: event.time),
                Block(type: "title", text: event.support ?? event.title),
            ], stickers: ticket.map { [$0] } ?? []))
        }
        // 只有日子没有钟点的事（账单、续费），大字是那笔钱：日子已经在票根上了。
        let money = event.isClock ? nil : Self.money(in: event.title)
        let big = money ?? (event.unit.map { "\(event.time)\($0)" } ?? event.time)
        // 小卡优先：只有钟点和一件事的做方块，有说明、有地图放不下才撑成横卡。
        let place = data.image(["place"])
        return ("时刻票根", make(data, size: event.support == nil && place == nil ? "square" : "wide", paper: .field, [
            Block(type: "when"),
            Block(type: "display", text: big, face: "numeral"),
            Block(type: "title", text: money.map { Self.without($0, in: event.title) } ?? Self.withoutTime(event.title)),
            event.support.map { Block(type: "body", text: $0) },
            place.map { _ in Block(type: "map", text: event.title) },
        ], stickers: ticket.map { [$0] } ?? []))
    }

    // MARK: 按版式

    private static func items(_ data: Data, _ key: String = "items") -> [ComposedLayout.Item] {
        data.list(key).compactMap { item in
            let label = item["label"]?.stringValue ?? item["name"]?.stringValue
            return label.map { ComposedLayout.Item(label: $0, note: item["note"]?.stringValue, v: item["v"]?.stringValue, n: item["n"]?.numberValue) }
        }
    }

    private static func byTemplate(_ data: Data) -> (face: String, layout: ComposedLayout)? {
        switch data.template {
        case "trend":
            return ("走势", make(data, size: "square", paper: .field, [
                Block(type: "eyebrow", text: data.text("label")),
                Block(type: "display", text: data.text("value"), face: "numeral"),
                Block(type: "bars", items: items(data, "bars"), lead: data.number("lead").map(Int.init)),
                data.text("say").map { Block(type: "body", text: $0) },
            ], object: false))
        case "number":
            let value = data.text("value") ?? ""
            if let fraction = Self.fraction(value) {
                return ("进度", make(data, size: "square", paper: .white, [
                    Block(type: "eyebrow", text: data.text("label")),
                    Block(type: "display", text: value, face: "numeral"),
                    Block(type: "meter", value: fraction),
                    data.text("say").map { Block(type: "body", text: $0) },
                ]))
            }
            let facts = items(data, "facts").map { ComposedLayout.Item(label: $0.label, v: $0.v) }
            return ("数字和变化", make(data, size: "square", paper: .white, [
                Block(type: "eyebrow", text: data.text("label")),
                Block(type: "display", text: value, face: "numeral"),
                data.text("say").map { Block(type: "body", text: $0) },
                facts.isEmpty ? nil : Block(type: "facts", items: Array(facts.prefix(2))),
            ]))
        case "streak":
            let n = Int(data.number("n") ?? 0)
            return ("进度", make(data, size: "square", paper: .white, [
                Block(type: "eyebrow", text: data.text("what")),
                Block(type: "display", text: "\(n) \(data.text("unit") ?? "天")", face: "numeral"),
                Block(type: "cells", done: min(n, 14), total: min(max(n, Int(data.number("of") ?? Double(n))), 14)),
                data.text("say").map { Block(type: "body", text: $0) },
            ], stickers: [ComposedLayout.Sticker(type: "badge", big: "\(n)", small: data.text("unit") ?? "天")]))
        case "habit":
            let week = data.list("week").compactMap(\.numberValue)
            return ("进度", make(data, size: "square", paper: .white, [
                Block(type: "eyebrow", text: data.text("kick")),
                Block(type: "title", text: data.text("title") ?? data.card.title),
                Block(type: "cells", done: week.filter { $0 > 0 }.count, total: max(week.count, 1)),
                data.text("sub").map { Block(type: "body", text: $0) },
            ], stickers: [ComposedLayout.Sticker(type: "tape")]))
        case "part":
            let parts = data.list("parts")
            let lead = Int(data.number("lead") ?? 0)
            let total = parts.compactMap { $0["n"]?.numberValue }.reduce(0, +)
            let share = parts.indices.contains(lead) ? (parts[lead]["n"]?.numberValue ?? 0) / max(total, 1) : 0
            return ("进度", make(data, size: "square", paper: .white, [
                Block(type: "eyebrow", text: data.text("label")),
                Block(type: "display", text: parts.indices.contains(lead) ? parts[lead]["v"]?.stringValue : data.text("total"), face: "numeral"),
                Block(type: "meter", value: share),
                data.text("say").map { Block(type: "body", text: $0) },
            ]))
        case "flow":
            return ("进度", make(data, size: "wide", paper: .white, [
                Block(type: "eyebrow", text: data.text("title")),
                Block(type: "steps", items: items(data, "steps"), lead: data.number("at").map(Int.init)),
                (data.text("say") ?? data.card.detail).map { Block(type: "body", text: $0) },
            ]))
        case "steps":
            let list = items(data)
            let isList = list.filter { $0.note == nil }.count * 2 > list.count
            return (isList ? "清单和推荐" : "步骤", make(data, size: "wide", paper: .white, [
                Block(type: "title", text: data.text("label") ?? data.card.title),
                Block(type: isList ? "list" : "steps", items: list, lead: data.number("now").map(Int.init)),
            ], stickers: data.tone == .study ? [ComposedLayout.Sticker(type: "tape")] : []))
        case "shelf", "grid", "photos", "rank":
            let pictures = data.images(covers + ["place"])
            let unit = data.text("unit") ?? ""
            let list = items(data).map { item in
                ComposedLayout.Item(label: item.label, note: [item.n.map { $0.formatted(.number.precision(.fractionLength(0...1))) + unit }, item.note].compactMap { $0 }.joined(separator: ComposedCard.gap))
            }
            return ("清单和推荐", make(data, size: "wide", paper: .white, [
                Block(type: "title", text: data.text("title") ?? data.card.title),
                pictures.count >= 2 ? Block(type: "images", list: Array(pictures.prefix(4))) : nil,
                Block(type: "list", items: list),
            ]))
        case "code":
            guard let code = data.text("code") else { return nil }
            return ("凭证码", make(data, size: "square", paper: .white, [
                Block(type: "eyebrow", text: data.text("label") ?? data.card.title),
                Block(type: "qr", text: code, face: code.allSatisfy(\.isASCII) && code.count > 6 ? "bar" : "qr"),
                data.text("where").map { Block(type: "body", text: [$0, data.text("note")].compactMap { $0 }.joined(separator: "，")) },
            ]))
        case "versus":
            guard let a = data.slots?["a"], let b = data.slots?["b"] else { return nil }
            let side = { (value: JSONValue) in ComposedLayout.Side(name: value["name"]?.stringValue, num: value["num"]?.stringValue, note: value["note"]?.stringValue) }
            return ("对阵", make(data, size: "wide", paper: .white, [
                Block(type: "eyebrow", text: data.text("title")),
                Block(type: "split", a: side(a), b: side(b), pick: data.number("pick").map(Int.init)),
                data.text("say").map { Block(type: "title", text: $0) },
            ]))
        case "gallery":
            let pictures = data.images(covers)
            let names = data.list("items").compactMap { $0["name"]?.stringValue }
            return ("作品媒体", make(data, size: "wide", paper: .ink, [
                pictures.first.map { Block(type: "image", image: $0, role: "hero") },
                Block(type: "display", text: data.text("title") ?? data.card.title, face: "serif"),
                pictures.count >= 3 ? Block(type: "images", list: Array(pictures.dropFirst().prefix(3))) : nil,
                (data.text("say") ?? (pictures.isEmpty ? names.joined(separator: "、") : nil)).map { Block(type: "body", text: $0) },
            ], stickers: data.tone == .study ? [ComposedLayout.Sticker(type: "tape")] : []))
        case "thing":
            let facts = items(data, "facts").map { ComposedLayout.Item(label: $0.label, v: $0.v) }
            let isPlace = data.slots?["item"]?["find"]?.stringValue == "place"
            let name = data.slots?["item"]?["q"]?.stringValue ?? data.card.title
            return (isPlace ? "地点路线" : "实物", make(data, size: "wide", paper: .white, [
                data.image(covers + ["place", "person"]).map { Block(type: "image", image: $0, role: isPlace ? "thumb" : "hero") },
                isPlace ? Block(type: "map", text: name) : nil,
                Block(type: "title", text: data.card.title),
                facts.isEmpty ? nil : Block(type: "facts", items: Array(facts.prefix(3))),
                data.text("say").map { Block(type: "body", text: $0) },
            ]))
        case "countdown", "date", "timer", "poster":
            let big = data.template == "timer" ? "\(Int(data.number("minutes") ?? 0)) 分钟" : data.text("time") ?? data.text("when") ?? ""
            return ("时刻票根", make(data, size: "wide", paper: .field, [
                Block(type: "eyebrow", text: data.text("label") ?? data.text("kick")),
                Block(type: "display", text: big, face: "numeral"),
                Block(type: "title", text: data.text("what") ?? data.text("task") ?? data.card.title),
                data.template == "countdown" ? Block(type: "steps", items: data.list("steps").compactMap { step in step["label"]?.stringValue.map { ComposedLayout.Item(label: $0, note: step["t"]?.stringValue) } }, lead: data.number("at").map(Int.init)) : nil,
                (data.text("note") ?? data.text("say")).map { Block(type: "body", text: $0) },
            ]))
        case "verse":
            let lines = data.list("lines").compactMap(\.stringValue)
            return ("一句话", make(data, size: "square", paper: .white, [
                Block(type: "quote", text: lines.joined(separator: "\n")),
                data.text("by").map { Block(type: "source", text: $0) },
            ]))
        case "news":
            return news(data)
        default:
            return nil
        }
    }

    private static func news(_ data: Data) -> (face: String, layout: ComposedLayout) {
        let person = data.image(["person"])
        let cover = data.image(covers)
        let logo = data.image(["org"])
        let face = person != nil ? "人" : cover.map { data.assets[$0].key.hasPrefix("page|") ? "新闻剪报" : "作品媒体" } ?? "新闻剪报"
        return (face, make(data, size: "wide", paper: .white, [
            (person ?? cover ?? logo).map { Block(type: "image", image: $0, role: "thumb") },
            Block(type: "eyebrow", text: data.text("source")),
            Block(type: "title", text: data.card.title),
            (data.list("points").first?.stringValue ?? data.card.detail).map { Block(type: "body", text: $0) },
            data.text("why").map { Block(type: "body", text: $0) },
            data.text("when").map { Block(type: "source", text: $0) },
        ]))
    }

    // MARK: 没有版式的

    private static let people = /生日|纪念日|周年|回复|回了|没回|换工作|妈|爸|朋友|室友|老师|同事|返信|accepted|invite/

    private static func plain(_ data: Data) -> (face: String, layout: ComposedLayout) {
        let title = data.card.title
        if title.firstMatch(of: people) != nil {
            return ("人", make(data, size: "wide", paper: .white, [
                data.card.at != nil ? Block(type: "when") : nil,
                Block(type: "title", text: title),
                data.card.detail.map { Block(type: "body", text: $0) },
                data.hasObject == nil ? Block(type: "object", text: title.contains("生日") || title.contains("周年") ? "gift" : "phone") : nil,
            ]))
        }
        // 一个判断加一句依据：那句话就是主角，类型色宋体写大。
        if title.count >= 10, data.card.detail != nil || title.contains("，") {
            return ("观点", make(data, size: "square", paper: .white, [
                Block(type: "quote", text: title),
                data.card.detail.map { Block(type: "body", text: $0) },
            ], stickers: data.tone == .study ? [ComposedLayout.Sticker(type: "tape")] : []))
        }
        return ("一句话", make(data, size: "square", paper: .white, [
            data.card.at != nil ? Block(type: "when") : nil,
            Block(type: "title", text: title),
            data.card.detail.map { Block(type: "body", text: $0) },
        ]))
    }

    /// 标题里的一笔钱：¥4,820、$89、328 元。
    static func money(in text: String) -> String? {
        text.firstMatch(of: /[¥$€£]\s?[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s?元/).map { String($0.0) }
    }

    /// 大字已经写了的那截从标题里拿掉，不说两遍（「工资 ¥18,600 到账」→「工资到账」）。
    static func without(_ part: String, in text: String) -> String {
        // 只收拾拿掉以后留下的空：连着的空格并成一个、标点前的空格去掉；中文和英文数字之间的空格照留（东航 MU5101）。
        let rest = text.replacingOccurrences(of: part, with: "")
            .replacingOccurrences(of: #"\s{2,}"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+(?=[，。、：；！？,.])"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"(?<=[\p{Han}])\s+(?=[\p{Han}])"#, with: "", options: .regularExpression)
        return rest.trimmingCharacters(in: .whitespaces.union(.punctuationCharacters))
    }

    /// 大字已经写了钟点，标题开头的「明早 8:05」「今晚 23:00」拿掉。
    static func withoutTime(_ text: String) -> String {
        let rest = text.replacingOccurrences(of: #"^(?:[今明后]?(?:天|早|晚)?(?:早上|晚上|上午|下午|中午)?)\s*\d{1,2}[:：]\d{2}\s*"#, with: "", options: .regularExpression)
        return rest.isEmpty ? text : rest
    }

    /// 「3 / 5」「62%」这种读数换成 0 到 1。
    static func fraction(_ value: String) -> Double? {
        if let match = value.wholeMatch(of: /\s*(\d+)\s*\/\s*(\d+)\s*/), let a = Double(match.1), let b = Double(match.2), b > 0 { return min(a / b, 1) }
        if let match = value.wholeMatch(of: /\s*(\d+(?:\.\d+)?)\s*%\s*/), let a = Double(match.1) { return min(a / 100, 1) }
        return nil
    }
}
