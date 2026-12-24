import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 今天、长期、回顾三个 store（从 HubStore 拆出来）。
@MainActor
struct TodayLongReviewTests {
    /// 上午十点（UTC），测试里的「现在」。
    private static let now = ISO8601DateFormatter().date(from: "2026-11-05T10:00:00Z")!
    /// 题目里的钟点都按 UTC 写，「今天」也按 UTC 算，不随跑测试那台机器的时区变。
    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    private func card(_ id: String, key: String, title: String, seq: Int, extra: String = "") -> String {
        #"{"id":"\#(id)","seq":\#(seq),"at":"T08:00:03.000Z","body":{"type":"card","key":"\#(key)","title":"\#(title)","shelf":"now"\#(extra)}}"#
    }

    private func fixture() -> StoreFixture {
        let fx = StoreFixture()
        fx.today.now = { Self.now }
        fx.today.calendar = Self.utc
        fx.long.now = { Self.now }
        return fx
    }

    // MARK: 今天

    @Test func todayKeepsOnlyTodaysCardsAndOneOffReminders() throws {
        let fx = fixture()
        try fx.receive(Wire.sync([
            card("c1", key: "k1", title: "今天更新的", seq: 1, extra: #","updatedAt":"2026-11-05T07:00:00Z""#),
            card("c2", key: "k2", title: "前天的", seq: 2, extra: #","updatedAt":"2026-11-03T07:00:00Z""#),
            card("c3", key: "k3", title: "下午三点开会", seq: 3, extra: #","at":"2026-11-05T15:00:00Z""#),
            card("c4", key: "k4", title: "过期了", seq: 4, extra: #","updatedAt":"2026-11-05T07:00:00Z","keepUntil":"2026-11-05T09:00:00Z""#),
        ]))
        try fx.receive(#"{"type":"upcoming","reminders":[{"id":"r1","at":"2026-11-05T12:00:00Z","text":"交水费"},{"id":"r2","at":"2026-11-05T12:30:00Z","text":"喝水","repeat":"每天"},{"id":"r3","at":"2026-11-06T09:00:00Z","text":"明天的"},{"id":"r4","at":"2026-11-05T15:00:00Z","text":"开会"}]}"#)
        // 有钟点的先（交水费 12 点、开会 15 点），再是没钟点的；重复的提醒、明天的、和卡同一分钟的不单摆。
        #expect(fx.today.cards.map(\.id) == ["reminder-r1", "card-c3", "card-c1"])
    }

    @Test func sameKeyKeepsOnlyTheNewestCard() throws {
        let fx = fixture()
        try fx.receive(Wire.sync([
            card("c1", key: "k1", title: "旧的", seq: 1, extra: #","updatedAt":"2026-11-05T07:00:00Z""#),
            card("c2", key: "k1", title: "新的", seq: 2, extra: #","updatedAt":"2026-11-05T08:00:00Z""#),
        ]))
        #expect(fx.today.cards.map(\.title) == ["新的"])
    }

    @Test func oneThingGetsOneCardADay() throws {
        let fx = fixture()
        try fx.receive(Wire.sync([
            card("c1", key: "goal-kid-math", title: "小雨数学", seq: 1, extra: #","updatedAt":"2026-11-05T07:00:00Z""#),
            card("c2", key: "week-kid-math", title: "小雨数学，上周练了 3 次", seq: 2, extra: #","updatedAt":"2026-11-05T08:00:00Z""#),
            card("c3", key: "week-other", title: "只有小结", seq: 3, extra: #","updatedAt":"2026-11-05T08:00:00Z""#),
        ]))
        // 在追的事和它的周小结是同一件事，留在追的那张；只有小结的那件照摆。
        #expect(Set(fx.today.cards.map(\.id)) == ["card-c1", "card-c3"])
    }

    @Test func pinnedCardsGoFirstAndStayAfterToday() throws {
        let fx = fixture()
        try fx.receive(Wire.sync([
            card("c1", key: "k1", title: "前天的", seq: 1, extra: #","updatedAt":"2026-11-03T07:00:00Z""#),
            card("c2", key: "k2", title: "今天的", seq: 2, extra: #","updatedAt":"2026-11-05T07:00:00Z""#),
            card("c3", key: "k3", title: "也是今天的", seq: 3, extra: #","updatedAt":"2026-11-05T07:30:00Z""#),
        ]))
        #expect(fx.today.cards.map(\.id) == ["card-c3", "card-c2"])
        fx.today.togglePin("card-c2")
        fx.today.togglePin("card-c1")
        // 后置顶的在前；置顶的前天那张也留着。
        #expect(fx.today.cards.map(\.id) == ["card-c1", "card-c2", "card-c3"])
        #expect(fx.today.cards.first?.pinned == true)
        #expect(fx.fakes.defaults.stringArray(forKey: TodayStore.pinsKey) == ["card-c1", "card-c2"])
        fx.today.togglePin("card-c1")
        #expect(fx.today.cards.map(\.id) == ["card-c2", "card-c3"])
    }

    @Test func cardCornerIsAnActionOrAnObjectNeverBoth() throws {
        let fx = fixture()
        try fx.receive(Wire.sync([
            card("c1", key: "k1", title: "有按钮", seq: 1, extra: #","updatedAt":"2026-11-05T07:00:00Z","actions":[{"id":"a1","title":"提醒我","do":"reply"}],"object":{"name":"moon"}"#),
            card("c2", key: "k2", title: "没按钮", seq: 2, extra: #","updatedAt":"2026-11-05T07:00:00Z","object":{"name":"moon"}"#),
        ]))
        let corners = Dictionary(uniqueKeysWithValues: fx.today.cards.map { ($0.id, $0.corner) })
        guard case .action(.card(let action)) = corners["card-c1"] else { Issue.record("有按钮的卡右下角是按钮"); return }
        #expect(action.title == "提醒我")
        #expect(corners["card-c2"] == .object("moon"))
    }

    @Test func switchingAccountsForgetsTodayAndPins() throws {
        let fx = fixture()
        try fx.receive(#"{"type":"shelf","items":[\#(card("c1", key: "k1", title: "摆着的", seq: 1))]}"#)
        fx.today.togglePin("card-c1")
        fx.stores.account.adopt(AccountSignIn.Issued(token: "token-2", switched: true, returning: nil), toast: .switchedToTestAccount)
        #expect(fx.today.shelf.isEmpty)
        #expect(fx.today.pins.isEmpty)
        #expect(fx.today.reminders == nil)
        #expect(fx.fakes.defaults.stringArray(forKey: TodayStore.pinsKey) == nil)
    }

    // MARK: 长期

    @Test func goalsAreFiledByTopicInAFixedOrder() throws {
        let fx = fixture()
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"年底存到 3 万","status":"active"},{"id":"g2","title":"考过日语 N2","status":"active","who":"孩子"},{"id":"g3","title":"11 点半前睡","status":"active"},{"id":"g4","title":"背完 N2 单词","status":"active"},{"id":"g5","title":"整理阁楼","status":"active"}]}"#)
        let folders = fx.long.folders
        #expect(folders.map(\.topic) == [.study, .health, .money, .other])
        #expect(folders.first?.things.map(\.title) == ["考过日语 N2", "背完 N2 单词"])
        // 挂了人的写人。
        #expect(folders.first?.things.first?.person == "孩子")
        #expect(folders.first?.peek.count == 2)
    }

    @Test func eachTrackedNumberIsItsOwnCardBeforeGoalsInItsTopic() throws {
        let fx = fixture()
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"每天跑 5 公里","status":"active"}]}"#)
        try fx.receive(#"{"type":"tracked","connected":true,"metrics":[{"id":"sleep","title":"睡眠","days":[]},{"id":"steps","title":"步数","days":[]},{"id":"c_spend","title":"花销","unit":"custom","unitLabel":"元","days":[]}]}"#)
        let health = try #require(fx.long.folders.first { $0.topic == .health })
        #expect(health.things.map(\.id) == ["metric-sleep", "metric-steps", "goal-g1"])
        // 记钱的数归理财。
        #expect(fx.long.folders.first { $0.topic == .money }?.things.map(\.id) == ["metric-c_spend"])
        #expect(fx.long.related(to: health.things[2]).map(\.id) == ["metric-sleep", "metric-steps"])
    }

    // MARK: 回顾

    @Test func finishingAGoalLeavesAnAchievementInReview() async throws {
        let fx = fixture()
        #expect(fx.review.achievements.isEmpty)
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"读完人类简史","status":"active"},{"id":"g2","title":"半马","status":"active"}]}"#)
        fx.long.editGoal("g1", .done)
        fx.long.editGoal("g2", .remove)
        #expect(fx.long.goals?.isEmpty == true)
        // 删掉的不算做到。
        #expect(fx.review.achievements.map(\.id) == ["finished-g1"])
        #expect(fx.review.cards.first?.title == "读完人类简史")
        #expect(fx.review.cards.first?.ground == .ink)
        #expect(await eventually { fx.transport.last("edit_goal")?["action"] as? String == "remove" })
        // 存在这台手机上：下次打开还在。
        let reopened = LongTermStore(connection: fx.stores.connection, services: fx.fakes.services, motion: .none)
        #expect(reopened.finished.map(\.goal.id) == ["g1"])
    }

    @Test func goalsTheServerSaysAreDoneGoStraightToReview() throws {
        let fx = fixture()
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"N3 过了","status":"done"},{"id":"g2","title":"存钱","status":"active"}]}"#)
        #expect(fx.long.goals?.map(\.id) == ["g2"])
        #expect(fx.review.achievements.map(\.goal.id) == ["g1"])
        // 再来一份同样的，不重复记。
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"N3 过了","status":"done"}]}"#)
        #expect(fx.review.achievements.count == 1)
    }

    @Test func switchingAccountsForgetsLongAndReview() throws {
        let fx = fixture()
        try fx.receive(#"{"type":"goals","goals":[{"id":"g1","title":"N3 过了","status":"done"}]}"#)
        fx.stores.account.adopt(AccountSignIn.Issued(token: "token-2", switched: true, returning: nil), toast: .switchedToTestAccount)
        #expect(fx.long.goals == nil)
        #expect(fx.review.achievements.isEmpty)
        #expect(fx.fakes.defaults.data(forKey: LongTermStore.finishedKey) == nil)
    }

    @Test func topicGuessCoversTheSixTopics() {
        #expect(ThingTopic.guess("年底存到 3 万") == .money)
        #expect(ThingTopic.guess("周五交定价页") == .work)
        #expect(ThingTopic.guess("考过日语 N2") == .study)
        #expect(ThingTopic.guess("11 点半前睡") == .health)
        #expect(ThingTopic.guess("过年弹完《晴天》") == .interest)
        #expect(ThingTopic.guess("带年糕打第二针") == .life)
        #expect(ThingTopic.guess("整理阁楼") == .other)
        #expect(ThingTopic.guess("深睡 44 分钟不算少，四段看趋势", "睡眠医学里分期靠脑波") == .health)
    }
}
