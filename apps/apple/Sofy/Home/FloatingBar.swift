import SwiftUI
import SofyCore
import SofyWire

extension View {
    /// iOS 26 用 safeAreaBar，系统自带的滚动边缘效果把内容柔和地收住；
    /// 更早的系统用 safeAreaInset，再自己叠一层底色渐隐。
    func floatingBar<Bar: View>(edge: VerticalEdge, @ViewBuilder content: () -> Bar) -> some View {
        modifier(FloatingBar(edge: edge, bar: content()))
    }
}

private struct FloatingBar<Bar: View>: ViewModifier {
    let edge: VerticalEdge
    let bar: Bar
    /// 页面自己的深浅色，在栏外面读。
    @Environment(\.colorScheme) private var pageScheme

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.safeAreaBar(edge: edge) {
                // 顶栏下面再垫一层底色渐隐：系统的软边缘太淡，滚上去的字会从玻璃按钮后面透出来，看着乱。
                bar
                    .background(alignment: .top) {
                        if edge == .top {
                            LinearGradient(
                                stops: [.init(color: .canvas, location: 0.72), .init(color: .canvas.opacity(0), location: 1)],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                            // 按钮缩到 44 以后实底只盖到按钮一半，滚上去的小字又从按钮和胶囊后面透出来：
                            // 实底一直铺到按钮下沿，再往下淡出。
                            .padding(.bottom, -22)
                            .ignoresSafeArea()
                            .allowsHitTesting(false)
                        }
                    }
                    // iOS 26 的栏会看底下滚过的内容自己切深浅色：黑气泡滚到顶栏下面（打字时最常见），栏切成深色，
                    // 这层渐隐跟着取成深色模式的底色，浅色页面顶上一大块黑；黑了以后底下更暗，就一直黑着。
                    // 栏里的东西连同这层渐隐，一律跟页面的深浅色走。
                    .environment(\.colorScheme, pageScheme)
            }
            .scrollEdgeEffectStyle(.soft, for: edge == .top ? .top : .bottom)
        } else {
            content.safeAreaInset(edge: edge, spacing: 0) {
                bar
                    .background(alignment: edge == .top ? .top : .bottom) {
                        LinearGradient(
                            stops: [.init(color: .canvas, location: 0.4), .init(color: .canvas.opacity(0), location: 1)],
                            startPoint: edge == .top ? .top : .bottom,
                            endPoint: edge == .top ? .bottom : .top
                        )
                        .padding(edge == .top ? .bottom : .top, -24)
                        .ignoresSafeArea()
                        .allowsHitTesting(false)
                    }
            }
        }
    }
}

#Preview {
    HomeView(stores: HomeStores.inApp())
}
