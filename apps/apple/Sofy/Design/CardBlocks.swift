import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 内容块

/// 一张卡上照字排的几块内容：块与块之间一条细线（不在标题下面画线）。卡片上最多 3 块。
/// 每块自己上下留 12：一串行的块（时间行、列表、事实、步骤）由每行的 12 撑开，别的块整块上下 12。
struct CardBlocks: View {
    let blocks: [WireCardBlock]
    var context: CardContext = .chat
    var onReply: (String) -> Void = { _ in }
    let onMore: () -> Void

    var body: some View {
        let shown = context.folded ? Array(blocks.prefix(3)) : blocks
        if !shown.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(shown.enumerated()), id: \.offset) { index, block in
                    CardBlockView(block: block, folded: context.folded, onReply: onReply, onMore: onMore)
                        .overlay(alignment: .top) { if index > 0 { Hairline() } }
                }
            }
            // 每块都自带上下 12（见上），整串的首尾都能让给卡片内边距。
            .paddedRowEdge()
        }
    }
}

struct CardBlockView: View {
    let block: WireCardBlock
    var folded = true
    var onReply: (String) -> Void = { _ in }
    var onMore: () -> Void = {}
    @Environment(\.cardImages) private var cardImages

    var body: some View {
        switch block {
        case .books(let books):
            BooksBlock(books: books, folded: folded, onReply: onReply, onMore: onMore)
        case .goal(let goal):
            GoalBlock(goal: goal, folded: folded)
        case .text(let text):
            VStack(alignment: .leading, spacing: 0) {
                Text(text)
                    .font(.body15)
                    .lineSpacing(5)
                    .foregroundStyle(Color.inkSoft)
                    .lineLimit(folded ? 4 : nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                    .padding(.vertical, Space.row)
                // 估一下：四行大约 80 个字，再多就给一个"展开"。
                if folded && text.count > 80 { MoreRow(text: String(localized: "展开", comment: "卡片里长文字折起来时，点了展开全文"), action: onMore) }
            }
        case .rows(let rows):
            let shown = folded ? Array(rows.prefix(4)) : rows
            VStack(alignment: .leading, spacing: 0) {
                RowsView(rows: shown.map { RowsView.Row(time: $0.time, title: $0.title, detail: $0.detail) })
                if rows.count > shown.count { MoreRow(text: String(localized: "还有 \(rows.count - shown.count) 件"), action: onMore) }
            }
        case .list(let items):
            let shown = folded ? Array(items.prefix(4)) : items
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(shown.enumerated()), id: \.offset) { index, item in
                    ListRow(text: item.text, detail: item.detail, image: item.image.flatMap { cardImages[$0] })
                        .overlay(alignment: .top) { if index > 0 { Hairline() } }
                }
                if items.count > shown.count { MoreRow(text: String(localized: "全部 \(items.count) 条"), action: onMore) }
            }
        case .steps(let steps):
            StepsBlock(steps: steps, folded: folded, onMore: onMore)
        case .facts(let rows):
            let shown = folded ? Array(rows.prefix(5)) : rows
            VStack(spacing: 0) {
                ForEach(Array(shown.enumerated()), id: \.offset) { index, row in
                    HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                        // 标签列至少 56 宽（中文两三个字刚好），英文、西语长一点的标签按字撑宽，最多分走半行，再长折行。
                        Text(row.label)
                            .sofyText(.caption)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(minWidth: 56, alignment: .leading)
                        Text(row.value)
                            .font(.body15)
                            .lineSpacing(3)
                            .foregroundStyle(Color.ink)
                            .lineLimit(folded ? 2 : nil)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.vertical, Space.row)
                    .overlay(alignment: .top) { if index > 0 { Hairline() } }
                }
            }
            .textSelection(.enabled)
        case .figure(let value, let unit, let caption):
            // 第一个数值是卡片的关键数字（CardAnatomy），第二个起才落到这里。
            KeyFigureView(figure: KeyFigure(value: value, unit: unit, note: caption))
                .padding(.vertical, Space.row)
        case .quote(let who, let text):
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(who).sofyText(.caption)
                Text(text)
                    .font(.body15)
                    .lineSpacing(4)
                    .foregroundStyle(Color.ink)
                    .lineLimit(folded ? 3 : nil)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, Space.row)
        }
    }
}

/// 折起来的那一行：「还有 N 件」「全部 N 条」「展开」，点了看全部。和列表里的一行一样高 44。
struct MoreRow: View {
    let text: String
    /// 点了推进一页（长期「资料」的「查看全部 N 份」）箭头朝右；卡里「还有 N 件」「全部 N 条」在原地往下长，箭头朝下（和 FoldRow 一样）。
    var pushes = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(text)
                Spacer(minLength: Space.inline)
                Image(systemName: pushes ? "chevron.right" : "chevron.down")
                    .font(.glyph(.small))
                    .foregroundStyle(Color.mute)
            }
            .sofyText(.caption)
            .frame(minHeight: Control.button)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .paddedRowEdge()
    }
}

/// 列表里的一条：正文，下面可以有一行详情。
struct ListRow: View {
    let text: String
    var detail: String?
    /// 这一条讲到的那样东西的图（封面、海报、照片），左边一张小图，贴在纸上不投影。
    var image: URL?

    var body: some View {
        HStack(alignment: .top, spacing: Space.row) {
            if let image {
                ImageGate(url: image) {
                    CollageImage(url: image)
                        .frame(width: 56, height: 72)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                        .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(text)
                    .font(.body15)
                    .lineSpacing(4)
                    .foregroundStyle(Color.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                if let detail {
                    Text(detail).sofyText(.caption).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, Space.row)
    }
}

/// 时间行：左边宋体等宽的时间，右边条目，条目下面可以有一行详情，行间细线。每行上下 12，一行大约 44 高。
/// 时间那一列按这张卡里最宽的时间定宽，时间从不折行：原来定死 56，"11/4–7""10/24 起"被折成两行。
struct RowsView: View {
    struct Row {
        var time: String
        var title: String
        var detail: String?
    }
    let rows: [Row]
    /// 量出来的最宽的时间。最窄 56，和原来一样；量到之前先不定宽。
    @State private var timeWidth: CGFloat?

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Text(row.time)
                        .font(.faceTitle)
                        .monospacedDigit()
                        .foregroundStyle(Color.ink)
                        .lineLimit(1)
                        .fixedSize()
                        .background { GeometryReader { Color.clear.preference(key: TimeWidthKey.self, value: $0.size.width) } }
                        .frame(width: timeWidth, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.title)
                            .sofyText(.label)
                            .fixedSize(horizontal: false, vertical: true)
                        if let detail = row.detail {
                            Text(detail).sofyText(.caption)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, Space.row)
                .overlay(alignment: .top) { if index > 0 { Hairline() } }
            }
        }
        .onPreferenceChange(TimeWidthKey.self) { timeWidth = max($0, 56) }
    }

    private struct TimeWidthKey: PreferenceKey {
        static let defaultValue: CGFloat = 0
        static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
    }
}

/// 步骤：卡片上做完的合成一行「已完成 N 步」放最上面，接着是没做的前 3 步，其余写「还有 N 步」。
struct StepsBlock: View {
    let steps: [WireCardBlock.Step]
    var folded = true
    var onMore: () -> Void = {}

    var body: some View {
        let done = steps.filter { $0.done == true }
        let left = steps.filter { $0.done != true }
        VStack(alignment: .leading, spacing: 0) {
            if folded {
                if !done.isEmpty { StepRow(text: String(localized: "已完成 \(done.count) 步"), detail: nil, done: true, summary: true) }
                ForEach(Array(left.prefix(3).enumerated()), id: \.offset) { _, step in
                    StepRow(text: step.text, detail: step.detail, done: false)
                }
                if left.count > 3 { MoreRow(text: String(localized: "还有 \(left.count - 3) 步"), action: onMore) }
            } else {
                ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                    StepRow(text: step.text, detail: step.detail, done: step.done == true)
                }
            }
        }
    }
}

struct StepRow: View {
    let text: String
    let detail: String?
    let done: Bool
    /// "已完成 N 步"那一行：字用详情灰。
    var summary = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
            StepMark(done: done)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 4 }
            VStack(alignment: .leading, spacing: 2) {
                Text(text)
                    .font(summary ? .body15 : .label15)
                    .foregroundStyle(done ? Color.mute : Color.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let detail {
                    Text(detail).sofyText(.caption)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, Space.row)
    }
}

struct StepMark: View {
    let done: Bool

    var body: some View {
        ZStack {
            if done {
                Circle().fill(Color.ink)
                Image(systemName: "checkmark")
                    .font(.glyph(.mini, weight: .bold))
                    .foregroundStyle(Color.card)
            } else {
                Circle().strokeBorder(Color.ink.opacity(Fill.strong), lineWidth: 1.5)
            }
        }
        .frame(width: 18, height: 18)
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(Color.line).frame(height: 0.5) }
}
