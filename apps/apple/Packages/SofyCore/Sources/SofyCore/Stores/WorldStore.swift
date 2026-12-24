import Foundation
import Observation
import SofyWire

/// 故事（世界）：左上角的门打开的全屏模块。一个世界由后端各自的 WorldAgent 运行，有自己的连接和对话流，和 Sofy 的对话互不混。
/// 故事的入口藏起来了（ModulesView.storiesEnabled），只有对话里的老邀请卡、存档还能进来；代码保留，等重做成练习情景。
///
/// 故事和对话共用几样东西，都通过 chat 拿：Sofy（主持人）的表情、回话计数（正在输入、回完）、新来一条和贴字的信号。
/// 离线演示（没连后端）时走本地的演示世界，打字回话也在这里（「离线演示」那一节）：它要能在进世界的那一下从对话换到世界的流。
@MainActor
@Observable
public final class WorldStore {
    /// 非空表示在某个世界里（世界模块里正在玩的那一个）。
    public private(set) var world: World?
    /// 世界模块（左上角的门）开着。Sofy 的邀请被接受时也会打开它；界面关掉全屏时设回 false。
    public var moduleOpen = false
    /// 胶囊展开时显示的动态，空的时候收回成头像加名字。
    public private(set) var activity: HostActivity?
    /// 世界的对话流，只在世界模块里显示。
    public internal(set) var feed: [FeedItem] = []
    /// 世界页的数据，nil 表示还在取。
    public private(set) var hub: WorldHub?
    /// 等服务端回 world_opened 的那次请求。
    private var pendingRequest: String?
    /// 已经开始连一个世界，但还没收到它的样子。
    private var entering = false
    /// 点过的那组选项（条目 id），服务端回显之前就先收起。
    private var answeredChoices: Set<String> = []

    /// 世界那条连接说登录失效了。
    @ObservationIgnored var onSessionEnded: () -> Void = {}

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let chat: ChatStore
    @ObservationIgnored private let toast: ToastCenter
    @ObservationIgnored private let services: StoreServices
    @ObservationIgnored let motion: StoreMotion
    @ObservationIgnored private let liveActivity: Activity
    @ObservationIgnored private var link: WorldConnection?
    @ObservationIgnored private var lastSeq = 0
    @ObservationIgnored private var activityTask: Task<Void, Never>?
    @ObservationIgnored private lazy var pacer = StreamPacer { [weak self] itemId, text in
        self?.reveal(text, to: itemId)
    }
    // 离线演示
    @ObservationIgnored private var replyTask: Task<Void, Never>?
    @ObservationIgnored private var cannedReplyIndex = 0
    @ObservationIgnored private var hostLineIndex = 0

    public init(connection: ConnectionController, chat: ChatStore, toast: ToastCenter, services: StoreServices, motion: StoreMotion, activity: Activity) {
        self.connection = connection
        self.chat = chat
        self.toast = toast
        self.services = services
        self.motion = motion
        liveActivity = activity
    }

    // MARK: 给界面看的

    /// 在一个由后端运行的世界里（离线演示的世界不算）。
    public var inLiveWorld: Bool { world?.detail != nil }
    /// 世界模块里有一个世界（演示的也算）。
    public var isInWorld: Bool { world != nil }
    /// 请 Sofy 开门了，还没回音。
    public var isRequestingDoor: Bool { pendingRequest != nil }
    /// 门正在打开：等服务端开好世界，或者正连着一个世界、还没收到它的样子。
    public var isOpeningDoor: Bool { world == nil && (pendingRequest != nil || entering) }
    /// 世界模块里显示的这个世界的记录。
    public var displayedFeed: [FeedItem] { FeedMerge.visible(feed, live: connection.isLive, answered: answeredChoices) }

    // MARK: 进门、出门

    /// 打开世界页时取列表。
    public func requestWorlds() {
        guard connection.isLive else {
            hub = WorldHub(worlds: WireWorldSummary.samples, catalog: [])
            return
        }
        connection.post(.listWorlds)
    }

    /// 开一个新世界：推荐里的一项，或者一句话描述。离线时走本地演示。
    public func openWorld(_ request: OpenWorldRequest) {
        guard connection.isLive else {
            moduleOpen = true
            replyTask?.cancel()
            replyTask = Task { await enter(.changan()) }
            return
        }
        requestDoor { requestId in .openWorld(requestId: requestId, request: request) }
    }

    /// 回到一个留下来的世界。
    public func continueWorld(_ worldId: String) {
        guard world == nil else { return }
        enterLiveWorld(worldId)
    }

    /// 点邀请卡上的"去看看"。
    public func acceptInvite(_ invite: WireInvite) {
        guard !invite.accepted, world == nil else { return }
        requestDoor { requestId in .acceptInvite(inviteId: invite.inviteId, requestId: requestId) }
    }

    /// 任意门·去个新地方：打开故事模块的冷启动（一叠剧本牌，或者说想去哪）。
    public func openNewDoor() {
        if hub == nil { requestWorlds() }
        moduleOpen = true
    }

    /// 关上世界模块回到 Sofy：在世界里就先离开；门还没开好（还在连）就放弃这次。
    public func closeModule() {
        if world != nil { leaveWorld() }
        if entering {
            link?.stop()
            link = nil
            entering = false
        }
        pendingRequest = nil
        moduleOpen = false
    }

    public func leaveWorld() {
        guard let leaving = world else { return }
        if leaving.detail != nil {
            link?.stop()
            link = nil
            activityTask?.cancel()
            motion.animate(.worldScene) {
                world = nil
                activity = nil
                feed = []
            }
            liveActivity.end()
            chat.abandonReplies()
            // 离开故事就回到和 Sofy 的对话：通往这里的邀请卡原地变成存档，口袋里也有一份。
            moduleOpen = false
            // 告诉 Sofy 这一趟结束了：它把经历记进旅行志，但不在对话里插话，下次聊起时它会知道。
            connection.post(.returned(worldId: leaving.id))
            requestWorlds()
            return
        }
        replyTask?.cancel()
        activityTask?.cancel()
        motion.animate(.worldScene) {
            world = nil
            activity = nil
            feed = []
        }
        liveActivity.end()
        moduleOpen = false
        chat.mood = .idle
    }

    // MARK: 在故事里说话（ChatStore 先问这里）

    /// 输入框里的话在故事里说：连着的世界交给它，演示的世界由主持人按剧本回。不在故事里返回 false，话交回给 Sofy。
    public func takeInput(_ text: String) -> Bool {
        if inLiveWorld, let link {
            say(text, voice: nil, via: link)
            return true
        }
        if let world {
            demoPost(text, reply: nextHostLine(in: world), as: .host)
            return true
        }
        return false
    }

    /// 按住说的一句：只有连着的世界收，别的情况交回给对话。
    public func takeVoiceNote(_ transcript: String, clip: VoiceClip) -> Bool {
        guard inLiveWorld, let link else { return false }
        say(transcript, voice: clip, via: link)
        return true
    }

    /// 点选项：在连着的世界里交给它。
    public func takeChoice(_ choice: FeedItem.Choice) -> Bool {
        guard inLiveWorld, let link else { return false }
        choose(choice, via: link)
        return true
    }

    /// 服务端报了个错：在等开门的话就不等了。
    public func abandonDoorRequest() {
        guard pendingRequest != nil else { return }
        pendingRequest = nil
        chat.mood = .idle
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    public func applyHub(worlds: [WireWorldSummary], catalog: [WireCatalogEntry]) {
        hub = WorldHub(worlds: worlds, catalog: catalog)
    }

    /// 世界开好了（或者开始生成了），去连它。
    public func applyOpened(requestId: String, worldId: String) {
        guard requestId == pendingRequest else { return }
        pendingRequest = nil
        enterLiveWorld(worldId)
    }

    // MARK: 换号

    /// 离开首页、换号时清掉故事：断开世界的连接、收起模块，世界页的数据重新取。
    public func clear() {
        replyTask?.cancel()
        activityTask?.cancel()
        link?.stop()
        link = nil
        liveActivity.end()
        world = nil
        activity = nil
        feed = []
        lastSeq = 0
        moduleOpen = false
        entering = false
        pendingRequest = nil
        hub = nil
    }

    /// 只断开世界那条连接（登录失效时，接着整个清掉）。
    public func stopConnection() {
        link?.stop()
        link = nil
    }

    // MARK: 世界的连接

    /// 请 Sofy 开门：它开心地准备送你过去，服务端回 world_opened 之后再连世界。
    private func requestDoor(_ message: (String) -> ClientMessage) {
        guard connection.isLive, world == nil, pendingRequest == nil else { return }
        let requestId = UUID().uuidString
        pendingRequest = requestId
        moduleOpen = true
        let outgoing = message(requestId)
        Task {
            do {
                try await connection.send(outgoing)
            } catch {
                pendingRequest = nil
                toast.show(.worldNotOpened)
            }
        }
    }

    /// 连到一个世界。第一次收到它的样子时，界面再切过去（见 arrive）。
    private func enterLiveWorld(_ worldId: String) {
        guard let baseURL = connection.baseURL else { return }
        link?.stop()
        let next = WorldConnection.world(worldId, baseURL: baseURL)
        feed = []
        lastSeq = 0
        entering = true
        moduleOpen = true
        next.lastSeq = { [weak self] in self?.lastSeq ?? 0 }
        next.onMessage = { [weak self] message in self?.handle(message) }
        next.onSessionEnded = { [weak self] in self?.onSessionEnded() }
        link = next
        next.start()
    }

    private func handle(_ message: WorldServerMessage) {
        switch message {
        case .sync(let items, let wire):
            if world?.id == wire.id {
                // 断线重连：补上缺的条目。
                items.forEach { upsert($0) }
                update(wire)
            } else {
                arrive(in: wire, items: items)
            }
        case .world(let wire):
            update(wire)
        case .item(let item):
            motion.animate(.softArrival) { upsert(item) }
            if case .host = item.body { chat.mood = .think }
        case .delta(let itemId, let text):
            pacer.push(text, to: itemId)
            if chat.mood != .speak { chat.mood = .speak }
        case .done(let item):
            lastSeq = max(lastSeq, item.seq)
            pacer.finish(item.id) { [weak self] in
                guard let self else { return }
                upsert(item)
                chat.finishReply()
                if case .host(_, let text) = item.body, let world {
                    liveActivity.update(.init(mood: .speak, headline: Self.spokenPart(of: text), symbol: nil, place: world.place), false)
                }
            }
        case .remove(let itemId):
            pacer.cancel(itemId)
            motion.animate(.removal) { feed.removeAll { $0.id == itemId } }
            chat.finishReply()
        case .error(_, let message, let itemId):
            if let itemId {
                pacer.cancel(itemId)
                motion.animate(.removal) { feed.removeAll { $0.id == itemId } }
            }
            toast.show(message)
            chat.finishReply()
        case .activity(let kind, let symbol, let text, let seconds):
            let activityKind: HostActivity.Kind = switch kind {
            case "event": .event
            case "place": .place
            default: .status
            }
            announce(HostActivity(kind: activityKind, symbol: symbol, text: text), for: seconds)
        case .unknown:
            // 新版后端多了 App 还不认识的消息：跳过。
            break
        }
    }

    /// 先把自己说的话放进世界的流，服务端确认后按 clientId 换成正式的那条。
    private func say(_ text: String, voice: VoiceClip?, via link: WorldConnection) {
        let clientId = voice?.clientId ?? UUID().uuidString
        var item = FeedItem(id: clientId, kind: .user(text))
        item.voice = voice
        motion.animate(.arrival) { feed.append(item) }
        chat.beginReply()
        chat.noteTalked()
        Task {
            do {
                try await link.send(.say(text: text, clientId: clientId, images: [], files: [], card: nil, voiceSeconds: voice?.seconds))
            } catch {
                motion.animate(.removal) { feed.removeAll { $0.id == clientId } }
                if chat.composer.draft.isEmpty, voice == nil { chat.composer.draft = text }
                toast.show(.lineNotSent)
                chat.finishReply()
            }
        }
    }

    private func choose(_ choice: FeedItem.Choice, via link: WorldConnection) {
        guard !chat.awaitingReply,
              let item = feed.last(where: { if case .choices(let choices) = $0.kind { choices.contains(choice) } else { false } })
        else { return }
        motion.animate(.choicesCollapse) { _ = answeredChoices.insert(item.id) }
        chat.beginReply()
        Task {
            do {
                try await link.send(.choose(choiceId: choice.id))
            } catch {
                motion.animate(.status) { _ = answeredChoices.remove(item.id) }
                toast.show(.tapAgain)
                chat.finishReply()
            }
        }
    }

    private func upsert(_ wire: WireItem) {
        lastSeq = max(lastSeq, wire.seq)
        let item = FeedItem(wire: wire, words: services.words)
        if let goal = FeedMerge.goalCard(in: item) { services.syncNudge(goal) }
        switch FeedMerge.step(for: wire, item: item, in: feed, movedToEnd: false) {
        case .unchanged:
            break
        case .replace(let index, let replacement):
            feed[index] = replacement
        case .moveToEnd(let index, let moved):
            feed.remove(at: index)
            feed.append(moved)
            chat.noteArrival()
        case .append(let appended):
            feed.append(appended)
            chat.noteArrival()
        }
    }

    private func reveal(_ text: String, to itemId: String) {
        let wasEmpty = feed.first(where: { $0.id == itemId }).map(FeedMerge.isBlank) ?? false
        defer { chat.noteReveal() }
        chat.noteReplyActivity()
        if wasEmpty || text.contains("\n\n") {
            motion.animate(.arrival) { appendDelta(text, to: itemId) }
        } else {
            appendDelta(text, to: itemId)
        }
    }

    private func appendDelta(_ text: String, to itemId: String) {
        guard let index = feed.firstIndex(where: { $0.id == itemId }), let kind = FeedMerge.appending(text, to: feed[index].kind) else { return }
        feed[index].kind = kind
    }

    /// 第一次收到世界的样子：世界模块从开门换成这个世界，主持人接手。
    private func arrive(in wire: WireWorld, items: [WireItem]) {
        Task {
            let arriving = World(live: wire, enteredAt: .now)
            motion.animate(.worldScene) {
                feed = []
                items.forEach { upsert($0) }
                world = arriving
                entering = false
            }
            chat.mood = .idle
            liveActivity.start(
                arriving,
                .init(mood: .idle, headline: services.words(.arrived(place: arriving.place)), symbol: "mappin.and.ellipse", place: arriving.place)
            )
            if !arriving.isPreparing {
                try? await Task.sleep(for: .seconds(0.9))
                announce(HostActivity(kind: .place, symbol: "mappin.and.ellipse", text: arriving.place), for: 2.4)
            } else {
                chat.mood = .think
            }
        }
    }

    private func update(_ wire: WireWorld) {
        guard let current = world, current.id == wire.id else { return }
        let updated = World(live: wire, enteredAt: current.enteredAt)
        if current.failed == false, updated.failed { toast.show(.worldFailed) }
        motion.animate(.worldUpdate) { world = updated }
    }

    /// 胶囊展开显示一条动态。给了时长就到点收回，不给就等下一条或手动收回。
    private func announce(_ next: HostActivity, for seconds: Double? = nil) {
        activityTask?.cancel()
        motion.animate(.activityIn) { activity = next }
        if let world {
            liveActivity.update(
                .init(mood: next.kind == .status ? .think : .happy, headline: next.text, symbol: next.symbol, place: world.place),
                next.kind == .event
            )
        }
        guard let seconds else { return }
        activityTask = Task {
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            dismissActivity()
        }
    }

    private func dismissActivity() {
        guard activity != nil else { return }
        motion.animate(.activityOut) { activity = nil }
    }

    /// 灵动岛地方小，只放他说的话：去掉开头括号里的动作描写。
    public static func spokenPart(of line: String) -> String {
        guard line.hasPrefix("（"), let close = line.firstIndex(of: "）") else { return line }
        let rest = line[line.index(after: close)...].trimmingCharacters(in: .whitespaces)
        return rest.isEmpty ? line : rest
    }

    // MARK: 离线演示：一个字一个字打出来的回话（离线的对话和演示世界共用）

    private static let cannedReplies = [
        "记下了。",
        "嗯，先把下午的事谈完，别的不急。",
        "我在。说完了告诉我，我帮你理一理。",
    ]

    /// 离线演示正在打字回话（这时候输入框变了，Sofy 的表情不跟着变）。
    public var isScripting: Bool { replyTask != nil }

    /// 离线演示时写到哪条对话流：在世界里写世界的，否则写 Sofy 的。
    private var activeFeed: any LocalFeedWriting { world == nil ? chat : self }

    /// 离线时点选项：按剧本走。
    public func demoChoose(_ choice: FeedItem.Choice) {
        switch choice.id {
        case "rehearse":
            let rehearsal = World.rehearsal()
            demoPost(choice.title, reply: rehearsal.sendOff) { [weak self] in
                await self?.enter(rehearsal)
            }
        case "enough":
            demoPost(choice.title, reply: "那下午加油，谈完回来跟我说说。", celebrate: true)
        default:
            demoPost(choice.title, reply: nil)
        }
    }

    /// Sofy 主动邀请你去一个它刚去过的世界（加号菜单里的"去别的世界"）。
    public func travel(to destination: World) {
        guard world == nil else { return }
        replyTask?.cancel()
        replyTask = Task {
            chat.mood = .think
            try? await Task.sleep(for: .seconds(0.6))
            guard !Task.isCancelled else { return }
            await type(destination.sendOff)
            guard !Task.isCancelled else { return }
            await enter(destination)
            replyTask = nil
        }
    }

    /// 他说一句，对面停一下再一个字一个字回。reply 为 nil 时轮着用几句固定的。
    public func demoPost(_ text: String, reply: String?, as speaker: FeedItem.Speaker = .sofy,
                  celebrate: Bool = false, then next: (@MainActor () async -> Void)? = nil) {
        activeFeed.appendLocal(FeedItem(kind: .user(text)), .softArrival)
        replyTask?.cancel()
        replyTask = Task {
            chat.mood = .think
            if speaker == .host, let host = world?.host {
                announce(HostActivity(kind: .status, text: services.words(.hostThinking(host))))
            }
            try? await Task.sleep(for: .seconds(speaker == .host ? 1.6 : 1))
            guard !Task.isCancelled else { return }
            if speaker == .host { dismissActivity() }
            await type(reply ?? nextCannedReply(), as: speaker)
            guard !Task.isCancelled else { return }
            if speaker == .host { await playNextEvent() }
            guard !Task.isCancelled else { return }
            await next?()
            guard !Task.isCancelled else { return }
            if celebrate {
                chat.mood = .happy
                try? await Task.sleep(for: .seconds(2.6))
            }
            chat.mood = chat.composer.hasContent ? .listen : .idle
            replyTask = nil
        }
    }

    /// Sofy 开心地送你过去 → 胶囊交接给主持人，对话里出现地点 → 胶囊展开报地点 → 主持人开场。
    private func enter(_ newWorld: World) async {
        chat.mood = .happy
        try? await Task.sleep(for: .seconds(1.2))
        guard !Task.isCancelled else { return }
        chat.mood = .idle
        hostLineIndex = 0
        motion.animate(.worldScene) {
            moduleOpen = true
            world = newWorld
            feed = [FeedItem(kind: .scene(services.words(.worldScene(place: newWorld.place, moment: newWorld.moment))))]
        }
        liveActivity.start(
            newWorld,
            .init(mood: .idle, headline: services.words(.arrived(place: newWorld.place)), symbol: "mappin.and.ellipse", place: newWorld.place)
        )
        // 先让人看清换了谁，再报地点。
        try? await Task.sleep(for: .seconds(0.9))
        guard !Task.isCancelled else { return }
        announce(HostActivity(kind: .place, symbol: "mappin.and.ellipse", text: newWorld.place), for: 2.4)
        try? await Task.sleep(for: .seconds(2.8))
        guard !Task.isCancelled else { return }
        await type(newWorld.opening, as: .host)
        chat.mood = .idle
    }

    private func type(_ text: String, as speaker: FeedItem.Speaker = .sofy) async {
        chat.mood = .speak
        func kind(_ shown: String) -> FeedItem.Kind {
            speaker == .host ? .host(shown) : .sofy([.paragraph(shown)])
        }
        let target = activeFeed
        let item = FeedItem(kind: kind(""))
        target.appendLocal(item, .softArrival)
        var shown = ""
        for character in text {
            guard !Task.isCancelled else { return }
            shown.append(character)
            target.updateLocal(item.id, kind: kind(shown))
            try? await Task.sleep(for: .milliseconds(24))
        }
        if speaker == .host, let world {
            liveActivity.update(.init(mood: .speak, headline: Self.spokenPart(of: text), symbol: nil, place: world.place), false)
        }
        try? await Task.sleep(for: .milliseconds(400))
    }

    /// 主持人每回一次话，剧本里如果还有事，就让它发生：胶囊里冒出来，给东西的话在对话里留一行、放进工具箱。
    private func playNextEvent() async {
        guard var current = world, !current.events.isEmpty else { return }
        let event = current.events.removeFirst()
        try? await Task.sleep(for: .seconds(0.8))
        guard !Task.isCancelled else { return }
        announce(HostActivity(kind: .event, symbol: event.symbol, text: event.text), for: 3.2)
        if let tool = event.gives {
            current.tools.append(tool)
            motion.animate(.softArrival) {
                feed.append(FeedItem(kind: .systemNote(symbol: tool.symbol, text: services.words(.receivedTool(tool.title)))))
            }
        }
        world = current
    }

    private func nextHostLine(in world: World) -> String {
        defer { hostLineIndex += 1 }
        return world.replies[hostLineIndex % world.replies.count]
    }

    private func nextCannedReply() -> String {
        defer { cannedReplyIndex += 1 }
        return Self.cannedReplies[cannedReplyIndex % Self.cannedReplies.count]
    }
}
