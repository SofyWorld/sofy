import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let chatLog = Logger.sofy("chat")

/// 和 Sofy 的对话：对话流、乐观插入、流式补字、回话的样子（正在输入、停住了、没回上来）、往上翻、本机缓存，
/// 还有对话里的几个小动作（点选项、点表情、拍一拍、举报、小组件上点的做完了）。Sofy 此刻的表情（mood）也在这里。
///
/// 故事（WorldStore）和连续语音（VoiceController）会影响对话的样子：在故事里时话交给故事、回话计数给故事那边用，
/// 开着语音时冷启动的牌收起、表情不跟着输入框变。这两个由 HomeStores 接到 world、voice 上；没接（测试）就当不在故事里、没开语音。
@MainActor
@Observable
public final class ChatStore {
    // MARK: 对话流

    /// 对话流：服务端的条目映射过来，加上乐观插入的自己的话。界面显示用 displayedFeed。
    public internal(set) var feed: [FeedItem] {
        didSet { onFeedChange() }
    }
    /// Sofy 此刻的表情：顶栏的 Sofy、冷启动的问候、故事里的主持人都跟着它。
    public var mood: MoodCue = .idle
    /// 连上以后收到过第一次同步。
    public internal(set) var synced = false
    /// 首页摆着上次存在本机的那一页，服务端的还没到。开屏不用再等网络。
    public internal(set) var restored = false
    /// 对话前面还有更早的，翻到顶再取。
    public internal(set) var olderAvailable = false
    /// 正在取更早的一页。
    public internal(set) var loadingOlder = false

    // MARK: 回话的样子

    /// Sofy 回话中途停住了一会儿（在想、在用工具）：末尾再显示正在输入，不让他以为卡死了。
    public private(set) var replyQuiet = false
    /// Sofy 这一轮在先想一想再回（要等几秒），正在输入那里写"在想"。
    public internal(set) var sofyThinking = false
    /// Sofy 这句没回上来（模型出错、一分钟没动静）。对话末尾出一行"没回上来 · 重试"，点了按原样再回一遍。
    public internal(set) var replyFailed = false

    // MARK: 给界面的信号

    /// 对话里新来一条（不是补字）加一：输入框靠它轻震一下，不用盯着整个对话流，免得打字时跟着重绘。
    public internal(set) var arrivalTick = 0
    /// 流式每贴一段字加一：对话流靠它跟着长高的气泡往下走。
    public internal(set) var revealTick = 0
    /// 刚打开时整页摆上（本机存的那页，或者服务端给的最近一页）就加一：对话要直接落在最新一条上，
    /// 不管内容长高前滚动停在哪。
    public internal(set) var landingTick = 0
    /// 顶栏的 Sofy 被拍了一下（他拍她，或者她拍回他），头像跟着晃一下。
    public internal(set) var nudgeTick = 0
    /// 用了一张牌、开口说话、或者开始语音之后，冷启动的牌收起。
    public private(set) var deckDismissed = false
    /// 他要举报的那条：id 和按着的那条气泡的字。有值时首页弹原因，界面取消时设回 nil。
    public var pendingReport: (itemId: String, text: String)?

    /// 发了几句还没回完的话。连着发两句时，第一句回完不能把"在打字"收掉，所以按句数记，不用一个开关。
    private var pendingReplies = 0 {
        didSet { if pendingReplies > 0, oldValue == 0 { watchReply() } }
    }
    /// 点过的那组选项（条目 id）。服务端回显之前就先收起，不等网络。
    private var answeredChoices: Set<String> = []

    // MARK: 接上的别的 store

    /// 故事。nil 当不在故事里。
    @ObservationIgnored weak var world: WorldStore?
    /// 连续语音和按住说话。nil 当没开语音。
    @ObservationIgnored weak var voice: VoiceController?
    /// 对话流变了：小组件的摘要跟着重写（WidgetPublisher）。
    @ObservationIgnored var onFeedChange: () -> Void = {}
    /// 存本机缓存用的账号，连上之前就定下来，换号时跟着换。
    @ObservationIgnored var cacheAccount: String?

    @ObservationIgnored let connection: ConnectionController
    @ObservationIgnored let composer: ComposerStore
    @ObservationIgnored private let plus: PlusStore
    @ObservationIgnored let toast: ToastCenter
    @ObservationIgnored let services: StoreServices
    @ObservationIgnored let motion: StoreMotion
    @ObservationIgnored private let timing: Timing

    /// 首页对话里来自服务端的条目原样留一份：存本机缓存、算最早一条的序号都用它。
    @ObservationIgnored var wireItems: [String: WireItem] = [:]
    /// 手里最后一条服务端条目的序号，重连时报给服务端。
    @ObservationIgnored var lastSeq = 0
    /// Sofy 说话期间到的卡片和小字，等它说完再放出来。
    @ObservationIgnored var heldItems: [WireItem] = []
    /// 后端说排着的回话都回完了。他再发一句就不算了。
    @ObservationIgnored var serverIdle = false
    /// 回话里最后一次有动静（出字、来卡片）的时刻。
    @ObservationIgnored private var lastReplyActivity = Date.now
    @ObservationIgnored private var replyWatchdog: Task<Void, Never>?
    @ObservationIgnored private var cacheSave: Task<Void, Never>?
    @ObservationIgnored private var lastButtonTap: (tap: String, at: Date)?
    @ObservationIgnored private var lastNudgeAt = Date.distantPast
    /// 把服务端一块块的字匀成稳定的节奏贴进气泡。
    @ObservationIgnored lazy var pacer = StreamPacer { [weak self] itemId, text in
        self?.reveal(text, to: itemId)
    }

    /// 盯回话的几个时间：多久看一次、停住多久显示正在输入、多久没动静算断了。测试里调短。
    public struct Timing {
        public var poll: Duration = .milliseconds(400)
        public var quietAfter: TimeInterval = 1.2
        public var giveUpAfter: TimeInterval = 60
        public var cacheDelay: Duration = .seconds(1)

        public init(poll: Duration = .milliseconds(400), quietAfter: TimeInterval = 1.2, giveUpAfter: TimeInterval = 60, cacheDelay: Duration = .seconds(1)) {
            self.poll = poll
            self.quietAfter = quietAfter
            self.giveUpAfter = giveUpAfter
            self.cacheDelay = cacheDelay
        }
    }

    /// feed：开屏先摆的（离线演示是演示对话，连着后端时是空的，随后摆上本机缓存）。
    public init(feed: [FeedItem], connection: ConnectionController, composer: ComposerStore, plus: PlusStore, toast: ToastCenter,
         services: StoreServices, motion: StoreMotion, cacheAccount: String?, timing: Timing = Timing()) {
        self.feed = feed
        self.connection = connection
        self.composer = composer
        self.plus = plus
        self.toast = toast
        self.services = services
        self.motion = motion
        self.cacheAccount = cacheAccount
        self.timing = timing
    }

    // MARK: 给界面看的

    /// 首页显示的和 Sofy 的对话。
    public var displayedFeed: [FeedItem] {
        FeedMerge.visible(feed, live: connection.isLive, answered: answeredChoices).groupingCards()
    }

    /// 有话发出去、还没回完。
    public var awaitingReply: Bool { pendingReplies > 0 }

    /// Sofy 正在回话（还没出字或者字还在吐，吐完才算回完），发送键变成停止。
    public var canStop: Bool { awaitingReply && !inLiveWorld && !inWorld && connection.isLive }

    /// 他说完话、Sofy 还没出字：对话末尾显示一个正在打字的气泡。
    public var showsTyping: Bool {
        guard awaitingReply, !inLiveWorld, !inWorld else { return false }
        guard let last = displayedFeed.last else { return true }
        if case .user = last.kind { return true }
        // 查资料那一条在最后：还没开口，接着显示正在输入。
        if case .steps = last.kind { return true }
        return replyQuiet
    }

    /// 正在输入跟在 Sofy 自己的话后面（中途停住），和上一条靠得近一些。
    public var typingFollowsSofy: Bool { displayedFeed.last?.speaker == .sofy }

    /// 说过话的老用户冷启动，本机没存过、服务端的那页也还没到：对话区先摆几条占位的气泡，不写"正在联系"。
    public var showsSkeleton: Bool { connection.isLive && !synced && feed.isEmpty && hasTalked }

    /// 冷启动的那叠牌：对话还空着（他一句话都还没说过）的时候，代替空白摆在输入框上方。
    /// 聊起来之后首页就是对话本身，不再出现，免得挡路。
    public var showsDeck: Bool {
        // 连着后端时，说过话的老用户先等第一次同步：对话还没到就亮出冷启动的牌，下一刻又被对话盖掉，会闪一下。
        // 没说过话的新用户不等，连不上也先看到问候和牌。
        guard !connection.isLive || synced || !hasTalked else { return false }
        // 只写了字、没发出去时牌和问候都还在：点牌只是把开头写进输入框，清空了就跟没点过一样（用户说点牌像 Sofy 自己发了一句）。
        guard !deckDismissed, !inWorld, !awaitingReply, voice?.isActive != true, world?.isRequestingDoor != true else { return false }
        // 引导页选了一件事：对话里已经摆着那件事的卡和今天第一步，首页就是它，不再摊牌、不再拿问候盖住它
        // （新号走完引导，首页和跳过引导的一模一样，卡只在抽屉里）。只在主控台的卡不算。
        return !feed.contains {
            switch $0.kind {
            case .user: true
            case .card(let card): !card.hubOnly
            default: false
            }
        }
    }

    var inLiveWorld: Bool { world?.inLiveWorld ?? false }
    private var inWorld: Bool { world?.isInWorld ?? false }

    /// 这台设备上和 Sofy 说过话。换号时清掉。
    var hasTalked: Bool {
        get { services.defaults.bool(forKey: "sofy-has-talked") }
        set { services.defaults.set(newValue, forKey: "sofy-has-talked") }
    }

    // MARK: 他发话

    /// 把输入框里的话发出去。card：这句是点哪张卡上的按钮说的（那张卡的 key）。
    public func send(card: String? = nil) {
        // 用量用完了（后端开了按钱包收费时）：话先留在框里，弹 Sofy Plus。
        if plus.blocksSending() { return }
        guard composer.hasContent else { return }
        // 文件要先传完：还在传的等一下，传坏了的让他拿掉再发。
        if composer.isUploading {
            toast.show(.fileStillUploading)
            return
        }
        if composer.hasFailedUpload {
            toast.show(.fileUploadFailed)
            return
        }
        let (text, photos, files) = composer.take()
        deckDismissed = true
        if let world, world.takeInput(text) { return }
        if connection.isLive {
            // 刚从小组件上点进来就说话了：那张卡他在意（WidgetAttention.chatted）。
            services.noteWidgetChat()
            say(text, photos: photos, files: files, card: card)
        } else {
            world?.demoPost(text, reply: nil)
        }
    }

    /// 卡片上的按钮：当作他说了这句话，带上是哪张卡，Sofy 在那张卡上接着办，不另开新卡。
    public func reply(_ text: String, card: String? = nil) {
        // 同一个按钮两秒内连点只算一次。
        let tap = "\(card ?? "")|\(text)"
        if tap == lastButtonTap?.tap, let at = lastButtonTap?.at, Date.now.timeIntervalSince(at) < 2 { return }
        lastButtonTap = (tap, .now)
        composer.draft = text
        send(card: card)
    }

    /// Mac 快捷键弹出的那条输入框交过来的一句：只发这一句，主窗口输入框里正在写的字和附件原样留着。
    public func sayAside(_ text: String) {
        composer.keepingContents { reply(text) }
    }

    /// 点选项等于说出那句话。在故事里交给故事；离线演示按剧本走。
    public func choose(_ choice: FeedItem.Choice) {
        if let world, world.takeChoice(choice) { return }
        if !inWorld, connection.isLive {
            sendChoice(choice)
            return
        }
        world?.demoChoose(choice)
    }

    /// 先把自己说的话放进对话流（乐观插入），服务端确认后按 clientId 换成正式的那条。
    /// voice：按住说的语音，录音已经按这个 clientId 存在本机。
    /// via：不是在对话里打的（"screen"：从别的 App 交过来的屏幕，见 sendScreenHandoffs）。
    /// clientId：这一句已经有自己的 id（交过来的那一屏在本机收件箱里的 id，后台可能已经传过一次，后端按它只认一次）。
    public func say(_ text: String, photos: [DraftPhoto] = [], files: [WireFile] = [], card: String? = nil, voice: VoiceClip? = nil, via: String? = nil, clientId given: String? = nil) {
        let clientId = voice?.clientId ?? given ?? UUID().uuidString
        var item = FeedItem(id: clientId, kind: .user(text))
        item.photos = photos.map { FeedPhoto(remoteId: nil, local: $0.image, width: $0.width, height: $0.height) }
        item.files = files
        item.voice = voice
        motion.animate(.arrival) { feed.append(item) }
        replyFailed = false
        beginReply()
        hasTalked = true
        Task {
            do {
                try await connection.send(.say(text: text, clientId: clientId, images: photos.map { OutgoingImage(data: $0.jpeg.base64EncodedString(), width: $0.width, height: $0.height) },
                                               files: files.map(\.id), card: card, voiceSeconds: voice?.seconds, via: via))
            } catch {
                motion.animate(.removal) { feed.removeAll { $0.id == clientId } }
                if composer.draft.isEmpty, voice == nil { composer.draft = text }
                toast.show(.lineNotSent)
                finishReply()
            }
        }
    }

    /// 点选项：选项先收起，服务端把那句话作为他说的回显过来，然后 Sofy 接着回。
    private func sendChoice(_ choice: FeedItem.Choice) {
        guard !awaitingReply,
              let item = feed.last(where: { if case .choices(let choices) = $0.kind { choices.contains(choice) } else { false } })
        else { return }
        motion.animate(.choicesCollapse) { _ = answeredChoices.insert(item.id) }
        beginReply()
        Task {
            do {
                try await connection.send(.choose(choiceId: choice.id))
            } catch {
                motion.animate(.status) { _ = answeredChoices.remove(item.id) }
                toast.show(.tapAgain)
                finishReply()
            }
        }
    }

    /// 停下 Sofy 正在说的这一句：已经收到的字马上全贴出来，"在打字"收起，后端停下生成后发 done 定稿。
    public func stop() {
        guard canStop else { return }
        pacer.flushAll()
        abandonReplies()
        connection.post(.stop)
    }

    /// 上一句没回上来，原样再要一遍。
    public func retryReply() {
        guard replyFailed, connection.isLive, !awaitingReply else { return }
        motion.animate(.status) { replyFailed = false }
        beginReply()
        Task {
            do {
                try await connection.send(.retry)
            } catch {
                motion.animate(.status) { replyFailed = true }
                toast.show(.tryAgainLater)
                finishReply()
            }
        }
    }

    /// 输入框里的字变了（每打一个字界面叫一次）：Sofy 换成在听，删光了换回待着。正在回话、开着语音、离线演示在打字时不动。
    public func draftChanged() {
        guard voice?.isActive != true, world?.isScripting != true, !awaitingReply else { return }
        // 每打一个字都会走到这里。@Observable 赋同样的值也会通知，整页（连同整条对话）跟着重算一遍，
        // 对话越长打字越卡。没变就不写。
        let next: MoodCue = composer.hasContent ? .listen : .idle
        if mood != next { mood = next }
    }

    /// 冷启动的牌收起（他开口了、开了语音、按住说话、拍了一下）。
    public func dismissDeck() {
        deckDismissed = true
    }

    /// 小组件上点了「跟 Sofy 说」：输入框拿到焦点、键盘弹起。
    public func focusComposer() {
        deckDismissed = true
        composer.requestFocus()
    }

    // MARK: 回话的进度（故事那边也用这一套）

    /// 有一句发出去了，等回话。
    public func beginReply() {
        serverIdle = false
        pendingReplies += 1
        mood = .think
    }

    /// 一句回完了（说完、撤回或者出错）。都回完了才收起"在打字"、Sofy 回到待着。
    public func finishReply() {
        voice?.replyFinished()
        pendingReplies = max(0, pendingReplies - 1)
        settleIfIdle()
        guard pendingReplies == 0 else { return }
        sofyThinking = false
        mood = composer.hasContent ? .listen : .idle
        // 这一轮说完了：压着的卡片、小字从她的话下面滑进来。
        releaseHeldItems()
    }

    /// 断线、换号、停下时一笔勾销：没回的都不会再回了。
    public func abandonReplies() {
        pendingReplies = 0
        sofyThinking = false
        releaseHeldItems()
        mood = composer.hasContent ? .listen : .idle
    }

    /// 回话有了动静：出字、来卡片、说完。
    public func noteReplyActivity() {
        lastReplyActivity = .now
        if replyQuiet { replyQuiet = false }
        if sofyThinking { sofyThinking = false }
    }

    /// 这台设备上说过话了（故事里说的也算）。
    public func noteTalked() {
        hasTalked = true
    }

    /// 别的对话流（故事）新来了一条、贴了一段字：输入框的轻震、对话流跟着往下走都认这两个数。
    public func noteArrival() { arrivalTick &+= 1 }
    public func noteReveal() { revealTick &+= 1 }

    func settleIfIdle() {
        guard serverIdle, awaitingReply, !pacer.isStreaming else { return }
        abandonReplies()
    }

    /// 盯着这一轮回话：停住超过一秒多显示正在输入；一分钟都没动静，当它断了，给重试。
    private func watchReply() {
        replyWatchdog?.cancel()
        lastReplyActivity = .now
        replyWatchdog = Task { [weak self, timing] in
            while !Task.isCancelled {
                try? await Task.sleep(for: timing.poll)
                guard let self, awaitingReply else { break }
                let quietFor = Date.now.timeIntervalSince(lastReplyActivity)
                if quietFor > timing.quietAfter, !replyQuiet { motion.animate(.status) { replyQuiet = true } }
                if quietFor > timing.giveUpAfter {
                    giveUpOnReply()
                    break
                }
            }
            self?.replyQuiet = false
        }
    }

    private func giveUpOnReply() {
        pacer.flushAll()
        abandonReplies()
        if !inLiveWorld, lastSaidIsUser {
            motion.animate(.status) { replyFailed = true }
        } else {
            toast.show(.replyCut)
        }
    }

    // MARK: 对话里的小动作

    /// 他在 Sofy 的一条上点了个表情，点同一个是取消。先在本地贴上，服务端记下后会把这条发回来。
    /// 只是个轻回应：不等回话、不进正在输入。
    public func react(_ itemId: String, _ emoji: String) {
        guard let index = feed.firstIndex(where: { $0.id == itemId }) else { return }
        let chosen = feed[index].reaction == emoji ? nil : emoji
        motion.feel(.tap)
        motion.animate(.reaction) { feed[index].reaction = chosen }
        connection.post(.react(itemId: itemId, emoji: chosen))
    }

    /// 他双击顶栏的 Sofy：对话里先出一行"你拍了拍 Sofy"，她晃一下。回不回、怎么回是服务端那边 Sofy 自己定（多数时候不出声）。
    public func nudge() {
        guard !inWorld, Date.now.timeIntervalSince(lastNudgeAt) > 1.5 else { return }
        lastNudgeAt = .now
        deckDismissed = true
        motion.feel(.knock)
        nudgeTick &+= 1
        let local = FeedItem(kind: .nudge(fromSofy: false))
        motion.animate(.arrival) { feed.append(local) }
        guard connection.isLive else { return }
        Task {
            do {
                try await connection.send(.nudge)
            } catch {
                motion.animate(.removal) { feed.removeAll { $0.id == local.id } }
            }
        }
    }

    /// 主控台上收起一张卡：对话里同一个 key 的卡都标成到此为止。
    public func expireCards(key: String) {
        motion.animate(.dismissal) {
            for index in feed.indices {
                guard case .card(var card) = feed[index].kind, card.key == key else { continue }
                card.keepUntil = .now
                feed[index].kind = .card(card)
            }
        }
    }

    // MARK: 举报

    /// 举报的原因。rawValue 是发给后端的值，和 reports.ts 的 REPORT_REASONS 一一对应，不跟着语言变；界面上显示的字在 App（ReportReason.title）。
    public enum ReportReason: String, CaseIterable, Identifiable {
        case inaccurate = "不准确"
        case offensive = "冒犯"
        case dangerous = "危险"
        case other = "别的"

        public var id: String { rawValue }
    }

    public func askReport(_ itemId: String, _ text: String) {
        pendingReport = (itemId, text)
    }

    /// 发出举报：那条字、原因，加上它前面几句（他说的和 Sofy 说的），让开发者看得懂上下文。
    public func sendReport(reason: ReportReason) {
        guard let pending = pendingReport else { return }
        pendingReport = nil
        guard let baseURL = connection.baseURL, let token = connection.currentToken else { return toast.show(.reportOffline) }
        let end = feed.firstIndex(where: { $0.id == pending.itemId }).map { $0 + 1 } ?? feed.count
        let context: [[String: String]] = feed[..<end].suffix(6).compactMap { item in
            switch item.kind {
            case .user(let text): ["from": "user", "text": text]
            case .sofy(let blocks): ["from": "sofy", "text": blocks.map(\.plainText).joined(separator: "\n")]
            default: nil
            }
        }
        var request = URLRequest(url: baseURL.appending(path: "me/report"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = chatLog.attempt("encode report") {
            try JSONSerialization.data(withJSONObject: ["reason": reason.rawValue, "text": pending.text, "context": context] as [String: Any])
        }
        Task {
            let reply = await chatLog.attempt("send report") { try await URLSession.shared.data(for: request) }
            let status = (reply?.1 as? HTTPURLResponse)?.statusCode
            toast.show(status == 200 ? .reportReceived : .reportNotSent)
        }
    }

    // MARK: 本机缓存

    /// 冷启动先把本机存的那一页摆出来。序号不跟着动：hello 照样报 0，服务端给最新的一页来换。
    public func restoreCache() {
        guard let account = cacheAccount else { return }
        let cached = services.loadFeed(account)
        guard !cached.isEmpty else { return }
        wireItems = Dictionary(cached.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
        feed = cached.map { FeedItem(wire: $0, words: services.words) }
        restored = true
        landingTick &+= 1
        if cached.contains(where: { if case .user = $0.body { true } else { false } }) { hasTalked = true }
    }

    /// 首页对话变了，过一会儿存一次本机（流式出字时会连着变很多次，不每次都写）。now：马上存（退到后台前）。
    public func saveCache(now: Bool = false) {
        guard let account = cacheAccount, connection.isLive else { return }
        cacheSave?.cancel()
        guard !now else {
            services.saveFeed(Array(wireItems.values), account)
            return
        }
        cacheSave = Task { [weak self, timing] in
            try? await Task.sleep(for: timing.cacheDelay)
            guard !Task.isCancelled, let self else { return }
            services.saveFeed(Array(wireItems.values), account)
        }
    }

    #if DEBUG
    /// -demoSnapshot：离线时摆上 /admin/snapshot 导出的一份对话。
    public func loadDemo(_ items: [WireItem]) {
        wireItems = Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
        feed = items.map { FeedItem(wire: $0, words: services.words) }
    }
    #endif

    // MARK: 换号

    /// 离开首页、换号时清掉对话：本机缓存、序号、回话计数都回到新开的样子。
    /// 上一个号这一轮没回完的（压着的卡、正在输入、没回上来的重试、正在举报的那条）一起扔掉，别落到换上的号的对话里。
    public func clear() {
        pendingReplies = 0
        replyWatchdog?.cancel()
        replyWatchdog = nil
        heldItems = []
        synced = false
        sofyThinking = false
        replyQuiet = false
        replyFailed = false
        pendingReport = nil
        hasTalked = false
        answeredChoices = []
        deckDismissed = false
        mood = .idle
        lastSeq = 0
        cacheSave?.cancel()
        if let cacheAccount { services.clearFeed(cacheAccount) }
        wireItems = [:]
        restored = false
        olderAvailable = false
        loadingOlder = false
    }

    /// 清掉对话流本身（退出登录、换到另一个号）。
    public func clearFeed() {
        feed = []
    }

}
