import SwiftUI
import SofyWire

// MARK: 写法

/// 数怎么写：睡眠写几时几分，距离写公里，其余照数写，单位用灰字。
/// 数字和单位都跟着用户的语言走：能用 Measurement 的用 Measurement，别的单位、整句话都是 String(localized:)，一句话一个 key。
enum MetricFormat {
    struct Part { let text: String; let isUnit: Bool }

    /// 某一天（他的本地日期）和它的值，没数据是 nil。
    struct Point {
        let day: String
        let date: Date
        let value: Double?
    }

    /// 钱、步数、字数这类常上万的单位（后端按他的语言原样给），过万就缩写。
    private static let compactUnits: Set<String> = ["元", "块", "塊", "步", "字", "円", "歩", "원", "걸음", "자",
                                                    "yuan", "steps", "words", "pasos", "palabras"]

    static func parts(_ metric: WireMetric, _ value: Double?) -> [Part] {
        guard let value else { return [Part(text: "—", isUnit: false)] }
        switch metric.unit {
        case .minutes where metric.id == "sleep":
            let total = Int(value.rounded())
            return [Part(text: "\(total / 60)", isUnit: false),
                    Part(text: String(localized: "body.unit.hour", defaultValue: "时", comment: "睡眠大数「6 时 48 分」里的小时单位"), isUnit: true),
                    Part(text: "\(total % 60)", isUnit: false),
                    Part(text: String(localized: "body.unit.minute", defaultValue: "分", comment: "睡眠大数「6 时 48 分」里的分钟单位"), isUnit: true)]
        case .minutes: return measured(value.rounded(), UnitDuration.minutes)
        case .steps: return [Part(text: grouped(value), isUnit: false)]
        case .bpm: return [Part(text: "\(Int(value.rounded()))", isUnit: false), Part(text: String(localized: "次/分", comment: "心率单位：每分钟跳几次"), isUnit: true)]
        case .kcal: return measured(value.rounded(), UnitEnergy.kilocalories)
        case .meters: return measured(value / 1000, UnitLength.kilometers, digits: 1...1)
        case .floors: return [Part(text: "\(Int(value.rounded()))", isUnit: false), Part(text: String(localized: "层", comment: "爬楼的单位：几层楼"), isUnit: true)]
        case .ms: return measured(value.rounded(), UnitDuration.milliseconds)
        case .percent: return [Part(text: "\(Int((value <= 1 ? value * 100 : value).rounded()))", isUnit: false), Part(text: "%", isUnit: true)]
        case .kg: return [Part(text: value.formatted(.number.precision(.fractionLength(1))), isUnit: false),
                          Part(text: String(localized: "公斤", comment: "体重单位"), isUnit: true)]
        case .custom:
            // 他自己报的数：做没做的大数是连续几天；钱过万写几万；别的照数写，单位是他的说法（后端原样给的）。
            let label = metric.kind == .activity
                ? String(localized: "body.unit.days", defaultValue: "天", comment: "做没做的数：大数是连续几天，这是它的单位")
                : (metric.unitLabel ?? "")
            // 过万按语言缩写：中文日文是「1.8万」，英文「18K」，西语「18 mil」（compactName 自己按语言出）。
            if abs(value) >= 10000, Self.compactUnits.contains(label.lowercased()) {
                return [Part(text: compact(value), isUnit: false), Part(text: label, isUnit: true)]
            }
            return [Part(text: amount(value), isUnit: false)] + (label.isEmpty ? [] : [Part(text: label, isUnit: true)])
        }
    }

    /// 用 Measurement 按用户的语言写数和单位，再拆回「数」「单位」两段，好分开上字体。
    private static func measured<U: Dimension>(_ value: Double, _ unit: U, digits: ClosedRange<Int> = 0...0) -> [Part] {
        let style = Measurement<U>.FormatStyle(width: .abbreviated, usage: .asProvided,
                                               numberFormatStyle: .number.precision(.fractionLength(digits)))
        let written = Measurement(value: value, unit: unit).formatted(style.attributed)
        var pieces: [Part] = []
        for run in written.runs {
            let piece = String(written[run.range].characters)
            let isUnit = run.measurement != .value
            if let last = pieces.last, last.isUnit == isUnit {
                pieces[pieces.count - 1] = Part(text: last.text + piece, isUnit: isUnit)
            } else {
                pieces.append(Part(text: piece, isUnit: isUnit))
            }
        }
        return pieces.compactMap { piece in
            let text = piece.text.trimmingCharacters(in: .whitespaces)
            return text.isEmpty ? nil : Part(text: text, isUnit: piece.isUnit)
        }
    }

    /// 方块上的大数：有终点的写这一期走到哪（这个月花了多少、存了多少），做没做的写连续几天，其余是最新一天。
    static func lead(_ metric: WireMetric) -> Double? {
        if metric.kind == .activity, let streak = metric.streak { return Double(streak) }
        if let target = metric.target { return target.current }
        return metric.latest
    }

    /// 今天刚走到终点的数（越多越好的那种）：近期里冒一行，是今天的里程碑。
    static func reachedToday(_ metric: WireMetric) -> Bool {
        guard let target = metric.target, metric.better != .down, target.share >= 1 else { return false }
        return isToday(metric.latestDay)
    }

    /// 近期那一行的第二行：标题已经说了这件事怎么样，这里补一句为什么（超了的花钱说最大那一项）；说不出新东西就不写。
    static func nowDetail(_ metric: WireMetric) -> String? {
        guard metric.unit == .custom else { return compare(metric) }
        if metric.parts.count >= 2, let lead = metric.parts.max(by: { $0.value < $1.value }) {
            return String(localized: "\(lead.label)最多，\(text(metric, lead.value))", comment: "第一个 %@ 是他自己报的数里最大的那一项（如 吃饭），第二个是多少")
        }
        return nil
    }

    /// 走到终点的几成：有终点看终点，没有看平常一天。
    static func share(_ metric: WireMetric) -> Double? {
        metric.target?.share ?? shareOfUsual(metric)
    }

    /// 他自己记的数（花销 49.08、喝了 1.5 杯）照原值写：整数分位，最多两位小数、去掉末尾的 0，按用户的语言写。
    /// 卡片上的钱也走这里（CardForm.NumberFormat.money）：长期页写 49.1、卡上写 49.08 就对不上。
    static func amount(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...2)))
    }

    /// 「1.8万」「18K」：过万的钱、字数按语言缩写。
    private static func compact(_ value: Double) -> String {
        value.formatted(.number.notation(.compactName).precision(.fractionLength(0...1)))
    }

    /// 「46%」：按语言写百分比（西语是「46 %」）。
    private static func percent(_ share: Double) -> String {
        share.formatted(.percent.precision(.fractionLength(0)))
    }

    /// 写成一句话里的样子：「6 时 50 分」「7,800 步」。
    static func text(_ metric: WireMetric, _ value: Double) -> String {
        if metric.unit == .steps { return String(localized: "\(grouped(value)) 步", comment: "句子里的步数，%@ 是数") }
        return parts(metric, value).map(\.text).joined(separator: " ")
            .replacingOccurrences(of: " %", with: "%")
    }

    static func duration(_ minutes: Double) -> String {
        let total = Int(minutes.rounded())
        return total >= 60
            ? String(localized: "body.duration.hoursMinutes", defaultValue: "\(total / 60) 时 \(total % 60) 分", comment: "一段时长：几小时几分钟")
            : String(localized: "body.duration.minutes", defaultValue: "\(total) 分", comment: "一段时长：几分钟")
    }

    /// 越过他定的线是哪一种：越少越好的有终点的数（预算）越线是超了，不是"偏多"。
    private enum Crossing { case over, low, high }

    private static func crossing(_ metric: WireMetric) -> Crossing? {
        if metric.status == .high, metric.better == .down, metric.target != nil { return .over }
        switch metric.status {
        case .low: return .low
        case .high: return .high
        case .normal: return nil
        }
    }

    /// 名字右边的胶囊：越过他定的线才有。
    static func flag(_ metric: WireMetric) -> String? {
        switch crossing(metric) {
        case .over: String(localized: "超了", comment: "数字方块名字右边的小字：预算这类越少越好的数超了")
        case .low: String(localized: "偏少", comment: "数字方块名字右边的小字：低于他定的线")
        case .high: String(localized: "偏多", comment: "数字方块名字右边的小字：高于他定的线")
        case nil: nil
        }
    }

    /// 近期里那一行：「昨晚只睡了 5 时 15 分」「体重 72.5 公斤，偏多」。
    static func headline(_ metric: WireMetric) -> String {
        guard let latest = metric.latest else { return metric.title }
        // 他自己报的数：后端按信息写好的那句就是标题（这个月超了 200 元）。名字和那句都是后端给的，原样接上。
        if metric.unit == .custom, let line = metric.line { return "\(metric.title)\(line)" }
        if metric.id == "sleep" {
            let slept = duration(latest)
            return metric.status == .low
                ? String(localized: "只睡了 \(slept)", comment: "近期一行：昨晚睡得少，%@ 是时长")
                : String(localized: "睡了 \(slept)", comment: "近期一行：昨晚睡了多久，%@ 是时长")
        }
        let title = metric.title
        let value = text(metric, latest)
        switch crossing(metric) {
        case .over: return String(localized: "\(title) \(value)，超了", comment: "近期一行：名字、数，超了预算")
        case .low: return String(localized: "\(title) \(value)，偏少", comment: "近期一行：名字、数，低于他定的线")
        case .high: return String(localized: "\(title) \(value)，偏多", comment: "近期一行：名字、数，高于他定的线")
        case nil: return "\(title) \(value)"
        }
    }

    /// 今天或昨天的数：近期只摆这两天越过线的。
    static func isRecent(_ day: String?) -> Bool {
        guard let date = day.flatMap(date) else { return false }
        return Calendar.current.isDateInToday(date) || Calendar.current.isDateInYesterday(date)
    }

    /// 一部分、一个区间端点这类小数：时长写几时几分，别的照数写。
    /// 一天怎么称呼：今天、昨天，再早写「11月2日 周日」。睡眠记在醒来那天，今天的那一夜是昨晚。
    static func dayName(_ date: Date, night: Bool = false) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(date) { return night ? String(localized: "昨晚", comment: "走势页睡眠每晚一行：今天醒来的那一夜") : String(localized: "今天", comment: "走势页每天一行的日子：今天") }
        if calendar.isDateInYesterday(date) { return night ? String(localized: "前晚", comment: "走势页睡眠每晚一行：昨天醒来的那一夜") : String(localized: "昨天", comment: "走势页每天一行的日子：昨天") }
        return date.formatted(Date.FormatStyle().month(.defaultDigits).day().weekday(.abbreviated))
    }

    /// 写在柱子顶上的数：单位页面顶上已经写了，只写数；时长写「7时2分」不带空格，柱子上放得下。
    static func barLabel(_ metric: WireMetric, _ value: Double) -> String {
        if metric.unit == .minutes {
            let total = Int(value.rounded())
            return total >= 60
                ? String(localized: "\(total / 60)时\(total % 60)分", comment: "走势图柱子顶上的时长：几小时几分，不带空格")
                : String(localized: "\(total)分", comment: "走势图柱子顶上的时长：几分钟")
        }
        let digits = parts(metric, value).filter { !$0.isUnit }.map(\.text).joined()
        return digits.isEmpty ? text(metric, value) : digits
    }

    static func amount(_ metric: WireMetric, _ value: Double) -> String {
        metric.unit == .minutes ? duration(value) : text(metric, value)
    }

    /// 平常的区间：单位相同的只在后一头写（「平常64到68次/分」），时长两头写全。
    static func usualRange(_ metric: WireMetric, _ span: WireMetric.Span) -> String {
        var low = amount(metric, span.low)
        let high = amount(metric, span.high)
        let unit = { (text: String) in String(text.reversed().prefix { !$0.isNumber }.reversed()) }
        if metric.unit != .minutes, !unit(low).isEmpty, unit(low) == unit(high) { low = String(low.dropLast(unit(low).count)).trimmingCharacters(in: .whitespaces) }
        return String(localized: "平常\(low)到\(high.trimmingCharacters(in: .whitespaces))", comment: "长期图上平常区间那句：平常从多少到多少，两头是后端写好的读法")
    }

    /// 今天走到平常一天的几成（累加的数）。
    static func shareOfUsual(_ metric: WireMetric) -> Double? {
        guard let latest = metric.latest, let usual = metric.usual, usual > 0 else { return nil }
        return latest / usual
    }

    /// 方块最底下那句大白话（草图那样："平常 6 时 50 分""这周平均 7,800""一直很稳"）。
    static func summary(_ metric: WireMetric, shape: MetricShape) -> String {
        // 后端按信息写好的那句（离 3 万元还差 1.8 万元、连续 41 天了）优先。
        if let line = metric.line { return line }
        guard let latest = metric.latest else { return tileLine(metric) }
        switch shape {
        case .progress:
            if (shareOfUsual(metric) ?? 0) >= 1 { return String(localized: "已经超过平常了") }
            return metric.usual.map { String(localized: "平常一天 \(text(metric, $0))", comment: "%@ 是平常一天的量") } ?? tileLine(metric)
        case .band:
            guard let band = metric.band else { return tileLine(metric) }
            if latest < band.low { return String(localized: "比平常低一点") }
            if latest > band.high { return String(localized: "比平常高一点") }
            return String(localized: "一直很稳")
        case .line:
            let values = lastDays(metric, count: 30).compactMap(\.value)
            guard let first = values.first, values.count >= 2 else { return String(localized: "记了 \(values.count) 次") }
            let change = latest - first
            if abs(change) < 0.05 { return String(localized: "这个月没怎么变") }
            let moved = amount(metric, abs(change))
            return change < 0
                ? String(localized: "这个月少了 \(moved)", comment: "%@ 是这个月减少的量")
                : String(localized: "这个月多了 \(moved)", comment: "%@ 是这个月增加的量")
        case .week:
            return String(localized: "这周 \(lastDays(metric, count: 7).filter { ($0.value ?? 0) > 0 }.count) 天", comment: "这周做了几天")
        case .parts:
            return metric.usual.map { String(localized: "平常 \(amount(metric, $0))", comment: "%@ 是平常的量") } ?? caption(metric, shape: shape)
        default:
            let week = lastDays(metric, count: 7).compactMap(\.value)
            guard !week.isEmpty else { return tileLine(metric) }
            return String(localized: "这周平均 \(amount(metric, week.reduce(0, +) / Double(week.count)))")
        }
    }

    /// 方块最底下那行灰字，跟着形状说它最该说的那句。
    static func caption(_ metric: WireMetric, shape: MetricShape) -> String {
        guard metric.latest != nil else { return tileLine(metric) }
        if metric.target != nil, let line = metric.line { return line }
        switch shape {
        case .parts:
            // 名字是后端给的那一部分（深睡、吃饭），只接一个数，不用翻。
            guard let lead = metric.parts.max(by: { $0.value < $1.value }) else { return tileLine(metric) }
            return "\(lead.label) \(amount(metric, lead.value))"
        case .progress:
            if metric.target != nil { return share(metric).map { String(localized: "完成 \(percent($0))", comment: "%@ 是走到终点的百分比") } ?? tileLine(metric) }
            return shareOfUsual(metric).map { String(localized: "平常一天的 \(percent($0))", comment: "%@ 是今天走到平常一天的百分比") } ?? tileLine(metric)
        case .band:
            guard let band = metric.band else { return tileLine(metric) }
            return String(localized: "平常 \(Int(band.low.rounded()))–\(Int(band.high.rounded()))", comment: "平常的区间，如 平常 58–72")
        case .line:
            let values = metric.days.map(\.value)
            guard let first = values.first, let last = values.last, values.count >= 2 else { return String(localized: "记了 \(values.count) 次") }
            let change = last - first
            let sign = change > 0 ? "+" : change < 0 ? "−" : "±"
            return "\(sign)\(amount(metric, abs(change)))"
        case .week:
            let done = lastDays(metric, count: 7).filter { ($0.value ?? 0) > 0 }.count
            return String(localized: "这一周 \(done) 天", comment: "这一周做了几天")
        default:
            return tileLine(metric)
        }
    }

    /// 方块最底下那行灰字。
    static func tileLine(_ metric: WireMetric) -> String {
        if let line = metric.line { return line }
        // 体重手表不记，他报给 Sofy 才有。
        guard metric.latest != nil else { return metric.id == "weight" ? String(localized: "称完告诉 Sofy") : String(localized: "等待手表同步") }
        if let day = metric.latestDay, let date = date(day), !Calendar.current.isDateInToday(date), !Calendar.current.isDateInYesterday(date) {
            return String(localized: "最近一次 \(date.formatted(Date.FormatStyle().month(.defaultDigits).day()))", comment: "%@ 是最近一次有数的日期")
        }
        if let usual = metric.usual { return String(localized: "平常 \(text(metric, usual))", comment: "%@ 是平常的量") }
        return metric.id == "sleep"
            ? String(localized: "昨晚", comment: "方块底下灰字：这个数是昨晚的")
            : String(localized: "今天", comment: "方块底下灰字：这个数是今天的")
    }

    /// 走势页大标题下面那行：睡眠写几点睡几点醒，别的写哪天的数。
    static func when(_ metric: WireMetric) -> String {
        if let sleep = metric.sleep, let bed = sleep.bedtime.flatMap(wireDate), let wake = sleep.wake.flatMap(wireDate) {
            let clock = Date.FormatStyle().hour().minute()
            let slept = bed.formatted(clock)
            let woke = wake.formatted(clock)
            // 一夜算在醒来那天：今天的数就是昨晚。
            guard let day = metric.latestDay.flatMap(date) else {
                return String(localized: "\(slept) 睡，\(woke) 醒", comment: "睡眠：几点睡、几点醒")
            }
            if Calendar.current.isDateInToday(day) {
                return String(localized: "昨晚 \(slept) 睡，\(woke) 醒", comment: "睡眠：昨晚几点睡、几点醒")
            }
            if Calendar.current.isDateInYesterday(day) {
                return String(localized: "昨天 \(slept) 睡，\(woke) 醒", comment: "睡眠：醒在昨天的那一夜，几点睡、几点醒")
            }
            return String(localized: "\(day.formatted(Date.FormatStyle().month(.defaultDigits).day())) \(slept) 睡，\(woke) 醒",
                          comment: "睡眠：第一个 %@ 是醒来那天的日期，后面是几点睡、几点醒")
        }
        return dayWord(metric.latestDay)
    }

    /// 比平常：差不到一成写「和平常差不多」。
    static func compare(_ metric: WireMetric) -> String? {
        // 他自己报的数：那句话已经在标题或底下说了，这里补别的——最大的那一项，或者他定的终点。
        if metric.unit == .custom, metric.target != nil || metric.kind == .activity {
            return nowDetail(metric) ?? (metric.target != nil ? alertLine(metric) : nil)
        }
        guard let latest = metric.latest, let usual = metric.usual, usual > 0 else { return nil }
        let gap = latest - usual
        if abs(gap) < usual * 0.1 { return String(localized: "和平常差不多") }
        let amount = metric.id == "sleep" ? duration(abs(gap)) : text(metric, abs(gap))
        // 今天的步数这类还在涨，比少了不说"少"，写平常一天多少。
        if gap < 0, isToday(metric.latestDay), [.steps, .kcal, .meters, .floors].contains(metric.unit) {
            return String(localized: "今天还没走完，平常一天 \(text(metric, usual))", comment: "%@ 是平常一天的量")
        }
        return gap < 0
            ? String(localized: "比平常少 \(amount)", comment: "%@ 是差的量")
            : String(localized: "比平常多 \(amount)", comment: "%@ 是多出的量")
    }

    /// 走势图下面那句参照：平常的范围，或者累加的数平常一天多少。
    static func usualLine(_ metric: WireMetric) -> String? {
        if let span = metric.band { return usualRange(metric, span) }
        if metric.kind == .total, let usual = metric.usual { return String(localized: "平常一天\(amount(metric, usual))", comment: "走势图下面那句：累加的数平常一天多少") }
        return nil
    }

    static func averageLine(_ metric: WireMetric, days: Int) -> String {
        let values = lastDays(metric, count: days).compactMap(\.value)
        guard !values.isEmpty else { return String(localized: "这段时间还没有数据") }
        // 读数（余额、体重）求平均没有意义：说这段时间变了多少。
        if metric.kind == .reading, let first = values.first, let last = values.last {
            let change = last - first
            if abs(change) < 0.01 { return String(localized: "这段时间没怎么变，记了 \(values.count) 次") }
            let moved = text(metric, abs(change))
            return change > 0
                ? String(localized: "这段时间多了 \(moved)，记了 \(values.count) 次", comment: "%@ 是增加的量，%lld 是记了几次")
                : String(localized: "这段时间少了 \(moved)，记了 \(values.count) 次", comment: "%@ 是减少的量，%lld 是记了几次")
        }
        let average = values.reduce(0, +) / Double(values.count)
        let shown = metric.id == "sleep" ? duration(average) : text(metric, average)
        return days == 7
            ? String(localized: "这一周平均 \(shown)，记了 \(values.count) 天", comment: "%@ 是平均值，%lld 是有数的天数")
            : String(localized: "这个月平均 \(shown)，记了 \(values.count) 天", comment: "%@ 是平均值，%lld 是有数的天数")
    }

    static func alertLine(_ metric: WireMetric) -> String {
        if let target = metric.target {
            let goal = text(metric, target.value)
            let fewer = metric.better == .down
            switch target.per {
            case .day: return fewer ? String(localized: "一天超过 \(goal) 时提醒你") : String(localized: "目标每天 \(goal)")
            case .week: return fewer ? String(localized: "一周超过 \(goal) 时提醒你") : String(localized: "目标每周 \(goal)")
            case .month: return fewer ? String(localized: "一个月超过 \(goal) 时提醒你") : String(localized: "目标每月 \(goal)")
            case .once:
                guard let by = target.by.flatMap(date) else { return String(localized: "body.target.value", defaultValue: "到 \(goal)", comment: "长期里一个数的目标：要到多少（到 65 公斤），没有截止日") }
                return String(localized: "\(by.formatted(.dateTime.month().day()))前到 \(goal)", comment: "目标：第一个 %@ 是截止日期，第二个是要到的量")
            }
        }
        if let below = metric.alert?.below {
            return String(localized: "少于 \(metric.id == "sleep" ? duration(below) : text(metric, below)) 时提醒你")
        }
        if let above = metric.alert?.above {
            return String(localized: "多于 \(metric.id == "sleep" ? duration(above) : text(metric, above)) 时提醒你")
        }
        return String(localized: "还没设置，跟 Sofy 说一声就行")
    }

    /// 到最新那天为止的 count 个日子（没有最新的就到今天）。
    static func lastDays(_ metric: WireMetric, count: Int) -> [Point] {
        let calendar = Calendar.current
        let end = metric.latestDay.flatMap(date) ?? calendar.startOfDay(for: .now)
        let values = Dictionary(metric.days.map { ($0.day, $0.value) }, uniquingKeysWith: { $1 })
        return (0..<count).reversed().compactMap { back in
            guard let date = calendar.date(byAdding: .day, value: -back, to: end) else { return nil }
            let day = key(date)
            return Point(day: day, date: date, value: values[day])
        }
    }

    /// 柱图里的值：睡眠画成小时，距离画成公里，轴上的数才好读。
    static func plotted(_ metric: WireMetric, _ value: Double) -> Double {
        if metric.id == "sleep" { return value / 60 }
        if metric.unit == .meters { return value / 1000 }
        return value
    }

    static func axis(_ metric: WireMetric, _ value: Double) -> String {
        if metric.id == "sleep" { return String(localized: "body.axis.hours", defaultValue: "\(Int(value)) 时", comment: "走势图纵轴：几小时") }
        if metric.unit == .kg || metric.unit == .meters { return value.formatted(.number.precision(.fractionLength(1))) }
        // 大数按语言缩写：英文「12K」，中文「1.2万」。
        if value >= 1000 { return value.formatted(.number.notation(.compactName).precision(.fractionLength(0...1))) }
        return "\(Int(value))"
    }

    /// 长期页「身体」右上角：「刚刚同步」「5 分钟前同步」「13:27 同步」。
    static func synced(_ date: Date) -> String {
        let minutes = Int(Date.now.timeIntervalSince(date) / 60)
        if minutes < 1 { return String(localized: "刚刚同步") }
        if minutes < 60 { return String(localized: "\(minutes) 分钟前同步") }
        let when = Calendar.current.isDateInToday(date)
            ? date.formatted(Date.FormatStyle().hour().minute())
            : date.formatted(Date.FormatStyle().month(.defaultDigits).day())
        return String(localized: "\(when) 同步", comment: "%@ 是今天的几点，或者哪一天")
    }

    private static func dayWord(_ day: String?) -> String {
        guard let day, let date = date(day) else { return String(localized: "还没有数据") }
        if Calendar.current.isDateInToday(date) { return String(localized: "今天", comment: "方块底下灰字：这个数是今天的") }
        if Calendar.current.isDateInYesterday(date) { return String(localized: "昨天", comment: "走势页：这个数是昨天的") }
        return date.formatted(Date.FormatStyle().month(.defaultDigits).day())
    }

    static func isToday(_ day: String?) -> Bool {
        day.flatMap(date).map(Calendar.current.isDateInToday) ?? false
    }

    private static func grouped(_ value: Double) -> String {
        Int(value.rounded()).formatted(.number.grouping(.automatic))
    }

    /// 后端的日子是公历的 YYYY-MM-DD，手机设成和历、佛历时也照公历换算，年份才对得上。
    private static func date(_ day: String) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    private static func key(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}
