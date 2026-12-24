import Foundation
import CoreGraphics
import Testing
import SofyWire
@testable import SofyCore

/// 和 Sofy 的对话：发话、回话的样子、服务端的同步和流式、往上翻、本机缓存。都用假连接，不联网。
@MainActor
struct ChatStoreTests {
    private func userLines(_ chat: ChatStore) -> [FeedItem] {
        chat.feed.filter { if case .user = $0.kind { true } else { false } }
    }

    // MARK: 发话

    @Test func sendPutsTheLineInAndWaitsForTheReply() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "  明天七点叫我  "
        fx.chat.send()
        #expect(fx.composer.draft == "")
        #expect(fx.chat.feed.last?.kind == .user("明天七点叫我"))
        #expect(fx.chat.showsTyping)
        #expect(fx.chat.canStop)
        #expect(fx.chat.mood == .think)
        #expect(!fx.chat.showsDeck)
        #expect(fx.fakes.widgetChats == 1)
        #expect(await eventually { fx.transport.last("say") != nil })
        let say = try #require(fx.transport.last("say"))
        #expect(say["text"] as? String == "明天七点叫我")
        #expect(say["clientId"] as? String == fx.chat.feed.last?.id)
    }

    @Test func emptyDraftSendsNothing() async {
        let fx = StoreFixture()
        fx.composer.draft = "   "
        fx.chat.send()
        #expect(fx.chat.feed.isEmpty)
        #expect(!fx.chat.awaitingReply)
    }

    @Test func failedSendTakesTheLineBackIntoTheDraft() async {
        let fx = StoreFixture()
        fx.transport.failSends = true
        fx.composer.draft = "你好"
        fx.chat.send()
        #expect(await eventually { fx.chat.feed.isEmpty })
        #expect(fx.composer.draft == "你好")
        #expect(fx.stores.toasts.message == said(.lineNotSent))
        #expect(!fx.chat.awaitingReply)
        #expect(fx.chat.mood == .listen)
    }

    @Test func buttonTappedTwiceQuicklySaysItOnce() async {
        let fx = StoreFixture()
        fx.chat.reply("现在就开始", card: "goal-1")
        fx.chat.reply("现在就开始", card: "goal-1")
        #expect(userLines(fx.chat).count == 1)
        #expect(await eventually { fx.transport.last("say") != nil })
        #expect(fx.transport.sentTypes.filter { $0 == "say" }.count == 1)
        #expect(fx.transport.last("say")?["card"] as? String == "goal-1")
    }

    @Test func moodFollowsTheDraft() {
        let fx = StoreFixture()
        fx.composer.draft = "嗨"
        fx.chat.draftChanged()
        #expect(fx.chat.mood == .listen)
        fx.composer.draft = ""
        fx.chat.draftChanged()
        #expect(fx.chat.mood == .idle)
    }

    @Test func deckShowsForANewPersonUntilTheyTalk() {
        let fx = StoreFixture()
        #expect(fx.chat.showsDeck)
        #expect(!fx.chat.showsSkeleton)
        fx.composer.draft = "你好"
        fx.chat.send()
        #expect(!fx.chat.showsDeck)
    }

    @Test func introGoalCardReplacesTheDeck() throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.card("c1", key: "week-1", title: "这周", seq: 1, hubOnly: true)]))
        #expect(fx.chat.showsDeck)
        try fx.receive(Wire.sync([Wire.card("c2", key: "goal-1", title: "备一场考试", seq: 2)]))
        #expect(!fx.chat.showsDeck)
    }

    // MARK: 服务端来的

    @Test func confirmationKeepsTheOptimisticLine() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "你好"
        fx.chat.send()
        let clientId = try #require(fx.chat.feed.last?.id)
        try fx.receive(Wire.item(Wire.user("srv-1", "你好", seq: 5, clientId: clientId)))
        #expect(fx.chat.feed.count == 1)
        #expect(fx.chat.feed[0].id == clientId)
        #expect(fx.chat.lastSeq == 5)
    }

    @Test func cardsWaitUntilSofyHasFinishedSpeaking() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "帮我记一下"
        fx.chat.send()
        try fx.receive(Wire.item(Wire.sofy("s1", "", seq: 2)))
        try fx.receive(Wire.item(Wire.card("c1", key: "note-1", title: "记下了", seq: 3)))
        #expect(!fx.chat.feed.contains { $0.id == "c1" })
        // 还没出字的气泡不显示，正在输入接着显示。
        #expect(!fx.chat.displayedFeed.contains { $0.id == "s1" })
        #expect(fx.chat.showsTyping)
        try fx.receive(Wire.delta("s1", "好的"))
        try fx.receive(Wire.done(Wire.sofy("s1", "好的", seq: 2)))
        #expect(await eventually { fx.chat.feed.contains { $0.id == "c1" } })
        #expect(Array(fx.chat.feed.map(\.id).suffix(2)) == ["s1", "c1"])
        #expect(fx.chat.feed.first { $0.id == "s1" }?.kind == .sofy([.paragraph("好的")]))
        #expect(!fx.chat.awaitingReply)
        #expect(fx.chat.mood == .idle)
    }

    @Test func searchNotesAreNotHeldBack() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "查一下天气"
        fx.chat.send()
        try fx.receive(Wire.item(Wire.note("n1", "查了天气", symbol: "magnifyingglass", seq: 2)))
        #expect(fx.chat.feed.contains { $0.id == "n1" })
        #expect(fx.chat.showsTyping)
    }

    @Test func failedReplyOffersARetryInsteadOfAToast() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "你好"
        fx.chat.send()
        try fx.receive(Wire.error("模型出错了", itemId: "s1"))
        #expect(fx.chat.replyFailed)
        #expect(fx.stores.toasts.message == nil)
        #expect(!fx.chat.awaitingReply)
        fx.chat.retryReply()
        #expect(!fx.chat.replyFailed)
        #expect(fx.chat.awaitingReply)
        #expect(await eventually { fx.transport.sentTypes.last == "retry" })
    }

    @Test func errorWithoutAnItemIsJustAToast() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.error("邀请失效了", itemId: nil))
        #expect(fx.stores.toasts.message == "邀请失效了")
        #expect(!fx.chat.replyFailed)
    }

    @Test func serverSayingIdleSettlesTheTyping() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "你好"
        fx.chat.send()
        try fx.receive(Wire.state(thinking: true, replying: nil))
        #expect(fx.chat.sofyThinking)
        try fx.receive(Wire.state(thinking: false, replying: false))
        #expect(!fx.chat.awaitingReply)
        #expect(!fx.chat.sofyThinking)
        #expect(!fx.chat.showsTyping)
    }

    @Test func stopFlushesAndTellsTheServer() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "讲个长故事"
        fx.chat.send()
        try fx.receive(Wire.item(Wire.sofy("s1", "", seq: 2)))
        try fx.receive(Wire.delta("s1", "很久很久以前"))
        fx.chat.stop()
        #expect(!fx.chat.awaitingReply)
        #expect(fx.chat.feed.first { $0.id == "s1" }?.kind == .sofy([.paragraph("很久很久以前")]))
        #expect(await eventually { fx.transport.sentTypes.last == "stop" })
    }

    @Test func removedItemLeavesChatAndHub() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.sofy("s1", "早", seq: 1), Wire.card("c1", key: "k1", title: "一张卡", seq: 2)]))
        try fx.receive(#"{"type":"shelf","items":[\#(Wire.card("c1", key: "k1", title: "一张卡", seq: 2))]}"#)
        #expect(fx.today.shelf.count == 1)
        try fx.receive(Wire.remove("c1"))
        #expect(fx.chat.feed.map(\.id) == ["s1"])
        #expect(fx.today.shelf.isEmpty)
    }

    @Test func fullSyncKeepsTheLineTheServerHasNotEchoedYet() async throws {
        let fx = StoreFixture()
        fx.composer.draft = "还没回显"
        fx.chat.send()
        let mine = try #require(fx.chat.feed.last?.id)
        try fx.receive(Wire.sync([Wire.user("u1", "早", seq: 1), Wire.sofy("s1", "早上好", seq: 2)], hasMore: true))
        #expect(fx.chat.feed.map(\.id) == ["u1", "s1", mine])
        #expect(fx.chat.olderAvailable)
        #expect(fx.chat.synced)
    }

    @Test func firstSyncLandsOnTheNewestLine() async throws {
        let fx = StoreFixture()
        let before = fx.chat.landingTick
        try fx.receive(Wire.sync([Wire.sofy("s1", "早", seq: 1)]))
        #expect(fx.chat.landingTick == before + 1)
        // 推送 token 在同步时交上去。
        #expect(await eventually { fx.transport.last("push_token") != nil })
    }

    @Test func olderPageGoesOnTopWithoutDuplicates() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.user("u5", "五", seq: 5), Wire.sofy("s6", "六", seq: 6)], hasMore: true))
        fx.chat.loadOlder()
        #expect(fx.chat.loadingOlder)
        #expect(await eventually { fx.transport.last("history") != nil })
        #expect(fx.transport.last("history")?["beforeSeq"] as? Int == 5)
        try fx.receive(Wire.history([Wire.user("u3", "三", seq: 3), Wire.user("u5", "五", seq: 5)], hasMore: false))
        #expect(fx.chat.feed.map(\.id) == ["u3", "u5", "s6"])
        #expect(!fx.chat.olderAvailable)
        #expect(!fx.chat.loadingOlder)
    }

    @Test func goalCardsScheduleALocalNudge() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.item(Wire.card("c1", key: "goal-ielts", title: "雅思口语", seq: 3)))
        #expect(fx.fakes.nudges.map(\.key) == ["goal-ielts"])
    }

    // MARK: 回话停住

    @Test func quietReplyShowsTypingThenGivesUp() async {
        let fx = StoreFixture(timing: .fast)
        fx.composer.draft = "在吗"
        fx.chat.send()
        #expect(await eventually { fx.chat.replyQuiet })
        #expect(await eventually { fx.chat.replyFailed })
        #expect(!fx.chat.awaitingReply)
        #expect(await eventually { !fx.chat.replyQuiet })
    }

    @Test func goingOfflineAbandonsThePendingReply() async {
        let fx = StoreFixture()
        fx.composer.draft = "你好"
        fx.chat.send()
        fx.transport.report(.offline)
        #expect(!fx.chat.awaitingReply)
        #expect(!fx.stores.connection.networkTrouble)
    }

    // MARK: 小动作

    @Test func reactionTogglesAndIsSent() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.sofy("s1", "早", seq: 1)]))
        fx.chat.react("s1", "👍")
        #expect(fx.chat.feed[0].reaction == "👍")
        #expect(await eventually { fx.transport.last("react")?["emoji"] as? String == "👍" })
        fx.chat.react("s1", "👍")
        #expect(fx.chat.feed[0].reaction == nil)
    }

    @Test func ownNudgeIsReplacedByTheServerEcho() async throws {
        let fx = StoreFixture()
        fx.chat.nudge()
        #expect(fx.chat.nudgeTick == 1)
        #expect(fx.chat.feed.count == 1)
        try fx.receive(Wire.item(Wire.nudge("n1", fromSofy: false, seq: 4)))
        #expect(fx.chat.feed.map(\.id) == ["n1"])
        try fx.receive(Wire.item(Wire.nudge("n2", fromSofy: true, seq: 5)))
        #expect(fx.chat.nudgeTick == 2)
        #expect(fx.chat.feed.last?.kind == .nudge(fromSofy: true))
    }

    @Test func screensKeptForLaterAreSentWithViaScreen() async throws {
        let fx = StoreFixture()
        let image = try #require(Self.tinyImage())
        let screen = PendingScreen(id: "1-3f9a2c1b-10x20", photo: DraftPhoto(image: image, jpeg: Data([0xFF, 0xD8]), width: 10, height: 20))
        fx.fakes.pendingScreens = [screen]
        fx.composer.draft = "还没打完的话"
        fx.chat.sendScreenHandoffs()
        #expect(fx.chat.feed.last?.photos.count == 1)
        #expect(fx.fakes.sentScreens == [[screen.id]])
        #expect(fx.composer.draft == "还没打完的话")
        #expect(await eventually { fx.transport.last("say")?["via"] as? String == "screen" })
        // 用这一屏自己的 id 当 clientId：后台已经传过一次的，后端只认一次。
        #expect(fx.transport.last("say")?["clientId"] as? String == screen.id)
        #expect(fx.chat.feed.last?.id == screen.id)
    }

    /// 一张 2×2 的灰图。
    private static func tinyImage() -> CGImage? {
        CGContext(data: nil, width: 2, height: 2, bitsPerComponent: 8, bytesPerRow: 2, space: CGColorSpaceCreateDeviceGray(),
                  bitmapInfo: CGImageAlphaInfo.none.rawValue)?.makeImage()
    }

    // MARK: 本机缓存

    @Test func cachedPageIsShownFirstAndSavedBack() throws {
        let fx = StoreFixture(online: false)
        let items = try [Wire.user("u1", "早", seq: 1), Wire.sofy("s1", "早", seq: 2)].map {
            try JSONDecoder().decode(WireItem.self, from: Data($0.utf8))
        }
        fx.fakes.feeds["user-1"] = items
        fx.chat.restoreCache()
        #expect(fx.chat.feed.map(\.id) == ["u1", "s1"])
        #expect(fx.chat.restored)
        #expect(!fx.chat.showsSkeleton)
        fx.fakes.feeds["user-1"] = nil
        fx.chat.saveCache(now: true)
        #expect(fx.fakes.feeds["user-1"]?.count == 2)
    }

    @Test func clearingForgetsTheConversation() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.user("u1", "早", seq: 1)]))
        fx.chat.saveCache(now: true)
        fx.stores.clearLocalState()
        #expect(fx.chat.feed.isEmpty)
        #expect(fx.chat.lastSeq == 0)
        #expect(fx.fakes.feeds["user-1"] == nil)
        #expect(fx.fakes.clearedNudges == 1)
    }
}
