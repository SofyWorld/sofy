import SwiftUI
import WidgetKit

/// 桌面上的 Sofy：今天页最前面那几张卡，原样搬到桌面。
/// 小号就是一张卡，铺满整块；中号是今天页的一排两张，大号是两排四张，像今天页一样各歪一点、一高一低。
/// 卡面是 App 画好的图（WidgetCardRenderer 用今天页同一个 ThingCardView 画），所以 167 种样子、照片、图表、黏土物件都和 App 里一样；
/// 放不下的每分钟换下一批（SnapshotTimeline）。点一张卡进 App，推开今天里这张的详情。
/// 锁屏上只有字：卡的标题和左下角那句。
struct NowWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetStore.Kind.now, provider: SnapshotProvider()) { entry in
            NowWidgetView(entry: entry)
        }
        .configurationDisplayName(WidgetCopy.nowName)
        .description(WidgetCopy.nowDescription)
        // 小号整块就是那张卡，系统留的边由这里自己排。
        .contentMarginsDisabled()
        #if os(iOS)
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
        #else
        // Mac 没有锁屏小组件，桌面和通知中心只有这三种。
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        #endif
    }
}

enum NowWidgetLayout {
    /// 中号、大号里卡和卡、卡和边之间：和今天页两张卡之间一样宽（Space.row），四周多留一点给歪出去的角。
    static let gap: CGFloat = Space.row
    static let margin: CGFloat = Space.card
    /// 今天页每一排的歪法和高低（ThingGrid）：左 2°、右 -1.5°，下一排反过来；上下各错一点。
    static let tilts: [(left: Double, right: Double)] = [(2, -1.5), (-1.5, 2)]
    static let lift: CGFloat = 3
}

struct NowWidgetView: View {
    let entry: SnapshotEntry
    /// 不在桌面上画（Mac 菜单栏）时直接给尺寸；放在桌面上时是 nil，跟着系统走。
    var fixedFamily: WidgetFamily?
    @Environment(\.widgetFamily) private var systemFamily
    private var family: WidgetFamily { fixedFamily ?? systemFamily }

    var body: some View {
        let cards = entry.cards(SnapshotTimeline.capacity(family))
        Group {
            switch family {
            #if os(iOS)
            case .accessoryInline: NowInline(card: cards.first, hasTalked: entry.snapshot.hasTalked)
            case .accessoryRectangular: NowRectangular(card: cards.first, hasTalked: entry.snapshot.hasTalked)
            case .accessoryCircular: NowCircular()
            #endif
            default:
                if cards.isEmpty {
                    NowWidgetEmpty(hasTalked: entry.snapshot.hasTalked, size: family == .systemSmall ? .small : .wide)
                        .padding(NowWidgetLayout.margin)
                        .widgetURL(WidgetLink.chat)
                        .widgetBackground { Color.card }
                } else if family == .systemSmall, let card = cards.first {
                    // 一张卡铺满整块，圆角交给系统裁；卡四角露出来的那一点是卡自己的底色。
                    WidgetCardImage(card: card)
                        .widgetURL(WidgetLink.card(card.id))
                        .widgetBackground { card.ground.color }
                } else {
                    NowGrid(cards: cards, rows: family == .systemMedium ? 1 : 2)
                        .widgetURL(WidgetLink.today)
                        .widgetBackground { Color.canvas }
                }
            }
        }
        // 换一批时整块从下往上推上来，看着是翻到下一页。
        .id(cards.map(\.id))
        .transition(.push(from: .bottom))
    }
}

/// App 画好的一张卡面：浅色、深色各一张，跟着系统换。图还没画好（刚装、刚换了卡）时先铺卡的底色。
struct WidgetCardImage: View {
    let card: WidgetSnapshot.Card
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let name = colorScheme == .dark ? card.dark : card.light
        Group {
            if let url = WidgetStore.cardURL(name), let image = UIImage(contentsOfFile: url.path) {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    // 着色、透明的主屏幕上照片和底色压成灰阶，跟着系统的色调，不整块糊成一片。
                    .widgetAccentedRenderingMode(.accentedDesaturated)
                    .scaledToFill()
            } else {
                card.ground.color
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipped()
        .accessibilityElement()
        .accessibilityLabel(Text(verbatim: [card.title, card.label].compactMap { $0 }.joined(separator: "\n")))
    }
}

/// 中号一排两张、大号两排四张：每张是正方形，和今天页一样一左一右各歪一点、一高一低。每张单独点得进去。
private struct NowGrid: View {
    let cards: [WidgetSnapshot.Card]
    let rows: Int

    var body: some View {
        GeometryReader { proxy in
            let gap = NowWidgetLayout.gap
            let margin = NowWidgetLayout.margin
            let side = min((proxy.size.width - margin * 2 - gap) / 2,
                           (proxy.size.height - margin * 2 - gap * CGFloat(rows - 1)) / CGFloat(rows))
            VStack(spacing: gap) {
                ForEach(0..<rows, id: \.self) { row in
                    let tilt = NowWidgetLayout.tilts[row % NowWidgetLayout.tilts.count]
                    HStack(spacing: gap) {
                        tile(at: row * 2, side: side, tilt: tilt.left, lift: NowWidgetLayout.lift)
                        tile(at: row * 2 + 1, side: side, tilt: tilt.right, lift: -NowWidgetLayout.lift)
                    }
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
    }

    @ViewBuilder private func tile(at index: Int, side: CGFloat, tilt: Double, lift: CGFloat) -> some View {
        if index < cards.count {
            let card = cards[index]
            Link(destination: WidgetLink.card(card.id)) {
                WidgetCardImage(card: card)
                    .frame(width: side, height: side)
                    .clipShape(.rect(cornerRadius: ThingCardMetrics.radius * side / ThingCardMetrics.width, style: .continuous))
            }
            .rotationEffect(.degrees(tilt))
            .offset(y: lift)
        } else {
            Color.clear.frame(width: side, height: side)
        }
    }
}

// MARK: 锁屏

#if os(iOS)
/// 锁屏时间上面那一行：卡的标题。
private struct NowInline: View {
    let card: WidgetSnapshot.Card?
    let hasTalked: Bool

    var body: some View {
        Text(verbatim: card?.title ?? WidgetCopy.emptyNowDetail(hasTalked: hasTalked))
            .widgetURL(card.map { WidgetLink.card($0.id) } ?? WidgetLink.chat)
    }
}

/// 锁屏的长条：顶行落款和卡左下角那句，下面卡的标题。
private struct NowRectangular: View {
    let card: WidgetSnapshot.Card?
    let hasTalked: Bool

    var body: some View {
        Group {
            if let card {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(alignment: .center, spacing: Space.pair) {
                        SofySignature(ink: .white)
                        Text(verbatim: card.label ?? WidgetCopy.nowName)
                            .font(.widgetLabel)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Text(verbatim: card.title)
                        .font(.widgetLead)
                        .lineLimit(2)
                }
                .widgetURL(WidgetLink.card(card.id))
            } else {
                HStack(spacing: Space.inline) {
                    SofyMark().frame(width: 34)
                    Text(WidgetCopy.emptyNowTitle(hasTalked: hasTalked))
                        .font(.widgetLead)
                        .lineLimit(2)
                }
                .widgetURL(WidgetLink.chat)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .widgetBackground { Color.clear }
    }
}

/// 锁屏的圆：只放得下 Sofy 本人，点了进今天。
private struct NowCircular: View {
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            SofyMark().padding(9)
        }
        .widgetURL(WidgetLink.today)
        .widgetBackground { Color.clear }
    }
}
#endif

// MARK: 空着

/// 空着的时候：Sofy 本人坐在一块浅底画布上，宋体一句话说这会儿的情况，灰字一句怎么让它不空。点哪都进对话。
struct NowWidgetEmpty: View {
    enum Size { case small, wide }
    let hasTalked: Bool
    let size: Size

    private var mood: SofyMood { hasTalked ? .idle : .happy }

    var body: some View {
        switch size {
        case .small:
            VStack(alignment: .leading, spacing: Space.inline) {
                SofyCanvas(mood: mood, figure: 54)
                Text(WidgetCopy.emptyNowTitle(hasTalked: hasTalked))
                    .font(.widgetTitleSmall)
                    .foregroundStyle(Color.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                TalkChip()
            }
        case .wide:
            HStack(spacing: Space.row) {
                SofyCanvas(mood: mood, figure: 76).frame(width: 118)
                VStack(alignment: .leading, spacing: 0) {
                    Text(WidgetCopy.emptyNowTitle(hasTalked: hasTalked))
                        .font(.widgetTitle)
                        .foregroundStyle(Color.ink)
                        .lineLimit(2)
                        .minimumScaleFactor(0.85)
                    Text(WidgetCopy.emptyNowDetail(hasTalked: hasTalked))
                        .font(.small14)
                        .foregroundStyle(Color.ink2)
                        .lineLimit(2)
                        .padding(.top, Space.pair)
                    Spacer(minLength: Space.inline)
                    TalkChip()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }
}

/// 空着时引他开口的那颗键：墨色实底的「跟 Sofy 说」，点了进对话、键盘弹起。
private struct TalkChip: View {
    var body: some View {
        Link(destination: WidgetLink.talk) {
            Text(WidgetCopy.talk)
                .font(.small14.weight(.semibold))
                .foregroundStyle(Color.canvas)
                .padding(.horizontal, 14)
                .frame(height: Control.chip)
                .background(Capsule().fill(Color.ink))
        }
    }
}

/// 一块浅底画布上坐着 Sofy，底下一团软影（底色是墨的 4%）。
private struct SofyCanvas: View {
    let mood: SofyMood
    let figure: CGFloat

    var body: some View {
        ContainerRelativeShape()
            .fill(LinearGradient(colors: [Color.ink.opacity(Fill.subtle), Color.ink.opacity(Fill.groundFade)], startPoint: .top, endPoint: .bottom))
            .overlay(alignment: .bottom) {
                SofyMark(mood: mood)
                    .frame(width: figure)
                    .background(alignment: .bottom) {
                        Ellipse().fill(Color.ink.opacity(Fill.groundShadow)).frame(width: figure * 0.8, height: 8).blur(radius: 4).offset(y: 3)
                    }
                    .padding(.bottom, figure * 0.2)
            }
    }
}

#Preview("小", as: .systemSmall) {
    NowWidget()
} timeline: {
    SnapshotEntry(date: .now, snapshot: .empty)
}

#Preview("中", as: .systemMedium) {
    NowWidget()
} timeline: {
    SnapshotEntry(date: .now, snapshot: .empty)
}
