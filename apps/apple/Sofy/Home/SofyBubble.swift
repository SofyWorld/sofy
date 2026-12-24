import SwiftUI
import SofyWire
import SofyCore

/// Sofy（或者故事里的主持人）说的话。像朋友发微信：一段话按空行拆成几条短气泡，连着排，
/// 连在一起的地方圆角收小，看得出是一口气说的。
struct SofyBubble: View {
    let blocks: [FeedItem.Block]
    var itemID: String?
    /// 他在这条上点的表情，贴在第一个气泡的右上角。
    var reaction: String?
    var onReact: ((String) -> Void)?
    var onReport: ((String) -> Void)?
    private let voice = SofyVoice.shared

    /// 拆成几条：Sofy 写的 Markdown 先按行认出小标题、段落和列表（ReplyMarkdown），空行就是另起一条；
    /// 标题和它后面的第一段放在一条里；列表、来源跟着前一条。
    private var messages: [[ReplyLine]] {
        var result: [[ReplyLine]] = []
        func add(_ line: ReplyLine, newBubble: Bool) {
            if newBubble || result.isEmpty { result.append([line]) } else { result[result.count - 1].append(line) }
        }
        for block in blocks {
            switch block {
            case .paragraph(let text):
                for part in ReplyMarkdown.parts(text) {
                    for (index, line) in part.enumerated() {
                        switch line {
                        case .heading:
                            add(line, newBubble: true)
                        case .paragraph:
                            let afterLoneHeading = result.last.map { $0.count == 1 && $0[0].isHeading } ?? false
                            add(line, newBubble: index == 0 && !afterLoneHeading)
                        default:
                            add(line, newBubble: false)
                        }
                    }
                }
            case .heading(let text):
                add(.heading(text), newBubble: true)
            case .numbered(let items):
                for (index, item) in items.enumerated() { add(.numbered("\(index + 1)", item), newBubble: false) }
            case .source(let symbol, let title):
                add(.source(symbol: symbol, title: title), newBubble: false)
            }
        }
        return result
    }

    var body: some View {
        let messages = messages
        let whole = Self.wholeText(messages)
        // "听一下"念的就是这一整段时，跟着念到的位置逐字由灰变黑。语音对话里边出字边念的那条按 id 认。
        let reading = voice.readingText == whole || (itemID != nil && voice.readingItemID == itemID)
        let offsets = reading ? Self.lineOffsets(messages, in: whole) : [:]
        // 胶囊和点气泡停只给"听一下"：语音对话里停在底部那一条上，不再多一处。
        let showsControls = reading && voice.readingItemID == nil
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(messages.enumerated()), id: \.offset) { index, message in
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(message.enumerated()), id: \.offset) { lineIndex, line in
                        lineView(line, spokenUpTo: offsets[LinePosition(message: index, line: lineIndex)].map { voice.spokenCount - $0 })
                            .padding(.top, topSpacing(message, lineIndex))
                    }
                }
                .foregroundStyle(Color.ink)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color.panel, in: UnevenRoundedRectangle(
                    topLeadingRadius: index == 0 ? Radius.bubble : Radius.bubbleJoin,
                    bottomLeadingRadius: index == messages.count - 1 ? Radius.bubble : Radius.bubbleJoin,
                    bottomTrailingRadius: Radius.bubble,
                    topTrailingRadius: Radius.bubble,
                    style: .continuous
                ))
                .contentShape(.contextMenuPreview, .rect(cornerRadius: Radius.bubble, style: .continuous))
                // 长按一条：点个表情、复制按着的这一条、听 Sofy 这一整段。
                .contextMenu {
                    MessageMenu(text: Self.plainText(message), spoken: whole, reaction: reaction, onReact: onReact,
                                onReport: onReport.map { report in { report(Self.plainText(message)) } })
                }
                .overlay(alignment: .topTrailing) {
                    if index == 0, let reaction {
                        ReactionBadge(emoji: reaction, byYou: true)
                            .offset(x: 10, y: -14)
                            .transition(.scale(scale: 0.4, anchor: .bottomLeading).combined(with: .opacity))
                    }
                }
                .onTapGesture { if showsControls { voice.stop() } }
                .transition(.feedInsert)
            }
            if showsControls {
                VoicePlaybackPill(voice: voice)
                    .padding(.top, 5)
                    .transition(.opacity.combined(with: .scale(scale: 0.9, anchor: .topLeading)))
            }
        }
        // 点了表情给角标让出位置，不压到上一条。
        .padding(.top, reaction == nil ? 0 : 12)
        .animation(Motion.quick, value: showsControls)
        .animation(Motion.pop, value: reaction)
    }

    private struct LinePosition: Hashable {
        let message: Int
        let line: Int
    }

    /// 每一行的字在整段字里从第几个字开始（和 plainText 拼法一致，按顺序往后找）。
    private static func lineOffsets(_ messages: [[ReplyLine]], in whole: String) -> [LinePosition: Int] {
        var result: [LinePosition: Int] = [:]
        var cursor = whole.startIndex
        for (messageIndex, message) in messages.enumerated() {
            for (lineIndex, line) in message.enumerated() {
                guard let markdown = line.markdown else { continue }
                let plain = ReplyMarkdown.plainInline(markdown)
                guard let found = whole.range(of: plain, range: cursor..<whole.endIndex) else { continue }
                result[LinePosition(message: messageIndex, line: lineIndex)] = whole.distance(from: whole.startIndex, to: found.lowerBound)
                cursor = found.upperBound
            }
        }
        return result
    }

    /// 一行字：行内的加粗、高亮渲染好；在跟读时，念过的字是正文颜色，没念到的灰着。
    private static func styled(_ markdown: String, emphasis: Bool = true, spokenUpTo spoken: Int?) -> Text {
        var attributed = ReplyMarkdown.inline(markdown, emphasis: emphasis)
        if let spoken, spoken < attributed.characters.count {
            let start = attributed.characters.index(attributed.startIndex, offsetBy: max(spoken, 0))
            attributed[start..<attributed.endIndex].foregroundColor = Color.mute
        }
        return ReplyMarkdown.text(attributed)
    }

    /// 复制、念用的纯文本：一条里的行换行连着，条与条之间空一行；列表带上记号。
    private static func plainText(_ message: [ReplyLine]) -> String {
        message.map(\.plain).joined(separator: "\n")
    }

    private static func wholeText(_ messages: [[ReplyLine]]) -> String {
        messages.map { plainText($0) }.joined(separator: "\n\n")
    }

    @ViewBuilder
    private func lineView(_ line: ReplyLine, spokenUpTo spoken: Int?) -> some View {
        switch line {
        case .heading(let text):
            // 小标题用宋体（设计系统里宋体管标题），比正文大一点点，不抢气泡。
            Self.styled(text, emphasis: false, spokenUpTo: spoken)
                .font(.faceTitle)
                .lineSpacing(3)
        case .paragraph(let text):
            Self.styled(text, spokenUpTo: spoken).textRenderer(MarkerRenderer()).bubbleText()
        case .bullet(let text):
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text("•").foregroundStyle(Color.mute)
                Self.styled(text, spokenUpTo: spoken).textRenderer(MarkerRenderer())
                    .fixedSize(horizontal: false, vertical: true)
            }
            .bubbleText()
        case .numbered(let number, let text):
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(verbatim: "\(number).").monospacedDigit().foregroundStyle(Color.mute)
                Self.styled(text, spokenUpTo: spoken).textRenderer(MarkerRenderer())
                    .fixedSize(horizontal: false, vertical: true)
            }
            .bubbleText()
        case .source(let symbol, let title):
            HStack(spacing: 6) {
                Image(systemName: symbol)
                    .sofyText(.caption)
                Text(title)
                    .font(.body15)
                    .underline(color: Color.line)
            }
        }
    }

    private func topSpacing(_ message: [ReplyLine], _ index: Int) -> CGFloat {
        guard index > 0 else { return 0 }
        switch (message[index - 1], message[index]) {
        case (_, .heading): return 14
        case (.heading, _): return 6
        case (.bullet, .bullet), (.numbered, .numbered): return 3
        case (_, .bullet), (_, .numbered), (.bullet, _), (.numbered, _), (_, .source): return 6
        default: return 4
        }
    }
}

/// Sofy 在他那条上点的表情：贴在气泡左上角的小圆片，像朋友在消息上点了一下。
struct ReactionBadge: View {
    let emoji: String
    /// 谁点的（你还是 Sofy），读屏用。
    let byYou: Bool

    var body: some View {
        Text(emoji)
            .font(.emojiBadge)
            .frame(width: 30, height: 30)
            .background(Color.card, in: .circle)
            .overlay(Circle().strokeBorder(Color.line, lineWidth: 0.5))
            .shadow(color: .black.opacity(0.08), radius: 4, y: 1)
            .accessibilityLabel(byYou ? Text("你回应了 \(emoji)") : Text("Sofy 回应了 \(emoji)"))
    }
}
