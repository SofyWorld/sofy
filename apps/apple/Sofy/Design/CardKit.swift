import EventKit
#if canImport(EventKitUI)
import EventKitUI
#endif
import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// Sofy 的卡片组件（AUI）。
/// 卡片只有两种：图卡（问一个问题，画一张图回答，图里只有一个主角）和事卡（到点要做的一件事，铺任务色）。
/// 模型照旧发标题、详情、内容块和按钮，这里按内容块读出该画哪种卡、哪张图（CardAnatomy），数据格式不变。
/// 卡片是预览：每种内容在卡片上有上限，多出来的折起来，整张卡点开是不折叠的详情页。

// MARK: 颜色

extension Color {
    /// 旧名字：序号、没选中的标签，现在就是灰字。
    static let faint = mute
    /// 旧名字：卡片里的正文，现在是第二级的墨色。
    static let inkSoft = ink2
    /// 纸是实物，深色模式下也是纸的颜色。
    static let paper = Color(light: 0xFFFFFF, dark: 0xF4F3EF)
    static let stickerRed = Color(light: 0xD9442E, dark: 0xD9442E)
}

// MARK: 底板

/// 卡片在哪：对话里是折叠后的预览，详情页里不折叠。
enum CardContext {
    case chat, detail

    var folded: Bool { self != .detail }

    /// 卡面的装饰预算按哪个位置给（CardPlacement）。
    var placement: CardPlacement {
        switch self {
        case .chat: .chat
        case .detail: .detail
        }
    }
}

/// 卡片的底板：卡片色、圆角 32，靠贴身的接触影加一层往正下方落的软影子浮起来，上沿一道亮线（Depth.swift 的 SurfaceBackground）。
/// 软影子用"缩进 14 的同形状投影"，压在卡片下面看不见本身。阴影只投在不动的底板上，里面有动画时不用每帧重算。
struct CardBackground: View {
    var cornerRadius: CGFloat = Radius.card
    /// 贴着页面，或者正被拿起来。
    var height: Height = .flush

    var body: some View {
        SurfaceBackground(cornerRadius: cornerRadius, height: height)
    }
}

/// 卡片的关键数字：宋体 44，带单位，后面一句灰字比较（「比其他天少 2.3」）。只在有一个焦点数值时出现。
struct KeyFigure: Equatable {
    var value: String
    var unit: String?
    var note: String?
}

/// 所有卡片共用的骨架，五个区顺序固定、每个都可以没有：
/// 眉（形状名，右边全屏按钮）→ 标题（宋体 20，最多两行，写的是问题）→ 关键数字 → 画布 → 脚（最多两个胶囊）。
/// 卡片四边留 12，画布贴着这 12 铺满、圆角 20；字再往里缩，离卡边 20。区与区之间 12，眉到标题 8。
/// 内容里用 `.cardCanvas()` 标出来的是画布，铺满；其余的是字，自动缩进。
/// 内容的第一块或最后一块自带上下 12 的行（列表、时间行、事实、步骤、「还有 N 件」）贴着卡边时，眼睛看到的仍是 20。
struct CardShell<Content: View, Actions: View>: View {
    var eyebrow: String?
    var title: String?
    var detail: String?
    var key: KeyFigure?
    var context: CardContext = .chat
    /// 说明：13 号灰字一行（更新时间、来源）。
    var meta: String?
    /// 眉右边的全屏按钮。
    var onExpand: (() -> Void)?
    @ViewBuilder var content: Content
    @ViewBuilder var actions: Actions

    private var hasHeader: Bool { eyebrow != nil || title != nil || detail != nil || key != nil }
    private let textInset = CardMetrics.textInset - CardMetrics.padding

    var body: some View {
        // 某个区没有时（内容为空、没有按钮），这个区连同它上面的间距一起不占地方。
        Group(subviews: actions) { actionViews in
            Group(subviews: content) { bodyViews in
                let firstIsCanvas = bodyViews.first?.containerValues.cardCanvas ?? false
                let lastIsCanvas = bodyViews.last?.containerValues.cardCanvas ?? false
                let trimsTop = !hasHeader && (bodyViews.first?.containerValues.paddedRowEdge ?? false)
                let endsWithBody = meta == nil && actionViews.isEmpty
                let trimsBottom = endsWithBody && (bodyViews.last?.containerValues.paddedRowEdge ?? false)
                VStack(alignment: .leading, spacing: CardMetrics.zoneGap) {
                    if hasHeader {
                        header.padding(.horizontal, textInset)
                    }
                    if !bodyViews.isEmpty {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(bodyViews) { view in
                                if view.containerValues.cardCanvas {
                                    view
                                } else {
                                    view.padding(.horizontal, textInset)
                                }
                            }
                        }
                        // 自带 12 的行贴着卡边：12 + 12 − 4 = 20。
                        .padding(.top, trimsTop ? -Space.pair : 0)
                        .padding(.bottom, trimsBottom ? -Space.pair : 0)
                    }
                    if let meta {
                        Text(meta)
                            .sofyText(.caption)
                            .padding(.horizontal, textInset)
                    }
                    if !actionViews.isEmpty {
                        VStack(alignment: .leading, spacing: 0) { actionViews }
                            .padding(.horizontal, textInset)
                    }
                }
                // 字贴着卡边时再缩 8，凑够 20；画布贴边时就是 12。
                .padding(.top, hasHeader ? textInset : (bodyViews.isEmpty || firstIsCanvas || trimsTop ? 0 : textInset))
                .padding(.bottom, endsWithBody ? (lastIsCanvas || trimsBottom || bodyViews.isEmpty ? 0 : textInset) : textInset)
            }
        }
        // 卡片永远按内容的完整高度排：被外面压矮时，里面的行会往上溢出、压到标题上。
        .fixedSize(horizontal: false, vertical: true)
        .padding(CardMetrics.padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { CardBackground() }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            if eyebrow != nil || onExpand != nil {
                HStack(spacing: Space.inline) {
                    if let eyebrow {
                        Text(eyebrow)
                            .sofyText(.eyebrow)
                    }
                    Spacer(minLength: 0)
                    if let onExpand, context.folded {
                        ExpandButton(action: onExpand)
                    }
                }
                .frame(minHeight: onExpand != nil && context.folded ? CardMetrics.cornerButton : nil)
            }
            if let title {
                Text(title)
                    .font(context == .detail ? .pageTitle : .cardHeadline)
                    .foregroundStyle(Color.ink)
                    .lineLimit(context.folded ? 2 : nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, eyebrow != nil || onExpand != nil ? CardMetrics.eyebrowGap : 0)
            }
            if let detail {
                Text(detail)
                    .font(.small14)
                    .lineSpacing(2)
                    .foregroundStyle(Color.mute)
                    .lineLimit(context.folded ? 2 : nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Space.pair)
            }
            if let key {
                KeyFigureView(figure: key)
                    .padding(.top, title != nil || detail != nil ? CardMetrics.zoneGap : CardMetrics.eyebrowGap)
            }
        }
    }
}

extension CardShell where Actions == EmptyView {
    init(eyebrow: String? = nil, title: String?, detail: String? = nil, key: KeyFigure? = nil, context: CardContext = .chat,
         meta: String? = nil, @ViewBuilder content: () -> Content) {
        self.init(eyebrow: eyebrow, title: title, detail: detail, key: key, context: context, meta: meta, content: content, actions: { EmptyView() })
    }
}

extension CardShell where Content == EmptyView, Actions == EmptyView {
    init(eyebrow: String? = nil, title: String?, detail: String? = nil, context: CardContext = .chat, meta: String? = nil) {
        self.init(eyebrow: eyebrow, title: title, detail: detail, context: context, meta: meta, content: { EmptyView() }, actions: { EmptyView() })
    }
}

/// 眉右边 28 的全屏按钮。
private struct ExpandButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "arrow.up.left.and.arrow.down.right")
                .font(.glyph(.small))
                .foregroundStyle(Color.ink2)
                .frame(width: CardMetrics.cornerButton, height: CardMetrics.cornerButton)
                .background(Circle().fill(Color.panel))
                .contentShape(.circle)
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel("全屏看")
    }
}

/// 关键数字：宋体 44 + 单位 15 + 一句灰字。
struct KeyFigureView: View {
    let figure: KeyFigure

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.pair) {
            Text(figure.value)
                .font(.keyNumber)
                .monospacedDigit()
                .foregroundStyle(Color.ink)
                .contentTransition(.numericText())
            if let unit = figure.unit {
                Text(unit).font(.body15.weight(.medium)).foregroundStyle(Color.ink2)
            }
            if let note = figure.note {
                Text(note)
                    .sofyText(.caption)
                    .lineLimit(1)
                    .padding(.leading, Space.inline)
            }
        }
    }
}

extension ContainerValues {
    /// 这一块的首尾是自带上下 12 的行。放进卡片骨架里贴着卡边时，CardShell 把多出来的让给卡片内边距。
    @Entry var paddedRowEdge = false
    /// 这一块是画布：在卡片里铺满（只留卡片的 12），不跟字一起缩进。
    @Entry var cardCanvas = false
}

extension View {
    /// 标出这一块首尾是自带上下 12 的行，见 CardShell。
    func paddedRowEdge() -> some View {
        containerValue(\.paddedRowEdge, true)
    }

    /// 标出这一块是画布，见 CardShell。
    func cardCanvas() -> some View {
        containerValue(\.cardCanvas, true)
    }

    /// 不在 CardShell 里、自己画底板的一串行：首尾两行的 12 让给底板的内边距。
    func trimsRowPadding() -> some View {
        padding(.vertical, -Space.row)
    }
}
