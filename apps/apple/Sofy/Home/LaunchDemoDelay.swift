import Foundation

#if DEBUG
extension HomeView {
    /// -demoDelay <秒>：-demoHub、-demoSettings、-demoPaywall 多久再打开（默认 0.6 秒；量连上以后再打开要多久出内容时设长一点）。
    static var demoDelay: Duration {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoDelay"), index + 1 < arguments.count, let seconds = Double(arguments[index + 1]) else { return .seconds(0.6) }
        return .seconds(seconds)
    }
}
#endif
