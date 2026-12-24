import Foundation
import SofyWire
@testable import SofyCore

/// 假的长连接：记下发了什么，测试里手动推服务端的消息、改连接状态。不联网。
@MainActor
final class FakeTransport: ServerTransport {
    let baseURL = URL(string: "http://127.0.0.1:9")!
    var currentToken: String? = "test-token"
    var onMessage: (ServerMessage) -> Void = { _ in }
    var onFrame: (Data) -> Void = { _ in }
    var onStatus: (ConnectionStatus) -> Void = { _ in }
    var onSessionEnded: () -> Void = {}
    var lastSeq: () -> Int = { 0 }

    /// 发出去的每一条，按 JSON 留着（ClientMessage 不能直接比）。
    private(set) var sent: [[String: Any]] = []
    /// 为 true 时 send 抛错，当作没连上。
    var failSends = false
    private(set) var started = 0
    private(set) var stopped = 0
    private(set) var woken = 0
    private(set) var switchedTokens: [String] = []

    func start() { started += 1 }
    func stop() { stopped += 1 }
    func wake() { woken += 1 }
    func switchAccount(token: String) { switchedTokens.append(token) }

    func send(_ message: ClientMessage) async throws {
        if failSends { throw RealityConnection.ConnectionError.offline }
        let data = try JSONEncoder().encode(message)
        sent.append(try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:])
    }

    /// 发出去的消息的 type，按先后。
    var sentTypes: [String] { sent.compactMap { $0["type"] as? String } }

    /// 最后一条某个 type 的消息。
    func last(_ type: String) -> [String: Any]? { sent.last { $0["type"] as? String == type } }

    /// 服务端推来一条：按 JSON 解，和线上走同一个解码。
    func receive(_ json: String) throws {
        let data = Data(json.utf8)
        onFrame(data)
        onMessage(try JSONDecoder().decode(ServerMessage.self, from: data))
    }

    /// 连接报来一个状态。
    func report(_ status: ConnectionStatus) { onStatus(status) }
}

/// 测试里 store 碰到的本机东西：缓存放内存里，本机提醒、小组件只记下被叫了几次。
@MainActor
final class FakeServices {
    let suiteName = "com.example.sofy.tests.\(UUID().uuidString)"
    let defaults: UserDefaults
    var feeds: [String: [WireItem]] = [:]
    var hubFrames: [String: [Data]] = [:]
    var nudges: [WireCard] = []
    var clearedNudges = 0
    var widgetChats = 0
    var pendingScreens: [PendingScreen] = []
    var sentScreens: [Set<String>] = []
    var attention: (placed: Bool, cards: [WireCardAttention]) = (false, [])

    init() {
        defaults = UserDefaults(suiteName: suiteName)!
    }

    deinit {
        UserDefaults(suiteName: suiteName)?.removePersistentDomain(forName: suiteName)
    }

    var services: StoreServices {
        StoreServices(
            defaults: defaults,
            words: testWords,
            loadFeed: { [weak self] in self?.feeds[$0] ?? [] },
            saveFeed: { [weak self] items, account in self?.feeds[account] = items },
            clearFeed: { [weak self] in self?.feeds[$0] = nil },
            keepHubFrame: { [weak self] frame, account in self?.hubFrames[account, default: []].append(frame) },
            loadHubFrames: { [weak self] in self?.hubFrames[$0] ?? [] },
            clearHub: { [weak self] in self?.hubFrames[$0] = nil },
            syncNudge: { [weak self] in self?.nudges.append($0) },
            clearNudges: { [weak self] in self?.clearedNudges += 1 },
            noteWidgetChat: { [weak self] in self?.widgetChats += 1 },
            pendingScreens: { [weak self] in self?.pendingScreens ?? [] },
            markScreensSent: { [weak self] sent in
                self?.sentScreens.append(sent)
                self?.pendingScreens.removeAll { sent.contains($0.id) }
            },
            widgetAttention: { [weak self] in self?.attention ?? (false, []) }
        )
    }
}

/// 一套接好的 store，用假连接和内存里的本机东西。online：一开始就当连上了。
@MainActor
final class StoreFixture {
    let transport = FakeTransport()
    let fakes = FakeServices()
    let stores: HomeStores
    var signedOut = 0
    var dataWiped = 0
    var erased = 0
    var forgotProfile = 0
    var pushToken: String? = "push-token"
    var deviceCalls: [DeviceCall] = []
    var linkOutcome: AccountLinkOutcome = .connected
    var appliedProfiles = 0

    init(live: Bool = true, online: Bool = true, account: String? = "user-1", timing: ChatStore.Timing = .fast,
         voice: VoiceController.Hardware = .unavailable) {
        let box = Box()
        let environment = AccountController.Environment(
            signedOut: { box.fixture?.signedOut += 1 },
            dataWiped: { box.fixture?.dataWiped += 1 },
            eraseLocalData: { box.fixture?.erased += 1 },
            forgetLocalProfile: { box.fixture?.forgotProfile += 1 },
            pushToken: { box.fixture?.pushToken },
            lastPushToken: { "last-push-token" },
            pushEnvironment: { "sandbox" },
            currentAccount: { "user-2" },
            applyProfile: { _ in box.fixture?.appliedProfiles += 1 })
        let device = ToolkitStore.Device(
            run: { call in
                box.fixture?.deviceCalls.append(call)
                return DeviceOutcome(ok: true, error: nil, detail: "done")
            },
            context: { .deviceContext(battery: 0.5, charging: false, lowPower: false, place: nil, calendar: nil) },
            afterContext: {},
            afterSplash: {},
            openAccountLink: { _ in box.fixture?.linkOutcome ?? .canceled })
        let outside = HomeStores.Outside(
            services: fakes.services, motion: .none, device: device, account: environment,
            wallet: .init(current: { nil }, refresh: { nil }), voice: voice, worldActivity: .none,
            files: .unavailable, demo: .forTests, chatTiming: timing)
        stores = HomeStores(transport: live ? transport : nil, accountId: account, outside: outside)
        box.fixture = self
        if live, online { transport.report(.online) }
    }

    var chat: ChatStore { stores.chat }
    var composer: ComposerStore { stores.composer }
    var cards: CardStore { stores.cards }
    var today: TodayStore { stores.today }
    var long: LongTermStore { stores.long }
    var review: ReviewStore { stores.review }

    /// 服务端推一条。
    func receive(_ json: String) throws { try transport.receive(json) }

    private final class Box {
        weak var fixture: StoreFixture?
    }
}

/// 测试里 store 说的话：就是那一句的名字，断言时用 `said(.lineNotSent)` 比。
let testWords = StoreWords { String(describing: $0) }

func said(_ phrase: StoreText) -> String { testWords(phrase) }

extension VoiceController.Hardware {
    /// 没有麦克风：没问过权限、也问不到。
    static var unavailable: VoiceController.Hardware {
        VoiceController.Hardware(conversation: { FakeConversation() }, recorder: { FakeRecorder() }, recorderAuthorized: { false },
                                 requestRecorderAuthorization: { false }, pruneNotes: {}, shortest: 1, longest: 60)
    }
}

/// 连续语音：什么都不做，测试里手动叫它的回调。
@MainActor
final class FakeConversation: VoiceConversation {
    var onPartial: (String) -> Void = { _ in }
    var onUtterance: (String) -> Void = { _ in }
    var onSpeakingDone: () -> Void = {}
    var onSpeakingStopped: () -> Void = {}
    var onProblem: (String) -> Void = { _ in }
    func start() async {}
    func stop() {}
    func sendNow() {}
    func speak(_ delta: String, itemID: String) {}
    func finishReply() {}
    func stopSpeaking() {}
}

/// 按住说话：松手交出 take（nil 是什么都没录到）。
@MainActor
final class FakeRecorder: HoldTalkRecording {
    var onPartial: (String) -> Void = { _ in }
    var take: VoiceTake?
    private(set) var started = false

    init(take: VoiceTake? = nil) {
        self.take = take
    }

    func markPressed() {}
    func start(onFailure: @escaping @MainActor (String) -> Void) throws { started = true }
    func finish() async -> VoiceTake? { take }
    func cancel() {}
}

extension VoiceController.Hardware {
    /// 麦克风允许过了，每按一次交出同一条录音。
    static func recording(_ take: VoiceTake) -> VoiceController.Hardware {
        VoiceController.Hardware(conversation: { FakeConversation() }, recorder: { FakeRecorder(take: take) }, recorderAuthorized: { true },
                                 requestRecorderAuthorization: { true }, pruneNotes: {}, shortest: 1, longest: 60)
    }
}

extension ComposerStore.Files {
    /// 选不了文件。
    static var unavailable: ComposerStore.Files {
        ComposerStore.Files(maxBytes: 0, importCopy: { _ in throw CocoaError(.fileReadNoPermission) }, upload: { _, _ in throw CocoaError(.fileReadNoPermission) })
    }
}

extension OfflineDemo {
    /// 离线演示摆的：几条记忆、一条偏好、一个技能、一个技能模板，够测本地改动。
    static var forTests: OfflineDemo {
        OfflineDemo(
            memories: [WireMemory(id: 1, kind: "fact", text: "养了只猫", observedAt: .now, section: "life")],
            learned: [WireLearned(id: "p1", source: .said, text: "回答先给结论")],
            connectors: [],
            skills: [],
            skillStarters: [WireSkillStarter(id: "morning", title: "早报", detail: "每天早上看天气", prompt: "每天早上告诉我天气", object: "clock")])
    }
}

extension ChatStore.Timing {
    /// 测试里调短：停住 0.1 秒算停住，0.4 秒没动静算断了。
    static var fast: ChatStore.Timing {
        ChatStore.Timing(poll: .milliseconds(20), quietAfter: 0.1, giveUpAfter: 0.4, cacheDelay: .milliseconds(10))
    }
}

/// 等到条件成立（store 里发消息、出字都在 Task 里，要让出主线程几次）。超时返回 false。
@MainActor
func eventually(timeout: Duration = .seconds(2), _ condition: () -> Bool) async -> Bool {
    let deadline = ContinuousClock.now + timeout
    while !condition() {
        if ContinuousClock.now >= deadline { return false }
        try? await Task.sleep(for: .milliseconds(5))
    }
    return true
}

/// 服务端一条条目的 JSON（和后端发的一样）。
enum Wire {
    static func user(_ id: String, _ text: String, seq: Int, clientId: String? = nil) -> String {
        let client = clientId.map { #","clientId":"\#($0)""# } ?? ""
        return #"{"id":"\#(id)","seq":\#(seq),"at":"2026-11-05T08:00:00.000Z","body":{"type":"user","text":"\#(text)"\#(client)}}"#
    }

    static func sofy(_ id: String, _ text: String, seq: Int, reaction: String? = nil) -> String {
        let react = reaction.map { #","userReaction":"\#($0)""# } ?? ""
        return #"{"id":"\#(id)","seq":\#(seq),"at":"2026-11-05T08:00:01.000Z","body":{"type":"sofy","blocks":[{"type":"paragraph","text":"\#(text)"}]\#(react)}}"#
    }

    static func note(_ id: String, _ text: String, symbol: String = "bell", seq: Int) -> String {
        #"{"id":"\#(id)","seq":\#(seq),"at":"T08:00:02.000Z","body":{"type":"note","symbol":"\#(symbol)","text":"\#(text)"}}"#
    }

    static func card(_ id: String, key: String, title: String, seq: Int, hubOnly: Bool = false) -> String {
        #"{"id":"\#(id)","seq":\#(seq),"at":"T08:00:03.000Z","body":{"type":"card","key":"\#(key)","title":"\#(title)"\#(hubOnly ? #","hubOnly":true"# : "")}}"#
    }

    static func choices(_ id: String, seq: Int, _ options: [(String, String)]) -> String {
        let list = options.map { #"{"id":"\#($0.0)","title":"\#($0.1)","emphasis":"secondary"}"# }.joined(separator: ",")
        return #"{"id":"\#(id)","seq":\#(seq),"at":"2026-11-05T08:00:04.000Z","body":{"type":"choices","choices":[\#(list)]}}"#
    }

    static func nudge(_ id: String, fromSofy: Bool, seq: Int) -> String {
        #"{"id":"\#(id)","seq":\#(seq),"at":"T08:00:05.000Z","body":{"type":"nudge","from":"\#(fromSofy ? "sofy" : "user")"}}"#
    }

    static func sync(_ items: [String], replace: Bool = true, hasMore: Bool = false) -> String {
        #"{"type":"sync","items":[\#(items.joined(separator: ","))],"replace":\#(replace),"hasMore":\#(hasMore)}"#
    }

    static func history(_ items: [String], hasMore: Bool) -> String {
        #"{"type":"history","items":[\#(items.joined(separator: ","))],"hasMore":\#(hasMore)}"#
    }

    static func item(_ item: String) -> String { #"{"type":"item","item":\#(item)}"# }
    static func done(_ item: String) -> String { #"{"type":"done","item":\#(item)}"# }
    static func delta(_ itemId: String, _ text: String) -> String { #"{"type":"delta","itemId":"\#(itemId)","text":"\#(text)"}"# }
    static func remove(_ itemId: String) -> String { #"{"type":"remove","itemId":"\#(itemId)"}"# }
    static func state(thinking: Bool, replying: Bool?) -> String {
        let replyingPart = replying.map { #","replying":\#($0)"# } ?? ""
        return #"{"type":"state","state":{"thinking":\#(thinking)\#(replyingPart)}}"#
    }
    static func error(_ message: String, itemId: String?) -> String {
        let item = itemId.map { #","itemId":"\#($0)""# } ?? ""
        return #"{"type":"error","code":"model","message":"\#(message)"\#(item)}"#
    }
}
