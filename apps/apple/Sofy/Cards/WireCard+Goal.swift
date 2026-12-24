import Foundation
import SofyWire

/// 在追的事那张卡（track_goal 管的，key 以 goal- 开头）：对话、小组件、今天都按这几条认（从删掉的 LongTab.swift 挪过来）。
extension WireCard {
    /// 在追的事（track_goal 管的那张卡）。
    var isGoal: Bool { key?.hasPrefix("goal-") ?? false }

    /// 在追的事约好的那次已经过了（他没回、也没改约）：不再写那个过期的钟点，只留要做的那一步；连那一步也没写就整行不要
    ///后端新写的卡已经这样，这里管以前存下的卡。
    func withoutPastGoalStep(now: Date) -> WireCard {
        guard isGoal, let at, at <= now else { return self }
        var card = self
        card.blocks = blocks.map { block in
            guard case .goal(var goal) = block, let next = goal.next, !next.isUntimed else { return block }
            goal.next = next.what.map { WireCardBlock.Goal.Next(when: "下一步", what: $0) }
            return .goal(goal)
        }
        card.remind = nil
        return card
    }

    /// 在追的事今天那一步：计划（steps 块）里排在今天、还没做的那一步。后端按他的语言在那一步的灰字里写「今天」
    ///（goal-practice.ts 的 dayLabel），这里认这几种写法。输入框上面的 TodayDock 摆它。
    var todayStep: String? {
        guard isGoal else { return nil }
        for block in blocks {
            guard case .steps(let steps) = block else { continue }
            return steps.first { $0.done != true && Self.todayWords.contains(($0.detail ?? "").lowercased()) }?.text
        }
        return nil
    }

    private static let todayWords: Set<String> = ["今天", "today", "今日", "오늘", "hoy"]
}
