import SwiftUI
import SofyCore
#if canImport(UIKit)
import UIKit
#endif

// 界面层这一边：store 说的那类变化在屏幕上怎么动、怎么震。全部照拆 store 之前 HomeModel 里写死的那套，一处没改。
// 这个文件是界面代码（用 SwiftUI 的动画和 UIKit 的触感），以后 store 搬进不带界面的包时它留在 App 里。

extension StoreMotion {
    /// App 里用的那套。
    static var live: StoreMotion {
        StoreMotion(
            animate: { cue, change in
                if let animation = cue.animation {
                    withAnimation(animation, change)
                } else {
                    var transaction = Transaction(animation: nil)
                    transaction.disablesAnimations = true
                    withTransaction(transaction, change)
                }
            },
            feel: { haptic in haptic.play() }
        )
    }
}

extension StoreMotion.Cue {
    /// 这一类变化用的曲线；nil 是不带动画。
    var animation: Animation? {
        switch self {
        case .arrival: .feedSpring
        case .removal, .status, .toastOut: Motion.glide
        case .choicesCollapse: Motion.move
        case .reaction: Motion.pop
        case .attachment, .dismissal, .toastIn: Motion.snap
        case .notice: Motion.settle
        case .holdTalk: Motion.small
        case .holdTalkCancel: Motion.letGo
        case .softArrival: Motion.softArrival
        case .worldUpdate: Motion.reveal
        case .worldScene: Motion.page
        case .activityIn: Motion.heavy
        case .activityOut: Motion.heavyOut
        case .silent: nil
        }
    }
}

extension StoreMotion.Haptic {
    @MainActor
    func play() {
        switch self {
        case .tap: Haptics.play(.press)
        case .press: Haptics.play(.lift)
        case .tick: Haptics.play(.select)
        case .knock: Haptics.play(.knock)
        case .doubleTap: Haptics.playTwice(.press)
        }
    }
}
