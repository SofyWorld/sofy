import Foundation

// 卡一律是正方形，绝不让内容把卡撑高。
// 放不下的办法按顺序：内容的字先缩到 9.5，还放不下就减少条数（清单、时间行、步骤、事实按剩下的高度留几条，一段话整段留或整段不留），
// 不截半行、不溢出。这里按 token 估每一层多高，纯算术，App 照结果画。

extension ThingFace {
    /// 一张方卡的尺寸和字号，App 从 ThingCardMetrics、ThingType 填。
    public struct Room: Equatable, Sendable {
        public var side: Double
        public var padding: Double
        /// 层与层之间。
        public var gap: Double
        /// 行与行之间。
        public var line: Double
        public var body: Double
        /// 内容的字最小缩到这么大。
        public var floor: Double
        /// 左上角大标题的字号（一两行话、一个数都是这一种）。
        public var words: Double
        public var fact: Double
        public var tag: Double
        /// 最下面一行（按钮、贴纸、左下角的话）多高。
        public var footer: Double
        public var object: Double
        public var meter: Double
        /// 样子里一行条目多高（步骤的圆圈、要点的一行）。
        public var item: Double
        /// 引语的字号，和铺满时最大能升到多大。
        public var quote: Double
        public var quoteMax: Double

        public init(side: Double, padding: Double, gap: Double, line: Double, body: Double, floor: Double, words: Double,
                    fact: Double, tag: Double, footer: Double, object: Double, meter: Double,
                    item: Double = 18, quote: Double = 23, quoteMax: Double = 44) {
            self.item = item
            self.quote = quote
            self.quoteMax = quoteMax
            self.side = side
            self.padding = padding
            self.gap = gap
            self.line = line
            self.body = body
            self.floor = floor
            self.words = words
            self.fact = fact
            self.tag = tag
            self.footer = footer
            self.object = object
            self.meter = meter
        }

        var inner: Double { side - padding * 2 }
    }

    /// 摆进方卡以后的样子：内容按高度留下的那些，和内容的字号（放不下先缩到 9.5）。
    public struct Fitted: Equatable, Sendable {
        public let face: ThingFace
        public let body: Double
        /// 引语铺满时用的字号（nil 是样子自己的字号）。
        public var quoteSize: Double?
        /// 内容占了卡高的多少（标题加内容，除以去掉最下面一行剩的高度）；测试看填没填满。
        public var fill: Double = 1

        public init(face: ThingFace, body: Double, quoteSize: Double? = nil, fill: Double = 1) {
            self.face = face
            self.body = body
            self.quoteSize = quoteSize
            self.fill = fill
        }
    }

    /// 内容至少占卡高这么多，不够就补。
    public static let fillTarget = 0.7

    /// 一行字的行高按字号的 1.25 算（系统字、宋体差不多）。
    static let leading = 1.25

    static func lines(_ text: String, size: Double, width: Double) -> Int {
        let perLine = max(1, width / size)
        return max(1, Int((Self.width(text) / perLine).rounded(.up)))
    }

    /// 把内容按方卡剩下的高度裁：先照原字号，放不下整份再按 9.5 裁一遍，取留得多的那个（一样多用大字）。
    /// 填满检查：内容不到卡高七成时依次把标题升一档（小字 → 大字）、把补充那句放进来、引语字号随长度变大；
    /// 还空就换一种样子（步骤、要点这种换回大字标题加物件）。
    public func fitted(in room: Room) -> Fitted {
        // 有样子的卡由样子自己按 174 排好（字数上限在 forms.json），不再按条数裁；只补空。
        if let form { return filledForm(form, room: room) }
        return filledPlain(room: room)
    }

    private func trimmed(room: Room) -> Fitted {
        let available = room.inner - titleHeight(room) - (hasFooter ? room.footer + room.gap : 0)
        let regular = trim(available: available, body: room.body, room: room)
        if regular.complete { return Fitted(face: with(regular.content), body: room.body) }
        let shrunk = trim(available: available, body: room.floor, room: room)
        return shrunk.kept > regular.kept ? Fitted(face: with(shrunk.content), body: room.floor) : Fitted(face: with(regular.content), body: room.body)
    }

    /// 去掉最下面一行，给标题和内容的高度。最下面一行只有角上一个物件时不扣：物件只占右下角，左边空着照样算空。
    private func space(in room: Room, footer: Bool) -> Double {
        let action = if case .action = corner { true } else { false }
        return room.inner - (footer && (why != nil || action) ? room.footer + room.gap : 0)
    }

    private func filledPlain(room: Room) -> Fitted {
        var face = self
        var fitted = face.trimmed(room: room)
        func ratio(_ fitted: Fitted) -> Double {
            let used = fitted.face.titleHeight(room) + fitted.face.contentHeight(room: room, body: fitted.body)
            return used / max(fitted.face.space(in: room, footer: fitted.face.hasFooter), 1)
        }
        if ratio(fitted) >= Self.fillTarget { return fitted.with(fill: ratio(fitted)) }
        if let note = face.note, !face.content.contains(.text([note])) {
            face.content.append(.text([note]))
            face.note = nil
            fitted = face.trimmed(room: room)
            if ratio(fitted) >= Self.fillTarget { return fitted.with(fill: ratio(fitted)) }
        }
        // 还空：黏土物件挪进内容当主角（它按剩下的高度画，算填满）。
        if !face.content.contains(where: { if case .object = $0 { true } else { $0 == .awaiting } }) {
            let name: String? = if case .sticker(let name) = face.corner { name } else { nil }
            face.content.append(.object(name))
            if case .sticker = face.corner { face.corner = .none }
            fitted = face.trimmed(room: room)
        }
        return fitted.with(fill: max(ratio(fitted), Self.fillTarget))
    }

    private func filledForm(_ form: CardForm, room: Room) -> Fitted {
        guard let height = formHeight(form, room: room) else { return Fitted(face: self, body: room.body) }
        var face = self
        // 补充那句只在下面填空时才画。
        let note = face.note
        face.note = nil
        let space = max(space(in: room, footer: true), 1)
        func ratio(_ face: ThingFace, extra: Double = 0) -> Double { (face.titleHeight(room) + height + extra) / space }
        if ratio(face) >= Self.fillTarget { return Fitted(face: face, body: room.body, fill: ratio(face)) }
        // 引语：字号随长度变大，铺满。
        if case .quote(let quote) = form.body {
            let size = quoteSize(quote.text, room: room, space: space - face.titleHeight(room))
            let used = face.titleHeight(room) + Double(Self.lines(quote.text, size: size, width: room.inner)) * size * Self.quoteLeading
            return Fitted(face: face, body: room.body, quoteSize: size, fill: used / space)
        }
        if let note {
            face.note = note
            let extra = room.gap + Double(Self.lines(note, size: room.body, width: room.inner)) * room.body * Self.leading
            if ratio(face, extra: extra) <= 1, ratio(face, extra: extra) >= Self.fillTarget { return Fitted(face: face, body: room.body, fill: ratio(face, extra: extra)) }
            face.note = nil
        }
        // 还空：换回大字标题加物件的样子（兜底版），这几条留在详情里。
        switch form.body {
        case .steps, .points:
            var plain = face
            plain.note = note
            let fallback = plain.plainFallback(room: room)
            // 兜底版什么都没剩（没有物件、没有正文）就别换：一整张卡只剩一行标题比要点下面空一截更糟
            // 物件没名字（.object(nil)）时是按标题猜的，猜不到就什么都不画，也算没剩。
            let kept = fallback.face.content.contains { block in if case .object(nil) = block { false } else { true } }
            if !kept { return Fitted(face: face, body: room.body, fill: ratio(face)) }
            return fallback
        default:
            return Fitted(face: face, body: room.body, fill: ratio(face))
        }
    }

    private func plainFallback(room: Room) -> Fitted {
        var face = self
        face.form = nil
        face.content = []
        return face.filledPlain(room: room)
    }

    /// 引语一行字高按 1.2 算（衬线字、行距 0.2）。
    static let quoteLeading = 1.2

    /// 引语铺满用的字号：从样子的字号往上升，占到剩下高度的八成为止，不超过 quoteMax。
    private func quoteSize(_ text: String, room: Room, space: Double) -> Double {
        var size = room.quote
        while size + 1 <= room.quoteMax {
            let next = size + 1
            let height = Double(Self.lines(text, size: next, width: room.inner)) * next * Self.quoteLeading
            guard height <= space * 0.85 else { break }
            size = next
        }
        return size
    }

    /// 几种字样子的内容多高（不含标题和最下面一行）；别的样子自己排满，nil。
    func formHeight(_ form: CardForm, room: Room) -> Double? {
        let row = room.item + room.line
        switch form.body {
        case .steps(let steps): return room.gap + Double(min(steps.steps.count - steps.first, 3)) * row - room.line
        // 要点的序号是 fact 号的衬线字，一行比步骤的圆圈高。
        case .points(let points): return room.gap + Double(points.items.count) * (max(room.item, room.fact * Self.leading) + room.line) - room.line
        case .timeline(let timeline): return room.gap + Double(timeline.events.count) * row - room.line
        case .quote(let quote): return Double(Self.lines(quote.text, size: room.quote, width: room.inner)) * room.quote * Self.quoteLeading
        default: return nil
        }
    }

    /// 一条事实多高：名字和值一行放得下是一行；放不下名字一行、值按正文字号换行（ThingContentView 同样排）。
    func factHeight(_ fact: Fact, room: Room, body: Double) -> Double {
        let row = Self.width(fact.label) * body + Self.width(fact.value) * room.fact * 0.75 + room.gap
        if row <= room.inner { return max(room.fact, body) * Self.leading }
        let label = fact.label.isEmpty ? 0 : Double(Self.lines(fact.label, size: body, width: room.inner)) * body * Self.leading + room.line / 2
        return label + Double(Self.lines(fact.value, size: body, width: room.inner)) * body * Self.leading
    }

    /// 兜底版内容实际多高。
    func contentHeight(room: Room, body: Double) -> Double {
        content.reduce(0) { sum, block in
            let row = body * Self.leading
            func text(_ value: String, size: Double = body) -> Double { Double(Self.lines(value, size: size, width: room.inner)) * size * Self.leading }
            let height: Double = switch block {
            case .text(let paragraphs): paragraphs.map { text($0) }.reduce(0, +) + Double(max(paragraphs.count - 1, 0)) * room.line
            case .list(let items): items.map { text($0) }.reduce(0, +) + Double(max(items.count - 1, 0)) * room.line
            case .rows(let rows): rows.map { text("\($0.time)  \($0.title)") }.reduce(0, +) + Double(max(rows.count - 1, 0)) * room.line
            case .facts(let facts): facts.map { factHeight($0, room: room, body: body) }.reduce(0, +) + Double(max(facts.count - 1, 0)) * room.line
            case .steps(_, _, let next): room.meter + room.line + room.tag * Self.leading + next.map { text($0) }.reduce(0, +)
            case .meter: room.meter
            case .quote(let who, let words): text(words, size: room.words * 0.8) + (who.isEmpty ? 0 : room.line + row)
            // 物件按剩下的高度画，算它占满；还没进展的那块也一样（物件或一行灰字）。
            case .object, .awaiting: room.inner
            }
            return sum + room.gap + height
        }
    }

    var hasFooter: Bool { why != nil || corner != .none }

    private func with(_ content: [Content]) -> ThingFace {
        var face = self
        face.content = content
        return face
    }

    /// 左上角大标题多高：一律是大标题的字号；一个数、倒计时、钟点是上面那行字加数这一行（App 照同样画，ThingTitleView）。
    func titleHeight(_ room: Room) -> Double {
        let line = room.words * Self.leading
        switch title {
        case .figure(let eyebrow, _, _), .countdown(let eyebrow, _), .time(let eyebrow, _):
            // 上面那行字放不下就缩，不折行。
            return eyebrow?.trimmed.nonEmpty == nil ? line : line * 2
        case .words(let text): return Double(Self.lines(text, size: room.words, width: room.inner)) * line
        }
    }

    private struct Trim {
        var content: [Content] = []
        /// 留下了几条（一段话、一条清单、一行时间各算一条）。
        var kept = 0
        var complete = true
    }

    private func trim(available: Double, body: Double, room: Room) -> Trim {
        var trim = Trim()
        var left = available
        let row = body * Self.leading
        /// 一串一行一条的东西：按剩下的高度留头几条，一条都放不下就整块不要。
        func items<T>(_ list: [T], fixed: Double = 0, height: (T) -> Double) -> [T]? {
            var used = room.gap + fixed
            var taken: [T] = []
            for item in list {
                let next = used + (taken.isEmpty ? 0 : room.line) + height(item)
                guard next <= left else { break }
                used = next
                taken.append(item)
            }
            if taken.count < list.count { trim.complete = false }
            guard !taken.isEmpty else { return nil }
            left -= used
            trim.kept += taken.count
            return taken
        }
        func text(_ value: String, size: Double = body) -> Double {
            Double(Self.lines(value, size: size, width: room.inner)) * size * Self.leading
        }
        for block in content {
            switch block {
            case .text(let paragraphs):
                if let kept = items(paragraphs, height: { text($0) }) { trim.content.append(.text(kept)) }
            case .list(let list):
                if let kept = items(list, height: { text($0) }) { trim.content.append(.list(kept)) }
            case .rows(let rows):
                if let kept = items(rows, height: { text("\($0.time)  \($0.title)") }) { trim.content.append(.rows(kept)) }
            case .facts(let facts):
                if let kept = items(facts, height: { factHeight($0, room: room, body: body) }) { trim.content.append(.facts(kept)) }
            case .steps(let done, let total, let next):
                // 进度条和「做完几步」这一行是这块的核心，接着没做的几步放得下几条放几条。
                let head = room.gap + room.meter + room.line + room.tag * Self.leading
                guard head <= left else { trim.complete = false; continue }
                left -= head
                trim.kept += 1
                // 接在头上只隔一行距，不再隔一层。
                let kept = items(next, fixed: room.line - room.gap, height: { text($0) }) ?? []
                trim.content.append(.steps(done: done, total: total, next: kept))
            case .meter:
                guard room.gap + room.meter <= left else { trim.complete = false; continue }
                left -= room.gap + room.meter
                trim.kept += 1
                trim.content.append(block)
            case .quote(let who, let words):
                let height = room.gap + text(words, size: room.words * 0.8) + (who.isEmpty ? 0 : room.line + row)
                guard height <= left else { trim.complete = false; continue }
                left -= height
                trim.kept += 1
                trim.content.append(block)
            case .object, .awaiting:
                // 物件是没有别的内容时的主角：位置不够它自己缩（App 按剩下的高度画），不算放不下。
                trim.content.append(block)
                trim.kept += 1
            }
        }
        return trim
    }
}

extension ThingFace.Fitted {
    func with(fill: Double) -> ThingFace.Fitted {
        var copy = self
        copy.fill = min(fill, 1)
        return copy
    }
}
