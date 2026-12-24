import Foundation
import Observation

/// Sofy Plus 在首页上的两样：用量用完时整页弹出的付费墙，快用完时顶上胶囊说的那一句。
/// 能不能聊一律听后端的钱包（PlusWallet，Billing 去取）；这里只管什么时候弹、什么时候说，说什么字由界面定。
@MainActor
@Observable
public final class PlusStore {
    /// 首页整页弹出的 Sofy Plus（试用用完、这个月的用量用完）。nil 是没弹，界面关掉时设回 nil。
    public var paywall: PaywallReason?
    /// 快用完时首页顶上 Sofy 的胶囊展开说的那一句（见 TopBar.notice），几秒后收回。nil 是没在说，界面点了也可以设回 nil。
    public var notice: PlusNotice?

    /// 钱包从哪来：手里最近一份（这次打开以后从后端取到的，本机存的上一份不算）、向后端重取一份。正式跑接 Billing.shared（`.live`）。
    public struct WalletSource {
        public var current: @MainActor () -> PlusWallet?
        public var refresh: @MainActor () async -> PlusWallet?
        /// 换了号：本机存的钱包换成这个号的那份。
        public var accountChanged: @MainActor () -> Void
        /// Sofy 一共主动找过他几次（后端 /me/recap 的 reachedOut）；取不到是 nil。
        public var reachedOut: @MainActor () async -> Int?

        public init(current: @escaping @MainActor () -> PlusWallet?, refresh: @escaping @MainActor () async -> PlusWallet?,
                    accountChanged: @escaping @MainActor () -> Void = {}, reachedOut: @escaping @MainActor () async -> Int? = { nil }) {
            self.current = current
            self.refresh = refresh
            self.accountChanged = accountChanged
            self.reachedOut = reachedOut
        }
    }

    @ObservationIgnored private let source: WalletSource
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let motion: StoreMotion
    /// 这次打开 App 已经自动弹过一次，就不再自己弹（他关掉了就别追着弹），发消息时再弹。
    @ObservationIgnored private var paywallShown = false
    @ObservationIgnored private var walletCheck: Task<Void, Never>?

    public init(wallet: WalletSource, defaults: UserDefaults, motion: StoreMotion) {
        source = wallet
        self.defaults = defaults
        self.motion = motion
    }

    /// 换了号（AccountController 报来的）。
    public func accountChanged() { source.accountChanged() }

    /// 他要发话时：用量用完了（后端开了按钱包收费时）就弹 Sofy Plus，返回 true，话先留在框里不发。
    public func blocksSending() -> Bool {
        guard let wallet = source.current(), wallet.blocksChat else { return false }
        paywall = wallet.isSubscribed ? .quotaOut : .trialOver
        return true
    }

    /// 连上和一轮回完时重取一次钱包：用量刚用完就弹 Sofy Plus；快用完了就让顶上的胶囊说一次。
    /// afterReply：一轮回完时的那次，试用里 Sofy 已经主动找过他、他也回过话了，就把 Sofy Plus 介绍一次（offerAfterOutreach）。
    public func checkWallet(afterReply: Bool = false) {
        walletCheck?.cancel()
        walletCheck = Task {
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled, let wallet = await source.refresh() else { return }
            noticeIfRunningLow(wallet)
            if wallet.blocksChat {
                guard !paywallShown, paywall == nil else { return }
                paywallShown = true
                paywall = wallet.isSubscribed ? .quotaOut : .trialOver
            } else if afterReply {
                await offerAfterOutreach(wallet)
            }
        }
    }

    static let outreachOfferKey = "plusOffer.afterOutreach"

    /// 付费墙挪到 Sofy 第一次主动来找他之后：他看到过 Sofy 会自己来找他，
    /// 这时候说 Sofy Plus 才说得通。只在试用里、只弹一次（这台设备记着），他刚和 Sofy 说完话时弹，不在他点通知进来那一下盖住 Sofy 的话。
    func offerAfterOutreach(_ wallet: PlusWallet) async {
        guard wallet.tier == "trial", !paywallShown, paywall == nil, !defaults.bool(forKey: Self.outreachOfferKey) else { return }
        guard let count = await source.reachedOut(), count > 0, !Task.isCancelled, paywall == nil else { return }
        defaults.set(true, forKey: Self.outreachOfferKey)
        paywallShown = true
        paywall = .offer
    }

    /// 试用剩两成、订阅这个月剩一成时说一次，说过就不再说（订阅按这个月记，下个月可以再说一次）。force：不管说没说过都说（调界面用）。
    /// 首页不摆一直往下掉的数：试用里 Sofy 主动做的也在扣，数一直在掉会让人以为没用也在花，越看越想省着用。
    public func noticeIfRunningLow(_ wallet: PlusWallet, force: Bool = false) {
        guard notice == nil, paywall == nil else { return }
        let key: String
        let said: PlusNotice
        switch wallet.tier {
        case "trial":
            guard let left = wallet.trialLeft, left <= 0.2 else { return }
            key = "plusNotice.trial"
            said = .trialRunningLow
        case "plus":
            let left = 1 - (wallet.periodUsed ?? 0)
            guard left <= 0.1, left > 0.005 else { return }
            key = "plusNotice.plus.\(wallet.periodEnd ?? "")"
            said = .quotaRunningLow
        default:
            return
        }
        guard force || !defaults.bool(forKey: key) else { return }
        defaults.set(true, forKey: key)
        motion.animate(.notice) { notice = said }
        Task {
            try? await Task.sleep(for: .seconds(6))
            motion.animate(.notice) { notice = nil }
        }
    }
}
