import SwiftUI
import SofyCore

// 第二批数的样子：折线带参考线、累计曲线、几个小环、子弹图 / 哑铃 / 漏斗、环图、小图并排 / 行情列表。

// MARK: 1.3.1 折线带参考线、1.3.2 累计曲线

/// 一条线，带一条虚的目标线（1.3.1）或计划线（1.3.2）。按住拖读那一期，松手复原；点一下是整张卡进详情。
/// 健康的走势只有一条白色细线，没坐标、没日期、没平均线，看不出是一周还是一个月，差苹果健康的小图很远。
/// 现在照那个水准：线用蓝色（深色底上用字色），下面一层同色渐变；右边一列只写最高、最低，和上下两道格线对齐；
/// 没有目标线时画一条虚的平均线；图下面一行是起止日子，中间写「均 N」（或「目标 N」），不伸到刻度那一列下面。
/// 数都按同一套写（ChartNumber）：这组数有没有小数、跨度多大，定整张图写不写一位小数，千位按语言加分隔。
struct LineForm: View {
    let line: CardForm.Line
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingOnDark) private var onDark

    /// 线的颜色：纸上是克莱因蓝（深色模式提亮一档），深色底上是字色。
    private var stroke: Color { onDark ? ink : TaskTone.study.text }
    private var average: Double? {
        guard line.target == nil, line.plan.isEmpty, !line.series.isEmpty else { return nil }
        return line.series.reduce(0, +) / Double(line.series.count)
    }

    private var number: ChartNumber { ChartNumber(line.series + line.plan + [line.target].compactMap { $0 }) }

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .top, spacing: Space.row) {
                VStack(spacing: Space.pair / 2) {
                    plot.frame(height: FormMetrics.spark)
                    dates
                }
                axis.frame(height: FormMetrics.spark)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .padding(.top, Space.pair)
    }

    private var plot: some View {
        GeometryReader { proxy in
            let all = line.series + line.plan + [line.target, average].compactMap { $0 }
            let scale = LineScale(values: all, height: proxy.size.height)
            let points = scale.points(line.series, width: proxy.size.width)
            ZStack(alignment: .topLeading) {
                // 底和顶两道细格线：看得出图的上下沿在哪，和右边的最高、最低对齐。
                ForEach([0, proxy.size.height], id: \.self) { y in
                    Rectangle().fill(ink.opacity(Fill.subtle)).frame(height: 0.5).offset(y: y)
                }
                if let reference = line.target ?? average {
                    Path { path in
                        path.move(to: CGPoint(x: 0, y: scale.y(reference)))
                        path.addLine(to: CGPoint(x: proxy.size.width, y: scale.y(reference)))
                    }
                    .stroke(ink.opacity(Fill.faded), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                }
                if !line.plan.isEmpty {
                    SparkGeometry.line(scale.points(line.plan, width: proxy.size.width))
                        .stroke(ink.opacity(Fill.faded), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
                }
                SparkGeometry.area(points, height: proxy.size.height)
                    .fill(LinearGradient(colors: [stroke.opacity(Fill.strong), stroke.opacity(0)], startPoint: .top, endPoint: .bottom))
                SparkGeometry.line(points).stroke(stroke, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                let shown = picked ?? (points.count - 1)
                if points.indices.contains(shown) {
                    if picked != nil { Rectangle().fill(ink.opacity(Fill.strong)).frame(width: 1, height: proxy.size.height).offset(x: points[shown].x) }
                    Circle().fill(picked == nil ? accent : stroke).frame(width: Space.inline, height: Space.inline).position(points[shown])
                }
            }
            .contentShape(Rectangle())
            .scrub(onChanged: { pick(Self.index($0.x, width: proxy.size.width, count: line.series.count)) }, onEnded: clear)
        }
    }

    /// 右边一列：最高在顶、最低在底，和图的上下沿对齐。
    /// 红点（最近一天）几乎压在上沿或下沿上、又不是那个数时，那一头不写：大数已经说了红点是多少，旁边再写一个差一点的数，
    /// 读着像红点就是它。
    private var axis: some View {
        let all = line.series + line.plan + [line.target, average].compactMap { $0 }
        let top = all.max() ?? 0
        let bottom = all.min() ?? 0
        let span = max(top - bottom, .ulpOfOne)
        let last = line.series.last
        let hugs = { (edge: Double) in last.map { $0 != edge && abs($0 - edge) / span < 0.06 } ?? false }
        return VStack(alignment: .leading, spacing: 0) {
            Text(number.text(top)).opacity(hugs(top) ? 0 : 1)
            Spacer(minLength: 0)
            Text(number.text(bottom)).opacity(hugs(bottom) ? 0 : 1)
        }
        .font(.thingDigits(FormType.tiny, weight: .bold))
        .thingInk(.tertiary)
        .lineLimit(1)
        .fixedSize(horizontal: true, vertical: false)
    }

    /// 虚线是什么：「均 5,289」或「目标 8,000」，排在底下两个日子中间（压在图左上角和线挤在一起）。
    private func referenceLabel(_ value: Double) -> some View {
        Text(line.target == nil
             ? String(localized: "form.line.avg", defaultValue: "均\(number.text(value))", comment: "走势卡右边那条虚线的标注：这段时间的平均数，越短越好（「均7.2」）")
             : String(localized: "form.line.goal", defaultValue: "目标\(number.text(value))", comment: "走势卡右边那条虚线的标注：目标是多少，越短越好"))
            .font(.thingDigits(FormType.tiny, weight: .bold))
            .thingInk(.tertiary)
            .lineLimit(1)
    }

    /// 底下一行：起止日子看得出这条线是几天，中间写那条虚线是什么。
    @ViewBuilder private var dates: some View {
        let reference = line.target ?? average
        if let first = line.labels.first, let last = line.labels.last, line.labels.count > 1 {
            // 每段字都不截、也不丢（先是「均5,…」被截，后来起始日子被挤掉）：一行排不下，均值换到日子下面一行居中。
            ViewThatFits(in: .horizontal) {
                // 间隔全交给两个 Spacer（各至少 Space.pair），不再叠一层 HStack 的间距，窄卡上也排得下一行。
                HStack(spacing: 0) {
                    Text(first).fixedSize()
                    Spacer(minLength: Space.pair)
                    if let reference { referenceLabel(reference).fixedSize() }
                    Spacer(minLength: Space.pair)
                    Text(last).fixedSize()
                }
                VStack(spacing: 2) {
                    HStack(spacing: Space.pair) {
                        Text(first).fixedSize()
                        Spacer(minLength: 0)
                        Text(last).fixedSize()
                    }
                    if let reference { referenceLabel(reference).fixedSize() }
                }
            }
            .font(.thingText(FormType.tiny, weight: .bold))
            .thingInk(.tertiary)
        }
    }

    static func index(_ x: CGFloat, width: CGFloat, count: Int) -> Int {
        guard count > 1, width > 0 else { return 0 }
        return min(max(Int((x / width * CGFloat(count - 1)).rounded()), 0), count - 1)
    }

    private func pick(_ index: Int) {
        guard index != picked, line.series.indices.contains(index) else { return }
        picked = index
        let value = number.text(line.series[index])
        let name = line.labels.indices.contains(index) ? line.labels[index] : ""
        var note = "\(name) \(value) \(line.unit)"
        if line.plan.indices.contains(index) {
            let gap = line.series[index] - line.plan[index]
            let amount = number.text(abs(gap))
            note = gap >= 0
                ? String(localized: "form.line.ahead", defaultValue: "\(name)累计 \(value)，比计划多 \(amount)", comment: "累计曲线拖到一期：累计多少、比计划多多少")
                : String(localized: "form.line.behind", defaultValue: "\(name)累计 \(value)，比计划少 \(amount)", comment: "累计曲线拖到一期：累计多少、比计划少多少")
        }
        state.note = note
        Haptics.play(.select)
    }

    private func clear() {
        withAnimation(Motion.small) { picked = nil }
        state.reset()
    }
}

/// 几条线共用一个纵轴：最低到最高铺满，上下留 3 点。
struct LineScale {
    let low: Double
    let span: Double
    let height: CGFloat

    init(values: [Double], height: CGFloat) {
        low = values.min() ?? 0
        span = max((values.max() ?? 1) - low, 0.0001)
        self.height = height
    }

    func y(_ value: Double) -> CGFloat { 3 + (height - 6) * (1 - CGFloat((value - low) / span)) }

    func points(_ series: [Double], width: CGFloat) -> [CGPoint] {
        guard series.count > 1 else { return [] }
        return series.enumerated().map { CGPoint(x: width * CGFloat($0.offset) / CGFloat(series.count - 1), y: y($0.element)) }
    }
}

// MARK: 1.2.2 几个小环

/// 两三个同心环各自做了多少，右边一行一个数。
struct RingsForm: View {
    let rings: [CardForm.Meter]
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: Space.row) {
                ZStack {
                    ForEach(Array(rings.enumerated()), id: \.offset) { index, ring in
                        let inset = CGFloat(index) * (FormMetrics.ringStroke * 0.8 + 3)
                        Circle().stroke(ink.opacity(Fill.regular), lineWidth: FormMetrics.ringStroke * 0.8).padding(inset)
                        Circle().trim(from: 0, to: min(ring.value / ring.reference, 1))
                            .stroke(ink, style: StrokeStyle(lineWidth: FormMetrics.ringStroke * 0.8, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                            .padding(inset)
                    }
                }
                .padding(FormMetrics.ringStroke * 0.4)
                .frame(width: FormMetrics.ring * 0.85, height: FormMetrics.ring * 0.85)
                VStack(alignment: .leading, spacing: Space.pair) {
                    ForEach(Array(rings.enumerated()), id: \.offset) { index, ring in
                        HStack(alignment: .firstTextBaseline, spacing: 2) {
                            Text(ring.value.formatted(.number.precision(.fractionLength(0)))).font(.thingSerif(FormType.value))
                            Text("/\(ring.reference.formatted(.number.precision(.fractionLength(0))))\(ring.unit ?? "")")
                                .font(.thingText(FormType.tiny, weight: .bold)).thingInk(.secondary)
                        }
                        .foregroundStyle(ink)
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: FormType.value))
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.2.5 子弹图、1.4.5 哑铃图、1.4.7 漏斗

/// 一行一项。子弹图：一根条到用了多少，竖线是上限，超了的那项红。哑铃：前后两个点连一根线，后面的点实心。
/// 漏斗：一层比一层窄，右边写名字。
struct MetersForm: View {
    let id: String
    let meters: CardForm.Meters
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if id == "1.4.5", let before = meters.beforeLabel, let after = meters.afterLabel {
                HStack(spacing: Space.inline) {
                    legend(before, filled: false)
                    legend(after, filled: true)
                }
                .padding(.top, Space.pair)
            }
            if id == "1.4.6", let before = meters.beforeLabel, let after = meters.afterLabel {
                HStack {
                    Text(before)
                    Spacer(minLength: 0)
                    Text(after)
                }
                .font(.thingText(FormType.tiny, weight: .bold))
                .thingInk(.tertiary)
                .padding(.top, Space.pair)
            }
            VStack(spacing: id == "1.4.7" ? 2 : id == "1.4.6" ? 3 : Space.pair * 1.5) {
                ForEach(Array(meters.items.enumerated()), id: \.offset) { index, item in
                    row(index, item)
                }
            }
            .padding(.top, id == "1.4.6" ? 1 : Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var top: Double { max(meters.items.map { max($0.value, $0.reference) }.max() ?? 1, 1) }
    private var low: Double { min(meters.items.map { min($0.value, $0.reference) }.min() ?? 0, 0) }

    @ViewBuilder private func row(_ index: Int, _ item: CardForm.Meter) -> some View {
        switch id {
        case "1.4.6":
            // 左右对称条：左边一组往左长、右边一组往右长，名字在中间；条长都按全卡最大值算，highlight 那行左条红。
            HStack(spacing: 0) {
                GeometryReader { proxy in
                    Capsule().fill(index == meters.highlight ? accent : ink.opacity(Fill.strong))
                        .frame(width: proxy.size.width * CGFloat(min(item.reference / top, 1)))
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
                }
                Text(item.label)
                    .font(.thingText(FormType.tiny, weight: .heavy))
                    .foregroundStyle(index == meters.highlight ? ink : ink.opacity(Fill.soft))
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.tiny))
                    .frame(width: Space.row * 2 + 4)
                GeometryReader { proxy in
                    Capsule().fill(ink)
                        .frame(width: proxy.size.width * CGFloat(min(item.value / top, 1)))
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                }
            }
            .frame(height: FormMetrics.rankBar + 2)
            .padding(.vertical, 2)
        case "1.4.7":
            GeometryReader { proxy in
                let width = proxy.size.width * 0.7 * CGFloat(item.value / top)
                HStack(spacing: Space.pair * 1.5) {
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(index == meters.highlight ? accent : ink.opacity(Fill.strong + Fill.regular * Double(meters.items.count - index) / 3))
                        .frame(width: max(width, Space.inline))
                        .frame(width: proxy.size.width * 0.7)
                    Text(item.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).lineLimit(1)
                }
            }
            .frame(height: FormMetrics.rankIcon - 4)
        case "1.4.5":
            HStack(spacing: Space.pair * 1.5) {
                Text(item.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).frame(width: 30, alignment: .leading).lineLimit(1)
                GeometryReader { proxy in
                    let span = max(top - low, 1)
                    let start = proxy.size.width * CGFloat((item.reference - low) / span)
                    let end = proxy.size.width * CGFloat((item.value - low) / span)
                    let tint = index == meters.highlight ? accent : ink
                    ZStack(alignment: .leading) {
                        Capsule().fill(tint.opacity(Fill.strong)).frame(width: abs(end - start), height: 2).offset(x: min(start, end))
                        Circle().strokeBorder(tint, lineWidth: 1.5).frame(width: Space.inline, height: Space.inline).offset(x: start - Space.pair)
                        Circle().fill(tint).frame(width: Space.inline, height: Space.inline).offset(x: end - Space.pair)
                    }
                    .frame(maxHeight: .infinity)
                }
                .frame(height: Space.row)
            }
        default:
            HStack(spacing: Space.pair * 1.5) {
                Text(item.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).frame(width: 26, alignment: .leading).lineLimit(1)
                GeometryReader { proxy in
                    let over = item.value > item.reference
                    ZStack(alignment: .leading) {
                        Capsule().fill(ink.opacity(Fill.subtle))
                        Capsule().fill(over ? accent : ink).frame(width: proxy.size.width * CGFloat(min(item.value / top, 1)))
                        Rectangle().fill(ink).frame(width: 1.5, height: FormMetrics.rankBar + 6).offset(x: proxy.size.width * CGFloat(item.reference / top))
                    }
                    .frame(maxHeight: .infinity)
                }
                .frame(height: FormMetrics.rankBar + 6)
            }
        }
    }

    private func legend(_ text: String, filled: Bool) -> some View {
        HStack(spacing: 3) {
            Circle().strokeBorder(ink, lineWidth: filled ? 0 : 1.5).background(Circle().fill(filled ? ink : .clear)).frame(width: 7, height: 7)
            Text(text).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.secondary)
        }
    }
}

// MARK: 1.5.1 环图

/// 一个总数分成几块：左边环、右边图例。
struct DonutForm: View {
    let donut: CardForm.Donut
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let total = max(donut.slices.map(\.share).reduce(0, +), 1)
        VStack(spacing: 0) {
            HStack(spacing: Space.row) {
                ZStack {
                    ForEach(Array(donut.slices.enumerated()), id: \.offset) { index, slice in
                        let from = donut.slices.prefix(index).map(\.share).reduce(0, +) / total
                        Circle()
                            .trim(from: from + 0.005, to: from + slice.share / total - 0.005)
                            .stroke(tint(index), lineWidth: FormMetrics.ringStroke)
                            .rotationEffect(.degrees(-90))
                    }
                    Text(donut.totalText)
                        .font(.thingSerif(FormType.lead))
                        .foregroundStyle(ink)
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                        .padding(FormMetrics.ringStroke + 2)
                }
                .padding(FormMetrics.ringStroke / 2)
                .frame(width: FormMetrics.ring * 0.9, height: FormMetrics.ring * 0.9)
                VStack(alignment: .leading, spacing: Space.pair) {
                    ForEach(Array(donut.slices.enumerated()), id: \.offset) { index, slice in
                        HStack(spacing: Space.pair) {
                            RoundedRectangle(cornerRadius: Radius.thumbBar, style: .continuous).fill(tint(index)).frame(width: Space.inline, height: Space.inline)
                            Text(slice.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).lineLimit(1)
                            Text("\(Int(slice.share.rounded()))%").font(.thingDigits(FormType.tiny)).thingInk(.secondary)
                        }
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 最大的一块是那处红，其余墨色由深到浅。
    private func tint(_ index: Int) -> Color {
        if index == 0 { return accent }
        return ink.opacity([1, Fill.faded, Fill.strong][min(index - 1, 2)])
    }
}

// MARK: 1.2.4 小图并排、1.2.7 行情列表

/// 一行一项：名字、小走势（1.2.4）或价钱（1.2.7）、右边一块涨跌。
struct MinisForm: View {
    let id: String
    let minis: CardForm.Minis
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: Space.pair * 1.5) {
                ForEach(Array(minis.items.enumerated()), id: \.offset) { index, item in
                    HStack(spacing: Space.inline) {
                        Text(item.label).font(.thingText(FormType.item, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if item.series.count > 1 {
                            GeometryReader { proxy in
                                SparkGeometry.line(SparkGeometry.points(item.series, in: proxy.size))
                                    .stroke(ink.opacity(Fill.faded), style: StrokeStyle(lineWidth: 1.5, lineJoin: .round))
                            }
                            .frame(width: FormMetrics.rankValue, height: Space.row + 4)
                        }
                        if let value = item.value {
                            Text(value).font(.thingDigits(FormType.lead, weight: .bold)).foregroundStyle(ink).lineLimit(1)
                        }
                        Text(item.change)
                            .font(.thingDigits(FormType.note, weight: .bold))
                            .foregroundStyle(index == minis.highlight ? paper : ink)
                            .lineLimit(1)
                            .frame(width: FormMetrics.rankValue + 6, height: FormMetrics.chip - 2)
                            .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
                                .fill(index == minis.highlight ? accent : ink.opacity(item.falling ? Fill.subtle : Fill.regular)))
                            .contentTransition(.numericText())
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    @Environment(\.thingPaper) private var paper
}
