import SwiftUI
import SofyWire

extension View {
    /// 主控台里的每一页都不铺底色，露出抽屉的玻璃。
    /// 推进去的页面也一样，导航容器默认的实底要清掉。
    func glassPage() -> some View {
        containerBackground(.clear, for: .navigation)
    }

    /// 推进抽屉里的实底页（话题页、详情页）：底色铺在导航容器上，不铺在页面内容后面。
    /// 抽屉的根页把导航容器清成透明（glassPage），推进来的页要是只在内容后面垫一层 background，缩放转场里系统先画的是那个透明容器，
    /// 内容那层要等页面排好、主线程空下来才出来；底色给到容器上，转场第一帧就是实的。
    /// 内容后面那层也留着：哪个系统版本的转场不用容器底色，也不会透。
    func solidPage() -> some View {
        background(Color.hubPage.ignoresSafeArea())
            .containerBackground(Color.hubPage, for: .navigation)
    }
}

extension Color {
    /// 主控台推进去的实底页：iPhone 是抽屉的底色；Mac 的主控台是左栏，和左栏同一个面板色，推进去不变色。
    static var hubPage: Color {
        #if os(macOS)
        .panel
        #else
        .drawer
        #endif
    }
}

/// 主控台顶上滚过去的内容自己淡出，不用系统的滚动边缘效果：从卡片详情页退回来时，系统那层要等推回的动画走完才补上，
/// 动画里刊头底下先露出没遮的字，最后一帧整块突然糊上，看着闪一下。这层画在页面里，跟着页面一起滑回来。
/// 导航栏整条都实着遮住，到栏下面才开始淡：原来到六成高就开始透，卡角伸出卡外的物件滚上去时从右上角按钮后面透出来，
/// 像压在按钮上（模拟器里看近期）。
struct HubTopFade: ViewModifier {
    /// 淡进哪种底色：主控台是 canvas，推进去的详情页铺的是抽屉的实底（drawer）。
    var ground: Color = .canvas

    func body(content: Content) -> some View {
        #if os(macOS)
        // Mac 的左栏没有导航栏压在上面，内容在红黄绿那一条下沿直接裁掉（MacHubColumn），不再淡一层：
        // 拿 canvas 淡会在面板色的左栏顶上压出一条黑带。
        content
        #else
        if #available(iOS 26.0, *) {
            content
                .scrollEdgeEffectHidden(true, for: .top)
                .overlay(alignment: .top) {
                    GeometryReader { proxy in
                        let bar = proxy.safeAreaInsets.top
                        LinearGradient(stops: [.init(color: ground, location: bar / (bar + Space.card)), .init(color: ground.opacity(0), location: 1)],
                                       startPoint: .top, endPoint: .bottom)
                            .frame(height: bar + Space.card)
                            .ignoresSafeArea(edges: .top)
                    }
                    .allowsHitTesting(false)
                }
        } else {
            content
        }
        #endif
    }
}

extension ToolbarContent {
    /// 刊头不要系统给导航栏按钮套的那层玻璃：它是一页的标题，不是按钮。
    @ToolbarContentBuilder
    func hidesSharedBackground() -> some ToolbarContent {
        if #available(iOS 26.0, *) {
            sharedBackgroundVisibility(.hidden)
        } else {
            self
        }
    }
}
