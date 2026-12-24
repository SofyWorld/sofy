import PhotosUI
import SwiftUI
import SofyCore
import UniformTypeIdentifiers

/// 按住说话时输入框里的这一条：录了多久，加上跟着声音走的声波。滑到取消时声波淡下去。
struct HoldTalkStrip: View {
    let holdTalk: VoiceController.HoldTalk

    var body: some View {
        HStack(spacing: Space.inline) {
            TimelineView(.periodic(from: holdTalk.started, by: 1)) { timeline in
                let seconds = max(0, Int(timeline.date.timeIntervalSince(holdTalk.started)))
                Text(String(format: "%d:%02d", seconds / 60, seconds % 60))
                    .font(.label15)
                    .monospacedDigit()
                    .foregroundStyle(holdTalk.cancelling ? Color.mute : Color.ink)
            }
            VoiceWave(phase: .listening)
                .frame(height: 32)
                .opacity(holdTalk.cancelling ? 0.25 : 1)
        }
        .padding(.trailing, Space.inline)
    }
}

/// 按住说话时盖住整屏的那一层，照微信：屏幕压暗，中间一个气泡里是跟着声音走的声波
/// 和转出来的字；底下一大块弧形写着「松开 发送」，上面一个叉，手指往上滑到叉那里就是取消，叉亮起来、气泡淡下去。
/// 只是看的，不接手势：手势一直在输入框那条上。
struct HoldTalkOverlay: View {
    let holdTalk: VoiceController.HoldTalk?

    var body: some View {
        ZStack {
            if let holdTalk {
                Color.black.opacity(0.6)
                    .ignoresSafeArea()
                    .transition(.opacity)
                VStack(spacing: 0) {
                    Spacer()
                    bubble(holdTalk)
                    Spacer().frame(height: 56)
                    cancelMark(holdTalk)
                    TimelineView(.periodic(from: holdTalk.started, by: 1)) { timeline in
                        Text(hint(holdTalk, now: timeline.date))
                            .font(.small14)
                            .foregroundStyle(.white.opacity(0.85))
                            .contentTransition(.opacity)
                    }
                    .padding(.top, 10)
                    .padding(.bottom, 18)
                    arc(holdTalk)
                }
                .ignoresSafeArea(edges: .bottom)
                .transition(.opacity)
            }
        }
        .animation(Motion.small, value: holdTalk == nil)
        .animation(Motion.small, value: holdTalk?.cancelling)
        .allowsHitTesting(false)
    }

    private func bubble(_ holdTalk: VoiceController.HoldTalk) -> some View {
        VStack(spacing: 10) {
            VoiceWave(phase: .listening)
                .frame(width: 150, height: 34)
            if !holdTalk.transcript.isEmpty {
                Text(holdTalk.transcript)
                    .sofyText(.item)
                    .multilineTextAlignment(.center)
                    .lineLimit(4)
                    .frame(maxWidth: 240)
                    .fixedSize(horizontal: false, vertical: true)
                    .contentTransition(.opacity)
            }
        }
        .opacity(holdTalk.cancelling ? 0.35 : 1)
        .padding(.horizontal, 22)
        .padding(.vertical, 18)
        .background(Color.card, in: .rect(cornerRadius: Radius.paper, style: .continuous))
        .scaleEffect(holdTalk.cancelling ? 0.92 : 1)
        .animation(Motion.fade, value: holdTalk.transcript)
    }

    private func cancelMark(_ holdTalk: VoiceController.HoldTalk) -> some View {
        Image(systemName: "xmark")
            .font(.glyph(.large))
            .foregroundStyle(holdTalk.cancelling ? Color.ink : .white)
            .frame(width: 64, height: 64)
            .background(holdTalk.cancelling ? Color.card : Color.white.opacity(0.18), in: .circle)
            .scaleEffect(holdTalk.cancelling ? 1.15 : 1)
    }

    /// 底下的弧：手指就按在这块上。滑去取消时它淡下去。
    private func arc(_ holdTalk: VoiceController.HoldTalk) -> some View {
        ZStack(alignment: .top) {
            Ellipse()
                .fill(holdTalk.cancelling ? Color.white.opacity(0.22) : Color.card)
                .frame(width: 640, height: 360)
                .frame(maxWidth: .infinity)
            Image(systemName: "waveform")
                .font(.glyph(.xlarge))
                .foregroundStyle(holdTalk.cancelling ? .white.opacity(0.6) : Color.ink)
                .padding(.top, 44)
        }
        .frame(height: 170, alignment: .top)
        .frame(maxWidth: .infinity)
        .clipped()
    }

    private func hint(_ holdTalk: VoiceController.HoldTalk, now: Date) -> String {
        if holdTalk.cancelling { return String(localized: "松开 取消") }
        let left = Int(HoldToTalk.maxDuration - now.timeIntervalSince(holdTalk.started))
        if left <= 10 { return String(localized: "还能说 \(max(left, 0)) 秒") }
        return String(localized: "松开 发送")
    }
}

#if os(iOS)
/// 一碰就算按下的按压识别（UILongPressGestureRecognizer，最短按压 0）。手势识别器不受滚动视图延迟触摸的影响，
/// 也不等别的手势失败。回调里给的是手指相对按下点的竖直位移，往上为负。
struct PressTracker: UIViewRepresentable {
    let onBegan: () -> Void
    let onMoved: (CGFloat) -> Void
    let onEnded: (CGFloat) -> Void

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.backgroundColor = .clear
        let press = UILongPressGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pressed(_:)))
        press.minimumPressDuration = 0
        press.allowableMovement = .greatestFiniteMagnitude
        press.delaysTouchesBegan = false
        press.delegate = context.coordinator
        view.addGestureRecognizer(press)
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        context.coordinator.parent = self
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var parent: PressTracker
        private var origin: CGPoint = .zero

        init(parent: PressTracker) { self.parent = parent }

        @objc func pressed(_ press: UILongPressGestureRecognizer) {
            let point = press.location(in: press.view?.window)
            switch press.state {
            case .began:
                origin = point
                parent.onBegan()
            case .changed:
                parent.onMoved(point.y - origin.y)
            case .ended, .cancelled, .failed:
                parent.onEnded(point.y - origin.y)
            default:
                break
            }
        }

        /// 和外面的滚动一起认，不互相等。
        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}
#endif
