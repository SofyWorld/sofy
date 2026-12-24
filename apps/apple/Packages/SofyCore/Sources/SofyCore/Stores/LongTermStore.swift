import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let longLog = Logger.sofy("long")

/// 长期：他在追的事。按话题分文件夹，每个文件夹点开是一件件事的方卡；在看的数一个一张，排在它那个话题的最前面。
/// 从 HubStore 拆出来：goals、tracked 和改它们的动作归这里。
/// 他在页面上结束的事记在这台手机上（finished），回顾按它出「做完」的成就：后端现在只发还没结束的事，还没有成就数据。
@MainActor
@Observable
public final class LongTermStore {
    /// 他在追的事（还没结束的）。nil 是还没到过。
    public private(set) var goals: [WireGoal]? {
        didSet { rebuildFolders() }
    }
    /// 在看的数（睡眠、步数这些）。打开长期时取，手表推了新数据后端会再发。
    public private(set) var tracked: WireTracked? {
        didSet {
            onWidgetDataChange()
            rebuildFolders()
        }
    }
    /// 他结束（做成）的事，新的在前。
    public private(set) var finished: [FinishedGoal]

    public struct FinishedGoal: Codable, Equatable, Sendable {
        public let goal: WireGoal
        public let at: Date

        public init(goal: WireGoal, at: Date) {
            self.goal = goal
            self.at = at
        }
    }

    /// 一个话题的文件夹：露最多两张，前面写话题名和件数。
    public struct Folder: Identifiable, Equatable, Sendable {
        public let topic: ThingTopic
        public let things: [ThingCard]
        public var id: ThingTopic { topic }
        /// 文件夹合着时露出来的那两张。
        public var peek: [ThingCard] { Array(things.prefix(3)) }
    }

    @ObservationIgnored var onWidgetDataChange: () -> Void = {}
    @ObservationIgnored var now: () -> Date = Date.init

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let services: StoreServices
    @ObservationIgnored private let motion: StoreMotion
    @ObservationIgnored private let demo: OfflineDemo

    static let finishedKey = "sofy-finished-goals"

    public init(connection: ConnectionController, services: StoreServices, motion: StoreMotion, demo: OfflineDemo = OfflineDemo()) {
        self.connection = connection
        self.services = services
        self.motion = motion
        self.demo = demo
        let saved = services.defaults.data(forKey: Self.finishedKey)
        finished = saved.flatMap { data in longLog.attempt("read finished goals") { try JSONDecoder().decode([FinishedGoal].self, from: data) } } ?? []
    }

    // MARK: 给界面看的

    /// 按话题分好的文件夹，顺序是学习、兴趣、生活、健康、理财、工作、其他；空的不摆。在看的数放在各自话题的最前面。
    /// 存下来的，goals、tracked 变了才重排。原来是每次读都现算：每个在看的数
    /// 重新解一遍后端排好的样子（JSON），每件事的卡面在界面每次重画时再算一遍；文件夹放大成一页的那一下，长期页和话题页
    /// 都在重画，主线程上就是这一顿。卡面在这里算好存进卡里（resolvedFace），界面只读。
    public private(set) var folders: [Folder] = []

    private func rebuildFolders() {
        let next = Self.folders(goals: goals ?? [], tracked: tracked)
        if next != folders { folders = next }
    }

    static func folders(goals: [WireGoal], tracked: WireTracked?) -> [Folder] {
        var byTopic: [ThingTopic: [ThingCard]] = [:]
        // 在看的数一个一张，排在同一个话题里在追的事前面。卡面在 init(metric:) 里已经算好存下。
        for metric in tracked?.metrics ?? [] {
            let card = ThingCard(metric: metric, connected: tracked?.connected ?? false, lastSyncAt: tracked?.lastSyncAt)
            byTopic[card.topic, default: []].append(card)
        }
        for goal in goals {
            var card = ThingCard(goal: goal)
            guard let face = card.computedFace() else { continue }
            card.resolvedFace = .some(face)
            byTopic[card.topic, default: []].append(card)
        }
        return ThingTopic.allCases.compactMap { topic in byTopic[topic].map { Folder(topic: topic, things: $0) } }
    }

    /// 同一个话题里别的事：长期、回顾的详情尾部「相关卡片」用。
    public func related(to card: ThingCard) -> [ThingCard] {
        folders.first { $0.topic == card.topic }?.things.filter { $0.id != card.id } ?? []
    }

    // MARK: 去取

    public func requestTracked() {
        guard connection.isLive else {
            if tracked == nil, let sample = demo.tracked { tracked = sample }
            return
        }
        connection.post(.listTracked)
    }

    public func requestGoals() {
        guard connection.isLive else {
            if goals == nil { goals = demo.goals }
            return
        }
        connection.post(.listGoals)
    }

    // MARK: 他的动作

    /// 他改一件在追的事。update 只带改了的几格，空字符串是清掉；done 结束（记进 finished，回顾里多一枚），remove 删掉。
    /// 先在这台手机上改掉，页面马上跟着变；服务端改好回一份新的 goals，到了以它为准。
    public func editGoal(_ id: String, _ edit: GoalEdit) {
        motion.feel(.tap)
        if var list = goals, let index = list.firstIndex(where: { $0.id == id }) {
            switch edit {
            case .update(let change):
                var goal = list[index]
                change.apply(to: &goal)
                list[index] = goal
            case .done:
                remember(finished: list[index])
                list.remove(at: index)
            case .remove:
                list.remove(at: index)
            }
            motion.animate(.removal) { goals = list }
        }
        connection.post(edit.message(id: id))
    }

    /// 他改一块在看的数。服务端改好回一份新的 tracked。
    public func editMetric(_ id: String, _ edit: MetricEdit) {
        motion.feel(.tap)
        if case .remove = edit, let tracked {
            motion.animate(.removal) { self.tracked = WireTracked(connected: tracked.connected, lastSyncAt: tracked.lastSyncAt, metrics: tracked.metrics.filter { $0.id != id }) }
        }
        connection.post(edit.message(id: id))
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    public func applyTracked(_ value: WireTracked) { if tracked != value { tracked = value } }

    /// 服务端发来的事里已经结束（做成）的也记进 finished：以后后端连结束的事一起发时，回顾不用再改。
    public func applyGoals(_ list: [WireGoal]) {
        for goal in list where Self.isAchieved(goal) { remember(finished: goal) }
        let active = list.filter { !Self.isAchieved($0) }
        if goals != active { goals = active }
    }

    #if DEBUG
    /// -demoReview：离线时摆上几件结束了的事，截回顾页有数据的样子。不存进本机。
    public func loadDemoFinished(_ list: [FinishedGoal]) {
        finished = list.sorted { $0.at > $1.at }
    }
    #endif

    // MARK: 换号

    public func clear() {
        goals = nil
        tracked = nil
        finished = []
        services.defaults.removeObject(forKey: Self.finishedKey)
    }

    // MARK: 内部

    static func isAchieved(_ goal: WireGoal) -> Bool { goal.status == "done" || goal.status == "achieved" }

    private func remember(finished goal: WireGoal) {
        guard !finished.contains(where: { $0.goal.id == goal.id }) else { return }
        finished.insert(FinishedGoal(goal: goal, at: now()), at: 0)
        do {
            services.defaults.set(try JSONEncoder().encode(finished), forKey: Self.finishedKey)
        } catch {
            // 只影响下次打开时回顾里还有没有这一枚，这次照样摆着。
            longLog.notice("finished goals not saved: \(error.logReason, privacy: .public)")
        }
    }
}
