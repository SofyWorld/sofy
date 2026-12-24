import Foundation
import SofyWire

// 后端排好的卡面（CardBody.compose.layout，apps/api/src/domains/shelf/cards/arrange.ts）套进五层。
// 积木分好了类：when、display、map、image(s)、faceoff/score、weather/sky、change、facts/figures、bars、cells、meter、steps、list、qr、media、quote。
// 按主体积木挑一种样子；读不出主体才回到老的映射和兜底版。图按 layout.assets 的序号取（每张的 src）。

extension CardForm {
    /// 两方：名字、自己的数（比分、价格）、标志或照片。
    public struct Side: Equatable, Sendable {
        public var name: String
        public var num: String?
        public var image: String?
        public init(name: String, num: String? = nil, image: String? = nil) { self.name = name; self.num = num; self.image = image }
    }

    /// 两方加中间一个钟点或比分，下面一行小字（五局三胜、第二局）。
    public struct Faceoff: Equatable, Sendable {
        public var a: Side
        public var b: Side
        public var mid: String
        public var below: String?
        public init(a: Side, b: Side, mid: String, below: String? = nil) { self.a = a; self.b = b; self.mid = mid; self.below = below }
    }

    /// 一个地名（地图上搜得到的全名加城市），App 搜出位置画一小块地图。
    public struct PlaceName: Equatable, Sendable {
        public var query: String
        public init(query: String) { self.query = query }
    }
}

/// compose.layout 读出来的一张卡面：样子、底、标题、左下角、内容（没有样子时）。纯函数，测试拿录的真帧喂。
public struct ComposedFace: Equatable, Sendable {
    public enum Paper: String, Sendable { case field, white, ink }

    public var form: CardForm?
    /// 卡上的图，有就用图做底（有图一律先用图）。
    public var photo: String?
    /// 图是图表、截图、示意图、文档，或者比例和方卡差得多：完整显示、四周留白，不铺满裁切。
    public var whole = false
    public var paper: Paper
    public var title: ThingFace.Title
    public var line: String?
    /// 左下角没用上的那句补充（body）：卡面空的时候放进来填。
    public var note: String?
    /// 卡角的黏土物件（layout.stickers 里的 clay，或物件积木）。
    public var object: String?
    public var content: [ThingFace.Content]

    /// 读不出主体（只有标题、物件、一句话）是 nil：交回老的映射和兜底版。
    public static func read(_ compose: JSONValue?, fallbackTitle: String, event: Date? = nil, now: Date = .now) -> ComposedFace? {
        let layout = compose?["layout"] ?? compose
        guard let blocks = layout?["blocks"]?.array, !blocks.isEmpty else { return nil }
        let assets = layout?["assets"]?.array ?? []
        let sources = assets.map { $0["src"]?.string }
        let image: (JSONValue?) -> String? = { index in index?.int.flatMap { sources.indices.contains($0) ? sources[$0] : nil } }
        let paper = layout?["paper"]?.string.flatMap(Paper.init(rawValue:)) ?? .white

        func text(_ type: String) -> String? { blocks.first { $0["type"]?.string == type }?["text"]?.string?.trimmed.nonEmpty }
        let headline = text("title") ?? text("quote") ?? fallbackTitle
        let line = text("act") ?? text("body") ?? text("eyebrow").flatMap(withoutDates)
        let display = text("display")
        let object = (layout?["stickers"]?.array ?? []).first { $0["type"]?.string == "clay" }?["text"]?.string?.trimmed.nonEmpty ?? text("object")

        var face = ComposedFace(form: nil, photo: nil, paper: paper, title: .words(headline), line: line,
                                note: text("body").flatMap { $0 == line ? nil : $0 }, object: object, content: [])
        let picture = Self.picture(blocks: blocks, assets: assets, image: image)

        // 主体积木先挑（顶上一行的 when 不抢主体：有对阵、清单时它只是个时间）；没有主体再看 when。图不在这里挑，最后统一看。
        let ordered = blocks.filter { $0["type"]?.string != "when" } + blocks.filter { $0["type"]?.string == "when" }
        var found = false
        for block in ordered {
            guard let type = block["type"]?.string, type != "image",
                  let picked = pick(type, block, headline: headline, display: display, image: image, event: event, now: now) else { continue }
            face.form = picked.form
            face.title = picked.title ?? face.title
            face.content = picked.content
            if picked.usesLine == false { face.line = nil }
            found = true
            break
        }
        // 竖的封面（书、剧、专辑）在左边：条目卡，标题在上面，封面加那一句在下面。
        if face.form == nil, let cover = picture?.cover {
            face.form = CardForm(id: "6.1.10", body: .entry(.init(cover: cover, name: headline, meta: text("eyebrow").flatMap(withoutDates) ?? "", oneLine: text("body") ?? text("act") ?? "")))
            face.title = .words(headline)
            face.line = nil
            face.note = nil
            return face
        }
        if let src = picture?.photo, face.form?.usesOwnImage != true, face.form.map(keepsChart) != true {
            return face.withPhoto(src, whole: picture?.whole ?? false, headline: headline)
        }
        if found { return face }
        // 只有一个大数：带单位的数当标题，事是上面一行小字；标题里抠出来的裸数（「一份记忆喂 8 个工具」的 8）不算，交回兜底版。
        if let display, let hero = hero(display, headline: headline) { face.title = .figure(eyebrow: headline, value: hero.value, unit: hero.unit); return face }
        return nil
    }

    /// 图做底：能拿照片做底的字样子照原样铺照片；别的换成照片铺满（3.1.1），标题照样在左上角。
    private func withPhoto(_ src: String, whole: Bool, headline: String) -> ComposedFace {
        var face = self
        face.photo = src
        face.whole = whole
        if let form, !whole, CardForm.photoBackground[form.id] != nil { return face }
        face.form = CardForm(id: "3.1.1", body: .photo(.init(image: src)))
        face.content = []
        face.title = .words(headline)
        return face
    }

    /// 带数据的图表（柱子、格子、前后、天气、地图、码、对阵）数就是消息，不让照片换掉（common.md「A chart whose number is the message keeps the chart」）。
    private static func keepsChart(_ form: CardForm) -> Bool {
        switch form.body {
        case .bars, .ring, .weather, .columns: true
        case .more(let more):
            switch more {
            case .beforeAfter, .placeMap, .qrCode, .faceoff: true
            default: false
            }
        default: false
        }
    }

    struct Picture: Equatable {
        var photo: String?
        var cover: String?
        var whole = false
    }

    /// 这张卡能用的图：hero 积木的图优先，再是排版取到的横图（不算机构标志、App 图标）；竖的封面单拿出来做条目卡。
    static func picture(blocks: [JSONValue], assets: [JSONValue], image: (JSONValue?) -> String?) -> Picture? {
        func info(_ index: Int) -> (src: String, type: String, ratio: Double, whole: Bool)? {
            guard assets.indices.contains(index), let src = assets[index]["src"]?.string?.trimmed.nonEmpty else { return nil }
            let type = assetType(assets[index])
            let ratio = assets[index]["ratio"]?.number ?? 1.5
            return (src, type, ratio, wholeImage(type: type, kind: assets[index]["kind"]?.string, ratio: ratio))
        }
        let decorative: Set<String> = ["org", "logo", "icon", "app", "game"]
        let roles = blocks.filter { $0["type"]?.string == "image" }
        let hero = roles.first { $0["role"]?.string == "hero" }?["image"]?.int
        let thumb = roles.first { $0["role"]?.string == "thumb" }?["image"]?.int
        if let hero, let found = info(hero) { return Picture(photo: found.src, whole: found.whole) }
        if let thumb, let found = info(thumb) {
            if found.ratio < 1, !found.whole || coverTypes.contains(found.type) { return Picture(cover: found.src) }
            return Picture(photo: found.src, whole: found.whole)
        }
        // 积木里已经用掉的图（对阵的标志、拼贴、清单的配图）不再拿来做底。
        let used = Set(blocks.flatMap { block -> [Int] in
            let sides = [block["a"]?["image"]?.int, block["b"]?["image"]?.int].compactMap { $0 }
            let items = (block["items"]?.array ?? []).compactMap { $0["image"]?.int }
            return sides + items + (block["list"]?.array ?? []).compactMap(\.int) + [block["image"]?.int].compactMap { $0 }
        })
        for index in assets.indices where !used.contains(index) {
            guard let found = info(index), !decorative.contains(found.type), found.ratio >= 1 else { continue }
            return Picture(photo: found.src, whole: found.whole)
        }
        return nil
    }

    static let coverTypes: Set<String> = ["book", "series", "movie", "film", "album", "music", "podcast"]

    /// 素材的种类：key 的前半截（「page|商汤」的 page），没有 key 用 kind。
    static func assetType(_ asset: JSONValue) -> String {
        asset["key"]?.string?.split(separator: "|").first.map(String.init) ?? asset["kind"]?.string ?? ""
    }

    /// 完整显示、四周留白的图：电路图、截图、文档、图表这类（看种类），标志和图标，再就是后端本来就不收的细条（MAX/MIN_RATIO）。
    /// 普通照片不看比例：网页分享图常是 1.91（1200×630）、公众号头图 2.35，都是照片，铺满做底（3.1.1）。
    /// 以前比例过了 1.8 就当示意图，AI 播客那篇的头图被缩在白卡中间。
    static func wholeImage(type: String, kind: String? = nil, ratio: Double) -> Bool {
        documentTypes.contains(type) || kind.map(documentKinds.contains) == true || ratio > stripRatio.upperBound || ratio < stripRatio.lowerBound
    }

    /// 要完整显示的素材种类：截图（screen、App 商店的截图 app）、示意图、图表、文档、地图。
    static let documentTypes: Set<String> = ["chart", "screenshot", "screen", "app", "diagram", "doc", "document", "figure", "paper", "map"]
    /// 标志、图标裁了就不认得，也完整显示。
    static let documentKinds: Set<String> = ["logo", "icon"]
    /// 后端 quality.ts 只收这个宽高比范围里的图（MIN_RATIO 0.38、MAX_RATIO 2.6），范围外的细条照样完整显示。
    static let stripRatio = 0.38...2.6

    /// 能当主角的大数：自己带单位（¥4,820、62%、09:00），或者标题里紧跟着一个单位（「跑了 18 公里」）。
    /// 标题里抠出来的裸数（「喂 8 个工具」「2.6 上线」）不放大。
    static func hero(_ display: String, headline: String) -> (value: String, unit: String?)? {
        let value = display.trimmed
        guard value.contains(where: \.isNumber) else { return nil }
        let bare = value.allSatisfy { $0.isNumber || ".,".contains($0) }
        if !bare { return (value, nil) }
        guard let range = headline.range(of: value) else { return nil }
        let after = headline[range.upperBound...].drop { $0 == " " }
        guard let unit = heroUnits.first(where: { after.hasPrefix($0) }) else { return nil }
        return (value, unit)
    }

    static let heroUnits = ["小时", "分钟", "公里", "千米", "公斤", "千卡", "个月", "天", "分", "秒", "米", "步", "次", "元", "块", "万", "亿", "斤", "岁", "页", "杯", "周", "年", "%", "°", "km", "kg", "kcal"]

    /// 左下角不放日期：顶上一行里的日子（11月7日、今天、周六）去掉，剩下的来源留着。
    static func withoutDates(_ text: String) -> String? {
        let parts = text.components(separatedBy: CharacterSet(charactersIn: "　 ")).filter { part in
            !part.isEmpty && part.range(of: #"^(\d{1,2}月\d{1,2}[日号]?|\d{1,2}/\d{1,2}|今天|明天|昨天|后天|今早|今晚|周[一二三四五六日天]|星期[一二三四五六日天])$"#, options: .regularExpression) == nil
        }
        return parts.isEmpty ? nil : parts.joined(separator: "　")
    }

    private struct Picked {
        var form: CardForm?
        var title: ThingFace.Title?
        var content: [ThingFace.Content] = []
        var usesLine = true
    }

    // swiftlint:disable:next cyclomatic_complexity function_body_length
    private static func pick(_ type: String, _ block: JSONValue, headline: String, display: String?, image: (JSONValue?) -> String?, event: Date?, now: Date) -> Picked? {
        let items = block["items"]?.array ?? []
        switch type {
        case "score", "faceoff", "split":
            guard let a = side(block["a"], image), let b = side(block["b"], image) else { return nil }
            // 比分（score）的数写在中间（2 : 1），两边只留名字；对阵（faceoff）中间是钟点或 vs。
            let scored = type == "score" && a.num != nil && b.num != nil
            let mid = scored ? "\(a.num ?? "") : \(b.num ?? "")" : block["mid"]?.string?.trimmed.nonEmpty ?? "vs"
            let sides = scored ? (CardForm.Side(name: a.name, image: a.image), CardForm.Side(name: b.name, image: b.image)) : (a, b)
            // 标题照卡片库默认的大字（「RED 周日的对手是 BLU」），小字标题看着像没排完。
            return Picked(form: CardForm(id: type == "score" ? "6.2.6" : "compose.faceoff", body: .more(.faceoff(.init(a: sides.0, b: sides.1, mid: mid, below: block["text"]?.string?.trimmed.nonEmpty)))),
                          title: .words(headline))
        case "when":
            // 到点要做的事：钟点在今天以后，按天数倒数；今天之内画大钟点。
            guard let event, event > now else { return nil }
            let days = Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: now), to: Calendar.current.startOfDay(for: event)).day ?? 0
            if days >= 2 { return Picked(form: CardForm(id: "2.1.6", body: .countdown(.init(target: event, backTitle: headline))), title: .words(headline)) }
            return Picked(title: .time(eyebrow: headline, at: event))
        case "map":
            guard let query = block["text"]?.string?.trimmed.nonEmpty else { return nil }
            return Picked(form: CardForm(id: "compose.map", body: .more(.placeMap(.init(query: query)))), title: .words(headline))
        case "sky":
            guard let value = block["items"]?.array?.first?["v"]?.string else { return nil }
            let icon = skyIcon(block["role"]?.string ?? "")
            let label = block["items"]?.array?.first?["label"]?.string ?? block["text"]?.string ?? headline
            return Picked(form: CardForm(id: "6.2.7", body: .weather(.init(today: .init(value: value, icon: icon, text: label)))), usesLine: true)
        case "weather":
            let days = items.compactMap { item -> CardForm.Sky? in
                guard let high = item["n"]?.number else { return nil }
                return .init(value: "\(Int(high.rounded()))°", icon: skyIcon(item["note"]?.string ?? ""), text: item["label"]?.string ?? "")
            }
            guard let today = days.first else { return nil }
            return Picked(form: CardForm(id: "6.2.7", body: .weather(.init(today: today, tomorrow: days.dropFirst().first))))
        case "bars":
            let columns = items.compactMap { item in item["n"]?.number.map { CardForm.Column(label: item["label"]?.string ?? "", value: $0, detail: item["note"]?.string) } }
            guard columns.count >= 2 else { return nil }
            return Picked(form: CardForm(id: "1.3.3", body: .bars(.init(items: Array(columns.suffix(8)), format: .integer, verb: ""))),
                          title: display.flatMap { hero($0, headline: headline) }.map { .figure(eyebrow: headline, value: $0.value, unit: $0.unit) } ?? .words(headline))
        case "cells":
            guard let total = block["total"]?.int, total >= 2, let done = block["done"]?.int, done <= total else { return nil }
            // 卡片库的 1.1.2：标题是大字（「单词还差 6 个」），环在下面。
            return Picked(form: CardForm(id: "1.1.2", body: .ring(.init(done: done, total: total, itemName: ""))), title: .words(headline))
        case "meter":
            guard let value = block["value"]?.number else { return nil }
            let fraction = min(max(value > 1 ? value / 100 : value, 0), 1)
            return Picked(title: display.flatMap { hero($0, headline: headline) }.map { .figure(eyebrow: headline, value: $0.value, unit: $0.unit) } ?? .words(headline), content: [.meter(fraction)])
        case "steps":
            let labels = items.compactMap { $0["label"]?.string?.trimmed.nonEmpty }
            guard !labels.isEmpty else { return nil }
            return Picked(form: CardForm(id: "2.3.1", body: .steps(.init(steps: Array(labels.prefix(3)), current: block["lead"]?.int ?? 0))), title: .words(headline))
        case "list":
            let labels = items.compactMap { $0["label"]?.string?.trimmed.nonEmpty }
            guard labels.count >= 2 else { return nil }
            return Picked(form: CardForm(id: "2.2.1", body: .points(.init(items: labels.prefix(4).map { .init(text: $0, detail: nil) }, highlight: 0))), title: .words(headline))
        case "qr", "code":
            guard let code = block["text"]?.string?.trimmed.nonEmpty else { return nil }
            // 卡片库的 3.1.5：标题在上面（「取件码」），码在左、号码大字在右（不把标题塞进右边那一窄列，竖着排）。
            return Picked(form: CardForm(id: "3.1.5", body: .more(.qrCode(.init(code: code, primary: code, lines: [])))), title: .words(headline))
        case "change":
            guard let was = block["a"]?["num"]?.string, let now = block["b"]?["num"]?.string else { return nil }
            if let before = number(was), let after = number(now) {
                let what = block["text"]?.string ?? ""
                return Picked(form: CardForm(id: "1.3.7", body: .more(.beforeAfter(.init(before: .init(value: before, when: was, detail: what), after: .init(value: after, when: now, detail: what),
                                                                                     unit: unit(now))))), title: .words(headline))
            }
            return Picked(title: .words(headline), content: [.facts([.init(label: block["text"]?.string ?? "", value: "\(was) → \(now)")])])
        case "figures":
            // 几个同一类的数（几门分数、几天的步数）并排成几列；读不成数的写成事实。
            let facts = items.compactMap { item in item["v"]?.string.map { ThingFace.Fact(label: item["label"]?.string ?? "", value: $0) } }
            guard facts.count >= 2 else { return nil }
            let numbers = facts.compactMap { number($0.value) }
            guard numbers.count == facts.count, (2...4).contains(facts.count) else { return Picked(title: .words(headline), content: [.facts(Array(facts.prefix(ThingFace.Budget.facts)))]) }
            let columns = zip(facts, numbers).map { CardForm.Column(label: $0.label, value: $1) }
            return Picked(form: CardForm(id: "1.2.1", body: .columns(.init(items: columns, format: facts.contains { $0.value.contains(".") } ? .decimal : .integer))),
                          title: .words(headline))
        case "facts":
            // 事实是各说各的（价格、续航），单位不一样，不画成能比高低的柱子：一条一行。
            let facts = items.compactMap { item in item["v"]?.string.map { ThingFace.Fact(label: item["label"]?.string ?? "", value: $0) } }
            guard facts.count >= 2 else { return nil }
            return Picked(title: .words(headline), content: [.facts(Array(facts.prefix(ThingFace.Budget.facts)))])
        case "images":
            let photos = (block["list"]?.array ?? []).compactMap { image($0) }
            guard photos.count >= 2 else { return nil }
            return Picked(form: CardForm(id: "3.2.5", body: .more(.collage(photos.prefix(4).map { .init(image: $0, note: "") }))), title: .words(headline))
        case "media":
            guard let url = block["url"]?.string?.trimmed.nonEmpty else { return nil }
            if block["face"]?.string == "audio" { return Picked(form: CardForm(id: "5.1.2", body: .episode(.init(url: url, duration: 0))), title: .words(headline)) }
            guard let poster = image(block["image"]) else { return nil }
            return Picked(form: CardForm(id: "4.1.2", body: .clip(.init(title: block["text"]?.string ?? headline, url: url, poster: poster, duration: 0))), title: .words(headline))
        case "quote":
            guard let quote = block["text"]?.string?.trimmed.nonEmpty else { return nil }
            return Picked(form: CardForm(id: "2.1.4", body: .quote(.init(text: quote, source: ""))), title: .words(headline))
        default:
            return nil
        }
    }

    private static func side(_ value: JSONValue?, _ image: (JSONValue?) -> String?) -> CardForm.Side? {
        guard let name = value?["name"]?.string?.trimmed.nonEmpty ?? value?["num"]?.string?.trimmed.nonEmpty else { return nil }
        return .init(name: name, num: value?["num"]?.string?.trimmed.nonEmpty, image: image(value?["image"]))
    }

    /// 字里的数（¥1,299、72.5 kg、-3%）；读不出是 nil。
    static func number(_ text: String) -> Double? {
        let cleaned = text.replacingOccurrences(of: ",", with: "")
        guard let range = cleaned.range(of: #"-?\d+(\.\d+)?"#, options: .regularExpression) else { return nil }
        // 数以外的字太多（「5′48″」「周二 3 点」）不当一个数。
        let rest = cleaned.replacingCharacters(in: range, with: "").trimmingCharacters(in: .whitespaces)
        guard rest.count <= 3, !rest.contains(where: { $0 == "′" || $0 == ":" }) else { return nil }
        return Double(cleaned[range])
    }

    /// 数后面的单位（%、kg）；钱的符号写在前面，放到数后面不像话，换成「元」。
    private static func unit(_ text: String) -> String? {
        let unit = text.replacingOccurrences(of: #"[-\d.,\s]"#, with: "", options: .regularExpression).nonEmpty
        return unit == "¥" || unit == "￥" ? "元" : unit
    }

    /// SF Symbol 名或一句天气话 → 样子里的图标。
    static func skyIcon(_ text: String) -> CardForm.Sky.Icon {
        let lower = text.lowercased()
        if lower.contains("snow") || text.contains("雪") { return .snow }
        if lower.contains("rain") || lower.contains("bolt") || text.contains("雨") { return .rain }
        if lower.contains("fog") || text.contains("雾") || text.contains("霾") { return .fog }
        if lower.contains("wind") || text.contains("风") { return .wind }
        if lower.contains("cloud") || text.contains("云") || text.contains("阴") { return .cloud }
        return .sun
    }
}

extension ThingFace {
    /// 左下角那句和左上角的大标题说的是同一句就不重复（照片、视频上尤其占地方）。
    static func unrepeated(_ why: Why?, title: Title) -> Why? {
        // 只拿掉和标题一字不差的那句；短的事实是标题的开头不算重复（「去年今天」配「去年今天在外滩」照样留着）。重复的说法后端写卡时已经筛过（fill.ts 的 repeats）。
        guard case .words(let text) = title, case .said(let said) = why, Self.plain(text) == Self.plain(said) else { return why }
        return nil
    }

    private static func plain(_ text: String) -> String {
        text.filter { !$0.isWhitespace }
    }

    /// 后端排好的卡面（没过期的）套进五层：照片做底、类型色或黑白纸、样子；左下角先用卡面上那一行，放不下用卡的原因。
    static func composedFace(wire: WireCard, card: ThingCard, corner: Corner, button: Bool, now: Date = .now) -> ThingFace? {
        guard let composedAt = wire.composedAt, composedAt >= (wire.updatedAt ?? .distantPast).addingTimeInterval(-1),
              let composed = ComposedFace.read(wire.compose, fallbackTitle: wire.title, event: wire.event?.start ?? wire.remind?.at, now: now) else { return nil }
        // 底色按用途定好在 card.ground 里（ThingGround.pick，一屏再混排）；有图铺图。
        let ground: Ground = if let photo = composed.photo { composed.whole ? .picture(photo) : .photo(photo) } else { card.groundColor }
        let said = composed.line.flatMap { ThingFace.why($0, besideButton: button) }
        let reason = ThingFace.why(reason: wire.detail, person: card.person, title: wire.title, besideButton: button).why
        // 右下角没有按钮就放这张卡的黏土物件；铺照片的卡照片是主角，不贴。
        let sticker: Corner = if case .action = corner { corner } else if composed.photo == nil, let object = composed.object ?? wire.object?.name { .sticker(object) } else { .none }
        let why = ThingFace.unrepeated(said ?? reason, title: composed.title)
        var face = ThingFace(ground: ground, title: composed.title, content: composed.content, why: why, corner: sticker, form: composed.form)
        face.note = composed.note
        return face
    }
}
