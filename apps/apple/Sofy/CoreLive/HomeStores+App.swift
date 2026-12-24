import Foundation
import SofyCore
import SofyWire
#if canImport(UIKit)
import UIKit
#endif

// HomeStores（SofyCore）不碰系统：后端地址交给念字和收费、听前后台、推送 token、头像这些在 App 这边接。

extension HomeStores {
    /// 首页正式用的那一套：transport 为 nil 是离线演示。
    convenience init(transport: (any ServerTransport)?, accountId: String?) {
        self.init(transport: transport, accountId: accountId, outside: .live(demo: LaunchDemo.content))
    }

    /// 首页正式用的那一套，建好就开始连：数据一变把小组件摘要重写进 App Group（WidgetPublisher 跟着这一套活，退出登录一起扔掉），
    /// 再 startInApp。LaunchCoordinator 进首页时建一份，Mac 的主窗口同样。
    static func inApp(connection: RealityConnection? = RealityConnection.fromLaunchArguments()) -> HomeStores {
        let stores = HomeStores(transport: connection, accountId: SofyAccount.currentId)
        let widgets = WidgetPublisher(stores: stores)
        stores.onWidgetDataChange = { widgets.schedule() }
        stores.onEnterBackground = { widgets.publish() }
        stores.startInApp()
        return stores
    }

    /// 开始：先把后端地址交给念字和收费，再摆本机缓存、开始连；连着后端时听 App 的前后台、推送 token 和头像的改动。只做一次。
    func startInApp() {
        SofyVoice.shared.baseURL = connection.baseURL
        SofyVoice.shared.token = { [weak connection] in connection?.currentToken }
        Billing.shared.start(baseURL: connection.baseURL, token: { [weak connection] in connection?.currentToken })
        #if DEBUG
        if !connection.isLive, let path = LaunchDemo.snapshotPath { loadDemoSnapshot(path: path) }
        #endif
        start()
        guard connection.isLive else { return }
        observeApp()
        PushRegistration.shared.onToken = { [weak self] _ in self?.account.sendPushToken() }
        // 名字、头像、给 Sofy 起的名字改了就发上去（UserAvatarStore）。没连上就算没发出去，下次连上再发。
        UserAvatarStore.shared.send = { [weak connection] message in
            guard let connection, connection.isOnline else { return false }
            do {
                try await connection.send(message)
                return true
            } catch {
                return false
            }
        }
    }

    private func observeApp() {
        let center = NotificationCenter.default
        center.observeOnMain(UIApplication.didBecomeActiveNotification) { [weak self] in self?.appBecameActive() }
        center.observeOnMain(UIApplication.didEnterBackgroundNotification) { [weak self] in self?.appEnteringBackground() }
        center.observeOnMain(.phoneAccessChanged) { [weak self] in self?.phoneAccessChanged() }
    }
}

/// 截图用的几种演示开场（只在离线演示时起作用）。
private enum LaunchDemo {
    #if DEBUG
    /// -offline -emptyHub：一个什么都还没有的新用户，主控台四页都是空态。
    static let emptyHub = ProcessInfo.processInfo.arguments.contains("-emptyHub")
    /// -offline -demoChat goal：首页只放定目标那一段对话（FeedItem.goalStory），整段在一屏里。
    static let goalStoryOnly = ProcessInfo.processInfo.arguments.contains("-demoChat")
    /// -offline -demoToday：今天只摆四张底色各不同的卡（克莱因蓝、墨、带封面的、镉朱），看首页右上角文件夹里的投射。
    static let todayFour = ProcessInfo.processInfo.arguments.contains("-demoToday")
    /// -offline -demoForms：今天摆第三批样子和照片做底的样张，一张一种（FeedItem.formsDemo）。
    static let formsDemo = ProcessInfo.processInfo.arguments.contains("-demoForms")
    /// -demoSnapshot <路径>：离线时摆上 /admin/snapshot 导出的一份（卡和近期几期），用真实数据看近期排版。
    static var snapshotPath: String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoSnapshot"), index + 1 < arguments.count else { return nil }
        return arguments[index + 1]
    }
    /// -offline -demoComposed <路径>：今天摆后端真排出来的卡面（FeedItem.composedDemo），长期照常摆演示的在追的事。
    static var composedPath: String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoComposed"), index + 1 < arguments.count else { return nil }
        return arguments[index + 1]
    }
    #else
    static let emptyHub = false
    static let goalStoryOnly = false
    static let todayFour = false
    #endif

    /// 离线演示各个 store 摆的：-emptyHub 时只留能力目录和技能模板（新用户也看得到），别的都空着。
    static var content: OfflineDemo {
        if emptyHub {
            return OfflineDemo(connectors: WireConnector.samples, skillStarters: WireSkillStarter.samples)
        }
        #if DEBUG
        // FeedItem.todayFour 只在 Debug 里编（截图用的演示数据）。
        if todayFour {
            return OfflineDemo(feed: FeedItem.todayFour, connectors: WireConnector.samples, skillStarters: WireSkillStarter.samples)
        }
        if formsDemo {
            return OfflineDemo(feed: FeedItem.formsDemo, connectors: WireConnector.samples, skillStarters: WireSkillStarter.samples)
        }
        if let composedPath {
            return OfflineDemo(feed: FeedItem.composedDemo(path: composedPath), connectors: WireConnector.samples, skillStarters: WireSkillStarter.samples,
                               goals: FeedItem.demoGoals(FeedItem.sample))
        }
        #endif
        return OfflineDemo(feed: goalStoryOnly ? FeedItem.goalStory : FeedItem.sample,
                           reminders: FeedItem.sampleReminders,
                           memories: FeedItem.sampleMemories,
                           memorySections: FeedItem.sampleMemorySections,
                           people: FeedItem.samplePeople,
                           learned: WireLearned.samples,
                           connectors: WireConnector.samples,
                           skills: WireSkill.samples,
                           skillStarters: WireSkillStarter.samples,
                           goals: FeedItem.demoGoals(goalStoryOnly ? FeedItem.goalStory : FeedItem.sample),
                           tracked: demoTracked)
    }

    /// 长期页在看的数：只在调试构建里有演示数据（WireTracked.demo）。
    private static var demoTracked: WireTracked? {
        #if DEBUG
        WireTracked.demo
        #else
        nil
        #endif
    }
}

private extension FeedItem {
    /// 同一件事的卡在演示对话里更新过几次，只留最后一份，新的在前（和服务端的列表一样）。
    static func demoGoals(_ feed: [FeedItem]) -> [WireGoal] {
        var seen: Set<String> = []
        return feed.compactMap(\.demoGoal).reversed().filter { seen.insert($0.id).inserted }
    }

    /// 演示对话里的一张 goal- 卡，当成服务端列表里的一件事（离线演示时长期页能改着看）。
    var demoGoal: WireGoal? {
        guard case .card(let card) = kind, let key = card.key, key.hasPrefix("goal-") else { return nil }
        let goal = card.blocks.lazy.compactMap { block -> WireCardBlock.Goal? in if case .goal(let goal) = block { goal } else { nil } }.first
        let deadline = goal?.daysLeft.flatMap { Calendar.current.date(byAdding: .day, value: $0, to: .now) }
        return WireGoal(id: String(key.dropFirst("goal-".count)), title: card.title, who: goal?.who,
                        deadline: deadline.map { $0.formatted(.iso8601.year().month().day()) }, rhythm: card.detail, level: goal?.level,
                        nextStep: goal?.next?.what, status: "active")
    }
}


extension Notification.Name {
    /// 刚开了一样手机权限（健康数据页上连了这台 iPhone 的「健康」）：首页把日程、位置、健康交给 Sofy（HomeStores 听着）。
    static let phoneAccessChanged = Notification.Name("SofyPhoneAccessChanged")
}
