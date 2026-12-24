import Foundation
import os
import SofyLog
import SofyWire

private let homeLog = Logger.sofy("home")

/// 首页这一套 store 的组装处：按依赖的先后建好、接上彼此、接上连接，start() 之后才去连、摆本机缓存。
/// LaunchCoordinator 进首页时建一份（App 的 HomeStores.inApp）；离开首页（退出登录）整个扔掉，下次进首页重新建。
/// 这里不碰系统：前后台、推送、念字和收费由 App 那边接（HomeStores+App.swift 的 startInApp，回到前台时叫 appBecameActive 这几个）。
///
/// 谁依赖谁（箭头指向被依赖的）：
///   composer、plus、toasts → connection
///   chat → connection、composer、plus、toasts；cards、today → chat；review → long；long → connection；world → chat；voice → chat；memory、toolkit、account → connection
///   chat 反过来弱引用 world、voice（在故事里、开着语音时对话的样子不一样）；服务端的消息由 router 分给各个 store。
/// 界面直接拿要用的那个 store（stores.chat、stores.today……）；HomeModel 那层转发 删了。
@MainActor
public final class HomeStores {
    public let toasts: ToastCenter
    public let connection: ConnectionController
    public let composer: ComposerStore
    public let plus: PlusStore
    public let chat: ChatStore
    public let cards: CardStore
    public let today: TodayStore
    public let long: LongTermStore
    public let review: ReviewStore
    public let memory: MemoryStore
    public let toolkit: ToolkitStore
    public let world: WorldStore
    public let voice: VoiceController
    public let account: AccountController
    let router: ServerMessageRouter
    let frameCache: FrameCache

    /// 小组件摘要要的数据变了（对话、近期、长期）：App 的 HomeStores.inApp 接上 WidgetPublisher.schedule。
    public var onWidgetDataChange: () -> Void = {}
    /// 退到后台前：小组件马上写一份，等不到去抖的那一下了。
    public var onEnterBackground: () -> Void = {}

    private let services: StoreServices
    private var started = false

    /// 外面接进来的东西：本机服务、动效、手机、账号、钱包、语音、实时活动、文件，和离线演示摆的。
    /// 正式跑用 App 的 `HomeStores.Outside.live`，测试换成假的。
    public struct Outside {
        public var services: StoreServices
        public var motion: StoreMotion
        public var device: ToolkitStore.Device
        public var account: AccountController.Environment
        public var wallet: PlusStore.WalletSource
        public var voice: VoiceController.Hardware
        public var worldActivity: WorldStore.Activity
        public var files: ComposerStore.Files
        /// 离线演示（transport 为 nil）时各个 store 摆的。
        public var demo: OfflineDemo
        public var chatTiming: ChatStore.Timing

        public init(services: StoreServices, motion: StoreMotion, device: ToolkitStore.Device, account: AccountController.Environment,
                    wallet: PlusStore.WalletSource, voice: VoiceController.Hardware, worldActivity: WorldStore.Activity,
                    files: ComposerStore.Files, demo: OfflineDemo, chatTiming: ChatStore.Timing = ChatStore.Timing()) {
            self.services = services
            self.motion = motion
            self.device = device
            self.account = account
            self.wallet = wallet
            self.voice = voice
            self.worldActivity = worldActivity
            self.files = files
            self.demo = demo
            self.chatTiming = chatTiming
        }
    }

    /// transport 为 nil 是离线演示。accountId：这台设备现在的账号，本机缓存按它存。
    public init(transport: (any ServerTransport)?, accountId: String?, outside: Outside) {
        let services = outside.services
        let motion = outside.motion
        let demo = outside.demo
        self.services = services
        toasts = ToastCenter(motion: motion, words: services.words)
        connection = ConnectionController(transport: transport, motion: motion)
        composer = ComposerStore(connection: connection, toast: toasts, motion: motion, files: outside.files, words: services.words)
        plus = PlusStore(wallet: outside.wallet, defaults: services.defaults, motion: motion)
        chat = ChatStore(feed: transport == nil ? demo.feed : [], connection: connection, composer: composer, plus: plus,
                         toast: toasts, services: services, motion: motion, cacheAccount: accountId, timing: outside.chatTiming)
        cards = CardStore(connection: connection, chat: chat, services: services, motion: motion)
        frameCache = FrameCache(services: services, account: accountId)
        today = TodayStore(connection: connection, chat: chat, services: services, motion: motion, demo: demo)
        long = LongTermStore(connection: connection, services: services, motion: motion, demo: demo)
        review = ReviewStore(long: long)
        memory = MemoryStore(connection: connection, motion: motion, demo: demo)
        toolkit = ToolkitStore(connection: connection, toast: toasts, device: outside.device, demo: demo)
        world = WorldStore(connection: connection, chat: chat, toast: toasts, services: services, motion: motion, activity: outside.worldActivity)
        voice = VoiceController(connection: connection, chat: chat, toast: toasts, motion: motion, hardware: outside.voice)
        account = AccountController(connection: connection, toast: toasts, defaults: services.defaults, environment: outside.account)
        router = ServerMessageRouter(chat: chat, cards: cards, frameCache: frameCache, today: today, long: long, memory: memory, toolkit: toolkit, world: world, account: account, plus: plus)
        wire()
    }

    /// store 之间往下（依赖的一方）是强引用，往上的回调一律 weak：哪个 store 被还没做完的 Task 多留了一会儿，
    /// 回调时找不到别的 store 就算了，不会碰到已经释放的东西。
    private func wire() {
        chat.world = world
        chat.voice = voice
        voice.world = world
        composer.onEdit = { [weak chat] in chat?.draftChanged() }
        chat.onFeedChange = { [weak self] in self?.onWidgetDataChange() }
        today.onWidgetDataChange = { [weak self] in self?.onWidgetDataChange() }
        long.onWidgetDataChange = { [weak self] in self?.onWidgetDataChange() }
        connection.onMessage = { [weak router] message in router?.handle(message) }
        connection.onStatusChange = { [weak router] old, new in router?.connectionChanged(from: old, to: new) }
        connection.onFrame = { [weak frameCache] frame in frameCache?.keep(frame) }
        connection.onSessionEnded = { [weak account] in account?.sessionEnded() }
        connection.lastSeq = { [weak chat] in chat?.lastSeq ?? 0 }
        world.onSessionEnded = { [weak account] in account?.sessionEnded() }
        account.clearLocalState = { [weak self] in self?.clearLocalState() }
        account.onAccountChange = { [weak chat, weak frameCache, weak plus] accountId in
            chat?.cacheAccount = accountId
            frameCache?.account = accountId
            plus?.accountChanged()
        }
    }

    /// 开始：摆上本机存的对话和主控台，开始连。只做一次。App 那边先接好念字和收费，连上以后再听前后台（startInApp）。
    public func start() {
        guard !started else { return }
        started = true
        // 开屏先按手里的（本机缓存或演示）写一份，小组件不用等网络。
        onWidgetDataChange()
        guard connection.isLive else { return }
        LoadTrace.mark("start")
        chat.restoreCache()
        router.replayCachedHub()
        LoadTrace.mark("cacheReplayed")
        connection.start()
    }

    // MARK: App 的前后台（App 那边听系统的通知，叫这几个）

    /// 回到前台：先确认连接还活着，断了马上重连（国内网络下后台回来常常是死连接）；
    /// 可能刚交过来一张屏幕、刚开了一样权限：还连着的话马上交给 Sofy。
    public func appBecameActive() {
        connection.wake()
        chat.sendScreenHandoffs()
        cards.sendWidgetAttention()
        toolkit.sendDeviceContext()
    }

    /// 退到后台前把最后一页存下，等不到去抖的那一下了：同步收，回调返回之前就存好。
    public func appEnteringBackground() {
        chat.saveCache(now: true)
        onEnterBackground()
    }

    /// 权限页上刚开了一样（日历、位置、健康）：马上把手机的情况交给 Sofy（device_context），她回话、想事情时就用得上。
    public func phoneAccessChanged() {
        toolkit.sendDeviceContext()
    }

    /// 离开首页、换号时清掉这台设备上各个 store 的状态和本机缓存，对话流一起清空。
    public func clearLocalState() {
        // 上一个号约好的本机提醒（LocalNudges）别在换号以后还弹。
        services.clearNudges()
        world.clear()
        voice.clear()
        composer.reset()
        chat.clear()
        frameCache.clear()
        cards.clear()
        today.clear()
        long.clear()
        memory.clear()
        toolkit.clear()
        chat.clearFeed()
    }

    #if DEBUG
    private struct DemoSnapshot: Decodable {
        /// 解不出来的一条跳过，不让整份读不出来。
        struct Entry<Value: Decodable>: Decodable {
            let value: Value?
            init(from decoder: Decoder) throws { value = homeLog.attempt("decode a demo snapshot entry") { try Value(from: decoder) } }
        }
        let items: [Entry<WireItem>]
        var tracked: Entry<WireTracked>?
        /// 卡的详情（card_report），离线时点开卡直接看这一篇。
        var reports: [Entry<WireCardReport>]?
    }

    /// -demoSnapshot <路径>：离线时摆上 /admin/snapshot 导出的一份（卡、在看的数、卡的详情），用真实数据看排版。
    public func loadDemoSnapshot(path: String) {
        do {
            let snapshot = try JSONDecoder().decode(DemoSnapshot.self, from: Data(contentsOf: URL(fileURLWithPath: path)))
            chat.loadDemo(snapshot.items.compactMap(\.value))
            cards.loadDemo(reports: snapshot.reports?.compactMap(\.value) ?? [])
            if let tracked = snapshot.tracked?.value { long.applyTracked(tracked) }
        } catch {
            homeLog.error("demo snapshot unreadable: \(error.logReason, privacy: .public)")
        }
    }
    #endif
}
