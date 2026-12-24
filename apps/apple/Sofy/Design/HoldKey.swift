import SwiftUI

/// 按住完成的键帽：一颗看得见侧面的键，键帽比底座高 5 点，按下去就沉。
/// 按住 0.7 秒，键帽从左往右灌满；灌满就锁住，亮一盏绿色小灯，算做完了。中途松手，弹回去，什么都没发生。
/// 只有他动手才有震动：按下是轻触，做完是成功；数自己变不响。
struct HoldKey: View {
    let title: String
    var doneTitle = String(localized: "做完了", comment: "按住完成的键锁住后显示的字")
    /// 已经做完了（锁住）。
    let latched: Bool
    let onComplete: () -> Void

    @State private var pressing = false
    @State private var progress: CGFloat = 0
    @State private var completions = 0

    static let holdSeconds: Double = 0.7
    /// 键帽比底座高多少。
    static let travel: CGFloat = 5
    static let height: CGFloat = Control.large

    var body: some View {
        let shape = Capsule(style: .continuous)
        // 按着沉到 1，锁住的停在 2，平时浮在 5。
        let lift: CGFloat = latched ? 2 : pressing ? 1 : Self.travel
        ZStack(alignment: .top) {
            // 底座：键的侧面，比键帽暗一档。
            shape
                .fill(Self.side)
                .frame(height: Self.height)
                .offset(y: Self.travel)
                .shadow(color: Depth.neutralShadow.opacity(0.14), radius: 4, y: Self.travel + 2)
            cap(shape)
                .offset(y: Self.travel - lift)
        }
        .frame(height: Self.height + Self.travel, alignment: .top)
        .contentShape(shape)
        .onLongPressGesture(minimumDuration: Self.holdSeconds, maximumDistance: 40) {
            guard !latched else { return }
            completions += 1
            onComplete()
        } onPressingChanged: { isPressing in
            guard !latched else { return }
            withAnimation(Motion.press) { pressing = isPressing }
            if isPressing {
                withAnimation(.linear(duration: Self.holdSeconds)) { progress = 1 }
            } else if !latched {
                // 松手：没灌满就弹回去；灌满了 onComplete 会把它锁住。
                withAnimation(Motion.settle) { progress = 0 }
            }
        }
        .haptic(.press, trigger: pressing) { _, now in now }
        .haptic(.success, trigger: completions)
        .onChange(of: latched, initial: true) { _, isLatched in
            if isLatched { progress = 1 }
        }
        .accessibilityElement()
        .accessibilityLabel(latched ? doneTitle : title)
        .accessibilityHint(latched ? Text(verbatim: "") : Text("按住不放，做完了", comment: "读屏提示：按住完成键"))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction {
            guard !latched else { return }
            completions += 1
            onComplete()
        }
    }

    private func cap(_ shape: Capsule) -> some View {
        ZStack(alignment: .leading) {
            shape.fill(Color.card)
            // 灌满的那一层：只用 scaleEffect 往右长，不改宽度。
            shape.fill(TaskTone.done.color.opacity(0.16))
                .scaleEffect(x: max(progress, 0.001), y: 1, anchor: .leading)
            HStack(spacing: Space.inline) {
                // 锁住时亮的小灯。
                Circle()
                    .fill(latched ? TaskTone.done.color : Color.ink.opacity(Fill.regular))
                    .frame(width: 8, height: 8)
                    .shadow(color: latched ? TaskTone.done.color.opacity(0.7) : .clear, radius: 4)
                Text(latched ? doneTitle : title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.ink)
                    .contentTransition(.opacity)
                    .lineLimit(1)
                if !latched {
                    Text("按住", comment: "按住完成的键上的小字提示")
                        .sofyText(.caption)
                }
            }
            .frame(maxWidth: .infinity)
        }
        .frame(height: Self.height)
        .clipShape(shape)
        .overlay(shape.strokeBorder(Depth.hairline.opacity(0.08), lineWidth: 0.5))
        // 灯在正上方：键帽上沿亮一线。
        .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.9), .white.opacity(0)], startPoint: .top, endPoint: .center), lineWidth: 1).opacity(0.6))
    }

    /// 键的侧面。
    static let side = Color(light: 0xD3D3D9, dark: 0x050507)
}

// MARK: 机械计数器

/// 一个数像机械计数器那样滚：每一位是一只竖着的滚筒，最低位先转，往高位每位晚 40ms。只动 offset。
struct RollingNumber: View {
    let value: Int
    let font: Font

    var body: some View {
        let digits = Array(String(max(0, value))).map { $0.wholeNumberValue ?? 0 }
        HStack(spacing: 0) {
            // 按从右数第几位认身份：9 变 10 时个位还是原来那只滚筒。
            ForEach((0..<digits.count).reversed(), id: \.self) { place in
                DigitDrum(digit: digits[digits.count - 1 - place], font: font, delay: Double(place) * 0.04)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(value)")
    }
}

private struct DigitDrum: View {
    let digit: Int
    let font: Font
    let delay: Double

    var body: some View {
        Text(verbatim: "0")
            .font(font)
            .monospacedDigit()
            .hidden()
            .overlay(alignment: .top) {
                GeometryReader { proxy in
                    VStack(spacing: 0) {
                        ForEach(0..<10, id: \.self) { number in
                            Text(verbatim: "\(number)")
                                .font(font)
                                .monospacedDigit()
                                .frame(height: proxy.size.height)
                        }
                    }
                    .offset(y: -CGFloat(digit) * proxy.size.height)
                    .animation(Motion.settle.delay(delay), value: digit)
                }
            }
            .clipped()
    }
}
