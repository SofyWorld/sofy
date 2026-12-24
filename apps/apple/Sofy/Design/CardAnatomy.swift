import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 读卡

/// 从卡片的内容块读出这张卡该怎么画：眉上写什么形状、有没有关键数字、画布上画哪张图、剩下哪些块照字排。
/// 一张卡只画一张图：取第一块能画成图的内容（步骤 → 步骤图，全是数的事实 → 柱子，在追的事 → 进度），其余的写成字。
struct CardAnatomy {
    var eyebrow: String?
    var key: KeyFigure?
    var chart: ChartModel?
    var textBlocks: [WireCardBlock] = []

    init(card: WireCard) {
        var rest: [WireCardBlock] = []
        for block in card.blocks {
            switch block {
            case .figure(let value, let unit, let caption) where key == nil:
                key = KeyFigure(value: value, unit: unit, note: caption)
            case .steps(let steps) where chart == nil:
                let focus = steps.firstIndex { $0.done != true }
                chart = .flow(steps: steps.map { ChartNode(name: $0.text, note: $0.detail, done: $0.done == true) }, focus: focus)
            case .facts(let facts) where chart == nil && Self.bars(facts) != nil:
                chart = Self.bars(facts)
            case .goal(let goal):
                if key == nil, let days = goal.daysLeft, days > 0 {
                    // 分单复数的语言（英文、西文）剩 1 天时单位写单数：26 days left、1 day left。
                    let unit = days == 1
                        ? String(localized: "card.daysLeft.unit.one", defaultValue: "天", comment: "倒计时卡大数字后面的单位：还剩 1 天（分单复数的语言写单数）")
                        : String(localized: "card.daysLeft.unit", defaultValue: "天", comment: "倒计时卡大数字后面的单位：还剩几天")
                    key = KeyFigure(value: "\(days)", unit: unit,
                                     note: goal.deadline.map { String(localized: "card.countdown.until", defaultValue: "到 \($0)", comment: "倒计时卡大数字下面那行：截止到哪天，后面是 Sofy 写的日子") })
                }
                // 时间走了多少只对长线的事有意思（雅思还有两个月）；两周内的事主角就是还剩几天，不再加一条"时间过了 0%"
                //（明天的面试卡里塞了五样东西）。
                if chart == nil, let elapsed = goal.elapsed, (goal.daysLeft ?? .max) > 14 {
                    chart = .track(progress: elapsed, lead: (goal.daysLeft ?? 1) <= 0 ? String(localized: "就是今天") : String(localized: "时间过了 \(Int((elapsed * 100).rounded()))%"),
                                   start: String(localized: "记下那天", comment: "进度条起点的标签：他告诉 Sofy 这件事的那天"), end: goal.deadline)
                }
                rest.append(block)
            default:
                rest.append(block)
            }
        }
        textBlocks = rest
        // 有关键数字时，主角就是那个数对应的那根柱子（「周三为什么睡得最少」的主角是周三，不是最高的那根）。
        if case .bars(let bars, _)? = chart, let key, let value = Self.leadingNumber(key.value),
           let match = bars.firstIndex(where: { $0.value == value }) {
            chart = .bars(bars, focus: match)
        }
        eyebrow = chart?.shapeName ?? card.blocks.first.map(Self.shapeName) ?? (card.detail != nil ? String(localized: "card.shape.text", defaultValue: "备忘", comment: "卡片眉上的形状名：一段文字") : nil)
        // 眉按信息叫：有截止日的才是倒计时，只有节奏和下一次的（每周二四六游泳）是计划。
        for block in card.blocks { if case .goal = block { eyebrow = Self.shapeName(block) } }
        // 在追的事的上周小结（后端写的 week- 卡）：回顾的是过去，步骤图里没有"现在这一步"，眉写它自己是什么。
        if card.key?.hasPrefix("week-") == true {
            if case .flow(let steps, _)? = chart { chart = .flow(steps: steps, focus: nil) }
            eyebrow = String(localized: "上周小结", comment: "在追的事每周回顾卡的眉")
        }
    }

    /// 两条以上、每条的值都以数字开头的事实，画成柱子；最大的那根是主角。
    static func bars(_ facts: [WireCardBlock.Fact]) -> ChartModel? {
        guard facts.count >= 2, facts.count <= 7 else { return nil }
        let values = facts.compactMap { Self.leadingNumber($0.value) }
        guard values.count == facts.count else { return nil }
        let focus = values.indices.max { values[$0] < values[$1] } ?? 0
        return .bars(zip(facts, values).map { ChartBar(label: $0.label, value: $1, display: $0.value) }, focus: focus)
    }

    static func leadingNumber(_ text: String) -> Double? {
        let digits = text.trimmingCharacters(in: .whitespaces).prefix { $0.isNumber || $0 == "," || $0 == "." }
        guard !digits.isEmpty else { return nil }
        return Double(digits.replacingOccurrences(of: ",", with: ""))
    }

    static func shapeName(_ block: WireCardBlock) -> String {
        switch block {
        case .text: String(localized: "card.shape.text", defaultValue: "备忘", comment: "卡片眉上的形状名：一段文字")
        case .rows: String(localized: "card.shape.rows", defaultValue: "日程", comment: "卡片眉上的形状名：一串带时间的行")
        case .list: String(localized: "card.shape.list", defaultValue: "清单", comment: "卡片眉上的形状名：列表")
        case .steps: String(localized: "card.shape.steps", defaultValue: "步骤", comment: "卡片眉上的形状名：一步步")
        case .facts: String(localized: "card.shape.facts", defaultValue: "要点", comment: "卡片眉上的形状名：几条标签和值")
        case .figure: String(localized: "card.shape.figure", defaultValue: "数值", comment: "卡片眉上的形状名：一个关键数字")
        case .quote: String(localized: "card.shape.quote", defaultValue: "原话", comment: "卡片眉上的形状名：引用某人说的话")
        case .books: String(localized: "card.shape.books", defaultValue: "书单", comment: "卡片眉上的形状名：几本书")
        case .goal(let goal): goal.daysLeft != nil ? String(localized: "card.shape.countdown", defaultValue: "倒计时", comment: "卡片眉上的形状名：有截止日的事")
                                                   : String(localized: "card.shape.plan", defaultValue: "计划", comment: "卡片眉上的形状名：有节奏、没截止日的事")
        }
    }
}
