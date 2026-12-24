import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// 触感只有这几种：只有他自己动手才响，数自己变了不响。
/// 界面里写 `.haptic(.select, trigger: page)`；手势结束、按住完成这种不在一个值上的，写 `Haptics.play(.success)`。
/// 模型层不直接响（store 只发 StoreMotion 的信号，界面层翻成这里的触感）。
enum Haptic {
    /// 按下：点了真会发生点什么。
    case press
    /// 翻到下一张、换一档、换一个选项。
    case select
    /// 拿起来：一张卡被拿起、拖起来。
    case lift
    /// 做完了。
    case success
    /// 没成：发不出去、要重试。
    case warning
    /// 敲一下：硬一点的一下，像东西碰到底（按住说话松手取消这类，store 的 StoreMotion.Haptic.knock）。从 StoreMotion+Live 收进来。
    case knock

    var feedback: SensoryFeedback {
        switch self {
        case .press: .impact(weight: .light)
        case .select: .selection
        case .lift: .impact(weight: .medium)
        case .success: .success
        case .warning: .warning
        case .knock: .impact(flexibility: .rigid)
        }
    }
}

enum Haptics {
    /// 不跟着某个值变的时候直接响一下（手势回调里、按完以后）。
    @MainActor
    static func play(_ haptic: Haptic) {
        #if os(iOS)
        switch haptic {
        case .press: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case .lift: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case .select: UISelectionFeedbackGenerator().selectionChanged()
        case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
        case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case .knock: UIImpactFeedbackGenerator(style: .rigid).impactOccurred()
        }
        #endif
    }

    /// 连着轻轻两下（隔 140 毫秒），比如「拍一拍」。
    @MainActor
    static func playTwice(_ haptic: Haptic) {
        #if os(iOS)
        Task {
            play(haptic)
            try? await Task.sleep(for: .milliseconds(140))
            play(haptic)
        }
        #endif
    }
}

extension View {
    /// trigger 一变就响一下。
    func haptic<T: Equatable>(_ haptic: Haptic, trigger: T) -> some View {
        sensoryFeedback(haptic.feedback, trigger: trigger)
    }

    /// trigger 变了、而且 condition 说该响才响（比如只在按下去的那一下响，松手不响）。
    func haptic<T: Equatable>(_ haptic: Haptic, trigger: T, condition: @escaping (T, T) -> Bool) -> some View {
        sensoryFeedback(haptic.feedback, trigger: trigger, condition: condition)
    }
}
