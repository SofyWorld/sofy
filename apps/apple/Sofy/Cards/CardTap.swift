import SwiftUI
import SofyWire

/// 卡片点开的唯一一处判断。
/// 先算卡面之外还有什么，再定点了以后做什么：什么都没有就是静态卡，不能点、没有按下去的样子；
/// 有多的就把多的接着露出来，不把卡面再排一遍；只有一件明显的事，点卡就是做那件事。
/// 对话卡、主控台的行和方块、近期拿起来的那块都问这里，不各自判断。
enum CardDetail {
    /// 这张卡在屏幕上露了多少。
    enum Face {
        /// 整张折起来的卡（对话里、长期的资料页里）：标题、关键数、图、前三块内容都在。
        case card
        /// 只露了名字和一行灰字（主控台的行、方块，近期的一摞）。
        case summary
    }

    /// 点了以后做什么。
    enum Tap: Equatable {
        /// 静态卡：卡面就是全部。
        case none
        /// 卡面之外还有东西：接着露出来（整张卡在原地往下长；只露名字的行和方块打开整张卡）。
        case more
        /// 这张卡只是一个入口：点卡就是按那个按钮。
        case perform(WireCardAction)
    }

    /// 卡面之外的块：整张卡时是被折掉、截掉、没画出来的那部分；只露名字时是整张卡的内容。
    static func extra(for card: WireCard, beyond face: Face = .card) -> [WireCardBlock] {
        switch face {
        case .summary:
            var blocks = card.blocks
            if let detail = card.detail, detail.count > summaryDetailLength { blocks.insert(.text(detail), at: 0) }
            blocks += eventNotes(card)
            return blocks
        case .card:
            if EventFace(card: card) != nil {
                // 事卡只画时间、标题、一周、连续天数和按钮，别的块、地点、备注都不在卡面上。
                return card.blocks.filter { !isStreak($0) } + eventNotes(card)
            }
            let anatomy = CardAnatomy(card: card)
            var blocks: [WireCardBlock] = []
            if case .flow(let steps, _)? = anatomy.chart, steps.count > 4,
               let source = card.blocks.first(where: { if case .steps = $0 { true } else { false } }) {
                blocks.append(source)
            }
            for (index, block) in anatomy.textBlocks.enumerated() where index >= 3 || isClipped(block) {
                blocks.append(block)
            }
            return blocks
        }
    }

    /// 排好的卡面（ComposedLayout）之外的：卡面只放一个主体、一句标题、一行截短的字，写全了的说明、原来的块、日程的地点备注都在这里。
    /// 说明已经整句在卡面上的不再写一遍。
    static func beyondComposed(_ card: WireCard, face: ComposedLayout) -> [WireCardBlock] {
        var blocks = card.blocks
        // 说明已经在卡面上、或者内容块里第一段就是它，不再接一遍（一件事只说一次）。
        let saidInBlocks = card.blocks.contains { if case .text(let text) = $0 { text == card.detail } else { false } }
        if let detail = card.detail, !saidInBlocks, !face.blocks.contains(where: { $0.text == detail }) { blocks.insert(.text(detail), at: 0) }
        // 卡面上的标题截短了（太长的在自然断处截），整句接在最前面，点开能看全。
        if !face.blocks.contains(where: { $0.text == card.title }) { blocks.insert(.text(card.title), at: 0) }
        return deduplicated(blocks + eventNotes(card), shown: face.blocks.compactMap(\.text))
    }

    /// 一件事只说一次（拉面那张点开以后「汤底熬 18 小时……」写了两遍）：一段话和卡面上的字、和前面的某一段一样，
    /// 或者整句已经包在另一段更长的话里，就不再写。比的时候不管空格和句末的标点。
    static func deduplicated(_ blocks: [WireCardBlock], shown: [String]) -> [WireCardBlock] {
        func key(_ text: String) -> String {
            text.filter { !$0.isWhitespace }.trimmingCharacters(in: CharacterSet(charactersIn: "。.！!？?…，,；;"))
        }
        let texts = blocks.compactMap { block -> String? in if case .text(let text) = block { key(text) } else { nil } }
        var seen = Set(shown.map(key))
        return blocks.filter { block in
            guard case .text(let raw) = block else { return true }
            let text = key(raw)
            guard !text.isEmpty, !seen.contains(text) else { return false }
            // 整句包在另一段更长的话里：留长的那段。
            if texts.contains(where: { $0.count > text.count && $0.contains(text) }) { return false }
            seen.insert(text)
            return true
        }
    }

    static func hasMore(_ card: WireCard, beyond face: Face = .card) -> Bool {
        if face == .summary && !card.actions.isEmpty { return true }
        return !extra(for: card, beyond: face).isEmpty
    }

    static func tap(for card: WireCard, beyond face: Face = .card) -> Tap {
        // 点开有一篇详情（外面的事、替他挑、留着看的），卡面放下了也能点。
        if card.hasReport || hasMore(card, beyond: face) { return .more }
        // 卡上什么多的都没有，只有一个"去那儿"的按钮：整张卡就是那个入口。回话、加日历、复制照旧只在按钮上。
        if card.actions.count == 1, let only = card.actions.first, only.verb == .open || only.verb == .world { return .perform(only) }
        return .none
    }

    /// 这张卡能不能点：能点的才给按下去的样子、箭头、抬起；不能点的什么都不给。
    static func interactive(_ card: WireCard, beyond face: Face = .card) -> Bool {
        tap(for: card, beyond: face) != .none
    }

    // MARK: 卡面截掉了什么

    /// 卡面上一段话放四行，大约 80 个字（CardBlockView）。
    private static let foldedTextLength = 80
    /// 353 宽的卡里，事实的值那一栏一行大约 16 个字，放两行。
    private static let foldedFactLength = 32
    /// 原话放三行，大约 60 个字。
    private static let foldedQuoteLength = 60
    /// 目标的「现在」「卡在」放两行，大约 40 个字。
    private static let foldedGoalNoteLength = 40
    /// 行和方块上的灰字只有一行，大约 20 个字。
    private static let summaryDetailLength = 20

    private static func isClipped(_ block: WireCardBlock) -> Bool {
        switch block {
        case .text(let text): text.count > foldedTextLength
        case .rows(let rows): rows.count > 4
        case .list(let items): items.count > 4
        case .steps(let steps): steps.filter { $0.done != true }.count > 3 || steps.contains { $0.done == true }
        case .facts(let facts): facts.count > 5 || facts.contains { $0.value.count > foldedFactLength }
        case .books(let books): books.count > 3
        case .quote(_, let text): text.count > foldedQuoteLength
        case .goal(let goal): [goal.level, goal.sticking].contains { ($0?.count ?? 0) > foldedGoalNoteLength }
        case .figure: false
        }
    }

    /// 事卡上「连续 6 天」那条事实已经画成了滚动的数字。标签是 Sofy 按他的语言写的（和 EventCardView 同一个认法）。
    private static func isStreak(_ block: WireCardBlock) -> Bool {
        guard case .facts(let facts) = block else { return false }
        return facts.allSatisfy { EventCardView.isStreakLabel($0.label) }
    }

    /// 日程地点那条事实的标签。是我们自己写进去的，认它时比的也是这同一个字，不比 Sofy 写的字。
    static var locationLabel: String { String(localized: "event.location", defaultValue: "地点", comment: "日程点开后那条事实的标签：在哪儿") }

    /// 日程的地点和备注：卡面不画，点开才有。
    private static func eventNotes(_ card: WireCard) -> [WireCardBlock] {
        guard let event = card.event else { return [] }
        var facts: [WireCardBlock.Fact] = []
        if let location = event.location, !location.isEmpty { facts.append(.init(label: locationLabel, value: location)) }
        // 日历备注常常就是卡的说明原话（写日程时一起抄进去的）：说明已经在，就不再写一遍。
        let said = Set([card.detail].compactMap { $0 } + card.blocks.compactMap { if case .text(let text) = $0 { text } else { nil } }).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        if let notes = event.notes, !notes.isEmpty, !said.contains(notes.trimmingCharacters(in: .whitespacesAndNewlines)) { facts.append(.init(label: String(localized: "event.notes", defaultValue: "备注", comment: "日程点开后那条事实的标签：日历里的备注"), value: notes)) }
        return facts.isEmpty ? [] : [.facts(facts)]
    }
}

// MARK: 接着往下的那一块

/// 折起来和收回去的那一行：和「还有 N 件」一样高 44，灰字，右边箭头朝下或朝上。
struct FoldRow: View {
    let open: Bool
    var text = String(localized: "展开", comment: "卡片里长文字折起来时，点了展开全文")
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(open ? String(localized: "收起", comment: "卡片展开以后，点了收回去") : text)
                Spacer(minLength: Space.inline)
                Image(systemName: open ? "chevron.up" : "chevron.down")
                    .font(.glyph(.small))
            }
            .sofyText(.caption)
            .frame(minHeight: Control.button)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .paddedRowEdge()
    }
}

extension EnvironmentValues {
    /// 这一行、这块方块点了能不能打开东西。点不开的，行尾不画箭头（HubChevron）。
    @Entry var cardOpens = true
    /// 在主控台里往里推进一张卡的详情页。主控台本身是抽屉，卡片不再叠一层抽屉。
    /// 外面没给（不在主控台里）就是 nil，行和方块也就不能点。
    @Entry var openCard: OpenCardAction?
    /// 这张卡取到的图，按名字（清单里每条的 image 用它）。卡面排好时后端带着名字。
    @Entry var cardImages: [String: URL] = [:]
}

/// 推进一张卡的详情页。itemId 是它在对话流里那一条（加进日历后要回写那一条），不知道就是 nil。
/// 用普通的推进，不用系统从卡放大的 zoom 转场：放大的头几帧是源卡和详情页交叉淡入，整页半透明，后面的卡和字透出来、
/// 两个标题叠在一起，铺不透明的底也挡不住（对话里、主控台里逐帧看都一样）。
struct OpenCardAction {
    let open: (WireCard, String?) -> Void
    func callAsFunction(_ card: WireCard, itemId: String? = nil) { open(card, itemId) }
}
