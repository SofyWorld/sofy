import Foundation
import SofyWire

/// 信息决定形态。
/// 主控台的每一页都从这里问"这样东西摆多大、画成什么"，不各写各的：先报信息（InfoFacets），
/// 再按下面两张表定音量（InfoForm.volume）和形状（InfoForm.figure）。新接进来的东西只补"它带着哪些信息"。
struct InfoFacets {
    /// 时刻：一个要到的时间点。
    var at: Date?
    /// 主数：一个值得看一眼的数（还剩几天、取件码、今天的步数）。
    var hasNumber = false
    /// 序列：一串随时间的数，带着它是哪一种数据。
    var series: WireMetric.Kind?
    /// 序列很稀（两周里不到七天有数）。
    var sparse = false
    /// 部分：能拆成几部分。
    var hasParts = false
    /// 序列 · 累加的数今天还没完。
    var runningToday = false
    /// 序列 · 平均的数有平常的区间。
    var hasBand = false
    /// 进度：有终点，走到了几成（0 到 1）。
    var progress: Double?
    /// 序列带着自己的终点（每天 8 杯、存到 3 万）：主角是离终点走到几成，不是比平常。
    var hasTarget = false
    /// 节奏：做没做的记录。
    var hasCadence = false
    /// 越过了他定的线。
    var crossedLine = false
    /// 属于哪一类：配色按它。
    var tone: TaskTone = .life
    /// 有截止日的，还剩几天：越近形态越大（行 → 宽块）。
    var daysLeft: Int?
    /// 累加的数今天走到平常一天的几成：越满底色越满，到了就换成翡翠（3.7 逐渐长大的形态）。
    var growth: Double?
}

/// 一样东西在页上的音量和尺寸（3.6 第二步）。
enum InfoVolume {
    /// 一页一处：近期里是色场，长期里是 2×1 宽块。
    case loud
    /// 1×1 方块，主角是那个数或形状。
    case tile
    /// 行：只有字、开关，或者件数太多降下来的。
    case row
}

/// 方块、行、卡里画的形状（3.6 第三步）。
enum InfoFigure {
    case time, parts, progress, band, line, bars, track, week, number, text
}

enum InfoForm {
    /// 几小时以内的算"要做了"。
    static let soon: TimeInterval = 6 * 3600

    static func volume(_ facets: InfoFacets, now: Date = .now) -> InfoVolume {
        if facets.crossedLine { return .loud }
        // 有截止日的计划：三天以内从一行长成一块。
        if let days = facets.daysLeft, days >= 0 { return days <= 3 ? .tile : .row }
        if let at = facets.at, at > now, at.timeIntervalSince(now) < soon { return .loud }
        let figure = figure(facets)
        return figure == .text ? .row : .tile
    }

    static func figure(_ facets: InfoFacets) -> InfoFigure {
        // 有终点的数：主角是走到了几成（3.6 第三步"进度"），能拆的分项退成配角。
        if facets.hasTarget, facets.series != nil { return .progress }
        if facets.hasParts { return .parts }
        if let series = facets.series {
            switch series {
            case .activity: return .week
            case .reading: return .line
            case .total where facets.runningToday: return .progress
            case .level where facets.hasBand: return .band
            // 一天越加越多的数（读了几页）记得再少也是一天一根柱子：稀只说明刚开始记，不是隔一阵量一次。
            case .total: return .bars
            default: return facets.sparse ? .line : .bars
            }
        }
        if facets.hasCadence { return .week }
        if facets.progress != nil { return .track }
        if facets.at != nil { return .time }
        if facets.hasNumber { return .number }
        return .text
    }
}

extension InfoFacets {
    /// 长期里的一个数报出的信息。
    init(metric: WireMetric) {
        let recent = MetricFormat.lastDays(metric, count: 14).filter { $0.value != nil }.count
        let running = metric.kind == .total && MetricFormat.isToday(metric.latestDay) && (metric.usual ?? 0) > 0
        // 越多越好的终点：走得越满越亮，到了换翡翠（3.7）。越少越好的（预算）不算长大，超了是越线。
        let toward = metric.target.flatMap { metric.better == .down ? nil : $0.share }
        self.init(hasNumber: metric.latest != nil, series: metric.kind, sparse: recent < 7, hasParts: metric.parts.count >= 2,
                  runningToday: running, hasBand: metric.band != nil, progress: metric.target?.share, hasTarget: metric.target != nil,
                  crossedLine: metric.status != .normal && (MetricFormat.isRecent(metric.latestDay) || metric.target != nil),
                  tone: metric.tone, growth: toward ?? (running ? MetricFormat.shareOfUsual(metric) : nil))
    }

    /// 一张卡报出的信息：在追的事带着倒计时和时间走了多少，事卡带着时刻，别的只有字。
    init(card: WireCard) {
        self.init()
        tone = TaskTone.guess(card.title)
        for block in card.blocks {
            if case .goal(let goal) = block {
                if let elapsed = goal.elapsed { progress = min(max(elapsed, 0), 1) }
                if let days = goal.daysLeft {
                    hasNumber = true
                    daysLeft = days
                }
            }
        }
        at = card.event?.start ?? card.at
    }
}
