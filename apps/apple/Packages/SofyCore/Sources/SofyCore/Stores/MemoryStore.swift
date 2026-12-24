import Foundation
import Observation
import SofyWire

/// 记忆页的数据：Sofy 记得的他的事（按类，带 Sofy 写的概述）、他身边的人、学到的偏好、记下的兴趣，和他在记忆页上的改动。
/// 改动都是先在本地改掉，界面马上有反应；后端改好会回一份完整的。
@MainActor
@Observable
public final class MemoryStore {
    /// Sofy 记得的事，本子"记得的"一页用；nil 表示还在取。
    public private(set) var memories: [WireMemory]?
    /// 记忆页的几类和 Sofy 写的概述，跟 memories 一起来。
    public private(set) var sections: [WireMemorySection] = []
    /// Sofy 记得的他身边的人，跟 memories 一起来；长期页按人分组用。
    public private(set) var people: [WirePerson] = []
    /// 记忆页「你的偏好」：Sofy 学到的东西，没取到之前是 nil。
    public private(set) var learned: [WireLearned]?
    public private(set) var learningPaused = false
    /// Sofy 记下的兴趣，强的在前：记忆页「你感兴趣的」（跟近期的各期一起来）。
    public private(set) var interests: [WireInterest] = []

    /// 改一条的几种做法。
    public enum Edit {
        case rewrite(String), confirm, remove
    }

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let motion: StoreMotion
    /// 离线演示摆的记忆。
    @ObservationIgnored private let demo: OfflineDemo

    public init(connection: ConnectionController, motion: StoreMotion, demo: OfflineDemo = OfflineDemo()) {
        self.connection = connection
        self.motion = motion
        self.demo = demo
    }

    // MARK: 去取

    /// 打开本子"记得的"一页时取记忆。离线演示摆演示的。
    public func requestMemories() {
        guard connection.isLive else {
            memories = demo.memories
            sections = demo.memorySections
            people = demo.people
            return
        }
        connection.post(.listMemories)
    }

    /// 打开记忆页时取学到的东西（「你的偏好」）。
    public func requestLearned() {
        guard connection.isLive else {
            if learned == nil { learned = demo.learned }
            return
        }
        connection.post(.listLearned)
    }

    // MARK: 他改的

    /// 改一条学到的东西。
    public func editLearned(_ id: String, _ edit: Edit) {
        let action: String
        var text: String?
        switch edit {
        case .rewrite(let newText):
            action = "rewrite"
            text = newText
            if let index = learned?.firstIndex(where: { $0.id == id }) { learned?[index].text = newText }
        case .confirm:
            action = "confirm"
        case .remove:
            action = "remove"
            learned?.removeAll { $0.id == id }
        }
        connection.post(.editLearned(id: id, action: action, text: text))
    }

    /// 记忆页上改一条、删一条。那一类的概述过几秒在后台重写好再推过来。
    public func editMemory(_ id: Int, _ edit: Edit) {
        let action: String
        var text: String?
        switch edit {
        case .rewrite(let newText):
            action = "rewrite"
            text = newText
            if let index = memories?.firstIndex(where: { $0.id == id }) { memories?[index].text = newText }
        case .remove, .confirm:
            action = "remove"
            memories?.removeAll { $0.id == id }
        }
        connection.post(.editMemory(id: id, action: action, text: text))
    }

    public func setLearningPaused(_ paused: Bool) {
        learningPaused = paused
        connection.post(.setLearning(paused: paused, reset: false))
    }

    /// 全部重来：偏好和卡片口味都忘掉，技能和关于他的记忆不动。
    public func resetLearning() {
        learned = []
        connection.post(.setLearning(paused: nil, reset: true))
    }

    /// 他说这个不感兴趣了：先从这台手机上拿掉，再告诉 Sofy（她关掉它，不再照它去找）。
    public func dropInterest(_ id: String) {
        motion.animate(.dismissal) { interests.removeAll { $0.id == id } }
        connection.post(.dropInterest(id: id))
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    // 本机缓存先摆过一份（HubCache），服务端的新一份一样就不动，记忆页不重画。
    public func applyMemories(_ list: [WireMemory], sections: [WireMemorySection], people: [WirePerson]) {
        if memories != list { memories = list }
        if self.sections != sections { self.sections = sections }
        if self.people != people { self.people = people }
    }

    public func applyLearned(_ list: [WireLearned], paused: Bool) {
        if learned != list { learned = list }
        if learningPaused != paused { learningPaused = paused }
    }

    public func applyInterests(_ found: [WireInterest]) {
        if interests != found { interests = found }
    }

    // MARK: 换号

    /// 离开首页、换号时清掉：记得的事、身边的人、兴趣、学到的都是上一个号的，换上的号连上以后重新取。
    public func clear() {
        memories = nil
        sections = []
        people = []
        learned = nil
        learningPaused = false
        interests = []
    }
}
