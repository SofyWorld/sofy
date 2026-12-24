import Foundation

/// 首页那几样数据的本机缓存（摆着的卡、在追的事、在看的数、提醒、记忆、连接和技能）：服务端发来的帧原样按账号存下，
/// 冷启动由 router 按服务端发来时一样的路重放一遍，不用等网络。从 HubStore 挪出来：它不属于哪一个 store。
@MainActor
final class FrameCache {
    /// 存本机缓存用的账号，换号时跟着换。
    var account: String?
    private let services: StoreServices

    init(services: StoreServices, account: String?) {
        self.services = services
        self.account = account
    }

    /// 收到的一帧：是要缓存的那几种就原样存下来（哪几种由 StoreServices.keepHubFrame 认）。
    func keep(_ frame: Data) {
        guard let account else { return }
        services.keepHubFrame(frame, account)
    }

    /// 上次存下的几帧。
    func frames() -> [Data] {
        guard let account else { return [] }
        return services.loadHubFrames(account)
    }

    func clear() {
        if let account { services.clearHub(account) }
    }
}
