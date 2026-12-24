import Foundation

extension NotificationCenter {
    /// 在主线程上同步收一种通知，回调直接是 MainActor 的。
    /// 系统保证 queue: .main 的观察者在主线程上调；用 MainActor.assumeIsolated 把这个保证告诉编译器，不在主线程上会当场停下，不会悄悄出错。
    /// App 里只在这一处这样做。要当下就办完的（退到后台前马上存一份）用它，不急的也可以用 notifications(named:) 的异步序列。
    @discardableResult
    func observeOnMain(_ name: Notification.Name, object: AnyObject? = nil, _ handler: @escaping @Sendable @MainActor () -> Void) -> any NSObjectProtocol {
        addObserver(forName: name, object: object, queue: .main) { _ in
            MainActor.assumeIsolated { handler() }
        }
    }
}
