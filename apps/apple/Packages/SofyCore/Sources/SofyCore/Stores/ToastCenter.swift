import Foundation
import Observation

/// 首页底下一闪而过的那条提示。哪个 store 都能往这里说一句，1.6 秒后自己收回；新的一句顶掉还在显示的那句。
@MainActor
@Observable
public final class ToastCenter {
    /// 正在显示的那句，nil 是没有。
    public private(set) var message: String?

    @ObservationIgnored private let motion: StoreMotion
    @ObservationIgnored private let words: StoreWords
    @ObservationIgnored private let duration: Duration
    @ObservationIgnored private var hideTask: Task<Void, Never>?

    public init(motion: StoreMotion, words: StoreWords, duration: Duration = .seconds(1.6)) {
        self.motion = motion
        self.words = words
        self.duration = duration
    }

    /// store 说的一句，字由 App 给。
    public func show(_ phrase: StoreText) {
        show(words(phrase))
    }

    /// 现成的字：界面上拼好的、后端给的。
    public func show(_ text: String) {
        hideTask?.cancel()
        motion.animate(.toastIn) { message = text }
        hideTask = Task { [weak self, duration] in
            try? await Task.sleep(for: duration)
            guard !Task.isCancelled, let self else { return }
            motion.animate(.toastOut) { message = nil }
        }
    }
}
