import Foundation
import SofyWire

// 只有一种对象：事；今天、长期、回顾是事的三种状态，卡是事在任何一处的样子。
// 这里是三处共用的卡的数据：底、左上标题、中间一块、左下标签、右下行动或物件。卡面怎么画由 App 定（卡片样子库还在定，
// 现在是占位画法），store 只管这张卡是哪件事、该放什么。

/// 事的话题：长期按它分文件夹，卡左下角默认写它（挂了人就写人）。顺序就是长期里文件夹的顺序。
public enum ThingTopic: String, CaseIterable, Sendable, Hashable {
    case study, interest, life, health, money, work, other

    /// 后端还没给事标话题（那条「事」的数据线在改），先按标题里的词猜；认不出的归「其他」。
    /// 按顺序认：先理财、工作（「存钱买书」是理财，「周报」是工作），再学习、健康、兴趣，最后生活。
    public static func guess(_ parts: String?...) -> ThingTopic {
        let texts = parts.map { $0?.lowercased() ?? "" }
        guard texts.contains(where: { !$0.isEmpty }) else { return .other }
        // 按命中的词数挑，第一段（标题）算两倍，同分按下面的先后
        var best: (topic: ThingTopic, score: Int) = (.other, 0)
        for (topic, words) in keywords {
            let score = texts.enumerated().reduce(0) { sum, entry in
                sum + words.filter { entry.element.contains($0) }.count * (entry.offset == 0 ? 2 : 1)
            }
            if score > best.score { best = (topic, score) }
        }
        return best.topic
    }

    private static let keywords: [(ThingTopic, [String])] = [
        (.money, ["存", "钱", "理财", "预算", "基金", "股票", "记账", "工资", "还款", "房贷", "省", "¥", "saving", "budget", "invest"]),
        (.work, ["工作", "项目", "面试", "周报", "汇报", "方案", "客户", "ppt", "定价", "上线", "简历", "会议", "work", "interview", "project"]),
        (.study, ["学", "考", "背", "课", "读书", "读完", "单词", "日语", "英语", "雅思", "托福", "n1", "n2", "n3", "论文", "复习", "练口语", "study", "exam", "learn"]),
        (.health, ["睡", "跑", "健身", "体重", "减", "步", "喝水", "吃药", "体检", "心率", "瑜伽", "健康", "身体", "sleep", "run", "workout", "health"]),
        (.interest, ["看", "追", "弹", "画", "游戏", "比赛", "电影", "剧", "旅行", "去京都", "拍", "吉他", "钢琴", "演唱会", "game", "movie", "travel"]),
        (.life, ["搬家", "签证", "猫", "狗", "孩子", "做饭", "家", "水费", "快递", "生日", "打针", "疫苗", "针", "买", "home"]),
    ]
}

/// 卡的底色，四选一：#111114、白、#002FA7、#D63A16。有主图时主图铺满，底色是没图时的样子。
public enum ThingGround: String, CaseIterable, Sendable, Hashable {
    case ink, paper, klein, cadmium

    /// 先按话题定一个：一屏里颜色有变化、同一个话题的卡颜色一样。卡片样子库定了再换成按模板挑。
    public init(topic: ThingTopic) {
        switch topic {
        case .study: self = .klein
        case .work: self = .cadmium
        case .health, .interest: self = .ink
        case .life, .money, .other: self = .paper
        }
    }
}

/// 卡中间那一块。具体排法见卡片样子库，现在先给占位画法用得上的几种。
public enum ThingMiddle: Equatable, Sendable {
    /// 几行字（最多三行）。
    case lines([String])
    /// 一个钟点（到点的提醒、日程）。
    case time(Date)
    /// 几行小指标（身体状况那种几个指标的事）。
    case metrics([WireMetric])
    case none
}

/// 右下角：要他动手时放行动按钮，否则放黏土物件，两样不同时出现。
public enum ThingCorner: Equatable, Sendable {
    case action(ThingAction)
    /// 物件名（物件表里的小写英文）；nil 是让 App 按标题猜一件，猜不到就不放。
    case object(String?)
}

public enum ThingAction: Equatable, Sendable {
    /// 把卡上的日程加进手机日历。
    case calendar
    /// 卡自带的按钮（后端写好的字）。
    case card(WireCardAction)
}

/// 这张卡是哪件事、从哪来：点开详情按它取内容。
public enum ThingSource: Equatable, Sendable {
    /// 对话流（或主控台摆着的）里的一张卡；itemId 是那一条的 id。
    case card(itemId: String, card: WireCard)
    /// 一次性的提醒：只有今天这一种状态的事。
    case reminder(WireReminder)
    /// 在追的事（长期）。
    case goal(WireGoal)
    /// 身体状况：几个在看的数并成一张。
    case tracked(WireTracked)
    /// 回顾里的一枚成就。
    case achievement(Achievement)
}

/// 一张卡：今天、长期、回顾、详情头部都用它。
public struct ThingCard: Identifiable, Equatable, Sendable {
    public let id: String
    public var title: String
    public var topic: ThingTopic
    /// 左下角写的：挂了人就写人（「年糕」「孩子」），没有就是 nil，App 写话题名。
    public var person: String?
    public var middle: ThingMiddle
    public var ground: ThingGround
    public var corner: ThingCorner
    /// 详情的引语：Sofy 的一句话结论。没有就不排这一段。
    public var quote: String?
    public var pinned: Bool
    public var source: ThingSource
    /// 算好的五层（TodayPicker 摆好底色后存下来）；nil 是没算过，.some(nil) 是算过、套不进五层。
    var resolvedFace: ThingFace??

    public init(id: String, title: String, topic: ThingTopic, person: String? = nil, middle: ThingMiddle, ground: ThingGround? = nil,
                corner: ThingCorner, quote: String? = nil, pinned: Bool = false, source: ThingSource) {
        self.id = id
        self.title = title
        self.topic = topic
        self.person = person
        self.middle = middle
        self.ground = ground ?? ThingGround(topic: topic)
        self.corner = corner
        self.quote = quote
        self.pinned = pinned
        self.source = source
    }
}

/// 回顾里的一枚成就：事达成的那一段。四种触发条件；现在后端还没有成就数据，只有「做完」一种，
/// 由他结束的在追的事生成（LongTermStore.finished）。
public struct Achievement: Identifiable, Equatable, Sendable {
    public enum Kind: String, Sendable {
        /// 有终点的事到了终点，而且做成了。
        case finished
        /// 目标数攒到一半、攒满。
        case saved
        /// 连续 7、30、100、365 天。
        case streak
        /// 一件事里第一次跨过一个台阶。
        case first
    }

    public let id: String
    public let kind: Kind
    public let goal: WireGoal
    public let at: Date

    public init(kind: Kind, goal: WireGoal, at: Date) {
        id = "\(kind.rawValue)-\(goal.id)"
        self.kind = kind
        self.goal = goal
        self.at = at
    }
}

extension ThingCard {
    /// 在追的事的卡：中间写现在到哪、下一步；左下角写替谁追的。
    public init(goal: WireGoal) {
        let topic = ThingTopic(goal: goal)
        let lines = [goal.level, goal.nextStep ?? goal.rhythm].compactMap { $0?.trimmed }.filter { !$0.isEmpty }
        self.init(id: "goal-\(goal.id)", title: goal.title, topic: topic, person: goal.who, middle: lines.isEmpty ? .none : .lines(lines),
                  corner: .object(nil), quote: goal.level ?? goal.nextStep, source: .goal(goal))
    }

    /// 一枚成就的卡：底一律是墨色，回顾一页一枚，颜色留给卡中间那件事的样子。
    public init(achievement: Achievement) {
        let goal = achievement.goal
        let topic = ThingTopic(goal: goal)
        self.init(id: achievement.id, title: goal.title, topic: topic, person: goal.who,
                  middle: goal.level.map { .lines([$0]) } ?? .none, ground: .ink, corner: .object(nil), quote: goal.level,
                  source: .achievement(achievement))
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension String {
    /// 去掉空白后是空的就是 nil。
    var nonEmpty: String? { isEmpty ? nil : self }
}

extension ThingTopic {
    /// 一件事归哪个文件夹：后端起好了话题就照它（从线头来的事由模型定），没有才按标题里的词猜。
    init(goal: WireGoal) {
        self = goal.topic.flatMap(ThingTopic.init(rawValue:)) ?? .guess(goal.title, goal.nextStep, goal.rhythm)
    }
}
