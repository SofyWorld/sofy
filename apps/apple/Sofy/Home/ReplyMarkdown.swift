import SwiftUI
import os
import SofyWire
import SofyLog

private let feedLog = Logger.sofy("feed")

// MARK: Sofy 回话里的 Markdown

/// 气泡里的一行。Sofy 回话里的 Markdown 只认这几样：小标题、段落、列表；行内认加粗、==高亮==、`代码`。
enum ReplyLine: Equatable {
    case heading(String)
    case paragraph(String)
    case bullet(String)
    case numbered(String, String)
    case source(symbol: String, title: String)

    var isHeading: Bool {
        if case .heading = self { true } else { false }
    }

    /// 这一行要渲染的字（还带着行内记号）。来源没有。
    var markdown: String? {
        switch self {
        case .heading(let text), .paragraph(let text), .bullet(let text), .numbered(_, let text): text
        case .source: nil
        }
    }

    /// 复制、念出来的字：去掉行内记号，列表带上 "- " 和序号。
    var plain: String {
        switch self {
        case .heading(let text), .paragraph(let text): ReplyMarkdown.plainInline(text)
        case .bullet(let text): "- " + ReplyMarkdown.plainInline(text)
        case .numbered(let number, let text): "\(number). " + ReplyMarkdown.plainInline(text)
        case .source(_, let title): title
        }
    }
}

enum ReplyMarkdown {
    /// 按空行拆成几块，每块按行认出小标题、段落、列表项。流式中途只出来一个 "#"、"-" 的行先不显示。
    static func parts(_ text: String) -> [[ReplyLine]] {
        text.components(separatedBy: "\n\n").compactMap { part in
            var lines: [ReplyLine] = []
            for raw in part.components(separatedBy: "\n") {
                let line = raw.trimmingCharacters(in: .whitespaces)
                if line.isEmpty || line.wholeMatch(of: /(-{3,}|\*{3,}|_{3,})/) != nil { continue }
                if let match = line.wholeMatch(of: /#{1,6}(?:\s+(.*))?/) {
                    if let title = match.1, !title.isEmpty { lines.append(.heading(String(title))) }
                } else if let match = line.wholeMatch(of: /[-*•](?:\s+(.*))?/) {
                    if let item = match.1, !item.isEmpty { lines.append(.bullet(String(item))) }
                } else if let match = line.wholeMatch(of: /(\d{1,2})(?:[.．](?:\s+(.*))?|[、）)]\s*(.*))/) {
                    if let item = match.2 ?? match.3, !item.isEmpty { lines.append(.numbered(String(match.1), String(item))) }
                } else {
                    let text = line.hasPrefix(">") ? String(line.drop(while: { $0 == ">" || $0 == " " })) : line
                    if case .paragraph(let previous) = lines.last {
                        lines[lines.count - 1] = .paragraph(previous + "\n" + text)
                    } else {
                        lines.append(.paragraph(text))
                    }
                }
            }
            return lines.isEmpty ? nil : lines
        }
    }

    /// 整段 Markdown 念出来的字（语音对话边出字边念用）：行记号和行内记号都去掉。
    static func plain(_ text: String) -> String {
        parts(text).joined().map { line in line.markdown.map(plainInline) ?? line.plain }.joined(separator: "\n")
    }

    static func plainInline(_ text: String) -> String {
        String(inline(text, emphasis: false).characters)
    }

    /// 行内 Markdown 渲染成样式，不让星号露在气泡里。中文不用粗体（发闷），加粗是半粗；
    /// ==高亮== 是一句里最要紧的那几个字：半粗，字的下半截被荧光笔划一道（MarkerRenderer）。斜体不认（中文斜体是硬掰的）。
    /// 流式中途加粗、高亮还没闭合时，先把落单的记号藏起来，等闭合了再变样式。
    static func inline(_ text: String, emphasis: Bool = true) -> AttributedString {
        var source = text.replacing(/==([^=\[\]\n]+?)==/) { "^[\($0.1)](sofyMark: true)" }
        // **加粗** 自己配对，不交给 CommonMark：它的左右边界规则是按英文定的，记号贴着中文标点（「**“引号”**的」「**90 分钟。**一个」）
        // 就不认，星号原样露在气泡里。模型为了躲这个常在记号外加空格，中文里又多出空当。
        source = source.replacing(/\*\*([^*\[\]\n]+?)\*\*/) { "^[\($0.1)](sofyStrong: true)" }
        for marker in ["**", "=="] where source.components(separatedBy: marker).count % 2 == 0 {
            if let range = source.range(of: marker, options: .backwards) { source.removeSubrange(range) }
        }
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        // 解不开的（半截的记号）就照原文显示；画的时候每次都会解，记成 debug。
        guard var attributed = feedLog.attempt("parse reply markdown", level: .debug, {
            try AttributedString(markdown: source, including: AttributeScopes.SofyReplyAttributes.self, options: options)
        }) else {
            return AttributedString(text)
        }
        for (intent, range) in attributed.runs[\.inlinePresentationIntent] {
            guard let intent else { continue }
            if emphasis, intent.contains(.stronglyEmphasized) { attributed[range].font = .callout.weight(.semibold) }
            let kept = intent.subtracting([.stronglyEmphasized, .emphasized])
            attributed[range].inlinePresentationIntent = kept.isEmpty ? nil : kept
        }
        for (strong, range) in attributed.runs[SofyStrongKey.self] where strong == true {
            if emphasis { attributed[range].font = .callout.weight(.semibold) }
            attributed[range][SofyStrongKey.self] = nil
        }
        for (marked, range) in attributed.runs[SofyMarkKey.self] where marked == true {
            if emphasis {
                attributed[range].font = .callout.weight(.semibold)
            } else {
                attributed[range][SofyMarkKey.self] = nil
            }
        }
        return attributed
    }

    /// 渲染成 Text：荧光笔那几段挂上 MarkerStroke，交给 MarkerRenderer 在字底下画一笔。
    static func text(_ attributed: AttributedString) -> Text {
        var result = Text(verbatim: "")
        for (marked, range) in attributed.runs[SofyMarkKey.self] {
            let piece = AttributedString(attributed[range])
            let segment = marked == true
                ? Text(piece).customAttribute(MarkerStroke(tone: MarkerStroke.tone(for: String(piece.characters))))
                : Text(piece)
            // 手搭插值，不写成字面量：Text("\(a)\(b)") 会在字符串表里多出一条 "%@%@" 的空键。
            var joined = LocalizedStringKey.StringInterpolation(literalCapacity: 0, interpolationCount: 2)
            joined.appendInterpolation(result)
            joined.appendInterpolation(segment)
            result = Text(LocalizedStringKey(stringInterpolation: joined))
        }
        return result
    }
}

/// **加粗** 在解析时先写成 ^[字](sofyStrong: true)，解析完换成半粗。
enum SofyStrongKey: CodableAttributedStringKey, MarkdownDecodableAttributedStringKey {
    typealias Value = Bool
    static var name: String { "sofyStrong" }
}

/// ==高亮== 在解析时先写成 ^[字](sofyMark: true)，解析完换成样式。
enum SofyMarkKey: CodableAttributedStringKey, MarkdownDecodableAttributedStringKey {
    typealias Value = Bool
    static var name: String { "sofyMark" }
}

extension AttributeScopes {
    struct SofyReplyAttributes: AttributeScope {
        let sofyMark: SofyMarkKey
        let sofyStrong: SofyStrongKey
        let foundation: FoundationAttributes
    }
}

// MARK: 荧光笔

/// 荧光笔划过的那几个字用哪支笔。颜色从五个任务色（克莱因蓝、镉朱、群青紫、铬黄、翡翠）里挑，
/// 按这几个字算，同一句话每次都是同一支笔，不会一刷新就换色。
struct MarkerStroke: TextAttribute {
    let tone: TaskTone

    static func tone(for text: String) -> TaskTone {
        let sum = text.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }
        return TaskTone.allCases[sum % TaskTone.allCases.count]
    }

    /// 颜料本身很浓，压在字底下要淡一些才看得清字；铬黄本来就浅，可以给足。
    var opacity: Double { tone == .life ? 0.5 : 0.24 }
}

/// 在荧光笔那几个字底下画一笔：只划下半截，起笔圆、收笔斜着拖出去，上沿微微起伏，像真的马克笔拖过去，不是方方正正的底色。
/// 一段字折行时每行各画一笔。先画笔触再画字，笔触压在字下面。
struct MarkerRenderer: TextRenderer {
    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        for line in layout {
            for run in line {
                guard let stroke = run[MarkerStroke.self] else { continue }
                let bounds = run.typographicBounds
                let rect = bounds.rect
                let baseline = rect.minY + bounds.ascent
                let color = stroke.tone.color
                context.fill(Self.stroke(in: rect, baseline: baseline, ascent: bounds.ascent), with: .color(color.opacity(stroke.opacity)))
                // 笔里墨不匀：中段再轻轻叠一层，颜色有深浅。
                context.fill(Self.stroke(in: rect.insetBy(dx: rect.width * 0.18, dy: 0), baseline: baseline, ascent: bounds.ascent, seed: 7), with: .color(color.opacity(stroke.opacity * 0.35)))
            }
        }
        for line in layout { context.draw(line) }
    }

    static func stroke(in rect: CGRect, baseline: CGFloat, ascent: CGFloat, seed: Double = 0) -> Path {
        // 同一处每次画得一样：抖动只跟位置有关。
        let base = rect.minX * 0.37 + rect.minY * 1.91 + seed
        func wobble(_ index: Double) -> CGFloat {
            CGFloat((sin(base * 12.9898 + index * 78.233) * 43758.5453).truncatingRemainder(dividingBy: 1))
        }
        // 只盖字的下半截：从字高一半往下，压过基线一点点。
        let top = baseline - ascent * 0.5
        let bottom = baseline + ascent * 0.26
        let left = rect.minX - 2
        let right = rect.maxX + 3
        let middle = (left + right) / 2
        // 笔是斜着拿的：右端比左端低一点。
        let tilt = min(rect.width * 0.012, 1.5)
        var path = Path()
        path.move(to: CGPoint(x: left + 2, y: bottom - 1 + wobble(1)))
        path.addQuadCurve(to: CGPoint(x: left + 1, y: top + 1 + wobble(2)), control: CGPoint(x: left - 2, y: (top + bottom) / 2))
        path.addQuadCurve(to: CGPoint(x: right - 1, y: top + tilt + wobble(3)), control: CGPoint(x: middle, y: top - 1.5 + wobble(4) * 2))
        path.addLine(to: CGPoint(x: right + 1.5, y: top + (bottom - top) * 0.35 + tilt))
        path.addLine(to: CGPoint(x: right - 3, y: bottom + tilt + wobble(5)))
        path.addQuadCurve(to: CGPoint(x: left + 2, y: bottom - 1 + wobble(1)), control: CGPoint(x: middle, y: bottom + 1 + wobble(6) * 2))
        path.closeSubpath()
        return path
    }
}
