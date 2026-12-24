import SwiftUI

/// 某个角色的一张静止画面。灵动岛和锁屏上不能跑逐帧动画，用它；同一份几何、画法和光影，长得和 App 里一样。
/// 光影要在 GPU 上算，灵动岛不跑 shader，所以先在这里渲染成一张图再交出去。
struct SofyStill: View {
    let companion: Companion
    var mood: SofyMood = .idle
    var style: SofyView.Style = .badge

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.displayScale) private var displayScale

    /// 渲染的宽度（点）。灵动岛和锁屏上最大的头像不到 60 点。
    private static let renderWidth: CGFloat = 64

    var body: some View {
        let frame = SofyRig(shape: companion.shape, mood: mood).advance(to: 0, reduceMotion: true)
        let style = style.fitting(companion.costume)
        let ratio = style.viewBox.width / style.viewBox.height
        Group {
            if let image = render(frame, style: style, ratio: ratio) {
                Image(uiImage: image).resizable().interpolation(.high)
            } else {
                Canvas { context, size in
                    SofyView.draw(frame, style: style, ink: companion.ink, costume: companion.costume, in: &context, size: size)
                }
            }
        }
        .aspectRatio(ratio, contentMode: .fit)
        .accessibilityLabel(companion.name)
    }

    private func render(_ frame: SofyFrame, style: SofyView.Style, ratio: CGFloat) -> UIImage? {
        let content = SofyClayFrame(frame: frame, style: style, ink: companion.ink, costume: companion.costume)
            .frame(width: Self.renderWidth, height: Self.renderWidth / ratio)
            .environment(\.colorScheme, colorScheme)
        let renderer = ImageRenderer(content: content)
        renderer.scale = displayScale
        return renderer.uiImage
    }
}
