#if os(iOS)
import AppIntents
import SofyWire
import SwiftUI

// 「交给 Sofy」实时活动的各块（ScreenLiveActivity 拼起来）。单独一个文件：App 也编它，调试包的 -screenActivityLab 直接画出来看。
// 换成新的那套卡片：办完的结果就是一张小卡，
// 底是卡片的四种底色之一（ScreenScene.ground），一眼要看的那个数用卡上大字的宋体，左上角是卡的标题、左下角一行小字；
// 岛上左边那块是这张卡缩成的小方块（底色加场景图标），锁屏上整张就是那张卡。

enum ScreenActivityLayout {
    /// 展开的灵动岛左上角那块场景图标。
    static let expandedBadge: CGFloat = 52
    /// 收起时左右两格里的图标。
    static let compactBadge: CGFloat = 24
    /// 锁屏卡右上角那块小卡。
    static let cardBadge: CGFloat = 40
    /// 收起时右边那格最宽多少（取餐码、金额放得下，长的缩小）。
    static let compactValue: CGFloat = 72
    /// 还没回上来时那圈进度走多久。交过来的一屏要看图、常常还要记账排日程，一般 8 到 15 秒回完：
    /// 进度停在一半到四分之三时结果换上来，看着是「快好了」；以前写 9 秒，回得慢就停在满格，像卡住了。
    /// 系统只会匀速走（实时活动里不能自己跑动画），所以宁可长一点。
    static let lookingSeconds: TimeInterval = 20
    /// 她的回话最多几行：岛上是补充，锁屏多一行。
    static let islandReplyLines = 2
    static let cardReplyLines = 3
}

/// 岛上的动效。实时活动里系统只认过渡和内容过渡，不能自己跑动画：
/// 「正在看」换成「办完了」那一下，场景图标、大字、按钮从下面推上来，像取餐码翻出来；同一个状态里换数字是滚动。
/// 每块在两个状态里各是一个完整的视图，靠 phase 当 id 换，才有过渡；以前写在 if/else 里又没写过渡，只会淡入淡出。
enum ScreenIslandMotion {
    static var reveal: AnyTransition { .push(from: .bottom) }
}

extension Font {
    /// 灵动岛上那个大字：和卡上大样式标题同一种宋体（ThingType.figure）。
    static var keyNumberIsland: Font { .thingSerif(ThingType.words.large + 4) }
    /// 收起时右边那格的字。
    static var keyNumberCompact: Font { .thingSerif(ThingType.unit + 2) }
    /// 锁屏那张卡上的大字：今天页双列卡的大数。
    static var keyNumberCard: Font { .thingSerif(ThingType.figure.tile) }
}

extension ScreenActivityAttributes.ContentState {
    var sceneKind: ScreenScene { ScreenScene(scene) }

    /// 这张卡的底：看着的时候是黑卡，办完了按场景。
    var ground: CardGroundColor { phase == .answered ? sceneKind.ground : .ink }

    /// 看着的时候那圈进度：从开始看起走 lookingSeconds。
    var lookingWindow: ClosedRange<Date> {
        let start = startedAt ?? .now
        return start...start.addingTimeInterval(ScreenActivityLayout.lookingSeconds)
    }

    /// 标题：调了 screen_result 的用它写的，没有就是回话的第一句。
    var title: String? {
        if let headline, !headline.isEmpty { return headline }
        let first = reply.split(whereSeparator: { "。！？.!?\n".contains($0) }).first.map(String.init)
        return first?.isEmpty == false ? first : nil
    }
}

/// 这张卡缩成的小方块：卡的底色（白卡在岛上就是白的），看着的时候中间是 Sofy 的落款，办完了换成场景的图标。圆角和今天页的卡同一个比例。
/// 黑卡放在黑的岛上，靠一道细边分开。
/// ringsWhileLooking：只有这一块的地方（收起成一个点、锁屏卡）落款外面再走一圈进度；岛上收起和展开时进度在别处，每个样子只有一个进度。
struct ScreenSceneBadge: View {
    let state: ScreenActivityAttributes.ContentState
    let size: CGFloat
    var ringsWhileLooking = false

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: size * ThingCardMetrics.radius / ThingCardMetrics.width, style: .continuous)
    }

    var body: some View {
        let ground = state.ground
        ZStack {
            shape.fill(ground == .paper ? Color.white : ground.color)
            if ground == .ink { shape.strokeBorder(Color.white.opacity(Fill.strong), lineWidth: 0.5) }
            if state.phase == .looking {
                ZStack {
                    if ringsWhileLooking {
                        ScreenLookingRing(window: state.lookingWindow).padding(size * 0.1)
                    }
                    SofySignature(ink: .white).padding(size * 0.26)
                }
                .transition(.opacity)
            } else {
                Image(systemName: state.sceneKind.symbol)
                    .resizable()
                    .scaledToFit()
                    .padding(size * 0.26)
                    .foregroundStyle(ground == .paper ? Color.inkOnWhite : .white)
                    .contentTransition(.symbolEffect(.replace))
                    .transition(ScreenIslandMotion.reveal)
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel(state.phase == .looking ? String(localized: "Sofy 正在看", comment: "读屏：灵动岛上 Sofy 正在看交过去的截图") : state.title ?? "Sofy")
    }
}

/// 看着的时候那一圈进度：从开始看起匀速走 lookingSeconds，系统自己动，不用推送。岛上每个样子只放一个。
struct ScreenLookingRing: View {
    let window: ClosedRange<Date>

    var body: some View {
        // 一圈细细的进度自己走，不写秒数（数字看着像在计时，催人）。
        ProgressView(timerInterval: window, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
            .progressViewStyle(.circular)
            .tint(.white)
    }
}

/// 收起时右边那格：看着的时候是那一圈进度（收起时唯一在动的东西），办完了是那个大字，没有大字就是一个勾。
struct ScreenCompactTrailing: View {
    let state: ScreenActivityAttributes.ContentState

    var body: some View {
        if state.phase == .looking {
            ScreenLookingRing(window: state.lookingWindow)
                .frame(width: ScreenActivityLayout.compactBadge, height: ScreenActivityLayout.compactBadge)
                .transition(.opacity)
        } else if let value = state.value {
            ScreenValue(value: value, font: .keyNumberCompact)
                .frame(maxWidth: ScreenActivityLayout.compactValue, alignment: .trailing)
                .transition(ScreenIslandMotion.reveal)
        } else {
            Image(systemName: "checkmark.circle.fill")
                .foregroundStyle(.white)
                .transition(ScreenIslandMotion.reveal)
        }
    }
}

/// 一眼要看的那个大字，换的时候数字滚动过去。岛上是白字（颜色在左边那块小卡上），锁屏卡上是那一处红（ground.accent）。
struct ScreenValue: View {
    let value: String
    let font: Font
    var ink: Color = .white

    var body: some View {
        Text(verbatim: value)
            .font(font)
            .foregroundStyle(ink)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .contentTransition(.numericText())
    }
}

/// 展开时中间：一句标题，下面一行补充；还没回上来时是「正在看这一屏」。
struct ScreenHeadline: View {
    let state: ScreenActivityAttributes.ContentState
    /// 岛上是深色的字（岛按深色画）；锁屏卡上是卡底上的字色。
    var ink: Color = Color.ink
    var secondary: Color = Color.mute

    var body: some View {
        if state.phase == .looking {
            VStack(alignment: .leading, spacing: Space.pair) {
                Text("正在看这一屏", comment: "灵动岛：截图交给 Sofy 后、她还没办完时的标题")
                    .font(.faceTitle)
                    .foregroundStyle(ink)
                Text("账单、外文、取餐码，她都认得", comment: "灵动岛：Sofy 正在看截图时标题下面那行灰字")
                    .font(.eyebrow)
                    .foregroundStyle(secondary)
            }
            .transition(.opacity)
        } else {
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(verbatim: state.title ?? "Sofy")
                    .font(.faceTitle)
                    .foregroundStyle(ink)
                    .lineLimit(1)
                if let detail = state.detail, !detail.isEmpty {
                    Text(verbatim: detail)
                        .font(.eyebrow)
                        .foregroundStyle(secondary)
                        .lineLimit(1)
                }
            }
            .transition(ScreenIslandMotion.reveal)
        }
    }
}

/// 展开时底下：她的回话（有标题时是补充，灰一点），再是「好」和「打开」。还没回上来时是一条走着的进度（展开时唯一的进度，左上角只放落款）。
struct ScreenBottom: View {
    let state: ScreenActivityAttributes.ContentState

    var body: some View {
        if state.phase == .looking {
            ProgressView(timerInterval: state.lookingWindow, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.linear)
                .tint(.white)
                .transition(.opacity)
        } else {
            VStack(alignment: .leading, spacing: Space.row) {
                if !state.reply.isEmpty {
                    Text(verbatim: state.reply)
                        .font(.chat)
                        .foregroundStyle(state.headline == nil ? Color.ink : Color.ink2)
                        .lineLimit(ScreenActivityLayout.islandReplyLines + (state.headline == nil ? 1 : 0))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(spacing: Space.inline) {
                    Button(intent: EndScreenActivityIntent()) {
                        ScreenIslandButton(title: String(localized: "好", comment: "灵动岛上的按钮：看完了，收起"), fill: Color.ink.opacity(Fill.regular), ink: Color.ink)
                    }
                    .buttonStyle(.plain)
                    Link(destination: WidgetLink.chat) {
                        // 卡右下角那颗按钮：白卡、黑卡上是白底墨字，红卡、蓝卡上是卡的底色。
                        ScreenIslandButton(title: String(localized: "打开", comment: "灵动岛上的按钮：打开 Sofy 看这一条"),
                                           fill: state.ground.isLoud ? state.ground.color : .white,
                                           ink: state.ground.isLoud ? .white : Color.inkOnWhite)
                    }
                }
            }
            .transition(ScreenIslandMotion.reveal)
        }
    }
}

/// 岛上的一颗胶囊按钮。
struct ScreenIslandButton: View {
    let title: String
    let fill: Color
    let ink: Color

    var body: some View {
        Text(verbatim: title)
            .font(.label15)
            .foregroundStyle(ink)
            .frame(maxWidth: .infinity)
            .padding(.vertical, Space.inline)
            .background(fill, in: .capsule)
    }
}

/// 锁屏上的那张卡：整张铺卡的底色（ScreenLiveActivity 给 activityBackgroundTint），和今天页的卡同一个骨架——
/// 左上角标题和一行小字，右上角缩成小方块的场景图标，下面是那个宋体大字（卡上唯一的红），没有大字时是她的话。
struct ScreenActivityCard: View {
    let state: ScreenActivityAttributes.ContentState

    var body: some View {
        let ground = state.ground
        let ink = ground.onColor
        VStack(alignment: .leading, spacing: Space.inline) {
            HStack(alignment: .top, spacing: Space.row) {
                ScreenHeadline(state: state, ink: ink, secondary: ink.opacity(Fill.faded))
                    .frame(maxWidth: .infinity, alignment: .leading)
                ScreenSceneBadge(state: state, size: ScreenActivityLayout.cardBadge, ringsWhileLooking: true)
            }
            if state.phase == .answered {
                if let value = state.value {
                    ScreenValue(value: value, font: .keyNumberCard, ink: ground.accent)
                        .transition(ScreenIslandMotion.reveal)
                } else if !state.reply.isEmpty {
                    Text(verbatim: state.reply)
                        .font(.chat)
                        .foregroundStyle(ink)
                        .lineLimit(ScreenActivityLayout.cardReplyLines)
                        .transition(ScreenIslandMotion.reveal)
                }
            }
        }
    }
}
#endif
