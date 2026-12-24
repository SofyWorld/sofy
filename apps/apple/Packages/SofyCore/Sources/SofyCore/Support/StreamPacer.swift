import Foundation

/// 流式回话的节奏。服务端的字一块一块来，块有大有小、间隔忽快忽慢，直接贴进气泡就是一顿一顿地跳。
/// 这里先收进缓冲，再按稳定的节奏一点点吐出去：平时一秒三十来个字，积压多了就吐得快一些，
/// 保证不会落后服务端太多。一条说完（done）之后等缓冲吐干净再收尾，最后几个字不会一下子蹦出来。
@MainActor
final class StreamPacer {
    /// 每一拍的间隔。
    private static let tick: Duration = .milliseconds(33)
    /// 积压的字大约分这么多拍吐完。
    private static let catchUpTicks = 10.0

    private var backlog: [String: [Character]] = [:]
    /// 按开始的先后吐，一次只吐一条。
    private var order: [String] = []
    private var finishers: [String: () -> Void] = [:]
    private var task: Task<Void, Never>?
    private let emit: (_ itemId: String, _ text: String) -> Void

    init(emit: @escaping (_ itemId: String, _ text: String) -> Void) {
        self.emit = emit
    }

    /// 还有没吐完的字。
    var isStreaming: Bool { !order.isEmpty }

    func push(_ text: String, to itemId: String) {
        if backlog[itemId] == nil { order.append(itemId) }
        backlog[itemId, default: []].append(contentsOf: text)
        start()
    }

    /// 服务端说完了这一条：缓冲吐干净以后再执行收尾。没在吐的直接执行。
    func finish(_ itemId: String, then action: @escaping () -> Void) {
        guard backlog[itemId] != nil else {
            action()
            return
        }
        finishers[itemId] = action
    }

    /// 他点了停止：没吐的字一次贴出来，不再慢慢吐。服务端随后的 done 照常收尾。
    func flush(_ itemId: String) {
        guard let pending = backlog[itemId], !pending.isEmpty else { return }
        backlog[itemId] = []
        emit(itemId, String(pending))
    }

    func flushAll() {
        for itemId in order { flush(itemId) }
    }

    /// 这一条不要了（生成失败、被撤回），没吐的字丢掉，也不收尾。
    func cancel(_ itemId: String) {
        backlog[itemId] = nil
        finishers[itemId] = nil
        order.removeAll { $0 == itemId }
    }

    private func start() {
        guard task == nil else { return }
        task = Task { [weak self] in
            while let self, !Task.isCancelled {
                guard self.step() else { break }
                try? await Task.sleep(for: Self.tick)
            }
            self?.task = nil
        }
    }

    /// 吐一拍。没有要吐的了返回 false。
    private func step() -> Bool {
        guard let itemId = order.first, var pending = backlog[itemId] else { return false }
        if pending.isEmpty {
            // 字吐完了但服务端还没说完：等下一块。说完了就收尾，换下一条。
            guard let finisher = finishers.removeValue(forKey: itemId) else { return true }
            backlog[itemId] = nil
            order.removeFirst()
            finisher()
            return !order.isEmpty
        }
        let count = max(1, Int((Double(pending.count) / Self.catchUpTicks).rounded(.up)))
        let chunk = String(pending.prefix(count))
        pending.removeFirst(min(count, pending.count))
        backlog[itemId] = pending
        emit(itemId, chunk)
        return true
    }
}
