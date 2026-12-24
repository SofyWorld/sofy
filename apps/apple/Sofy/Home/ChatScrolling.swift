import SwiftUI
import SofyWire

/// 对话流的滚动，首页和世界共用。用 ScrollPosition 只认"底边"，不按条目 id 去找位置：
/// - 贴着底的时候，新来一条、流式长高都跟到底；他往上翻着看旧消息时不去拽他，底下出一个"回到底部"。
/// - 自己刚发的话总是滚到底。
/// - 往下拖、或者点一下对话里任何地方，键盘就收起来。内容不满一屏时也能拖。
struct ChatScrolling: ViewModifier {
    @Binding var position: ScrollPosition
    @Binding var nearBottom: Bool
    let endId: String?
    let endIsMine: Bool
    let growTick: Int

    func body(content: Content) -> some View {
        content
            .scrollPosition($position)
            .scrollDismissesKeyboard(.interactively)
            .scrollBounceBehavior(.always, axes: .vertical)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.visibleRect.maxY >= geometry.contentSize.height - 80
            } action: { _, isNear in
                if nearBottom != isNear { nearBottom = isNear }
            }
            .onChange(of: endId) {
                guard endId != nil, nearBottom || endIsMine else { return }
                withAnimation(.feedSpring) { position.scrollTo(edge: .bottom) }
            }
            // 流式长高时不带动画：每次只挪几个像素，带动画反而发飘。
            .onChange(of: growTick) {
                guard nearBottom else { return }
                position.scrollTo(edge: .bottom)
            }
            .simultaneousGesture(TapGesture().onEnded { dismissKeyboard() })
    }
}

/// 往上翻看旧消息时，输入框右上方出一个圆按钮，点了回到最新的一条。
struct JumpToBottomButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "arrow.down")
                .font(.glyph(.regular))
                .foregroundStyle(Color.ink)
                .frame(width: 40, height: 40)
                .contentShape(.circle)
        }
        .buttonStyle(PressableStyle())
        .glassSurface(in: .circle)
        .accessibilityLabel("回到最新的消息")
        .transition(.scale(scale: 0.6).combined(with: .opacity))
    }
}

/// 收起键盘，不管焦点在哪个输入框。
@MainActor
func dismissKeyboard() {
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
}

extension Animation {
    /// 对话里条目进场、滚到底共用的弹簧：快，几乎不回弹。
    static let feedSpring = Motion.heavy
}

extension AnyTransition {
    /// 对话里新来的一条：从下面一点点浮上来，同时淡入、略微放大。走的时候只淡出。
    /// 他自己发出去的那条：一出来就是实心的黑气泡，从输入框的方向往上推一点。不淡入：黑气泡从浅灰淡到黑，
    /// 看起来就是闪一下。
    @MainActor static var feedSend: AnyTransition { .asymmetric(
        insertion: .offset(y: 28),
        removal: .opacity
    ) }

    @MainActor static var feedInsert: AnyTransition { .asymmetric(
        insertion: .opacity.combined(with: .offset(y: 12)).combined(with: .scale(scale: 0.97, anchor: .bottom)),
        removal: .opacity
    ) }
}
