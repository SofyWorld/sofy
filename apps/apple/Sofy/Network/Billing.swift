import DeviceCheck
import Foundation
import Observation
import StoreKit
import os
import SofyCore
import SofyLog

private let billingLog = Logger.sofy("billing")

/// 收费：订阅 Sofy Plus 和加量包，走苹果内购（StoreKit 2）。
/// App 只管买和显示：买完把交易交给后端（/billing/verify），后端回苹果核对、记进钱包，能不能用一律由后端的钱包说了算。
/// 购买时带上 appAccountToken = Sofy 的用户 id，苹果之后的每条通知后端都能直接认出是谁。
@MainActor
@Observable
final class Billing {
    static let shared = Billing()

    nonisolated static let monthly = "com.example.sofy.plus.monthly"
    nonisolated static let yearly = "com.example.sofy.plus.yearly"
    nonisolated static let smallPack = "com.example.sofy.pack.small"
    nonisolated static let largePack = "com.example.sofy.pack.large"

    /// 付费墙顶上「这些天 Sofy 替你做了什么」（后端 /me/recap，见 SofyAgent.recap）。
    struct Recap: Codable, Equatable {
        struct Find: Codable, Equatable, Hashable {
            let title: String
            /// 那期近期是哪天的，YYYY-MM-DD。
            let day: String
        }

        let since: String?
        let days: Int
        let remembered: Int
        let reachedOut: Int
        let skillRuns: Int
        let finds: [Find]

        /// 新号什么都还没有，就不摆这一块。
        var isEmpty: Bool { remembered == 0 && reachedOut == 0 && skillRuns == 0 && finds.isEmpty }
    }

    /// 他现在的订阅，从 StoreKit 读：哪一档、这一期到哪天、到期会不会自动续。钱包只管用量，这几样只在 Sofy Plus 页上给他看。
    struct Renewal: Equatable {
        let productId: String
        let expiresAt: Date?
        let willRenew: Bool
        /// 扣款没成功、苹果给的宽限期里：还能用，但要他去更新付款方式。
        var inGrace = false

        var isYearly: Bool { productId == Billing.yearly }
    }

    private(set) var products: [String: Product] = [:]
    /// 上次从 App Store 取到的价格（已经按商店地区写好的字）和年付省几成，存在本机：打开 Sofy Plus 先摆这一份，StoreKit 回来再换。
    /// 换了商店地区时头一眼可能是旧币种，商品一到就换成新的（价格打开才要，要等一两秒）。
    private(set) var cachedPrices: PriceCache
    private(set) var wallet: PlusWallet? {
        didSet { if walletIsFresh, let wallet, wallet != oldValue { saveCached(wallet, Self.walletKey) } }
    }
    /// 手里的钱包是这次打开以后从后端取的（不是本机存的上一份）。拦不拦发话只认取过的，存的那份只拿来摆页面。
    private(set) var walletIsFresh = false
    private(set) var renewal: Renewal?
    private(set) var recap: Recap? {
        didSet { if let recap, recap != oldValue { saveCached(recap, Self.recapKey) } }
    }
    /// 正在买哪一个（按钮转圈用）。
    private(set) var buying: String?
    private(set) var loadingProducts = false
    /// 商品没取到（没联网，或者 App Store Connect 里还没建好）：付费墙说一声，别一直转。
    private(set) var productsFailed = false
    /// 年付挂着苹果的免费试用、这个 Apple 账户还能用：试用几天。付费墙的按钮和扣款说明照它写（App Store 3.1.2 要把试用写清楚）。
    /// App Store Connect 里没配试用、或者他用过了是 nil，付费墙照常。
    private(set) var yearlyTrialDays: Int?

    @ObservationIgnored var baseURL: URL?
    @ObservationIgnored var token: () -> String? = { nil }
    @ObservationIgnored private var updates: Task<Void, Never>?
    @ObservationIgnored private var prefetch: Task<Void, Never>?
    @ObservationIgnored private var productsLoad: Task<Void, Never>?
    @ObservationIgnored private let defaults: UserDefaults

    /// 存在本机的价格：商品 id 到写好的价格，和年付省几成。
    struct PriceCache: Codable, Equatable {
        var prices: [String: String] = [:]
        var yearlySaving: Int?
    }

    private static let pricesKey = "sofy-plus-prices"
    private static let walletKey = "sofy-plus-wallet"
    private static let recapKey = "sofy-plus-recap"

    private init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        cachedPrices = Self.decodeCached(PriceCache.self, from: defaults.data(forKey: Self.pricesKey)) ?? PriceCache()
    }

    /// 启动时调一次：接住在别处完成的购买（另一台设备、家长同意、续订），交给后端；首页摆出来以后在后台把商品和订阅先取好，
    /// 打开 Sofy Plus 时不用再等 App Store（钱包连上时 PlusStore 已经在取）。
    func start(baseURL: URL?, token: @escaping () -> String?) {
        self.baseURL = baseURL
        self.token = token
        guard updates == nil else { return }
        // 上次存的钱包、这些天先摆着（按账号存；在这里读而不在 init 里，读账号要碰钥匙串）。
        if wallet == nil { wallet = Self.loadCached(PlusWallet.self, Self.walletKey, defaults: defaults) }
        if recap == nil { recap = Self.loadCached(Recap.self, Self.recapKey, defaults: defaults) }
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                await self?.deliver(result)
            }
        }
        prefetch = Task(priority: .utility) { [weak self] in
            // 让开首页的第一帧和连接：StoreKit 的请求不急在这一秒。
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
            guard let self else { return }
            let renewal = Task { await self.refreshRenewal() }
            await loadProducts()
            await renewal.value
        }
    }

    /// 换了号：手里上一个号的钱包、这些天换成这个号存过的（没存过就空着，等后端），价格跟着 Apple 账户和地区走，留着。
    func accountChanged() {
        walletIsFresh = false
        wallet = Self.loadCached(PlusWallet.self, Self.walletKey, defaults: defaults)
        recap = Self.loadCached(Recap.self, Self.recapKey, defaults: defaults)
        renewal = nil
    }

    /// 打开 Sofy Plus：上次的价格、钱包、这些天先摆着，几样一起在后台重取（原来一样等完再取下一样，要两秒多）。
    func refreshForPage() async {
        if price(Self.yearly) != nil { LoadTrace.mark("pricesFromCache") }
        if wallet != nil { LoadTrace.mark("walletFromCache") }
        // 四样各起一个任务（都在主线程上，等网络时互相让开），一起等完。
        let jobs = [
            Task { await loadProducts(); LoadTrace.mark("products") },
            Task { await refreshWallet(); LoadTrace.mark("wallet") },
            Task { await refreshRenewal(); LoadTrace.mark("renewal") },
            Task { await refreshRecap(); LoadTrace.mark("recap") },
        ]
        for job in jobs { await job.value }
    }

    /// 向 App Store 要商品。同时有几处在要（启动时的预取、打开页面、点了买）就等同一次，不各要一遍；取到了就不再要。
    func loadProducts() async {
        guard products.isEmpty else { return }
        if let productsLoad {
            await productsLoad.value
            return
        }
        let load = Task { await fetchProducts() }
        productsLoad = load
        loadingProducts = true
        await load.value
        loadingProducts = false
        productsLoad = nil
    }

    private func fetchProducts() async {
        productsFailed = false // 上次没取到，这次重取的时候照样摆骨架
        do {
            let loaded = try await Product.products(for: [Self.monthly, Self.yearly, Self.smallPack, Self.largePack])
            products = Dictionary(uniqueKeysWithValues: loaded.map { ($0.id, $0) })
            productsFailed = products.isEmpty
            if !products.isEmpty { savePrices() }
            yearlyTrialDays = await Self.freeTrialDays(products[Self.yearly])
        } catch {
            productsFailed = true
            billingLog.error("load products failed: \(error.logReason, privacy: .public)")
        }
    }

    /// 这一档的首次订阅优惠是免费试用、他还能用：试用几天，不然 nil。
    private static func freeTrialDays(_ product: Product?) async -> Int? {
        guard let subscription = product?.subscription,
              let offer = subscription.introductoryOffer, offer.paymentMode == .freeTrial,
              await subscription.isEligibleForIntroOffer else { return nil }
        let period = offer.period
        switch period.unit {
        case .day: return period.value
        case .week: return period.value * 7
        case .month: return period.value * 30
        case .year: return period.value * 365
        @unknown default: return nil
        }
    }

    @discardableResult
    func refreshWallet() async -> PlusWallet? {
        #if DEBUG
        if let demo = Self.demoWallet {
            walletIsFresh = true
            wallet = demo
            return demo
        }
        #endif
        guard let baseURL, let token = token() else { return wallet }
        var request = URLRequest(url: baseURL.appending(path: "me/wallet"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = await billingLog.attempt("fetch wallet", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = billingLog.attempt("decode wallet", { try JSONDecoder().decode(PlusWallet.self, from: data) }) else { return wallet }
        walletIsFresh = true
        wallet = decoded
        if decoded.needsDevice == true, let checked = await claimTrial(baseURL: baseURL, token: token) { return checked }
        return decoded
    }

    func refreshRecap() async {
        #if DEBUG
        if Self.demoWallet != nil {
            recap = Self.demoRecap
            return
        }
        #endif
        guard let baseURL, let token = token() else { return }
        var request = URLRequest(url: baseURL.appending(path: "me/recap"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = await billingLog.attempt("fetch recap", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = billingLog.attempt("decode recap", { try JSONDecoder().decode(Recap.self, from: data) }) else { return }
        recap = decoded
    }

    /// 订阅的档位和续费日从这台设备的 Apple 账户读（换了 Apple 账户买的读不到，页面上就不写这两样）。
    func refreshRenewal() async {
        #if DEBUG
        if Self.demoWallet?.isSubscribed == true {
            renewal = Renewal(productId: Self.yearly, expiresAt: Calendar.current.date(byAdding: .year, value: 1, to: Self.demoSubscribed), willRenew: true)
            return
        }
        #endif
        var latest: Renewal?
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result, transaction.productType == .autoRenewable else { continue }
            var willRenew = true
            var inGrace = false
            if let status = await transaction.subscriptionStatus {
                if case .verified(let info) = status.renewalInfo { willRenew = info.willAutoRenew }
                inGrace = status.state == .inGracePeriod
            }
            latest = Renewal(productId: transaction.productID, expiresAt: transaction.expirationDate, willRenew: willRenew, inGrace: inGrace)
        }
        renewal = latest
    }

    // MARK: 价格怎么写

    /// 价格和折合每月的数都用 priceFormatStyle（商店地区的币种、手机语言的写法），同一页上两处写法一致；
    /// 别混用 displayPrice，原来同一页上一边写 US$20.00、一边写 $1.67。
    func price(_ productId: String) -> String? {
        #if DEBUG
        if products[productId] == nil, Self.demoWallet != nil { return Self.demoPrices[productId] }
        #endif
        guard let product = products[productId] else { return cachedPrices.prices[productId] }
        return product.price.formatted(product.priceFormatStyle)
    }

    /// 这一档的价格还在等 App Store（本机也没存过）：页面上先摆一道骨架，不写「—」。
    func priceLoading(_ productId: String) -> Bool {
        price(productId) == nil && !productsFailed
    }

    /// 这一档能不能买：商品从 App Store 取到了（调试包演示钱包时一律当能买，看按钮的样子）。
    func isAvailable(_ productId: String) -> Bool {
        #if DEBUG
        if Self.demoWallet != nil { return true }
        #endif
        // 商品还在路上、本机有上次的价格：按钮先亮着，点了等商品到了再买（buy 里等）。
        return products[productId] != nil || (cachedPrices.prices[productId] != nil && !productsFailed)
    }

    /// 年付比按月付一年省几成，按这个地区两档的真实价格算；算不出来或者不省就是 nil。
    var yearlySaving: Int? {
        #if DEBUG
        if products.isEmpty, Self.demoWallet != nil { return 33 }
        #endif
        guard let monthly = products[Self.monthly]?.price, let yearly = products[Self.yearly]?.price, monthly > 0 else { return cachedPrices.yearlySaving }
        let full = monthly * 12
        let saved = NSDecimalNumber(decimal: (full - yearly) / full * 100).doubleValue
        let percent = Int(saved.rounded(.down))
        return percent > 0 ? percent : nil
    }

    /**
     * 新号的试用要这台手机头一回领（防批量注册刷试用）：生成苹果的 DeviceCheck 令牌交给后端，
     * 后端问苹果这台手机领过没有。模拟器和不支持的设备生成不了，就不交（后端没配 DeviceCheck 时本来也不查）。
     */
    private func claimTrial(baseURL: URL, token: String) async -> PlusWallet? {
        guard DCDevice.current.isSupported,
              let deviceToken = await billingLog.attempt("generate DeviceCheck token", { try await DCDevice.current.generateToken() }) else { return nil }
        #if DEBUG
        let development = true
        #else
        let development = false
        #endif
        var request = URLRequest(url: baseURL.appending(path: "me/device"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = billingLog.attempt("encode device check") {
            try JSONSerialization.data(withJSONObject: ["token": deviceToken.base64EncodedString(), "development": development])
        }
        guard let (data, response) = await billingLog.attempt("claim trial", { try await URLSession.shared.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let decoded = billingLog.attempt("decode trial wallet", { try JSONDecoder().decode(PlusWallet.self, from: data) }) else { return nil }
        walletIsFresh = true
        wallet = decoded
        return decoded
    }

    enum Outcome: Equatable {
        case done, cancelled, pending, failed(String)
    }

    /// 买一样：订阅或者加量包。买成了、后端也记上了才算 done。
    func buy(_ productId: String) async -> Outcome {
        if products[productId] == nil { await loadProducts() }
        guard let product = products[productId] else { return .failed(String(localized: "商品还没加载出来，等会儿再试")) }
        guard let userId = SofyAccount.currentId.flatMap(UUID.init(uuidString:)) else { return .failed(String(localized: "先登录再买")) }
        buying = productId
        defer { buying = nil }
        do {
            switch try await product.purchase(options: [.appAccountToken(userId)]) {
            case .success(let result):
                return await deliver(result)
            case .userCancelled:
                return .cancelled
            case .pending:
                return .pending
            @unknown default:
                return .failed(String(localized: "没买成，等会儿再试"))
            }
        } catch {
            return .failed(String(localized: "没买成：\(error.localizedDescription)", comment: "买的时候出错，后面是系统给的原因"))
        }
    }

    /// 恢复购买：让苹果把这个 Apple 账户的购买同步过来，订阅交给后端核对一遍。加量包记在 Sofy 账号上，不靠这里恢复。
    func restore() async -> Outcome {
        do {
            try await AppStore.sync()
        } catch {
            return .failed(String(localized: "没连上 App Store，等会儿再试"))
        }
        var found = false
        for await result in Transaction.currentEntitlements {
            if case .done = await deliver(result) { found = true }
        }
        return found ? .done : .failed(String(localized: "这个 Apple 账户下没有找到 Sofy Plus 订阅"))
    }

    /// 一笔交易交给后端核对入账，后端记上了再 finish（没记上就留着，下次启动 Transaction.updates 还会再给）。
    @discardableResult
    private func deliver(_ result: VerificationResult<Transaction>) async -> Outcome {
        guard case .verified(let transaction) = result else { return .failed(String(localized: "这笔交易没通过验证")) }
        guard let baseURL, let token = token() else { return .failed(String(localized: "现在连不上 Sofy，等会儿再试")) }
        var request = URLRequest(url: baseURL.appending(path: "billing/verify"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = billingLog.attempt("encode transaction") { try JSONEncoder().encode(["jws": result.jwsRepresentation]) }
        guard let (data, response) = await billingLog.attempt("verify transaction", { try await URLSession.shared.data(for: request) }) else {
            return .failed(String(localized: "现在连不上 Sofy，等会儿再试"))
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            // 后端给的原因原样转给他看。
            let message = billingLog.attempt("decode verify error") { try JSONDecoder().decode([String: String].self, from: data) }?["error"]
            return .failed(message ?? String(localized: "买成了但还没记上，等会儿打开 App 会自动补上"))
        }
        if let decoded = billingLog.attempt("decode verified wallet", { try JSONDecoder().decode(PlusWallet.self, from: data) }) {
            walletIsFresh = true
            wallet = decoded
        }
        await transaction.finish()
        await refreshWallet()
        return .done
    }
}

// MARK: 本机存的价格、钱包、这些天

extension Billing {
    private func savePrices() {
        var cache = PriceCache()
        for (id, product) in products { cache.prices[id] = product.price.formatted(product.priceFormatStyle) }
        cache.yearlySaving = yearlySaving
        guard cache != cachedPrices else { return }
        cachedPrices = cache
        if let data = billingLog.attempt("encode price cache", { try JSONEncoder().encode(cache) }) { defaults.set(data, forKey: Self.pricesKey) }
    }

    /// 钱包、这些天按账号存：换了号读不到上一个号的。
    private func saveCached<T: Encodable>(_ value: T, _ key: String) {
        #if DEBUG
        if Self.demoWallet != nil { return } // 演示的钱包、这些天不存，别留到下次真连后端时摆出来
        #endif
        guard let account = SofyAccount.currentId,
              let data = billingLog.attempt("encode billing cache", { try JSONEncoder().encode(value) }) else { return }
        defaults.set(data, forKey: "\(key).\(account)")
    }

    private static func loadCached<T: Decodable>(_ type: T.Type, _ key: String, defaults: UserDefaults) -> T? {
        guard let account = SofyAccount.currentId else { return nil }
        return decodeCached(type, from: defaults.data(forKey: "\(key).\(account)"))
    }

    private static func decodeCached<T: Decodable>(_ type: T.Type, from data: Data?) -> T? {
        guard let data else { return nil }
        // 存的是旧版本的样子：当没存过，等后端、App Store 回来再存新的。
        return billingLog.attempt("decode billing cache", level: .debug) { try JSONDecoder().decode(type, from: data) }
    }
}

#if DEBUG
extension Billing {
    /// 截图、调界面用：-demoWallet trial|low|plus|pluslow|packing|quota|pack|empty|lapsed|exempt，不连后端也能看各种钱包下 Sofy Plus 的样子。
    static let demoWallet: PlusWallet? = {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoWallet"), index + 1 < arguments.count else { return nil }
        // 补满的那天和续费日是同一个几号：订阅那天起每月切一段（wallet-book.ts 的 usageWindow）。
        let refill = Calendar.current.date(byAdding: .month, value: 1, to: demoSubscribed).map { $0.formatted(.iso8601) }
        func wallet(_ tier: String, chat: Bool = true, used: Double? = nil, refill: String? = nil, packs: Double = 0, trial: Double? = nil, lapsed: Bool = false) -> PlusWallet {
            PlusWallet(tier: tier, canChat: chat, canAct: tier != "pack", periodUsed: used, periodEnd: refill, packMonths: packs, trialLeft: trial, enforced: true, lapsed: lapsed)
        }
        switch arguments[index + 1] {
        case "trial": return wallet("trial", trial: 0.62)
        case "low": return wallet("trial", trial: 0.08)
        case "plus": return wallet("plus", used: 0.38, refill: refill, packs: 1.5)
        case "pluslow": return wallet("plus", used: 0.93, refill: refill)
        case "packing": return wallet("plus", used: 1, refill: refill, packs: 1.5)
        case "quota": return wallet("plus", chat: false, used: 1, refill: refill)
        case "pack": return wallet("pack", packs: 1.5, lapsed: true)
        case "empty": return wallet("empty", chat: false)
        case "lapsed": return wallet("empty", chat: false, lapsed: true)
        case "exempt": return wallet("exempt")
        default: return nil
        }
    }()

    /// 模拟器里取不到商品（simctl 启动不带 StoreKit 配置），演示钱包时用假价格摆样子。
    static let demoPrices = [monthly: "$2.00", yearly: "$20.00", smallPack: "$1.00", largePack: "$3.00"]

    /// 演示用的「这些天」：用了 12 天的样子，找到的几样是正常人真会在意的事。
    static let demoRecap: Recap = {
        func day(_ ago: Int) -> String {
            (Calendar.current.date(byAdding: .day, value: -ago, to: .now) ?? .now).formatted(.iso8601.year().month().day())
        }
        return Recap(since: nil, days: 12, remembered: 48, reachedOut: 9, skillRuns: 14,
                     finds: [.init(title: "你关注的新模型发布了，要点理好了", day: day(0)),
                             .init(title: "雅思口语换题了，你练的那几题都在", day: day(1)),
                             .init(title: "你等的那副耳机降到 ¥899 了", day: day(2))])
    }()

    /// 演示用的订阅是十天前开的。
    static let demoSubscribed = Calendar.current.date(byAdding: .day, value: -10, to: .now) ?? .now
}
#endif
