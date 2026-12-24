import Foundation
import os
import SofyWire
import SofyLog

private let routerLog = Logger(subsystem: "com.example.sofy", category: "router")

/// 服务端来的消息和连接的起落，分给各个 store。一条消息要动几个 store 时（撤掉一条、各期带着兴趣、连上要补取几样），
/// 先后顺序都写在这里，别的 store 之间不互相转告。
@MainActor
final class ServerMessageRouter {
    private let chat: ChatStore
    private let cards: CardStore
    private let frameCache: FrameCache
    private let today: TodayStore
    private let long: LongTermStore
    private let memory: MemoryStore
    private let toolkit: ToolkitStore
    private let world: WorldStore
    private let account: AccountController
    private let plus: PlusStore

    init(chat: ChatStore, cards: CardStore, frameCache: FrameCache, today: TodayStore, long: LongTermStore, memory: MemoryStore, toolkit: ToolkitStore,
         world: WorldStore, account: AccountController, plus: PlusStore) {
        self.chat = chat
        self.cards = cards
        self.frameCache = frameCache
        self.today = today
        self.long = long
        self.memory = memory
        self.toolkit = toolkit
        self.world = world
        self.account = account
        self.plus = plus
    }

    func handle(_ message: ServerMessage) {
        switch message {
        case .sync(let items, let replace, let hasMore, let flags):
            FeatureFlags.shared.apply(flags)
            chat.applySync(items, replace: replace, hasMore: hasMore)
            LoadTrace.mark("sync")
            plus.checkWallet()
            account.reportNotifications()
        case .history(let items, let hasMore):
            chat.applyHistory(items, hasMore: hasMore)
        case .item(let item):
            chat.applyItem(item)
        case .delta(let itemId, let text):
            chat.applyDelta(text, to: itemId)
        case .done(let item):
            chat.applyDone(item)
        case .remove(let itemId):
            today.remove(itemId)
            chat.applyRemove(itemId)
        case .state(let thinking, let replying):
            // 一轮回完了：用量可能刚用完，重取一次钱包。
            if replying == false, !world.inLiveWorld { plus.checkWallet(afterReply: true) }
            chat.applyState(thinking: thinking, replying: replying)
        case .error(_, let message, let itemId):
            chat.applyError(message: message, itemId: itemId)
        case .worlds(let worlds, let catalog):
            world.applyHub(worlds: worlds, catalog: catalog)
        case .worldOpened(let requestId, let worldId):
            world.applyOpened(requestId: requestId, worldId: worldId)
        case .upcoming(let list):
            today.applyUpcoming(list)
            LoadTrace.mark("upcoming")
        case .memories(let list, let sections, let people):
            memory.applyMemories(list, sections: sections, people: people)
            LoadTrace.mark("memories")
        case .toolkit(let list):
            toolkit.applyToolkit(list)
            LoadTrace.mark("toolkit")
        case .cardReport(let report):
            cards.applyCardReport(report)
        case .accountAuth(let connector, let url, let error):
            toolkit.linkAccount(connector, url: url, error: error)
        case .skills(let list, let starters):
            toolkit.applySkills(list, starters: starters)
        case .learned(let list, let paused):
            memory.applyLearned(list, paused: paused)
            LoadTrace.mark("learned")
        case .shelf(let items):
            today.applyShelf(items)
            LoadTrace.mark("shelf")
        case .tracked(let value):
            long.applyTracked(value)
            LoadTrace.mark("tracked")
        case .goals(let list):
            long.applyGoals(list)
            LoadTrace.mark("goals")
        case .editions(_, _, let found):
            // 近期的各期 撤掉了，老后端还会发：只取里面看出来的兴趣，给记忆页。
            memory.applyInterests(found)
            LoadTrace.mark("editions")
        case .profile(let profile):
            account.applyProfile(profile)
        case .deviceCall(let call):
            toolkit.runDeviceCall(call)
        case .unknown(let type):
            // 新版后端多了这个 App 还不认识的消息：跳过，别断开。
            routerLog.notice("skipped server message \(type, privacy: .public)")
        }
    }

    /// 冷启动先把上次存下的主控台重放一遍（还摆着的卡、近期一期、长期、提醒、记忆、偏好、连接和能力、技能），和服务端发来时走同一条路。
    func replayCachedHub() {
        let decoder = JSONDecoder()
        for frame in frameCache.frames() {
            // 存的是旧版本的格式、坏了：跳过这一帧，服务端连上后会发新的。
            if let message = routerLog.attempt("decode cached hub frame", { try decoder.decode(ServerMessage.self, from: frame) }) { handle(message) }
        }
    }

    /// 连接的状态变了（ConnectionController 自己的状态已经改好）。
    func connectionChanged(from old: ConnectionStatus, to new: ConnectionStatus) {
        // 断了：没回的都不会再回了（故事里的回话由故事那边管）。
        if new == .offline, old == .online, chat.awaitingReply, !world.inLiveWorld { chat.abandonReplies() }
        guard new == .online else { return }
        LoadTrace.mark("online")
        // 冷启动的牌里有存档和推荐的剧本，连上就去取一次。
        if world.hub == nil { world.requestWorlds() }
        // 主控台、连接和能力页要的几样连上就各取一次，不等他打开：本机缓存已经先摆着上次的，这一份到了只换变了的。
        // 没连上时打开主控台发的请求会丢，也靠这里补（原来记忆没补，连接前打开主控台，记忆页一直空着等）。
        toolkit.requestConnectors()
        memory.requestLearned()
        memory.requestMemories()
        if toolkit.skills == nil { toolkit.requestSkills() }
        // 今天和长期：连上就各取一次，不等他打开抽屉。
        today.requestUpcoming()
        long.requestTracked()
        long.requestGoals()
        chat.sendScreenHandoffs()
        cards.sendWidgetAttention()
        toolkit.sendDeviceContext()
    }
}
