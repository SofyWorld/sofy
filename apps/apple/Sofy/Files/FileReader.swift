import PDFKit
#if canImport(UIKit)
import QuickLook
#endif
import SwiftUI
import WebKit
import os
import SofyWire
import SofyLog

private let readerLog = Logger.sofy("files")

/// 点开一个文件：全屏读。Markdown、文本、代码、表格自己排版；PDF 用 PDFKit；网页关在没有脚本、
/// 不联网的 WebView 里；Word、Excel、PPT 和其余的交给系统的 QuickLook。右上角分享出去或存到"文件"。
struct FileReaderView: View {
    let file: WireFile
    @Environment(\.dismiss) private var dismiss
    @State private var phase: Phase = .loading

    private enum Phase {
        case loading
        case ready(URL)
        case failed(String)
    }

    var body: some View {
        NavigationStack {
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.canvas.ignoresSafeArea())
                .navigationTitle(file.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { dismiss() } label: { GlyphLabel(title: String(localized: "关闭", comment: "文件阅读器左上角关闭"), glyph: .close) }
                    }
                    if case .ready(let url) = phase {
                        ToolbarItem(placement: .topBarTrailing) {
                            ShareLink(item: url) { Label("分享", systemImage: "square.and.arrow.up") }
                        }
                    }
                }
        }
        .task(id: file.id) { await load() }
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .loading:
            ProgressView()
                .controlSize(.large)
                .tint(Color.mute)
        case .failed(let message):
            ContentUnavailableView {
                Label("打不开", systemImage: "exclamationmark.triangle")
            } description: {
                Text(message)
            } actions: {
                CardButton(title: String(localized: "再试一次")) { Task { await load() } }
            }
        case .ready(let url):
            FileContentView(file: file, url: url)
        }
    }

    private func load() async {
        phase = .loading
        do {
            phase = .ready(try await FileTransfer.localCopy(of: file))
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }
}

/// 按类型选排版。读不出字的文本类文件退给 QuickLook，至少能看到原样。
private struct FileContentView: View {
    let file: WireFile
    let url: URL

    var body: some View {
        switch file.kind {
        case .pdf:
            PDFReader(url: url)
                .ignoresSafeArea(edges: .bottom)
        case .markdown:
            TextFileReader(url: url) { text in
                ReadingColumn { MarkdownDocument(text) }
            }
        case .text:
            TextFileReader(url: url) { text in
                ReadingColumn { PlainTextDocument(text: text, monospaced: false) }
            }
        case .code:
            TextFileReader(url: url) { text in
                ReadingColumn { PlainTextDocument(text: prettyJSON(text, ext: file.ext), monospaced: true) }
            }
        case .csv:
            TextFileReader(url: url) { text in
                CSVTable(table: CSVParser.parse(text, separator: file.ext == "tsv" ? "\t" : nil))
            }
        case .html:
            TextFileReader(url: url) { text in
                SafeHTMLView(html: text)
                    .ignoresSafeArea(edges: .bottom)
            }
        case .rtf, .word, .excel, .powerpoint, .epub, .other:
            QuickLookReader(url: url)
                .ignoresSafeArea(edges: .bottom)
        }
    }

    /// JSON 排好缩进再看；解析不了就原样。
    private func prettyJSON(_ text: String, ext: String) -> String {
        // 不是合法的 JSON（截断的、带注释的）是常事，记成 debug，原样给他看。
        guard ext == "json", let data = text.data(using: .utf8),
              let pretty = readerLog.attempt("pretty-print json", level: .debug, {
                  try JSONSerialization.data(withJSONObject: JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]),
                                             options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
              }),
              let string = String(data: pretty, encoding: .utf8)
        else { return text }
        return string
    }
}

/// 文本类文件在后台读出来再排，大文件不卡住打开的动画。
private struct TextFileReader<Content: View>: View {
    let url: URL
    @ViewBuilder let content: (String) -> Content
    @State private var text: String?

    var body: some View {
        Group {
            if let text {
                content(text)
            } else {
                ProgressView().tint(Color.mute)
            }
        }
        .task(id: url) {
            let url = url
            text = await Task.detached(priority: .userInitiated) {
                readerLog.attempt("read text file") { try Data(contentsOf: url) }.map(decodeFileText) ?? ""
            }.value
        }
    }
}

/// 正文一栏：两边留 20，iPad 上不超过 680 宽，居中。
private struct ReadingColumn<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            content
                .frame(maxWidth: 680, alignment: .leading)
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, Space.card)
                .padding(.bottom, Space.page)
                .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.automatic)
    }
}

// MARK: 纯文本、代码

/// 纯文本和代码：按段（代码按 80 行）拆成一块一块，几十万字也只排看得见的那几块。
private struct PlainTextDocument: View {
    let chunks: [String]
    let monospaced: Bool

    init(text: String, monospaced: Bool) {
        self.monospaced = monospaced
        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n")
        if monospaced {
            let lines = normalized.components(separatedBy: "\n")
            chunks = stride(from: 0, to: lines.count, by: 80).map { lines[$0..<min($0 + 80, lines.count)].joined(separator: "\n") }
        } else {
            chunks = normalized.components(separatedBy: "\n\n").filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        }
    }

    var body: some View {
        if chunks.isEmpty {
            Text("这个文件是空的")
                .font(.callout)
                .foregroundStyle(Color.mute)
        } else if monospaced {
            // 代码不折行，整页左右滑。
            ScrollView(.horizontal, showsIndicators: false) {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(chunks.enumerated()), id: \.offset) { _, chunk in
                        Text(chunk)
                            .font(.system(.footnote, design: .monospaced))
                            .lineSpacing(4)
                            .foregroundStyle(Color.ink)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: true, vertical: true)
                    }
                }
            }
        } else {
            LazyVStack(alignment: .leading, spacing: 14) {
                ForEach(Array(chunks.enumerated()), id: \.offset) { _, chunk in
                    Text(chunk)
                        .readingText()
                        .foregroundStyle(Color.ink)
                }
            }
        }
    }
}

// MARK: CSV

struct CSVTableData: Equatable {
    var header: [String]
    var rows: [[String]]
    /// 太长没全显示时，原来一共几行。
    var totalRows: Int
}

enum CSVParser {
    /// 最多显示多少行：再多手机上也翻不过来，完整的分享出去用表格软件看。
    static let maxRows = 3000

    /// 第一行里逗号、制表符、分号哪个多就按哪个分。
    private static func sniffDelimiter(firstLine: String) -> Character {
        let candidates: [Character] = [",", "\t", ";"]
        var best: Character = ","
        var bestCount = 0
        for candidate in candidates {
            let count = firstLine.reduce(0) { $1 == candidate ? $0 + 1 : $0 }
            if count > bestCount {
                best = candidate
                bestCount = count
            }
        }
        return best
    }

    /// 按 RFC 4180 解析：引号里的逗号、换行、两个引号转义。separator 不给就看第一行里逗号、制表符、分号哪个多。
    static func parse(_ text: String, separator: Character? = nil) -> CSVTableData {
        let body = text.hasPrefix("\u{FEFF}") ? String(text.dropFirst()) : text
        let delimiter = separator ?? sniffDelimiter(firstLine: String(body.prefix { $0 != "\n" && $0 != "\r\n" }))
        var rows: [[String]] = []
        var row: [String] = []
        var field = ""
        var quoted = false
        var total = 0
        var iterator = body.makeIterator()
        var pending: Character?

        func endRow() {
            row.append(field)
            field = ""
            if !(row.count == 1 && row[0].isEmpty) {
                total += 1
                if rows.count <= maxRows { rows.append(row) }
            }
            row = []
        }

        while let char = pending ?? iterator.next() {
            pending = nil
            if quoted {
                if char == "\"" {
                    let next = iterator.next()
                    if next == "\"" { field.append("\"") } else { quoted = false; pending = next }
                } else {
                    field.append(char)
                }
            } else if char == "\"" && field.isEmpty {
                quoted = true
            } else if char == delimiter {
                row.append(field)
                field = ""
            } else if char == "\n" || char == "\r\n" || char == "\r" {
                endRow()
            } else {
                field.append(char)
            }
        }
        if !field.isEmpty || !row.isEmpty { endRow() }
        let header = rows.first ?? []
        return CSVTableData(header: header, rows: Array(rows.dropFirst()), totalRows: max(total - 1, 0))
    }
}

/// 表格：第一行当表头钉在上面，上下左右都能滑；每列按内容估个宽度。
private struct CSVTable: View {
    let table: CSVTableData

    private var widths: [CGFloat] {
        let columns = max(table.header.count, table.rows.prefix(200).map(\.count).max() ?? 0)
        return (0..<columns).map { column in
            let sample = ([table.header] + table.rows.prefix(200)).compactMap { column < $0.count ? $0[column] : nil }
            let longest = sample.map { $0.reduce(0) { $0 + ($1.isASCII ? 8 : 15) } }.max() ?? 0
            return min(max(CGFloat(longest) + 24, 72), 260)
        }
    }

    var body: some View {
        let widths = widths
        if table.header.isEmpty {
            Text("这个表格是空的").font(.callout).foregroundStyle(Color.mute)
        } else {
            ScrollView([.horizontal, .vertical]) {
                LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                    Section {
                        ForEach(Array(table.rows.enumerated()), id: \.offset) { index, row in
                            line(row, widths: widths, bold: false)
                                .background(index.isMultiple(of: 2) ? Color.clear : Color.panel.opacity(0.6))
                        }
                        if table.totalRows > table.rows.count {
                            Text("一共 \(table.totalRows) 行，这里只显示前 \(table.rows.count) 行。完整的可以分享到表格软件里看。")
                                .sofyText(.caption)
                                .padding(Space.card)
                        }
                    } header: {
                        line(table.header, widths: widths, bold: true)
                            .background(Color.canvas)
                            .overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 0.5) }
                    }
                }
                .padding(.horizontal, Space.row)
                .padding(.bottom, Space.page)
            }
            // 两个方向都能滑的 ScrollView 内容小于一屏时会居中：钉在左上角。
            .defaultScrollAnchor(.topLeading)
        }
    }

    private func line(_ cells: [String], widths: [CGFloat], bold: Bool) -> some View {
        HStack(spacing: 0) {
            ForEach(Array(widths.enumerated()), id: \.offset) { column, width in
                Text(column < cells.count ? cells[column] : "")
                    .font(bold ? .subheadline.weight(.semibold) : .subheadline)
                    .monospacedDigit()
                    .foregroundStyle(Color.ink)
                    .lineLimit(3)
                    .frame(width: width, alignment: .leading)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 9)
                    .textSelection(.enabled)
            }
        }
    }
}

// MARK: PDF

private struct PDFReader: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.pageShadowsEnabled = true
        view.backgroundColor = UIColor(Color.canvas)
        view.document = PDFDocument(url: url)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        if view.document?.documentURL != url { view.document = PDFDocument(url: url) }
    }
}

// MARK: 网页

/// 网页关在笼子里看：不跑脚本、不联网（图片、样式、字体一律拦下，只放 data: 内嵌的）、不存任何东西。
/// 点里面的链接交给 Safari 打开，不在这里跳走。
struct SafeHTMLView: UIViewRepresentable {
    let html: String

    /// 拦下所有网络请求的规则，只放行 data: 内嵌的图片和字体。编译一次全 App 共用。
    @MainActor private static var blockRules: WKContentRuleList?
    private static let rulesJSON = """
    [{"trigger":{"url-filter":".*"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^about:"},"action":{"type":"ignore-previous-rules"}}]
    """

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        #if os(iOS)
        configuration.dataDetectorTypes = []
        configuration.allowsInlineMediaPlayback = false
        #endif
        configuration.mediaTypesRequiringUserActionForPlayback = .all
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        #if os(iOS)
        view.isOpaque = false
        view.backgroundColor = UIColor(Color.canvas)
        view.scrollView.backgroundColor = UIColor(Color.canvas)
        #else
        view.underPageBackgroundColor = UIColor(Color.canvas)
        #endif
        let page = Self.wrap(html)
        Task { @MainActor in
            // 规则编译好之前不加载：先加载再挂规则，第一批外链请求可能已经发出去了。
            if let rules = await Self.rules() { configuration.userContentController.add(rules) }
            context.coordinator.allowsNextLoad = true
            view.loadHTMLString(page, baseURL: nil)
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor private static func rules() async -> WKContentRuleList? {
        if let blockRules { return blockRules }
        let compiled = await readerLog.attempt("compile offline html rules") {
            try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "sofy-offline-html-v2", encodedContentRuleList: rulesJSON)
        } ?? nil
        blockRules = compiled
        return compiled
    }

    /// 在原文前面加上：内容安全策略（再挡一层脚本和外链）、手机宽度、一套顺眼的默认排版。原文自己的样式写在后面，会盖过这套默认。
    /// 原文没写 lang 就按 App 当前语言补上，标题的衬线字体也按语言挑（中文宋体、日文明朝、韩文明朝体）。
    private static func wrap(_ html: String) -> String {
        let language = Bundle.main.preferredLocalizations.first ?? "zh-Hans"
        let declaresLanguage = html.range(of: #"<html[^>]*\slang\s*="#, options: [.regularExpression, .caseInsensitive]) != nil
        return """
        \(declaresLanguage ? "" : "<html lang=\"\(language)\">")
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="color-scheme" content="light dark">
        <style>
        html { -webkit-text-size-adjust: 100%; }
        body { font: -apple-system-body; font-size: 16px; line-height: 1.7; margin: 20px; color: #111114; background: transparent; word-wrap: break-word; }
        h1, h2 { font-family: \(serifFallback(for: language)); font-weight: 600; line-height: 1.35; }
        img, video, svg, table { max-width: 100%; height: auto; }
        pre, code { font-family: ui-monospace, monospace; font-size: 14px; }
        pre { overflow-x: auto; background: #F5F5F7; padding: 12px; border-radius: 12px; }
        table { border-collapse: collapse; display: block; overflow-x: auto; }
        td, th { border-bottom: 0.5px solid #E5E5EA; padding: 8px 12px 8px 0; text-align: left; vertical-align: top; }
        blockquote { margin: 0; padding-left: 14px; border-left: 3px solid #E5E5EA; color: #4A4B52; }
        a { color: #2F44FF; }
        @media (prefers-color-scheme: dark) {
          body { color: #F2F2F4; }
          pre { background: #18181B; }
          td, th { border-color: #2A2A30; }
          blockquote { border-color: #2A2A30; color: #B8B9C0; }
          a { color: #7383FF; }
        }
        </style>
        \(html)
        """
    }

    /// 标题衬线字体的后备顺序：先系统衬线，再按语言补一款有对应字形的宋体 / 明朝体。
    private static func serifFallback(for language: String) -> String {
        let script = Locale.Language(identifier: language)
        let local: String = switch (script.languageCode?.identifier, script.script?.identifier) {
        case ("zh", "Hant"): #""Songti TC""#
        case ("zh", _): #""Songti SC""#
        case ("ja", _): #""Hiragino Mincho ProN""#
        case ("ko", _): #""AppleMyungjo""#
        default: #""New York", Georgia"#
        }
        return "ui-serif, \(local), serif"
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        /// 只放行我们自己发起的那一次加载（loadHTMLString），页面里的跳转、表单、meta refresh 一律不走。
        var allowsNextLoad = false

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
            if allowsNextLoad, navigationAction.navigationType == .other, navigationAction.targetFrame?.isMainFrame == true {
                allowsNextLoad = false
                return .allow
            }
            // 页内锚点（#第二节）允许跳。
            if let url = navigationAction.request.url, url.scheme == "about", url.fragment != nil { return .allow }
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url,
               ["http", "https", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "") {
                await UIApplication.shared.open(url)
            }
            return .cancel
        }
    }
}

// MARK: 系统预览

#if os(iOS)
/// Word、Excel、PPT、RTF、Pages 这些交给 QuickLook：系统自己排得最像原样。
private struct QuickLookReader: UIViewControllerRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(url: url) }

    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: QLPreviewController, context: Context) {
        if context.coordinator.url != url {
            context.coordinator.url = url
            controller.reloadData()
        }
    }

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        var url: URL

        init(url: URL) { self.url = url }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
            url as NSURL
        }
    }
}
#endif
