import SwiftUI
import os
import SofyWire
import SofyCore
import SofyLog

private let reportLog = Logger.sofy("cards")

/// 卡的详情报告：点开详情时后端单独写一篇
/// （apps/api/src/card-report.ts），写好了直接来，没写好边写边来。正文是 Markdown，[1] 这样的编号换成能点的上标，文末列出处；
/// 还没要到、写不成时退回卡上没画进卡面的内容块。详情页（主控台里推进、对话里整页弹出）用它。
///
/// 详情是卡面的延续：
/// 正文里的图（```plate 段）是一张张小卡面，和顶上的卡面同一个 ComposedCard 画，只是条目不截；写不写报告由后端按卡的用途定（WireCard.report）。

extension EnvironmentValues {
    /// 拿报告、要报告（CardReports 在 SofyCore）：外面（HomeView）接上主控台。没接（演示、卡片实验室）就是 nil，只画内容块。
    @Entry var cardReports: CardReports?
    /// 卡上的视频连备选都放不了时告诉 Sofy（CardStore.mediaGone）：卡的 key、放不了的视频号。演示里没接就不报。
    @Entry var reportGoneMedia: ((String, [String]) -> Void)?
}

extension WireCard {
    /// 点开有一篇详情报告：后端按用途定的（外面的事、替他挑、留着看的有；到点要做的事、他自己的数、在追的事没有）。
    var hasReport: Bool { report && key != nil }
}

/// 卡面下面那一块：这张卡的报告，或者退回的内容块。
struct CardReportBody: View {
    let card: WireCard
    /// 退回时画的内容块（卡面没放下的）。
    let fallback: [WireCardBlock]
    /// 字离卡面边缘缩进多少（和卡里的字对齐）；图是整张小卡面，和顶上的卡面一样宽，不缩。
    var textInset: CGFloat = 0
    var onReply: (String) -> Void = { _ in }
    @Environment(\.cardReports) private var reports

    var body: some View {
        Group {
            if card.hasReport, let key = card.key, let reports {
                let report = reports.report(key)
                if let report, report.error == nil {
                    CardReportView(report: report, textInset: textInset)
                } else if report == nil {
                    CardReportView(report: WireCardReport(key: key), textInset: textInset)
                } else if fallback.isEmpty {
                    // 没写成、卡上也没有别的可看：一行灰字加「再试一次」，不让这一页空着。
                    SofyRetry(text: String(localized: "这一篇没写成", comment: "卡片详情：详情报告写失败了，后面跟一个「再试一次」")) { reports.read(key) }
                        .padding(.vertical, Space.row)
                        .padding(.horizontal, textInset)
                } else {
                    blocks
                }
            } else {
                blocks
            }
        }
        .task(id: card.key) { if card.hasReport, let key = card.key { reports?.read(key) } }
    }

    @ViewBuilder
    private var blocks: some View {
        if !fallback.isEmpty { CardBlocks(blocks: fallback, context: .detail, onReply: onReply) {}.padding(.horizontal, textInset) }
    }
}

/// 报告本身：正文、写完列出处；还没来一个字时一行「正在写」。
struct CardReportView: View {
    let report: WireCardReport
    var textInset: CGFloat = 0


    /// 正文切成一段段字和一块块图。图按 ```plate 段出现的顺序对上 report.plates；还没写完的那段图不画。
    enum Part: Equatable {
        case text(String)
        case plate(Int)
    }

    static func parts(_ markdown: String) -> [Part] {
        var parts: [Part] = []
        var text: [String] = []
        var inPlate = false
        var plates = 0
        let flush = {
            let chunk = text.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !chunk.isEmpty { parts.append(.text(chunk)) }
            text = []
        }
        for line in markdown.components(separatedBy: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if inPlate {
                if trimmed == "```" {
                    inPlate = false
                    parts.append(.plate(plates))
                    plates += 1
                }
            } else if trimmed.hasPrefix("```plate") {
                flush()
                inPlate = true
            } else {
                text.append(line)
            }
        }
        flush()
        return parts
    }

    var body: some View {
        if report.markdown.isEmpty {
            // 还没写出第一个字：Sofy 在想，下面几道纸面骨架先占着正文的位置（不转圈）。
            SofyWorking(text: String(localized: "正在把这件事写全，查到的都会放进来", comment: "卡片详情：详情报告还没写出第一个字时显示的一行"), lines: 4)
                .padding(.vertical, Space.row)
                .padding(.horizontal, textInset)
        } else {
            VStack(alignment: .leading, spacing: Space.group) {
                if report.done { listen.padding(.horizontal, textInset) }
                // 排成一篇文章（ReportArticle）：导语、编号的小节、引语、列表，图插在讲到它的那一节。
                ReportArticle(blocks: ArticleBlock.blocks(Self.parts(report.markdown)) { MarkdownBlock.parse(Self.citeLinks($0, sources: report.sources)) },
                              textInset: textInset) { index in
                    if let layout = plate(index) {
                        // 直接画在正文里，和字同一栏（不是一张张小卡）：图表、比分、视频、照片、地图。
                        ComposedCard(layout: layout, images: WireCard.mediaURLs((layout.assets ?? []).map(\.src)), full: true, bare: true)
                            .padding(.horizontal, textInset)
                            .transition(.opacity)
                    }
                }
                .opacity(report.done ? 1 : 0.92)
                if report.done, !report.sources.isEmpty { sources.padding(.horizontal, textInset) }
            }
            .animation(Motion.rise, value: report.done)
            .animation(Motion.rise, value: report.plates)
        }
    }

    /// 听这一篇：Sofy 用她的声音从头念（走路、做饭时看不了字），再点一下停。念的是正文，图、出处编号、表格不念。
    private var listen: some View {
        let text = Self.spoken(report.markdown)
        let voice = SofyVoice.shared
        let reading = voice.readingText == text && voice.state != .idle
        return Button {
            if reading { voice.stop() } else { voice.speak(text) }
        } label: {
            Label(reading ? String(localized: "停下", comment: "详情页顶上：正在念，点了停") : String(localized: "听 Sofy 念", comment: "详情页顶上：点了 Sofy 把这一篇念出来"),
                  systemImage: reading ? "stop.fill" : "speaker.wave.2.fill")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.ink)
                .padding(.horizontal, Space.card)
                .frame(height: Control.chip + 4)
                .glassSurface(in: .capsule)
        }
        .buttonStyle(PressableStyle())
    }

    /// 念出来的字：去掉图、表格、出处编号和 Markdown 记号，小标题自成一句。
    static func spoken(_ markdown: String) -> String {
        parts(markdown).compactMap { part -> String? in
            guard case .text(let text) = part else { return nil }
            return text.components(separatedBy: "\n")
                .filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("|") && !$0.hasPrefix("```") }
                .map { line in
                    line.replacing(/\[\d+(?:\s*[,，、]\s*\d+)*\]/, with: "")
                        .replacing(/^#{1,6}\s*/, with: "")
                        .replacing(/^\s*(?:[-*+]|\d+\.)\s+/, with: "")
                        .replacing(/[*_`>=]/, with: "")
                        .trimmingCharacters(in: .whitespaces)
                }
                .filter { !$0.isEmpty }
                .joined(separator: "\n")
        }
        .joined(separator: "\n\n")
    }

    /// 第几块图：后端排好的小卡面。还在取图、排不出来就是 nil。
    private func plate(_ index: Int) -> ComposedLayout? {
        guard report.plates.indices.contains(index), let value = report.plates[index] else { return nil }
        // 画的时候每次都会解：新版排版认不出是常事，记成 debug，这块图先不画。
        return reportLog.attempt("decode report plate", level: .debug) { try JSONDecoder().decode(ComposedLayout.self, from: JSONEncoder().encode(value)) }
    }

    private var sources: some View {
        VStack(alignment: .leading, spacing: Space.inline) {
            Hairline()
            Text("出处", comment: "卡片详情报告最后列参考来源的小标题")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.mute)
            ForEach(report.sources, id: \.n) { source in
                Link(destination: source.url) {
                    HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                        Text("\(source.n).").font(.footnote.monospacedDigit()).foregroundStyle(Color.mute)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(source.title).font(.subheadline).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                            HStack(spacing: Space.inline) {
                                if let site = source.site { Text(site) }
                                if let date = source.date { Text(date) }
                            }
                            .font(.caption)
                            .foregroundStyle(Color.mute)
                        }
                    }
                }
            }
        }
    }

    private static let superscripts: [Character] = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"]

    private static func superscript(_ n: Int) -> String {
        String(String(n).compactMap { $0.wholeNumberValue.map { superscripts[$0] } })
    }

    /// 正文里的 [1]、[2,5] 换成上标：有这个出处的写成链接，没有的（还在写、出处没到）只写上标。代码块里的不动。
    static func citeLinks(_ markdown: String, sources: [WireCardReport.Source]) -> String {
        let urls = Dictionary(sources.map { ($0.n, $0.url) }, uniquingKeysWith: { first, _ in first })
        var fenced = false
        return markdown.components(separatedBy: "\n").map { line -> String in
            if line.trimmingCharacters(in: .whitespaces).hasPrefix("```") { fenced.toggle() }
            if fenced { return line }
            // 连着的几个（[2][3]、[2,3]）算一串：前面一个极窄的空格，几个出处之间用逗号隔开。
            // 原文里号前的空格吃掉，极窄空格两边加 WORD JOINER，上标不会单独折到下一行行首（排版对照：「零成本」下一行是「¹。」）。
            return line.replacing(/[ \t]*(?:\[\d+(?:\s*[,，、]\s*\d+)*\](?!\())+/) { match in
                "\u{2060}\u{200A}\u{2060}" + String(match.0).split(whereSeparator: { ",，、[] ".contains($0) }).compactMap { Int($0) }.map { n in
                    urls[n].map { "[\(superscript(n))](\($0.absoluteString))" } ?? superscript(n)
                }.joined(separator: ",")
            }
        }.joined(separator: "\n")
    }
}
