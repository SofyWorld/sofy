import SwiftUI
import SofyWire
import SofyCore

/// Sofy 正在打字：和它的气泡一样的底色，三个点依次轻轻亮起来。出字的时候这一条换成真正的气泡。
/// 回话失败时跟在他那句话底下：一行小字加重试，靠右，和他的气泡对齐。
struct RetryRow: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Image(systemName: "exclamationmark.circle")
                Text("没回上来，点一下重试")
            }
            .font(.small14.weight(.medium))
            .foregroundStyle(Color.mute)
            .padding(.vertical, 4)
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

struct TypingBubble: View {
    /// Sofy 在先想一想再回。界面上不写字，顶上的 Sofy 会换成想事情的样子，这里只给读屏用。
    var thinking = false

    var body: some View {
        TimelineView(.animation) { timeline in
            let time = timeline.date.timeIntervalSinceReferenceDate
            HStack(spacing: 5) {
                ForEach(0..<3, id: \.self) { index in
                    let phase = (sin((time * 2 * .pi / 1.2) - Double(index) * 0.9) + 1) / 2
                    Circle()
                        .fill(Color.ink.opacity(Fill.skeletonLow + Fill.skeletonSwing * phase))
                        .frame(width: 7, height: 7)
                        .offset(y: -2.5 * phase)
                }
            }
            .padding(.horizontal, 16)
            .frame(height: 42)
            .background(Color.panel, in: .rect(cornerRadius: Radius.bubble, style: .continuous))
        }
        .accessibilityLabel(thinking ? Text("Sofy 在想") : Text("Sofy 正在输入"))
    }
}

/// 对话流的间距分三档：同一个人连着说 3；气泡和它带出来的卡片、选项 8；换人说话 24。
func feedGap(at index: Int, in items: [FeedItem]) -> CGFloat {
    guard index > 0 else { return 0 }
    if feedSpeakerChanged(at: index, in: items) { return 21 }
    switch items[index].kind {
    case .choices, .card, .draft, .document, .invite: return 5
    default: return 0
    }
}

/// 冷启动时中间的 Sofy 和问候。
struct ColdStartGreeting: View {
    let mood: SofyMood

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<11: String(localized: "早", comment: "冷启动问候：早上 5–11 点")
        case 11..<14: String(localized: "中午好", comment: "冷启动问候：11–14 点")
        case 14..<18: String(localized: "下午好", comment: "冷启动问候：14–18 点")
        default: String(localized: "晚上好", comment: "冷启动问候：18 点到凌晨 5 点")
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            SofyView(mood: mood)
                .frame(width: 110)
            Text(greeting)
                .sofyText(.pageTitle)
                .padding(.top, Space.card)
            Text("最近有什么想搞定的事？")
                .font(.small14)
                .lineSpacing(4)
                .multilineTextAlignment(.center)
                .foregroundStyle(Color.mute)
                .padding(.top, Space.inline)
        }
        .frame(maxWidth: .infinity)
    }
}

/// 换人说话时多空一点。首页和世界模块的对话流共用。
func feedSpeakerChanged(at index: Int, in items: [FeedItem]) -> Bool {
    guard index > 0, let speaker = items[index].speaker else { return false }
    let previous = items[..<index].last(where: { $0.speaker != nil })?.speaker
    return previous != nil && previous != speaker
}

/// 老用户冷启动、本机还没存过对话时，服务端那一页到之前对话区摆的占位：几条灰色的气泡，轻轻地呼吸，
/// 一句文案都不写。形状照着真对话排，换成真内容时不跳。
struct FeedSkeleton: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// 一行占位：谁说的、多宽、几行。
    private static let rows: [(mine: Bool, width: CGFloat, lines: Int)] = [
        (true, 0.46, 1),
        (false, 0.78, 3),
        (false, 0.52, 1),
        (true, 0.62, 2),
        (false, 0.70, 2),
    ]

    var body: some View {
        TimelineView(.animation(paused: reduceMotion)) { timeline in
            let phase = reduceMotion ? 0.5 : (sin(timeline.date.timeIntervalSinceReferenceDate * 2 * .pi / 1.6) + 1) / 2
            GeometryReader { proxy in
                VStack(spacing: 0) {
                    ForEach(Array(Self.rows.enumerated()), id: \.offset) { index, row in
                        bubble(lines: row.lines)
                            .frame(width: proxy.size.width * row.width)
                            .frame(maxWidth: .infinity, alignment: row.mine ? .trailing : .leading)
                            .padding(.top, index > 0 && Self.rows[index - 1].mine != row.mine ? 21 : (index > 0 ? 3 : 0))
                    }
                }
            }
            .frame(height: 300)
            .opacity(0.55 + 0.45 * phase)
        }
        .accessibilityElement()
        .accessibilityLabel("正在载入对话")
    }

    private func bubble(lines: Int) -> some View {
        RoundedRectangle(cornerRadius: Radius.bubble, style: .continuous)
            .fill(Color.panel)
            .frame(height: 20 + CGFloat(lines) * 22)
    }
}

/// 对话最上面：还有更早的就留一小块地方，正在取时是一只在想的小 Sofy（不转圈）。翻到这里由 HomeView 去要下一页。
struct OlderPageLoader: View {
    let loading: Bool

    var body: some View {
        SofyWorking(lines: 0)
            .fixedSize()
            .opacity(loading ? 1 : 0)
            .frame(maxWidth: .infinity)
            .frame(height: 44)
            .accessibilityHidden(!loading)
    }
}
