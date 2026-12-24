import Foundation

/// 后端的钱包（/me/wallet）：能不能聊一律听它的。Billing 去取，PlusStore 按它决定什么时候弹付费墙、什么时候说一句。
public struct PlusWallet: Codable, Equatable, Sendable {
    /// exempt 不限量，plus 订阅中，trial 试用中，pack 只剩加量包，empty 什么都没了。
    public let tier: String
    public let canChat: Bool
    public let canAct: Bool
    public let periodUsed: Double?
    public let periodEnd: String?
    public let packMonths: Double
    public let trialLeft: Double?
    /// 后端开没开按钱包拦（没开时只记账，App 也不弹付费墙）。
    public let enforced: Bool?
    /// 订过 Sofy Plus、现在停了：用来分清「试用额度用完了」和「Sofy Plus 到期了」。老后端没有这一项。
    public var lapsed: Bool?
    /// 新号的试用还等着查设备（DeviceCheck）：App 生成令牌交给 /me/device。老后端没有这一项。
    public var needsDevice: Bool?

    public init(tier: String, canChat: Bool, canAct: Bool, periodUsed: Double?, periodEnd: String?, packMonths: Double, trialLeft: Double?,
                enforced: Bool?, lapsed: Bool? = nil, needsDevice: Bool? = nil) {
        self.tier = tier
        self.canChat = canChat
        self.canAct = canAct
        self.periodUsed = periodUsed
        self.periodEnd = periodEnd
        self.packMonths = packMonths
        self.trialLeft = trialLeft
        self.enforced = enforced
        self.lapsed = lapsed
        self.needsDevice = needsDevice
    }

    /// 还能不能聊：后端没开拦截时一律当能聊。
    public var blocksChat: Bool { enforced == true && !canChat }
    public var isSubscribed: Bool { tier == "plus" }
}

/// Sofy Plus 那一页为什么打开。
public enum PaywallReason: Sendable {
    /// 设置里点进来。
    case browse
    /// 试用额度用完了（或订阅停了、加量包也用完了）。
    case trialOver
    /// 订阅用户这个月的用量用完了：只卖加量包。
    case quotaOut
    /// 试用里 Sofy 第一次主动找过他以后，介绍一次 Sofy Plus（PlusStore.offerAfterOutreach）。
    case offer
}

/// 快用完时首页顶上 Sofy 的胶囊展开说的那一句。
public enum PlusNotice: Sendable {
    /// 试用额度剩两成。
    case trialRunningLow
    /// 订阅用户这个月剩一成。
    case quotaRunningLow
}
