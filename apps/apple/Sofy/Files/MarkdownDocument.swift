import SwiftUI
import os
import SofyLog

private let markdownLog = Logger.sofy("files")

/// Markdown 排成能读的文章：用系统的 Markdown 解析（AttributedString 的 full 语法），
/// 按每段的 PresentationIntent 拆成块，标题、段落、列表、引用、代码、表格、分隔线各自排版。
/// 行内的加粗、斜体、行内代码、链接、删除线交给 Text 自己画。
struct MarkdownDocument: View {
    let blocks: [MarkdownBlock]

    init(_ source: String) {
        blocks = MarkdownBlock.parse(source)
    }

    /// 已经拆好的块（详情文章里表格、代码这类照文件阅读器排的几块，ReportArticle）。
    init(blocks: [MarkdownBlock]) {
        self.blocks = blocks
    }

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                MarkdownBlockView(block: block)
                    .padding(.top, index == 0 ? 0 : block.spacingAbove)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum MarkdownBlock: Equatable {
    case heading(level: Int, text: AttributedString)
    case paragraph(AttributedString, quote: Int)
    /// marker 只在一项的第一段有，同一项后面的段落空着、对齐到正文。
    case listItem(marker: String?, depth: Int, text: AttributedString, quote: Int)
    case code(String, language: String?)
    case table(header: [AttributedString], rows: [[AttributedString]])
    case rule

    /// 和上一块之间空多少：标题前面空得多，列表项之间空得少。
    var spacingAbove: CGFloat {
        switch self {
        case .heading(let level, _): level <= 2 ? 32 : 24
        case .listItem(let marker, _, _, _): marker == nil ? 4 : 8
        case .rule: 24
        default: 14
        }
    }

    static func parse(_ source: String) -> [MarkdownBlock] {
        let options = AttributedString.MarkdownParsingOptions(allowsExtendedAttributes: true, interpretedSyntax: .full,
                                                              failurePolicy: .returnPartiallyParsedIfPossible)
        guard let document = markdownLog.attempt("parse markdown document", { try AttributedString(markdown: source, options: options) }) else {
            return source.components(separatedBy: "\n\n").map { .paragraph(AttributedString($0), quote: 0) }
        }
        var blocks: [MarkdownBlock] = []
        var seenListItems = Set<Int>()
        // 表格的格子一格一段，按表格的 identity 攒齐了再出一块。
        var tableID: Int?
        var tableHeader: [AttributedString] = []
        var tableRows: [Int: [AttributedString]] = [:]

        func flushTable() {
            guard tableID != nil else { return }
            blocks.append(.table(header: tableHeader, rows: tableRows.keys.sorted().compactMap { tableRows[$0] }))
            tableID = nil
            tableHeader = []
            tableRows = [:]
        }

        for (intent, range) in document.runs[\.presentationIntent] {
            var text = AttributedString(document[range])
            text.presentationIntent = nil
            guard let intent else {
                flushTable()
                if !text.characters.isEmpty { blocks.append(.paragraph(text, quote: 0)) }
                continue
            }
            let components = intent.components
            var quote = 0
            var lists: [(ordered: Bool, id: Int)] = []
            var item: (ordinal: Int, id: Int)?
            var heading: Int?
            var code: String??
            var isRule = false
            var cell: (row: Int?, column: Int)?
            var table: Int?
            for component in components {
                switch component.kind {
                case .blockQuote: quote += 1
                case .orderedList: lists.append((true, component.identity))
                case .unorderedList: lists.append((false, component.identity))
                case .listItem(let ordinal): if item == nil { item = (ordinal, component.identity) }
                case .header(let level): heading = level
                case .codeBlock(let language): code = .some(language)
                case .thematicBreak: isRule = true
                case .table: table = component.identity
                case .tableHeaderRow: cell = (nil, cell?.column ?? 0)
                case .tableRow(let row): cell = (row, cell?.column ?? 0)
                case .tableCell(let column): cell = (cell?.row, column)
                default: break
                }
            }
            if let table, let cell {
                if tableID != table { flushTable(); tableID = table }
                if let row = cell.row {
                    var cells = tableRows[row] ?? []
                    while cells.count < cell.column { cells.append(AttributedString()) }
                    cells.append(text)
                    tableRows[row] = cells
                } else {
                    while tableHeader.count < cell.column { tableHeader.append(AttributedString()) }
                    tableHeader.append(text)
                }
                continue
            }
            flushTable()
            if isRule {
                blocks.append(.rule)
            } else if let code {
                let body = String(text.characters).trimmingCharacters(in: .newlines)
                blocks.append(.code(body, language: code.flatMap { $0.isEmpty ? nil : $0 }))
            } else if let heading {
                blocks.append(.heading(level: heading, text: text))
            } else if let item {
                // components 从里往外排：第一个列表是这一项所在的那层。
                let ordered = lists.first?.ordered ?? false
                let first = seenListItems.insert(item.id).inserted
                blocks.append(.listItem(marker: first ? (ordered ? "\(item.ordinal)." : "•") : nil, depth: max(lists.count - 1, 0), text: text, quote: quote))
            } else {
                blocks.append(.paragraph(text, quote: quote))
            }
        }
        flushTable()
        return blocks
    }
}

private struct MarkdownBlockView: View {
    let block: MarkdownBlock

    var body: some View {
        switch block {
        case .heading(let level, let text):
            Text(text)
                .font(headingFont(level))
                .foregroundStyle(level >= 4 ? Color.ink2 : Color.ink)
                .lineSpacing(level <= 2 ? 4 : 2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)

        case .paragraph(let text, let quote):
            Text(text)
                .readingText()
                .foregroundStyle(quote > 0 ? Color.ink2 : Color.ink)
                .quoted(quote)

        case .listItem(let marker, let depth, let text, let quote):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(marker ?? "")
                    .font(.callout.monospacedDigit())
                    .foregroundStyle(Color.mute)
                    .frame(minWidth: 18, alignment: .trailing)
                Text(text)
                    .readingText()
                    .foregroundStyle(quote > 0 ? Color.ink2 : Color.ink)
            }
            .padding(.leading, CGFloat(depth) * 22)
            .quoted(quote)

        case .code(let code, let language):
            VStack(alignment: .leading, spacing: 6) {
                if let language {
                    Text(language)
                        .sofyText(.caption)
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    Text(code)
                        .font(.system(.footnote, design: .monospaced))
                        .lineSpacing(4)
                        .foregroundStyle(Color.ink)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: true, vertical: true)
                }
            }
            .padding(Space.row + Space.pair)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.panel, in: .rect(cornerRadius: Radius.inset, style: .continuous))

        case .table(let header, let rows):
            MarkdownTable(header: header, rows: rows)

        case .rule:
            Rectangle()
                .fill(Color.line)
                .frame(height: 0.5)
                .frame(maxWidth: .infinity)
        }
    }

    /// 一二级标题用宋体（中文思源宋体、英文 New York），三级以下是系统字，和 App 的字阶一致。
    private func headingFont(_ level: Int) -> Font {
        switch level {
        case 1: .pageTitle
        case 2: .cardHeadline
        case 3: .headline
        default: .subheadline.weight(.semibold)
        }
    }
}

/// 表格：表头半粗，格子之间细线隔开；宽了就左右滑。
private struct MarkdownTable: View {
    let header: [AttributedString]
    let rows: [[AttributedString]]

    private var columns: Int { max(header.count, rows.map(\.count).max() ?? 0) }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                if !header.isEmpty {
                    row(header, bold: true)
                    Rectangle().fill(Color.ink.opacity(Fill.faded)).frame(height: 0.5).gridCellUnsizedAxes(.horizontal)
                }
                ForEach(Array(rows.enumerated()), id: \.offset) { index, cells in
                    row(cells, bold: false)
                    if index < rows.count - 1 {
                        Rectangle().fill(Color.line).frame(height: 0.5).gridCellUnsizedAxes(.horizontal)
                    }
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }

    private func row(_ cells: [AttributedString], bold: Bool) -> some View {
        GridRow {
            ForEach(0..<columns, id: \.self) { column in
                Text(column < cells.count ? cells[column] : AttributedString())
                    .font(bold ? .subheadline.weight(.semibold) : .subheadline)
                    .foregroundStyle(Color.ink)
                    .lineSpacing(3)
                    .frame(minWidth: 64, maxWidth: 260, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, 10)
                    .padding(.trailing, Space.card)
            }
        }
    }
}

extension View {
    /// 阅读器里的正文：16 号系统字，行距放宽，能选中复制。
    func readingText() -> some View {
        font(.callout)
            .lineSpacing(7)
            .tint(Color.accent)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// 引用：左边一道竖线，嵌几层就缩几层。
    @ViewBuilder
    fileprivate func quoted(_ depth: Int) -> some View {
        if depth > 0 {
            padding(.leading, 14)
                .overlay(alignment: .leading) {
                    Rectangle().fill(Color.line).frame(width: 3)
                }
                .padding(.leading, CGFloat(depth - 1) * 14)
        } else {
            self
        }
    }
}
