import SwiftUI

/// 详情报告排成一篇文章。
///
/// 后端照「开头给答案、中间几节讲凭什么、最后一节怎么做」写（card-report.ts REPORT_STYLE 22），这里把这个顺序排出来：
/// - 开头那一段是导语，字大一号、中粗，只看它也知道答案；
/// - 每节小标题上面一个「01」「02」，看得出往下走了几步（两节以上才编号）；
/// - 单列的那句判断（「> 」）排成引语：一道短墨线、20 中粗，前后多空一截；
/// - 正文 17、行距一倍七上下，段和段之间空一行；列表的号和点对齐在左边一栏；
/// - 图（```plate）照原样插在讲到它的那一节里。
/// 表格、代码、三级以下的标题、分隔线照文件阅读器那套排（MarkdownDocument）。
enum ArticleBlock: Equatable {
    case lead(AttributedString)
    /// 一节的小标题；number 是第几节（只有一节时不编号）。
    case section(number: Int?, title: AttributedString)
    case paragraph(AttributedString)
    case quote(AttributedString)
    /// 列表的一条：marker 是「1」或「•」，同一条后面的段落没有。
    case item(marker: String?, ordered: Bool, depth: Int, text: AttributedString)
    /// 第几块图（report.plates 里的下标）。
    case plate(Int)
    case other(MarkdownBlock)

    /// 正文切好的一段段字和一块块图，排成文章的块。
    static func blocks(_ parts: [CardReportView.Part], parse: (String) -> [MarkdownBlock]) -> [ArticleBlock] {
        let raw: [Either] = parts.flatMap { part -> [Either] in
            switch part {
            case .text(let chunk): parse(chunk).map(Either.markdown)
            case .plate(let index): [.plate(index)]
            }
        }
        let sections = raw.filter { if case .markdown(.heading(let level, _)) = $0 { level <= 2 } else { false } }.count
        var number = 0
        var sawBody = false
        return raw.map { entry in
            defer { sawBody = true }
            let block: MarkdownBlock
            switch entry {
            case .plate(let index): return .plate(index)
            case .markdown(let parsed): block = parsed
            }
            switch block {
            case .heading(let level, let title) where level <= 2:
                number += 1
                return .section(number: sections > 1 ? number : nil, title: title)
            case .paragraph(let text, let quote) where quote > 0:
                return .quote(text)
            case .paragraph(let text, _):
                return sawBody ? .paragraph(text) : .lead(text)
            case .listItem(let marker, let depth, let text, _):
                let ordered = marker.map { $0 != "•" } ?? false
                return .item(marker: marker.map { $0.trimmingCharacters(in: CharacterSet(charactersIn: ".")) }, ordered: ordered, depth: depth, text: text)
            default:
                return .other(block)
            }
        }
    }

    private enum Either {
        case markdown(MarkdownBlock)
        case plate(Int)
    }

    /// 和上一块之间空多少：新的一节、引语前后空得多，列表的条和条之间空得少，段和段之间空一行。
    func spacing(after previous: ArticleBlock?) -> CGFloat {
        guard let previous else { return 0 }
        switch (previous, self) {
        case (_, .section): return Space.group + Space.inline
        case (.section, _): return Space.row
        case (_, .quote), (.quote, _): return Space.group
        case (.item, .item(let marker, _, _, _)): return marker == nil ? Space.pair : Space.row
        default: return Space.card
        }
    }
}

/// 一篇文章：按 ArticleBlock 排，图由外面画（plate）。
struct ReportArticle<Plate: View>: View {
    let blocks: [ArticleBlock]
    /// 字离边缘缩进多少（和卡里的字对齐）；图和字同一栏。
    var textInset: CGFloat = 0
    @ViewBuilder let plate: (Int) -> Plate

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                piece(block)
                    .padding(.top, block.spacing(after: index == 0 ? nil : blocks[index - 1]))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func piece(_ block: ArticleBlock) -> some View {
        switch block {
        case .lead(let text):
            prose(text, role: .articleLead)
        case .section(let number, let title):
            VStack(alignment: .leading, spacing: Space.inline) {
                if let number {
                    Text(verbatim: number < 10 ? "0\(number)" : "\(number)")
                        .font(.articleIndex)
                        .foregroundStyle(Color.mute)
                }
                Text(title)
                    .sofyText(.headline)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            .padding(.horizontal, textInset)
        case .paragraph(let text):
            prose(text, role: .articleBody)
        case .quote(let text):
            VStack(alignment: .leading, spacing: Space.row) {
                Rectangle().fill(Color.ink).frame(width: Space.card + Space.pair, height: 2)
                prose(text, role: .articleQuote, inset: 0)
            }
            .padding(.horizontal, textInset)
            .accessibilityElement(children: .combine)
        case .item(let marker, let ordered, let depth, let text):
            HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                Text(verbatim: marker ?? "")
                    .font(ordered ? .articleIndex : .articleBody)
                    .foregroundStyle(ordered ? Color.ink : Color.mute)
                    .frame(minWidth: Space.card, alignment: .leading)
                prose(text, role: .articleBody, inset: 0)
            }
            .padding(.leading, CGFloat(depth) * Space.card)
            .padding(.horizontal, textInset)
        case .plate(let index):
            plate(index)
        case .other(let block):
            MarkdownDocument(blocks: [block]).padding(.horizontal, textInset)
        }
    }

    /// 一段字：角色定字和行距，链接（出处的上标）用强调色，能选中复制。
    private func prose(_ text: AttributedString, role: TextRole, inset: CGFloat? = nil) -> some View {
        Text(text)
            .sofyText(role)
            .tint(Color.accent)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, inset ?? textInset)
    }
}
