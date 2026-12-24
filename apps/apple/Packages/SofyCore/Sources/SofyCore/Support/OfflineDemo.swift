import Foundation
import SofyWire

/// 离线演示（没连后端：截图、调界面）里各个 store 摆出来的东西。演示的字都在 App 的字表里，所以由 App 拼好交进来（`OfflineDemo.samples`）；
/// -emptyHub 时 App 交一份空的新用户。连着后端时用不上。
public struct OfflineDemo: Sendable {
    /// 开屏摆的对话。
    public var feed: [FeedItem]
    /// 主控台「接下来」的提醒。
    public var reminders: [WireReminder]
    /// 记忆页：记得的事、几类的概述、身边的人、学到的偏好。
    public var memories: [WireMemory]
    public var memorySections: [WireMemorySection]
    public var people: [WirePerson]
    public var learned: [WireLearned]
    /// 工具页：能力目录、他的技能、还没用过的技能模板。
    public var connectors: [WireConnector]
    public var skills: [WireSkill]
    public var skillStarters: [WireSkillStarter]
    /// 长期页的在追的事（从演示对话里的 goal- 卡来），能在页面上改着看。
    public var goals: [WireGoal]
    /// 长期页在看的数（带后端排好的图表样子），离线也看得到一个数一张卡。
    public var tracked: WireTracked?

    public init(feed: [FeedItem] = [], reminders: [WireReminder] = [], memories: [WireMemory] = [], memorySections: [WireMemorySection] = [],
                people: [WirePerson] = [], learned: [WireLearned] = [], connectors: [WireConnector] = [], skills: [WireSkill] = [],
                skillStarters: [WireSkillStarter] = [], goals: [WireGoal] = [], tracked: WireTracked? = nil) {
        self.feed = feed
        self.reminders = reminders
        self.memories = memories
        self.memorySections = memorySections
        self.people = people
        self.learned = learned
        self.connectors = connectors
        self.skills = skills
        self.skillStarters = skillStarters
        self.goals = goals
        self.tracked = tracked
    }
}
