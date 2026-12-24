import SwiftUI

/// 故事页空着时的底子（主控台四页的在 HubEmptyStates.swift）：一小堆黏土物件当主角，进场时一件件落下来，平时轻轻浮动，点一下会晃；
/// 下面一句人话和一个能直接用的按钮。
struct EmptyStage<Art: View>: View {
    let title: String
    let line: String
    var actions: [EmptyAction] = []
    @ViewBuilder var art: Art

    var body: some View {
        VStack(spacing: 0) {
            art
                .frame(height: 210)
                .frame(maxWidth: .infinity)
            Text(title)
                .sofyText(.headline)
                .padding(.top, Space.card)
            Text(line)
                .font(.body15)
                .lineSpacing(5)
                .foregroundStyle(Color.mute)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, Space.inline)
                .padding(.horizontal, Space.card)
            if !actions.isEmpty {
                HStack(spacing: Space.inline) {
                    ForEach(actions) { action in
                        CardButton(title: action.title, symbol: action.symbol, primary: action.primary, action: action.run)
                    }
                }
                .padding(.top, Space.card)
            }
        }
        .frame(maxWidth: .infinity)
        // 空状态离上面的标签 52（标签下的 32 + 这里 20）。
        .padding(.top, Space.card)
        .padding(.bottom, Space.group)
    }
}

struct EmptyAction: Identifiable {
    let title: String
    var symbol: String?
    var primary = false
    let run: () -> Void
    var id: String { title }
}

/// 一张贴纸在空状态里的样子：按顺序落下来，之后轻轻浮动；点一下晃两下，手里有一点震动。
struct StageSticker<Content: View>: View {
    /// 第几张，决定落下的先后和浮动的节拍。
    let order: Int
    let angle: Double
    @ViewBuilder var content: Content

    var body: some View {
        content.modifier(StickerMotion(order: order, angle: angle))
    }
}

/// 贴纸的动作都放在这个不带泛型的 modifier 里：TimelineView 和 keyframeAnimator 的闭包
/// 捕获的是它自己的 Content，不会捕获 StageSticker 的泛型内容（Swift 6 的 SendableMetatypes 警告）。
private struct StickerMotion: ViewModifier {
    let order: Int
    let angle: Double
    @State private var landed = false
    @State private var pokes = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        let phase = Double(order) * 1.7
        TimelineView(.animation(paused: reduceMotion)) { timeline in
            let time = timeline.date.timeIntervalSinceReferenceDate
            content
                .rotationEffect(.degrees(angle + (reduceMotion ? 0 : sin(time * 0.9 + phase) * 1.6)))
                .offset(y: reduceMotion ? 0 : sin(time * 1.3 + phase) * 3)
        }
        .keyframeAnimator(initialValue: 0.0, trigger: pokes) { view, wiggle in
            view.rotationEffect(.degrees(wiggle))
        } keyframes: { _ in
            SpringKeyframe(-9, duration: 0.12)
            SpringKeyframe(7, duration: 0.14)
            SpringKeyframe(-3, duration: 0.14)
            SpringKeyframe(0, duration: 0.2)
        }
        .scaleEffect(landed ? 1 : 0.4)
        .opacity(landed ? 1 : 0)
        .offset(y: landed ? 0 : -40)
        .onAppear {
            withAnimation(Motion.pop.delay(0.08 + Double(order) * 0.09)) { landed = true }
        }
        .onTapGesture { pokes += 1 }
        .haptic(.press, trigger: pokes)
        .accessibilityHidden(true)
    }
}

/// 一块平涂的色块垫在贴纸后面，像桌上的一张彩纸。
private struct Blob: View {
    let color: Color
    var size: CGFloat = 150

    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.42, style: .continuous)
            .fill(color)
            .frame(width: size, height: size * 0.86)
            .rotationEffect(.degrees(-8))
    }
}

// MARK: 各页的空状态

/// 故事空着：一个地球仪和一张票（换成哪儿都能去的地球仪），用的是和别的页一样的黏土物件（原来是线描的门加一个红框"待启"小标签，
/// 画法和别页不一样，红框小标签又是明确不做的；"出门""开一扇"的比喻也不直白）。
struct DoorEmpty: View {
    let onNewDoor: () -> Void

    var body: some View {
        EmptyStage(title: String(localized: "还没开始过故事"),
                   line: String(localized: "长安、江湖、海底都行。你挑个地方，我换身衣服带你进去。"),
                   actions: [EmptyAction(title: String(localized: "随便开始一个"), symbol: "sparkles", primary: true, run: onNewDoor)]) {
            ZStack {
                Blob(color: Color(light: 0xF5E9DC, dark: 0x3A2E26), size: 170)
                StageSticker(order: 0, angle: -6) {
                    ClayObjectView(object: .globe, size: 132)
                }
                .offset(x: -30, y: 4)
                StageSticker(order: 1, angle: 10) {
                    ClayObjectView(object: .ticket, size: 84)
                }
                .offset(x: 70, y: -48)
            }
        }
    }
}

#Preview("空状态") {
    ScrollView {
        VStack(spacing: Space.group) {
            DoorEmpty(onNewDoor: {})
        }
        .padding(PageLayout.margin)
    }
    .background(Color.canvas)
}
