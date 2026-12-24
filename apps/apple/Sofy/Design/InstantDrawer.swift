import SwiftUI

extension EnvironmentValues {
    /// 收起包着这一页的抽屉（InstantDrawer）。系统的 dismiss 管不到它：它不是系统弹出来的页。
    /// 不在抽屉里（Mac 的侧栏）是 nil，收起什么都不做。
    @Entry var closeDrawer: (() -> Void)?
}

#if os(iOS)
extension View {
    /// 首页拉起的整页抽屉（中控台、设置）：从下面弹上来，满屏贴底、厚磨砂，和系统的 .large 抽屉一个样子，但随时跟手。
    ///
    /// 不用系统的 .sheet：系统抽屉弹出、收起的那半秒里，整个窗口不收点按，收起后马上再点会被吞掉，
    /// 再加上 SwiftUI 要等收完的回调才认下一次弹出。
    /// 这里抽屉就是首页上的一层，开和关只是同一个弹簧换方向：收到一半再点，从当前位置直接弹回来，页面和导航都还在。
    /// 收完才卸掉里面的页面，收着的时候不占渲染。
    ///
    /// 里面的页面用 `@Environment(\.closeDrawer)` 收起自己；`onClosed` 在完全收完（卸掉）以后来。
    func instantDrawer<Drawer: View>(isPresented: Binding<Bool>,
                                     onClosed: (() -> Void)? = nil,
                                     @ViewBuilder content: @escaping () -> Drawer) -> some View {
        modifier(InstantDrawer(isPresented: isPresented, onClosed: onClosed, drawer: content))
    }
}

/// 抽屉的几个尺寸（泛型类型里不能放静态存储属性，单独放这里）。
private enum InstantDrawerMetrics {
    /// 抽屉顶上把手那一条的高度，导航栏排在它下面。
    static let grabStrip: CGFloat = 28
    /// 抽屉顶边离状态栏这么远：露出一条压暗的首页，和系统抽屉一样点那里收起。
    static let topGap: CGFloat = Space.row
    /// 拉过这么远就收起，或者松手时往下甩得够快；不然弹回去（和系统抽屉差不多的手感）。
    static let closeDistance: CGFloat = 140
    static let flingVelocity: CGFloat = 800
    /// 把手：系统抽屉顶上那根短横。
    static let grabber = CGSize(width: 36, height: 5)
}

private struct InstantDrawer<Drawer: View>: ViewModifier {
    @Binding var isPresented: Bool
    let onClosed: (() -> Void)?
    let drawer: () -> Drawer

    /// 抽屉的页面在不在：开着，或者正在收。收完才卸掉。
    @State private var mounted = false
    /// 抽屉升起来了（动画的终点）。和 isPresented 分开：刚放上去的那一帧先停在屏幕下面，再弹上来。
    @State private var raised = false
    /// 手指往下拉了多少。
    @State private var drag: CGFloat = 0
    /// 每开一次、关一次加一：上一次收的动画被打断后，它迟到的收尾不该把这一次的抽屉卸掉。
    @State private var generation = 0

    func body(content: Content) -> some View {
        content
            // 抽屉盖着时首页不给读屏读到，也不该被点到（抽屉顶上那条缝点了是收起抽屉）。
            .accessibilityHidden(raised)
            .overlay {
                if mounted {
                    GeometryReader { proxy in
                        // 抽屉的底一直铺到屏幕底边；底下那条安全区还给页面自己（滚动内容从横条底下滚过去）。
                        let bottomInset = proxy.safeAreaInsets.bottom
                        let travel = proxy.size.height + bottomInset + Space.page
                        ZStack(alignment: .top) {
                            Color.black.opacity(raised ? Fill.scrim : 0)
                                .ignoresSafeArea()
                                .contentShape(.rect)
                                .onTapGesture { isPresented = false }
                                // 收的时候遮罩就不接点按了：手指已经奔着首页的按钮去，点下去要落在按钮上，不能被这层吞掉。
                                .allowsHitTesting(raised)
                                .accessibilityHidden(true)
                            page(bottomInset: bottomInset)
                                .padding(.top, InstantDrawerMetrics.topGap)
                                .offset(y: raised ? drag : travel)
                                .allowsHitTesting(raised)
                        }
                        .ignoresSafeArea(.container, edges: .bottom)
                    }
                    .onAppear {
                        // 第一帧放在屏幕下面，接着弹上来；放上去的同一帧直接升起就没有动画了。
                        if isPresented { withAnimation(Motion.drawer) { raised = true } }
                    }
                }
            }
            .onChange(of: isPresented) { _, open in
                generation += 1
                if open { show() } else { hide() }
            }
    }

    private func page(bottomInset: CGFloat) -> some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: Radius.drawer, topTrailingRadius: Radius.drawer, style: .continuous)
        return drawer()
            .environment(\.closeDrawer, { isPresented = false })
            // 顶上让出把手那一条，导航栏排在它下面；底下把横条那条安全区还回去。
            .safeAreaPadding(.top, InstantDrawerMetrics.grabStrip)
            .safeAreaPadding(.bottom, bottomInset)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(.thickMaterial, in: shape)
            .clipShape(shape)
            .overlay(alignment: .top) {
                Capsule()
                    .fill(Color.mute.opacity(Fill.faded))
                    .frame(width: InstantDrawerMetrics.grabber.width, height: InstantDrawerMetrics.grabber.height)
                    .padding(.top, Space.pair)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            // 哪里都能往下拉着收起（页面已经滚到顶的时候），和系统抽屉一样；点按、返回、滚动都不受影响（PullToClose）。
            .gesture(PullToClose(onChange: pulled, onEnd: released))
            .accessibilityAddTraits(.isModal)
            .accessibilityAction(.escape) { isPresented = false }
    }

    /// 跟着手指往下走；往上拉不动。
    private func pulled(_ translation: CGFloat) {
        guard raised else { return }
        drag = max(0, translation)
    }

    /// 松手：拉得够远或者甩得够快就收，不然弹回去。收的弹簧从手指放开的位置接着走。
    private func released(_ translation: CGFloat, _ velocity: CGFloat) {
        guard raised else { return }
        if translation > InstantDrawerMetrics.closeDistance || (translation > 0 && velocity > InstantDrawerMetrics.flingVelocity) {
            isPresented = false
        } else {
            withAnimation(Motion.drawer) { drag = 0 }
        }
    }

    private func show() {
        guard mounted else {
            // 第一次放上去：onAppear 里再弹上来。
            mounted = true
            return
        }
        // 还在收（或者还没收完）：从当前位置直接弹回来，页面和导航都不重建。
        withAnimation(Motion.drawer) {
            raised = true
            drag = 0
        }
    }

    private func hide() {
        guard mounted else { return }
        let closing = generation
        withAnimation(Motion.drawer, completionCriteria: .removed) {
            raised = false
        } completion: {
            // 收的途中又开了：这次的收尾作废。
            guard closing == generation, !isPresented else { return }
            mounted = false
            drag = 0
            onClosed?()
        }
    }
}
#endif
