import Foundation
import SofyWire

// 一张卡由五层组成：底、标题、内容、左下角、右下角。
// 这里把手里现有的卡片数据（CardBody 的标题、详情、内容块、物件、动作；提醒、在追的事、身体状况、成就）套进这五层。
// 每种样子（规范的样子表编号）和点按交互还没做：内容层先放现有的几种内容块，样子定了再按编号换。
// 套不上就不出卡：缺了最要紧的那个数或那句话（标题是空的），face 是 nil，今天、长期都不摆它。

/// 一张卡的五层。
public struct ThingFace: Equatable, Sendable {
    public var ground: Ground
    public var title: Title
    /// 唯一一定要有的一层。空的时候是标题自己撑着（兜底版：Sofy 说一句话就能出卡）。
    public var content: [Content]
    /// 左下角：为什么今天给你看，一行。旁边有按钮时大约 5 到 8 个字。替别人追的事，人名并在这句话里。
    public var why: Why?
    public var corner: Corner
    /// 这张卡的样子（卡片代码规范的编号和数据）：有就由样子画内容层和点按，content 不用；nil 是兜底版。
    public var form: CardForm?
    /// 左下角没用上的那句补充：卡面下半截空着时放进来（ThingFace.fitted 定放不放）。
    public var note: String?

    public enum Ground: Equatable, Sendable {
        /// 四种底色之一。
        case color(ThingGround)
        /// 一张真照片铺满（后端 /media/ 下的路径或完整地址，App 换成网址）。
        case photo(String)
        /// 图表、截图、示意图、文档（或者比例和方卡差得多的图）：白纸上完整显示、四周留白，不裁。
        case picture(String)
    }

    /// 左上角的大标题：每张卡都有，一种样式。
    /// 一个数、倒计时、钟点留着结构（点一根柱子换成那一期的数），App 画成和一两行话同一种大字：上一行是它的小字，下一行是数。
    public enum Title: Equatable, Sendable {
        /// 一个数，上面可以带一行字（「离考研」「43」「天」）。
        case figure(eyebrow: String?, value: String, unit: String?)
        /// 倒计时，App 写成「43 天」。
        case countdown(eyebrow: String?, days: Int)
        /// 一个钟点，上面一行是这件事。
        case time(eyebrow: String?, at: Date)
        /// 一到两行话。
        case words(String)
    }

    public enum Content: Equatable, Sendable {
        /// 一两段话。
        case text([String])
        /// 清单。
        case list([String])
        /// 步骤：做完几步、一共几步，接着没做的头几步。
        case steps(done: Int, total: Int, next: [String])
        /// 时间行：钟点和事。
        case rows([Row])
        /// 几个事实或指标：说的是什么、数。
        case facts([Fact])
        /// 一根进度条（0...1）。
        case meter(Double)
        /// 别人的原话。
        case quote(who: String, text: String)
        /// 一件黏土物件当内容（没有别的内容时）；nil 是让 App 按标题猜，猜不到就不放。
        case object(String?)
        /// 在追的事还没有一点进展（没给过卡、没写下一步）：App 按标题猜一件物件，猜不到写一行灰字说有了动静放这里，
        /// 不留一块只有标题的空色（以前兴趣、工作夹子里几张卡就是这样）。
        case awaiting
    }

    public struct Row: Equatable, Sendable {
        public let time: String
        public let title: String
    }

    public struct Fact: Equatable, Sendable {
        public let label: String
        public let value: String
    }

    /// 左下角那句话。字由 App 照手机语言拼（包里不放要翻译的字），这里只说是哪种拼法。
    public enum Why: Equatable, Sendable, ExpressibleByStringLiteral {
        /// 原样一句话（「比上月多花了 600」）。
        case said(String)
        /// 替谁追的事：人名和原因并成一句（「妈妈体检明天出报告」）。
        case person(String, reason: String)
        /// 替谁追的，原因放不下或没有（「替妈妈盯着」）。
        case watching(String)

        public init(stringLiteral value: String) { self = .said(value) }
    }

    public enum Corner: Equatable, Sendable {
        /// 要你马上动手：按钮，点了变成办完的样子。
        case action(ThingAction)
        /// 黏土贴纸，只是点缀；nil 是让 App 按标题猜。
        case sticker(String?)
        case none
    }

    public init(ground: Ground, title: Title, content: [Content] = [], why: Why? = nil, corner: Corner = .none, form: CardForm? = nil) {
        self.ground = ground
        self.title = title
        self.content = content
        self.why = why
        self.corner = corner
        self.form = form
    }
}

extension ThingFace {
    /// 卡上的格数：174 宽的卡上清单最多几条、时间行几行、事实几个、内容最多几块（再多就是详情的事）。
    enum Budget {
        static let blocks = 2
        static let list = 4
        static let rows = 3
        static let facts = 3
        static let nextSteps = 2
        /// 左下角一行放得下几个字（11 点字、卡宽 174 减两边 14）；旁边有按钮时只剩一半多。
        static let why = 13
        static let whyBesideButton = 7
        /// 「替……盯着」除了人名占的字数。
        static let watchingWords = 3.0
    }

    /// 一行字大约占几个字宽：中文一个，英文数字半个多。左下角按它判断放不放得下（App 还会再缩到 9.5 兜底）。
    static func width(_ text: String) -> Double {
        text.unicodeScalars.reduce(0) { sum, scalar in sum + (scalar.value < 0x2E80 ? 0.55 : 1) }
    }

    /// 放得进左下角就用，放不进就不用（不截成省略号）。
    static func why(_ text: String?, besideButton: Bool) -> Why? {
        guard let text = text?.trimmed, !text.isEmpty else { return nil }
        return fits(width(text), besideButton: besideButton) ? .said(text) : nil
    }

    private static func fits(_ width: Double, besideButton: Bool) -> Bool {
        width <= Double(besideButton ? Budget.whyBesideButton : Budget.why)
    }

    /// 左下角那句话，挂了人的把人名并进去。leftover 是放不进左下角、要挪进内容当一段话的原因（nil 是都用上了）。
    /// 挂了人：人名加原因整句放得下就并成一句；放不下就只留原因的头一截（到第一个逗号）跟人名并，剩下的进内容；
    /// 还放不下就写「替谁盯着」，原因整句进内容。标题或原因里已经有这个人，就不再加。
    static func why(reason: String?, person: String?, title: String, besideButton: Bool) -> (why: Why?, leftover: String?) {
        let reason = reason?.trimmed.nonEmpty
        guard let person = person?.trimmed.nonEmpty, !title.contains(person), !(reason?.contains(person) ?? false) else {
            let why = why(reason, besideButton: besideButton)
            return (why, why == nil ? reason : nil)
        }
        let name = width(person)
        guard let reason else { return (fits(name + Budget.watchingWords, besideButton: besideButton) ? .watching(person) : nil, nil) }
        if fits(name + width(reason), besideButton: besideButton) { return (.person(person, reason: reason), nil) }
        if let comma = reason.firstIndex(where: { "，,；;。".contains($0) }) {
            let head = String(reason[..<comma]).trimmed
            let rest = String(reason[reason.index(after: comma)...]).trimmed
            if !head.isEmpty, fits(name + width(head), besideButton: besideButton) { return (.person(person, reason: head), rest.nonEmpty) }
        }
        return (fits(name + Budget.watchingWords, besideButton: besideButton) ? .watching(person) : nil, reason)
    }
}

extension ThingCard {
    /// 这张卡的五层；套不上（缺了最要紧的那句话）是 nil，不出这张卡。今天摆好底色后算一次存下来（resolvedFace），界面重画不再重新解析卡面。
    public var face: ThingFace? {
        if let resolvedFace { return resolvedFace }
        return computedFace()
    }

    /// 照现在的数据现算五层（now：到点的事按它算还剩几天、是不是今天）。
    func computedFace(now: Date = .now) -> ThingFace? {
        guard !title.trimmed.isEmpty else { return nil }
        switch source {
        case .card(_, let wire): return Self.face(wire: wire, card: self, now: now)
        case .reminder(let reminder): return Self.face(reminder: reminder, card: self)
        case .goal(let goal): return Self.face(goal: goal, card: self)
        case .achievement(let achievement): return Self.face(goal: achievement.goal, card: self)
        case .tracked: return Self.face(middle: self)
        }
    }

    var groundColor: ThingFace.Ground { .color(ground) }

    private var faceCorner: ThingFace.Corner {
        switch corner {
        case .action(let action): .action(action)
        case .object(let name): .sticker(name)
        }
    }

    // MARK: 对话来的卡

    private static func face(wire: WireCard, card: ThingCard, now: Date) -> ThingFace {
        let corner = card.faceCorner
        let button = if case .action = corner { true } else { false }
        if let face = formFace(wire: wire, card: card, corner: corner, button: button, now: now) { return face }
        var content: [ThingFace.Content] = []
        var title: ThingFace.Title?
        for block in wire.blocks where content.count < ThingFace.Budget.blocks {
            switch block {
            case .figure(let value, let unit, let caption) where title == nil && !value.trimmed.isEmpty:
                title = .figure(eyebrow: caption ?? wire.title, value: value, unit: unit)
            case .goal(let goal) where title == nil && goal.daysLeft != nil:
                title = .countdown(eyebrow: wire.title, days: goal.daysLeft ?? 0)
                if let elapsed = goal.elapsed { content.append(.meter(elapsed)) }
            default:
                if let mapped = mapped(block) { content.append(mapped) }
            }
        }
        if title == nil, let at = wire.event?.start ?? wire.remind?.at { title = .time(eyebrow: wire.title, at: at) }
        let resolvedTitle = title ?? .words(wire.title)
        // 详情短的写左下角（为什么今天给你看，替谁追的并上人名），长的当内容的一段话；数或钟点当标题时，事本身就是那行小字。
        let (said, leftover) = ThingFace.why(reason: wire.detail, person: card.person, title: wire.title, besideButton: button)
        // 样子信封解不开（数据坏了、App 还不认识的样子）掉到这里时，信封里那句左下角照样用上：卡上至少有标题和一句为什么，
        // 不只剩一个大标题（真机那张数据坏了的睡眠卡）。
        let why = said ?? ThingFace.unrepeated(envelopeLabel(wire).map(ThingFace.Why.said), title: resolvedTitle)
        if let leftover, content.count < ThingFace.Budget.blocks { content.insert(.text([leftover]), at: 0) }
        if let photo = photo(wire), !hasFigure(resolvedTitle) {
            // 一张真照片：照卡片库的 3.1.1 铺满做底、大标题压在上面，左下角说为什么（photoFace）。
            return photoFace(photo, wire: wire, why: why, corner: corner)
        }
        return ThingFace(ground: card.groundColor, title: resolvedTitle, content: filled(content, corner: corner, object: wire.object?.name), why: why, corner: emptied(corner, content: content))
    }

    /// 样子信封里写的左下角那句，信封本身解不解得开都读得到。
    private static func envelopeLabel(_ wire: WireCard) -> String? {
        // 过期的排版（事后来改过）那句可能已经不对，不用。
        let fresh = wire.composedAt.map { $0 >= (wire.updatedAt ?? .distantPast).addingTimeInterval(-1) } ?? false
        let layout = wire.layout ?? (fresh ? wire.compose?["layout"] ?? wire.compose : nil)
        return layout?["label"]?.string?.trimmed.nonEmpty
    }

    /// 有样子的卡：后端给了样子信封就照信封，没给就把内容块映射到一种样子（CardForm.mapped）；都没有是 nil，走兜底版。
    /// 右下角只留真的按钮（贴纸让给样子自己的内容）。
    private static func formFace(wire: WireCard, card: ThingCard, corner: ThingFace.Corner, button: Bool, now: Date) -> ThingFace? {
        // 右下角没有按钮时放这张卡的黏土物件（卡自己的物件，没有让 App 按标题猜）；照片铺满的卡在下面拿掉。
        let action: ThingFace.Corner = if case .action = corner { corner } else { .sticker(wire.object?.name) }
        // 样子信封：老的在 layout 里；后端排卡面时把信封并进 compose.layout（先定样子再找素材），过期的排版不用。
        let fresh = wire.composedAt.map { $0 >= (wire.updatedAt ?? .distantPast).addingTimeInterval(-1) } ?? false
        if let envelope = CardFormEnvelope.decode(wire.layout) ?? (fresh ? CardFormEnvelope.decode(wire.compose?["layout"] ?? wire.compose) : nil) {
            let reason = ThingFace.why(reason: wire.detail, person: card.person, title: wire.title, besideButton: button).why
            let photo = if case .color = envelope.ground { false } else { true }
            // 信封没写标题（老的卡、样子自己带名字的那几种）：左上角写这件事本身。
            let title = envelope.title ?? .words(wire.title)
            let why = ThingFace.unrepeated(envelope.label.map(ThingFace.Why.said) ?? reason, title: title)
            // 右下角：真按钮照放；后端说贴哪件就贴哪件；后端说不贴、或者铺照片，就不贴；没说就贴卡自己的物件。
            let corner: ThingFace.Corner = switch (action, envelope.corner) {
            case (.action, _): action
            case (_, .sticker(let name)?): photo ? .none : .sticker(name ?? wire.object?.name)
            case (_, CardFormEnvelope.Corner.none?): .none
            case (_, nil): photo ? .none : action
            }
            // 图表、截图、示意图这种要完整显示的图：字样子压在上面看不清，换成白纸上完整显示的图（3.1.1），放在标题下面。
            if case .photo(let src) = envelope.ground, case .picture = imageGround(src, wire: wire) {
                return ThingFace(ground: .picture(src), title: title, why: why, corner: corner, form: CardForm(id: "3.1.1", body: .photo(.init(image: src))))
            }
            return ThingFace(ground: envelope.ground, title: title, why: why, corner: corner, form: envelope.form)
        }
        if let face = ThingFace.composedFace(wire: wire, card: card, corner: action, button: button, now: now) { return face }
        // 映射只在内容块整个装得进一种样子、左下角放得下原因时用；装不下（多块、原因太长要挪进内容）走兜底版，不丢东西。
        // 信封解不开掉到这里的，左下角照样用信封里那句（没有块的卡多半映射成物件当主角，只剩标题和物件就太空了）。
        let (said, leftover) = ThingFace.why(reason: wire.detail, person: card.person, title: wire.title, besideButton: button)
        let why = said ?? ThingFace.unrepeated(envelopeLabel(wire).map(ThingFace.Why.said), title: .words(wire.title))
        // 有图的样子（照片、封面、物件）不看块数：图是主角，内容全在详情里；文字样子要整块装得进。
        guard let form = CardForm.mapped(wire, photo: photo(wire), cover: cover(wire)), form.isVisual || wire.blocks.count <= 1 else { return nil }
        switch form.body {
        case .photo(let photo):
            let plain: ThingFace.Corner = if case .action = action { action } else { .none }
            return photoFace(photo.image, wire: wire, why: why, corner: plain, form: form)
        case .cutout:
            // 物件当主角：那段话（没有详情时）挪到左下角说；放不下就放进详情，卡上只留物件和标题。
            let text = wire.blocks.lazy.compactMap { if case .text(let text) = $0 { text } else { nil } }.first
            let line = why ?? ThingFace.why(reason: text ?? leftover, person: card.person, title: wire.title, besideButton: button).why
            let plain: ThingFace.Corner = if case .action = action { action } else { .none }
            return ThingFace(ground: card.groundColor, title: .words(wire.title), why: line, corner: plain, form: form)
        case .entry:
            break
        default:
            guard leftover == nil else { return nil }
        }
        switch form.body {
        case .figure:
            guard let value = wire.blocks.lazy.compactMap(\.figureParts).first else { return nil }
            return ThingFace(ground: card.groundColor, title: .figure(eyebrow: value.caption ?? wire.title, value: value.value, unit: value.unit),
                             why: why, corner: action, form: form)
        default:
            return ThingFace(ground: card.groundColor, title: .words(wire.title), why: why, corner: action, form: form)
        }
    }

    private static func mapped(_ block: WireCardBlock) -> ThingFace.Content? {
        switch block {
        case .text(let text): return text.trimmed.isEmpty ? nil : .text([text])
        case .rows(let rows): return rows.isEmpty ? nil : .rows(rows.prefix(ThingFace.Budget.rows).map { .init(time: $0.time, title: $0.title) })
        case .list(let items): return items.isEmpty ? nil : .list(items.prefix(ThingFace.Budget.list).map(\.text))
        case .steps(let steps):
            guard !steps.isEmpty else { return nil }
            let done = steps.filter { $0.done == true }.count
            return .steps(done: done, total: steps.count, next: steps.filter { $0.done != true }.prefix(ThingFace.Budget.nextSteps).map(\.text))
        case .facts(let facts): return facts.isEmpty ? nil : .facts(facts.prefix(ThingFace.Budget.facts).map { .init(label: $0.label, value: $0.value) })
        case .figure(let value, let unit, let caption):
            return .facts([.init(label: caption ?? "", value: [value, unit].compactMap { $0 }.joined(separator: " "))])
        case .quote(let who, let text): return .quote(who: who, text: text)
        case .books(let books): return books.isEmpty ? nil : .list(books.prefix(ThingFace.Budget.list).map(\.title))
        case .goal(let goal):
            if let elapsed = goal.elapsed { return .meter(elapsed) }
            return goal.level.map { .text([$0]) }
        }
    }

    private static func hasFigure(_ title: ThingFace.Title) -> Bool {
        switch title {
        case .figure, .countdown, .time: true
        default: false
        }
    }

    /// 内容是唯一一定要有的一层：没有别的内容时，黏土物件当主角放进内容。右下角是贴纸就把贴纸挪进来；
    /// 右下角是按钮就用这件事自己的物件（没有让 App 按标题猜），按钮照放。
    private static func filled(_ content: [ThingFace.Content], corner: ThingFace.Corner, object: String? = nil) -> [ThingFace.Content] {
        guard content.isEmpty else { return content }
        if case .sticker(let name) = corner { return [.object(name)] }
        return [.object(object)]
    }

    private static func emptied(_ corner: ThingFace.Corner, content: [ThingFace.Content]) -> ThingFace.Corner {
        if content.isEmpty, case .sticker = corner { return .none }
        return corner
    }

    /// 照片铺满（卡片库 3.1.1）：标题照样是左上角的大字，压在照片上；左下角说为什么今天给你看。
    /// 要完整显示的图（示意图、截图）不压字，白纸上放在标题下面（ground 是 picture）。
    static func photoFace(_ src: String, wire: WireCard, why: ThingFace.Why?, corner: ThingFace.Corner, form: CardForm? = nil) -> ThingFace {
        let title = ThingFace.Title.words(wire.title)
        return ThingFace(ground: imageGround(src, wire: wire), title: title, why: ThingFace.unrepeated(why, title: title), corner: corner,
                         form: form ?? CardForm(id: "3.1.1", body: .photo(.init(image: src))))
    }

    /// 一张图做底：图表、截图、示意图、文档或比例差得多的完整显示（picture），照片铺满（photo）。
    static func imageGround(_ src: String, wire: WireCard) -> ThingFace.Ground {
        let assets = [wire.compose, wire.layout].compactMap { value -> [JSONValue]? in
            guard case .object(let fields) = value, case .array(let list) = fields["assets"] else { return nil }
            return list
        }.flatMap { $0 }
        guard let asset = assets.first(where: { $0["src"]?.string == src }) else { return .photo(src) }
        let whole = ComposedFace.wholeImage(type: ComposedFace.assetType(asset), kind: asset["kind"]?.string, ratio: asset["ratio"]?.number ?? 1.5)
        return whole ? .picture(src) : .photo(src)
    }

    /// 卡面取到的竖封面（书、电影、专辑、商品，比例小于 1）：条目卡的封面。
    static func cover(_ wire: WireCard) -> String? {
        let lists = [wire.compose, wire.layout].compactMap { value -> [JSONValue]? in
            guard case .object(let fields) = value, case .array(let list) = fields["assets"] else { return nil }
            return list
        }
        for list in lists {
            for asset in list {
                guard case .object(let fields) = asset, case .string(let src) = fields["src"], case .number(let ratio) = fields["ratio"], ratio < 1 else { continue }
                if case .string(let key) = fields["key"], key.hasPrefix("org|") { continue }
                return src
            }
        }
        return nil
    }

    /// 卡上能铺满做底的真照片：排好的卡面取到的横图（不算机构标志），没有就用版式取到的第一张横图。竖的书封面不铺。
    static func photo(_ wire: WireCard) -> String? {
        func landscape(_ assets: [JSONValue]?, needsFound: Bool) -> String? {
            assets?.lazy.compactMap { asset -> String? in
                guard case .object(let fields) = asset, case .string(let src) = fields["src"] else { return nil }
                if needsFound, fields["found"] != .bool(true) { return nil }
                if case .string(let key) = fields["key"], key.hasPrefix("org|") { return nil }
                guard case .number(let ratio) = fields["ratio"], ratio >= 1 else { return nil }
                return src
            }.first
        }
        func assets(_ value: JSONValue?) -> [JSONValue]? {
            guard case .object(let fields) = value, case .array(let list) = fields["assets"] else { return nil }
            return list
        }
        return landscape(assets(wire.compose), needsFound: false) ?? landscape(assets(wire.layout), needsFound: true)
    }

    // MARK: 没有卡面的事

    private static func face(reminder: WireReminder, card: ThingCard) -> ThingFace {
        let button = if case .action = card.faceCorner { true } else { false }
        let why = ThingFace.why(reason: nil, person: card.person, title: reminder.text, besideButton: button).why
        return ThingFace(ground: card.groundColor, title: .time(eyebrow: reminder.text, at: reminder.at), why: why, corner: card.faceCorner)
    }

    private static func face(goal: WireGoal, card: ThingCard) -> ThingFace {
        let corner = card.faceCorner
        let button = if case .action = corner { true } else { false }
        let (why, leftover) = ThingFace.why(reason: goal.nextStep, person: card.person, title: goal.title, besideButton: button)
        var content: [ThingFace.Content] = []
        if let level = goal.level?.trimmed, !level.isEmpty { content.append(.text([level])) }
        if let leftover { content.append(.text([leftover])) }
        // 没有进展、没写下一步，他定了节奏就写节奏。
        if content.isEmpty, let rhythm = goal.rhythm?.trimmed, !rhythm.isEmpty { content.append(.text([rhythm])) }
        let title: ThingFace.Title = if let days = daysLeft(goal.deadline), days >= 0 { .countdown(eyebrow: goal.title, days: days) } else { .words(goal.title) }
        // 什么都没有（没进展、没下一步）、也没指定物件（在追的事的角上是 .sticker(nil)，以前在这里变成按标题猜的物件，
        // 猜不到就是一块只有标题的空色）：放「还没进展」那一块，角上的贴纸收掉。
        let named: String? = if case .sticker(let name?) = corner { name } else { nil }
        if content.isEmpty, why == nil, named == nil {
            return ThingFace(ground: card.groundColor, title: title, content: [.awaiting], why: why, corner: emptied(corner, content: []))
        }
        return ThingFace(ground: card.groundColor, title: title, content: filled(content, corner: corner), why: why, corner: emptied(corner, content: content))
    }

    /// 截止日离今天还有几天。
    static func daysLeft(_ deadline: String?, now: Date = .now, calendar: Calendar = .current) -> Int? {
        let style = Date.ISO8601FormatStyle(timeZone: calendar.timeZone).year().month().day().dateSeparator(.dash)
        guard let deadline else { return nil }
        let date: Date
        // 截止日是后端照 YYYY-MM-DD 写的；写坏了就当没有截止日，卡退回大字标题，不用报。
        do { date = try Date(deadline, strategy: style) } catch { return nil }
        return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day
    }

    /// 身体状况这种几个在看的数：标题是这件事，内容是几个指标。
    private static func face(middle card: ThingCard) -> ThingFace {
        var content: [ThingFace.Content] = []
        switch card.middle {
        case .metrics(let metrics):
            let facts = metrics.prefix(ThingFace.Budget.facts).compactMap { metric in
                metric.latest.map { ThingFace.Fact(label: metric.title, value: $0.formatted(.number.precision(.fractionLength(0...1)))) }
            }
            if !facts.isEmpty { content.append(.facts(Array(facts))) }
        case .lines(let lines): content.append(.text(lines))
        case .time, .none: break
        }
        let corner = card.faceCorner
        let title = ThingFace.Title.words(card.title)
        let button = if case .action = corner { true } else { false }
        let why = ThingFace.why(reason: nil, person: card.person, title: card.title, besideButton: button).why
        // 什么都没有（没进展、没下一步）、也没指定物件（在追的事的角上是 .sticker(nil)，以前在这里变成按标题猜的物件，
        // 猜不到就是一块只有标题的空色）：放「还没进展」那一块，角上的贴纸收掉。
        let named: String? = if case .sticker(let name?) = corner { name } else { nil }
        if content.isEmpty, why == nil, named == nil {
            return ThingFace(ground: card.groundColor, title: title, content: [.awaiting], why: why, corner: emptied(corner, content: []))
        }
        return ThingFace(ground: card.groundColor, title: title, content: filled(content, corner: corner), why: why, corner: emptied(corner, content: content))
    }
}

private extension WireCardBlock {
    var figureParts: (value: String, unit: String?, caption: String?)? {
        if case .figure(let value, let unit, let caption) = self { (value, unit, caption) } else { nil }
    }
}
