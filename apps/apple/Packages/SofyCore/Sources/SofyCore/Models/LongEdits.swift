import Foundation
import SofyWire

/// 他在长期页上直接改的东西：后端直写、广播给所有设备，不经过模型。

/// 一件在追的事改哪几格。nil 是这格不动，空字符串是清掉。
public struct GoalChange: Equatable, Sendable {
    public var title: String?
    /// 他的本地日期 YYYY-MM-DD。
    public var deadline: String?
    public var rhythm: String?
    public var nextStep: String?
    /// 约好的下一次，他的本地时间 YYYY-MM-DDTHH:mm。
    public var nextAt: String?

    public init(title: String? = nil, deadline: String? = nil, rhythm: String? = nil, nextStep: String? = nil, nextAt: String? = nil) {
        self.title = title
        self.deadline = deadline
        self.rhythm = rhythm
        self.nextStep = nextStep
        self.nextAt = nextAt
    }

    public var isEmpty: Bool { self == GoalChange() }

    /// 先在这台手机上改掉，等服务端那份到了以它为准。约好的下一次是本地钟点，换算交给服务端，这里只在清掉时跟着清。
    func apply(to goal: inout WireGoal) {
        if let title, !title.isEmpty { goal = WireGoal(id: goal.id, title: title, who: goal.who, deadline: goal.deadline, rhythm: goal.rhythm, level: goal.level,
                                                       nextStep: goal.nextStep, nextAt: goal.nextAt, status: goal.status, createdAt: goal.createdAt, userSet: goal.userSet) }
        if let deadline { goal.deadline = deadline.isEmpty ? nil : deadline }
        if let rhythm { goal.rhythm = rhythm.isEmpty ? nil : rhythm }
        if let nextStep { goal.nextStep = nextStep.isEmpty ? nil : nextStep }
        if nextAt == "" { goal.nextAt = nil }
    }
}

public enum GoalEdit: Equatable, Sendable {
    case update(GoalChange)
    /// 做成了、不追了。
    case done
    /// 删掉，日历、定时一起撤。
    case remove

    func message(id: String) -> ClientMessage {
        switch self {
        case .update(let change):
            .editGoal(id: id, action: "update", title: change.title, deadline: change.deadline, rhythm: change.rhythm, nextStep: change.nextStep, nextAt: change.nextAt)
        case .done:
            .editGoal(id: id, action: "done", title: nil, deadline: nil, rhythm: nil, nextStep: nil, nextAt: nil)
        case .remove:
            .editGoal(id: id, action: "remove", title: nil, deadline: nil, rhythm: nil, nextStep: nil, nextAt: nil)
        }
    }
}

public enum MetricEdit: Equatable, Sendable {
    /// 改名字，只限他自己报的数（id 以 c_ 开头）。
    case rename(String)
    /// 低于多少、高于多少算不对劲；都是 nil 是撤掉提醒。
    case alert(below: Double?, above: Double?)
    /// 照他的话换个看法；nil 是恢复默认。
    case style(String?)
    /// 不看了。
    case remove

    func message(id: String) -> ClientMessage {
        switch self {
        case .rename(let name): .editMetric(id: id, action: "rename", name: name, below: nil, above: nil, request: nil)
        case .alert(let below, let above): .editMetric(id: id, action: "alert", name: nil, below: below, above: above, request: nil)
        case .style(let request): .editMetric(id: id, action: "style", name: nil, below: nil, above: nil, request: request)
        case .remove: .editMetric(id: id, action: "remove", name: nil, below: nil, above: nil, request: nil)
        }
    }
}

extension WireMetric {
    /// 他自己报的数（读书、花钱）：名字是他起的，能改。手表记的睡眠、步数名字是固定的。
    public var isCustom: Bool { id.hasPrefix("c_") }
}
