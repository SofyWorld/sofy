import SwiftUI

/// iOS 26 上用系统玻璃；iOS 18 到 25 退回到材质模糊，加一圈细边和柔和投影，尽量接近同样的层次。
struct GlassSurface<S: Shape>: ViewModifier {
    let shape: S
    var interactive = true

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            content
                .background(.regularMaterial, in: shape)
                .overlay(shape.strokeBorder(Color.line, lineWidth: 0.5))
                .shadow(color: .black.opacity(0.08), radius: 14, y: 6)
        }
    }
}

private extension Shape {
    /// `strokeBorder` 只在 InsettableShape 上有；这里统一成内描边的效果。
    func strokeBorder(_ color: Color, lineWidth: CGFloat) -> some View {
        stroke(color, lineWidth: lineWidth).padding(lineWidth / 2)
    }
}

extension View {
    func glassSurface<S: Shape>(in shape: S, interactive: Bool = true) -> some View {
        modifier(GlassSurface(shape: shape, interactive: interactive))
    }

    /// 把一组玻璃控件放进同一个容器，iOS 26 上它们靠近时会互相融合。
    @ViewBuilder
    func glassGroup(spacing: CGFloat = 12) -> some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { self }
        } else {
            self
        }
    }
}

// MARK: 抽屉

extension View {
    /// 从下面弹上来的抽屉：点 Sofy 出来的那张、插件详情都是它。不铺底色、不到全屏高，iOS 26 上是系统的玻璃。
    /// 高度量内容的实际高度，换机型、换字号都不会底下留空或截断。
    func sofyDrawer() -> some View {
        modifier(SofyDrawer())
    }
}

private struct SofyDrawer: ViewModifier {
    @State private var height: CGFloat = 400

    func body(content: Content) -> some View {
        content
            .fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
            .presentationDetents([.height(height)])
            .presentationDragIndicator(.visible)
    }
}
