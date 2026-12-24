import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 卡、记忆、工具、Sofy Plus、账号、连接、router、提示、故事、语音这几个 store。都用假连接，不联网。
@MainActor
struct CardStoreTests {
    private func edition(_ id: String) -> String {
        #"{"id":"\#(id)","day":"","slot":"morning","lead":"早","items":[],"publishedAt":"T07:00:00.000Z"}"#
    }

    @Test func goalEditsChangeLocallyAndGoToTheServer() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"雅思","status":"active","rhythm":"每天 20 分钟"},{"id":"g2","title":"半马","status":"active"}]}"#)
        #expect(fx.long.goals?.map(\.id) == ["g1", "g2"])
        fx.long.editGoal("g1", .update(GoalChange(title: "雅思 7 分", rhythm: "")))
        #expect(fx.long.goals?.first?.title == "雅思 7 分")
        #expect(fx.long.goals?.first?.rhythm == nil)
        #expect(await eventually { fx.transport.last("edit_goal")?["rhythm"] as? String == "" })
        #expect(fx.transport.last("edit_goal")?["action"] as? String == "update")
        fx.long.editGoal("g2", .remove)
        #expect(fx.long.goals?.map(\.id) == ["g1"])
        #expect(await eventually { fx.transport.last("edit_goal")?["action"] as? String == "remove" })
    }

    @Test func metricEditsSendOnlyTheirFields() async throws {
        let fx = StoreFixture()
        fx.long.editMetric("c_books", .alert(below: 2, above: nil))
        #expect(await eventually { fx.transport.last("edit_metric")?["below"] as? Double == 2 })
        #expect(fx.transport.last("edit_metric")?["above"] == nil)
        fx.long.editMetric("c_books", .style(nil))
        #expect(await eventually { fx.transport.last("edit_metric")?["action"] as? String == "style" })
        #expect(fx.transport.last("edit_metric")?["request"] == nil)
    }

    @Test func hubFeedPutsOlderShelvedCardsBeforeTheChat() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.card("c2", key: "k2", title: "对话里的", seq: 8)]))
        try fx.receive(#"{"type":"shelf","items":[\#(Wire.card("c1", key: "k1", title: "更早的", seq: 3)),\#(Wire.card("c2", key: "k2", title: "对话里的", seq: 8))]}"#)
        #expect(fx.today.hubFeed.map(\.id) == ["c1", "c2"])
    }

    @Test func hubOnlyCardsStayOutOfTheChat() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.card("c1", key: "k1", title: "后台写的", seq: 1, hubOnly: true)]))
        #expect(fx.chat.displayedFeed.isEmpty)
        #expect(fx.today.hubFeed.map(\.id) == ["c1"])
    }

    @Test func dismissingACardExpiresItAndTellsSofy() async throws {
        let fx = StoreFixture()
        try fx.receive(Wire.sync([Wire.card("c1", key: "k1", title: "一张卡", seq: 1)]))
        fx.cards.dismissCard("k1")
        guard case .card(let card) = fx.chat.feed[0].kind else { Issue.record("应该是卡"); return }
        #expect(card.keepUntil != nil)
        #expect(await eventually { fx.transport.last("dismiss_card")?["key"] as? String == "k1" })
    }

    /// 小组件的观看记录没交上去就不算交过：下次连上再交，交过的没变就不再交。
    @Test func widgetAttentionIsSentAgainAfterAFailure() async throws {
        let fx = StoreFixture()
        fx.fakes.attention = (true, [WireCardAttention(key: "k1", title: "一张卡", shownMinutes: 5, taps: 1, flips: 0, leading: true)])
        fx.transport.failSends = true
        fx.cards.sendWidgetAttention()
        try await Task.sleep(for: .milliseconds(30))
        fx.transport.failSends = false
        fx.cards.sendWidgetAttention()
        #expect(await eventually { fx.transport.sentTypes.filter { $0 == "card_attention" }.count == 1 })
        fx.cards.sendWidgetAttention()
        try await Task.sleep(for: .milliseconds(30))
        #expect(fx.transport.sentTypes.filter { $0 == "card_attention" }.count == 1)
    }

    /// 换到另一个号：上一个号的长期、报告、身边的人、兴趣、名字头像都不能留到新号上。
    @Test func switchingAccountsForgetsTheLastAccountsHubAndPeople() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"editions","editions":[\#(edition("e1"))],"interests":[{"id":"i1","title":"咖啡"}]}"#)
        #expect(fx.stores.memory.interests.map(\.id) == ["i1"])
        try fx.receive(#"{"type":"tracked","connected":true,"lastSyncAt":null,"metrics":[]}"#)
        try fx.receive(#"{"type":"card_report","key":"k1","markdown":"写好了","done":true}"#)
        try fx.receive(#"{"type":"memories","items":[],"sections":[],"people":[{"id":7,"name":"朵朵","aliases":["女儿"],"relation":"女儿","circle":"家人"}]}"#)
        #expect(fx.stores.memory.people.count == 1)
        #expect(fx.long.tracked != nil)

        fx.stores.account.adopt(AccountSignIn.Issued(token: "token-2", switched: true, returning: nil), toast: .switchedToTestAccount)
        #expect(fx.long.tracked == nil)
        #expect(fx.cards.cardReports.isEmpty)
        #expect(fx.stores.memory.people.isEmpty)
        #expect(fx.stores.memory.interests.isEmpty)
        #expect(fx.forgotProfile == 1)
        #expect(fx.transport.switchedTokens == ["token-2"])
    }

    @Test func implicitSignalsAreReportedOnce() async throws {
        let fx = StoreFixture()
        fx.cards.pageSignal("p1", .open, distilled: nil)
        fx.cards.pageSignal("p1", .open, distilled: nil)
        fx.cards.pageSignal("p1", .like, distilled: nil)
        #expect(await eventually { fx.transport.sentTypes.filter { $0 == "page_signal" }.count == 2 })
    }

    @Test func reportIsNotAskedForAgainWhileItIsBeingWritten() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"card_report","key":"k1","markdown":"正在写","done":false}"#)
        fx.cards.readCard("k1")
        try fx.receive(#"{"type":"card_report","key":"k2","markdown":"写好了","done":true}"#)
        fx.cards.readCard("k2")
        #expect(await eventually { fx.transport.last("read_card")?["key"] as? String == "k2" })
        #expect(fx.transport.sentTypes.filter { $0 == "read_card" }.count == 1)
    }

    @Test func cachedHubFramesAreReplayed() throws {
        let fx = StoreFixture(online: false)
        fx.fakes.hubFrames["user-1"] = [Data(#"{"type":"shelf","items":[\#(Wire.card("c1", key: "k1", title: "存着的", seq: 1))]}"#.utf8)]
        fx.stores.router.replayCachedHub()
        #expect(fx.today.shelf.map(\.id) == ["c1"])
    }

    @Test func liveFramesAreCachedUnderTheCurrentAccount() throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"shelf","items":[]}"#)
        #expect(fx.fakes.hubFrames["user-1"]?.count ?? 0 >= 1)
    }
}

@MainActor
struct MemoryAndToolkitTests {
    @Test func editsChangeLocallyFirst() async throws {
        let fx = StoreFixture(live: false)
        let memory = fx.stores.memory
        memory.requestMemories()
        memory.requestLearned()
        let first = try #require(memory.memories?.first)
        memory.editMemory(first.id, .rewrite("改过的"))
        #expect(memory.memories?.first?.text == "改过的")
        let learned = try #require(memory.learned?.first)
        memory.editLearned(learned.id, .remove)
        #expect(memory.learned?.contains { $0.id == learned.id } == false)
        memory.setLearningPaused(true)
        #expect(memory.learningPaused)
    }

    @Test func editsAreSentWhenLive() async {
        let fx = StoreFixture()
        fx.stores.memory.editMemory(7, .remove)
        fx.stores.memory.resetLearning()
        #expect(fx.stores.memory.learned == [])
        #expect(await eventually { fx.transport.last("edit_memory")?["action"] as? String == "remove" })
        #expect(await eventually { fx.transport.last("set_learning")?["reset"] as? Bool == true })
    }

    @Test func offlineSkillsAreAddedLocally() {
        let fx = StoreFixture(live: false)
        let toolkit = fx.stores.toolkit
        toolkit.requestSkills()
        let before = toolkit.skills?.count ?? 0
        toolkit.saveSkill(id: nil, name: "早报", when: "每天早上", steps: "看天气", enabled: true)
        #expect(toolkit.skills?.count == before + 1)
        #expect(toolkit.skills?.first?.name == "早报")
        #expect(!toolkit.skillStarters.isEmpty)
    }

    @Test func accountConnectorsWaitForTheLogin() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"toolkit","connectors":[{"id":"notion","title":"Notion","blurb":"","by":"Notion","symbol":"doc","abilities":[],"status":"off","via":"account"},{"id":"weather","title":"天气","blurb":"","by":"Sofy","symbol":"sun.max","abilities":[],"status":"off","via":"service"}]}"#)
        fx.stores.toolkit.setConnector("notion", enabled: true)
        fx.stores.toolkit.setConnector("weather", enabled: true)
        #expect(fx.stores.toolkit.connectors?.first { $0.id == "notion" }?.status == .off)
        #expect(fx.stores.toolkit.connectors?.first { $0.id == "weather" }?.status == .on)
        #expect(await eventually { fx.transport.sentTypes.filter { $0 == "set_tool" }.count == 2 })
    }

    @Test func deviceCallsRunOnThePhoneAndReportBack() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"device_call","callId":"call-1","tool":"locate","input":{}}"#)
        #expect(await eventually { fx.transport.last("device_result") != nil })
        let result = try #require(fx.transport.last("device_result"))
        #expect(result["callId"] as? String == "call-1")
        #expect(result["ok"] as? Bool == true)
        #expect(fx.deviceCalls.map(\.tool) == ["locate"])
    }

    @Test func accountLinkWithoutAPageShowsTheReason() async throws {
        let fx = StoreFixture()
        try fx.receive(#"{"type":"account_auth","connector":"notion","error":"Notion 暂时连不上"}"#)
        #expect(fx.stores.toasts.message == "Notion 暂时连不上")
        #expect(await eventually { fx.transport.sentTypes.filter { $0 == "list_tools" }.count >= 2 })
    }
}

@MainActor
struct PlusAndAccountTests {
    private func wallet(tier: String, trialLeft: Double? = nil, used: Double? = nil, chat: Bool = true) -> PlusWallet {
        PlusWallet(tier: tier, canChat: chat, canAct: true, periodUsed: used, periodEnd: "2026-12-01", packMonths: 0, trialLeft: trialLeft, enforced: true)
    }

    @Test func runningLowIsSaidOncePerPeriod() {
        let fakes = FakeServices()
        let plus = PlusStore(wallet: .init(current: { nil }, refresh: { nil }), defaults: fakes.defaults, motion: .none)
        plus.noticeIfRunningLow(wallet(tier: "trial", trialLeft: 0.5))
        #expect(plus.notice == nil)
        plus.noticeIfRunningLow(wallet(tier: "trial", trialLeft: 0.1))
        #expect(plus.notice == .trialRunningLow)
        plus.notice = nil
        plus.noticeIfRunningLow(wallet(tier: "trial", trialLeft: 0.1))
        #expect(plus.notice == nil)
        plus.noticeIfRunningLow(wallet(tier: "plus", used: 0.95))
        #expect(plus.notice == .quotaRunningLow)
    }

    @Test func emptyWalletKeepsTheLineInTheDraft() {
        let blocked = wallet(tier: "trial", trialLeft: 0, chat: false)
        let fx = StoreFixture()
        let plus = PlusStore(wallet: .init(current: { blocked }, refresh: { blocked }), defaults: fx.fakes.defaults, motion: .none)
        #expect(plus.blocksSending())
        #expect(plus.paywall == .trialOver)
    }

    @Test func plusIsOfferedOnceAfterSofyFirstReachedOut() async {
        let fakes = FakeServices()
        let trial = wallet(tier: "trial", trialLeft: 0.8)
        var reached = 0
        let plus = PlusStore(wallet: .init(current: { trial }, refresh: { trial }, reachedOut: { reached }), defaults: fakes.defaults, motion: .none)
        await plus.offerAfterOutreach(trial)
        #expect(plus.paywall == nil)
        reached = 1
        await plus.offerAfterOutreach(trial)
        #expect(plus.paywall == .offer)
        plus.paywall = nil
        await plus.offerAfterOutreach(trial)
        #expect(plus.paywall == nil)
    }

    @Test func plusIsNotOfferedOutsideTheTrial() async {
        let fakes = FakeServices()
        let subscribed = wallet(tier: "plus", used: 0.2)
        let plus = PlusStore(wallet: .init(current: { subscribed }, refresh: { subscribed }, reachedOut: { 3 }), defaults: fakes.defaults, motion: .none)
        await plus.offerAfterOutreach(subscribed)
        #expect(plus.paywall == nil)
    }

    @Test func turningNotificationsOffForgetsTheToken() async {
        let fx = StoreFixture()
        fx.stores.account.setNotifications(false)
        #expect(!fx.stores.account.notificationsOn)
        #expect(fx.fakes.defaults.bool(forKey: "sofy-notifications-off"))
        #expect(await eventually { fx.transport.last("notifications") != nil })
        let off = fx.transport.last("notifications")
        #expect(off?["on"] as? Bool == false)
        #expect(off?["token"] as? String == "last-push-token")
        fx.stores.account.setNotifications(true)
        #expect(await eventually { fx.transport.last("push_token")?["token"] as? String == "push-token" })
    }

    @Test func signingOutForgetsThePushTokenThenLeaves() async {
        let fx = StoreFixture()
        fx.stores.account.signOut()
        #expect(await eventually { fx.signedOut == 1 })
        #expect(fx.transport.last("notifications")?["on"] as? Bool == false)
        #expect(fx.transport.stopped == 1)
        #expect(fx.fakes.clearedNudges == 1)
    }

    @Test func endedSessionGoesBackToSignIn() {
        let fx = StoreFixture()
        fx.transport.onSessionEnded()
        #expect(fx.signedOut == 1)
        #expect(fx.transport.stopped == 1)
    }
}

@MainActor
struct ConnectionAndRouterTests {
    @Test func goingOnlineFetchesWhatTheHubAndWidgetsNeed() async {
        let fx = StoreFixture()
        #expect(fx.stores.connection.isOnline)
        for type in ["list_worlds", "list_tools", "list_learned", "list_skills", "list_upcoming", "list_tracked"] {
            #expect(await eventually { fx.transport.sentTypes.contains(type) }, "连上应该取 \(type)")
        }
        #expect(await eventually { fx.transport.sentTypes.contains("card_attention") })
        #expect(await eventually { fx.transport.sentTypes.contains("device_context") })
    }

    @Test func networkTroubleOnlyAfterAWhile() async {
        let transport = FakeTransport()
        let connection = ConnectionController(transport: transport, motion: .none, troubleAfter: .milliseconds(50))
        connection.start()
        #expect(transport.started == 1)
        transport.report(.connecting)
        #expect(!connection.networkTrouble)
        #expect(await eventually { connection.networkTrouble })
        transport.report(.online)
        #expect(!connection.networkTrouble)
        transport.report(.offline)
        #expect(!connection.networkTrouble)
        #expect(await eventually { connection.networkTrouble })
    }

    @Test func statusChangesReachTheRouterInOrder() {
        let transport = FakeTransport()
        let connection = ConnectionController(transport: transport, motion: .none)
        var seen: [String] = []
        connection.onStatusChange = { old, new in seen.append("\(old)→\(new)") }
        transport.report(.connecting)
        transport.report(.online)
        #expect(seen == ["offline→connecting", "connecting→online"])
        #expect(connection.status == .online)
    }

    @Test func offlineDemoNeverSends() async {
        let connection = ConnectionController(transport: nil, motion: .none)
        #expect(!connection.isLive)
        connection.post(.stop)
        await #expect(throws: (any Error).self) { try await connection.send(.stop) }
    }

    @Test func toastGoesAwayByItself() async {
        let toasts = ToastCenter(motion: .none, words: testWords, duration: .milliseconds(30))
        toasts.show("第一句")
        toasts.show("第二句")
        #expect(toasts.message == "第二句")
        #expect(await eventually { toasts.message == nil })
    }
}

@MainActor
struct WorldAndVoiceTests {
    @Test func outsideAStoryInputGoesToSofy() {
        let fx = StoreFixture()
        #expect(!fx.stores.world.takeInput("你好"))
        #expect(!fx.stores.world.isInWorld)
        #expect(!fx.stores.world.isOpeningDoor)
    }

    @Test func offlineWorldListIsTheSamples() {
        let fx = StoreFixture(live: false)
        fx.stores.world.requestWorlds()
        #expect(fx.stores.world.hub?.worlds.isEmpty == false)
        fx.stores.world.openNewDoor()
        #expect(fx.stores.world.moduleOpen)
        fx.stores.world.closeModule()
        #expect(!fx.stores.world.moduleOpen)
    }

    @Test func voiceNeedsALiveConnection() {
        let fx = StoreFixture(live: false)
        fx.stores.voice.startVoice()
        #expect(!fx.stores.voice.isActive)
        #expect(fx.stores.toasts.message == said(.voiceNeedsConnection))
    }

    @Test func holdTalkCancelOnlyChangesWhenItFlips() {
        let fx = StoreFixture()
        let voice = fx.stores.voice
        voice.holdTalk = .init(started: .now)
        voice.setHoldTalkCancelling(true)
        #expect(voice.holdTalk?.cancelling == true)
        voice.setHoldTalkCancelling(true)
        #expect(voice.holdTalk?.cancelling == true)
        // 没在录（没有录音机）时松手什么都不做。
        voice.endHoldTalk(send: true)
        #expect(voice.holdTalk != nil)
    }
}
