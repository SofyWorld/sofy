#if os(iOS)
import SwiftUI
import UIKit

/// 整页抽屉往下拉收起，照系统抽屉的规矩：
/// 页面哪里都能拉，只要手指底下那一页已经滚到顶、手指是往下走的；没滚到顶就是正常往回滚。
///
/// 用 UIKit 的拖动手势，不用 SwiftUI 的 DragGesture：SwiftUI 的拖动挂在整页上会和卡片的点按、导航抢（点一张卡要点两下），
/// 也没法问手指底下的滚动视图到没到顶。这个手势要移动一段才认，点按完全不受影响；横着划（返回）、往上划（滚动）它都不接。
struct PullToClose: UIGestureRecognizerRepresentable {
    /// 拉下来多少（往上是负的，用的一方自己夹到 0）。
    let onChange: (CGFloat) -> Void
    /// 松手：拉了多少、松手时往下的速度（点每秒）。被系统打断时两样都是 0。
    let onEnd: (_ translation: CGFloat, _ velocity: CGFloat) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        return pan
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        switch pan.state {
        case .began:
            context.coordinator.stopScrolling()
            onChange(pan.translation(in: nil).y)
        case .changed:
            onChange(pan.translation(in: nil).y)
        case .ended:
            onEnd(pan.translation(in: nil).y, pan.velocity(in: nil).y)
        case .cancelled, .failed:
            onEnd(0, 0)
        default:
            break
        }
    }

    @MainActor
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        /// 手指底下一层层竖着滚的视图：拉抽屉的时候让它们停住，不然内容和抽屉一起往下走。
        private var scrollViews: [Weak] = []

        struct Weak { weak var view: UIScrollView? }

        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            guard let pan = gesture as? UIPanGestureRecognizer, let window = pan.view?.window else { return false }
            let velocity = pan.velocity(in: nil)
            // 只接往下、而且竖着为主的：往上是滚动，横着是返回或者翻一排卡。
            guard velocity.y > 0, velocity.y > abs(velocity.x) else { return false }
            let scrollers = Self.verticalScrollers(at: pan.location(in: nil), in: window)
            scrollViews = scrollers.map { Weak(view: $0) }
            // 手指底下没有能竖着滚的（导航栏、三段切换）：直接拉。有的话一层层都要已经在顶上，
            // 有一层还能往回滚就是滚动，抽屉一点都不动（模拟器：滚到中间往下拉，抽屉跟着沉了 10 点）。
            return scrollers.allSatisfy { $0.contentOffset.y <= -$0.adjustedContentInset.top + 0.5 }
        }

        func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            true
        }

        /// 开始拉抽屉了：把滚动视图这一下的拖动取消掉（关一下再开，系统就当这一指不归它）。
        func stopScrolling() {
            for pan in scrollViews.compactMap({ $0.view?.panGestureRecognizer }) {
                pan.isEnabled = false
                pan.isEnabled = true
            }
        }

        /// 从手指底下往外，所有能竖着滚的视图。滚不动的（卡里的一段字、横着翻的一排卡）跳过：
        /// 原来遇到第一个滚动视图就停，碰上卡里一个滚不动的小视图，就当成「已经在顶上」把抽屉拉下来了。
        private static func verticalScrollers(at point: CGPoint, in window: UIWindow) -> [UIScrollView] {
            var found: [UIScrollView] = []
            var view = window.hitTest(point, with: nil)
            while let current = view {
                if let scroll = current as? UIScrollView, scroll.isScrollEnabled {
                    let inset = scroll.adjustedContentInset
                    let scrollsDown = scroll.contentSize.height + inset.top + inset.bottom > scroll.bounds.height + 1
                    // 已经往下滚过的也算（内容刚变短时 contentSize 可能还没跟上）。
                    let scrolled = scroll.contentOffset.y > -inset.top + 0.5
                    if scrollsDown || scrolled || scroll.alwaysBounceVertical { found.append(scroll) }
                }
                view = current.superview
            }
            return found
        }
    }
}
#endif
