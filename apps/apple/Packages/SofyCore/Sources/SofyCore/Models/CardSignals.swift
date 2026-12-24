import SofyWire

/// 他对一张卡的反应，和协议里 page_signal 的 signal 一致。
public enum PageSignal: String, Sendable {
    case like, dislike, open, save, dismiss
}

/// 卡的详情报告：拿一篇（还没要到是 nil）、要一篇。主控台（CardStore.reportAccess）交给卡片界面，界面放在环境值 cardReports 里。
public struct CardReports {
    public let report: (String) -> WireCardReport?
    public let read: (String) -> Void

    public init(report: @escaping (String) -> WireCardReport?, read: @escaping (String) -> Void) {
        self.report = report
        self.read = read
    }
}
