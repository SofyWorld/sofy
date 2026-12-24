import SwiftUI
import SofyCore

// 第五批（三）：矩形树图、维恩图、日历热力图、散点、四象限、周期环。

// MARK: 1.5.4 矩形树图

/// 几块按占比切开的方块（大的在左上），涨的红（深浅按幅度）、跌的白透明度。
struct TreemapForm: View {
    let tiles: [CardForm.Tile]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                let rects = Self.layout(tiles.map(\.share), in: CGRect(origin: .zero, size: proxy.size))
                ZStack(alignment: .topLeading) {
                    ForEach(Array(tiles.enumerated()), id: \.offset) { index, tile in
                        let rect = rects[index]
                        // 窄块里不写字（放不下就不放，不折行也不截成省略号）；小于 15% 的块不写涨跌。
                        VStack(alignment: .leading, spacing: 0) {
                            if rect.width >= Space.row * 3, rect.height >= Space.row * 2 {
                                Text(tile.label).font(.thingText(FormType.note, weight: .heavy)).lineLimit(1).fixedSize()
                                if let change = tile.changeText, tile.share >= 15, rect.height >= Space.row * 3 {
                                    Text(change).font(.thingDigits(FormType.tiny, weight: .heavy)).opacity(Fill.soft + Fill.regular).lineLimit(1).fixedSize()
                                }
                            }
                        }
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 4)
                        .frame(width: max(rect.width - 2, 0), height: max(rect.height - 2, 0), alignment: .topLeading)
                        .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(color(tile)))
                        .clipped()
                        .offset(x: rect.minX + 1, y: rect.minY + 1)
                    }
                }
            }
            .frame(height: FormMetrics.treemap)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 涨的红，越多越深；跌的白透明度，越多越淡。
    private func color(_ tile: CardForm.Tile) -> Color {
        let strength = min(abs(tile.change) / 4, 1)
        return tile.change > 0 ? accent.opacity(Fill.faded + (1 - Fill.faded) * strength) : Color.white.opacity(Fill.regular + Fill.regular * (1 - strength))
    }

    /// 按占比对半递归切：一组分成占比差不多的两半，沿长边切开，各自再切（块数少，块不会切成细条）。
    static func layout(_ shares: [Double], in rect: CGRect) -> [CGRect] {
        guard shares.count > 1 else { return shares.isEmpty ? [] : [rect] }
        let total = shares.reduce(0, +)
        guard total > 0 else { return shares.map { _ in .zero } }
        var split = 1, running = shares[0]
        while split < shares.count - 1, abs(running + shares[split] - total / 2) < abs(running - total / 2) {
            running += shares[split]
            split += 1
        }
        let fraction = CGFloat(running / total)
        let (first, second): (CGRect, CGRect) = rect.width >= rect.height
            ? (CGRect(x: rect.minX, y: rect.minY, width: rect.width * fraction, height: rect.height),
               CGRect(x: rect.minX + rect.width * fraction, y: rect.minY, width: rect.width * (1 - fraction), height: rect.height))
            : (CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height * fraction),
               CGRect(x: rect.minX, y: rect.minY + rect.height * fraction, width: rect.width, height: rect.height * (1 - fraction)))
        return layout(Array(shares[..<split]), in: first) + layout(Array(shares[split...]), in: second)
    }
}

// MARK: 1.6.4 维恩图

/// 两个圈，左圈墨边、右圈蓝边，中间重叠那块红、写有几样；圈下写名字。
struct VennForm: View {
    let venn: CardForm.Venn
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let side = min(proxy.size.height - Space.row, proxy.size.width * 0.5)
                let gap = side * 0.62
                let center = CGPoint(x: proxy.size.width / 2, y: side / 2)
                let left = CGPoint(x: center.x - gap / 2, y: center.y), right = CGPoint(x: center.x + gap / 2, y: center.y)
                ZStack(alignment: .topLeading) {
                    Circle().strokeBorder(ink, lineWidth: 1.6)
                        .frame(width: side, height: side).position(left)
                    Circle().strokeBorder(ThingGround.klein.fill, lineWidth: 1.6)
                        .frame(width: side, height: side).position(right)
                    Lens(left: left, right: right, radius: side / 2).fill(accent)
                    Text("\(venn.bothCount)").font(.thingDigits(FormType.value, weight: .heavy)).foregroundStyle(Color.white).position(center)
                    Text(venn.leftName).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).position(x: left.x - side * 0.12, y: side + Space.pair + 1)
                    Text(venn.rightName).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).position(x: right.x + side * 0.12, y: side + Space.pair + 1)
                }
            }
            .frame(height: FormMetrics.chart + Space.row + 4)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

/// 两个等大的圆重叠的那块（透镜形）。
private struct Lens: Shape {
    let left: CGPoint
    let right: CGPoint
    let radius: CGFloat

    func path(in rect: CGRect) -> Path {
        let half = abs(right.x - left.x) / 2
        guard half < radius else { return Path() }
        let rise = sqrt(radius * radius - half * half)
        let top = CGPoint(x: (left.x + right.x) / 2, y: left.y - rise), bottom = CGPoint(x: top.x, y: left.y + rise)
        let angle = asin(rise / radius)
        return Path { path in
            path.move(to: top)
            path.addArc(center: left, radius: radius, startAngle: .radians(-Double(angle)), endAngle: .radians(Double(angle)), clockwise: false)
            path.addLine(to: bottom)
            path.addArc(center: right, radius: radius, startAngle: .radians(.pi - Double(angle)), endAngle: .radians(.pi + Double(angle)), clockwise: false)
            path.closeSubpath()
        }
    }
}

// MARK: 1.7.2 日历热力图

/// 最近 25 周一列一周的小方格，按那天的量分四档深浅；下面一行说明。按住在格子上拖，那天描红框，左下角写那天做了多少；松手一秒后复原。
struct HeatmapForm: View {
    let heatmap: CardForm.Heatmap
    let state: FormState
    @State private var picked: (week: Int, day: Int)?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let columns = CGFloat(heatmap.weeks.count)
                let step = min(proxy.size.width / columns, proxy.size.height / 7)
                let cell = step * 0.82
                ZStack(alignment: .topLeading) {
                    ForEach(Array(heatmap.weeks.enumerated()), id: \.offset) { week, days in
                        ForEach(Array(days.enumerated()), id: \.offset) { day, value in
                            if let value {
                                RoundedRectangle(cornerRadius: cell * 0.22, style: .continuous)
                                    .fill(ink.opacity(level(value)))
                                    .overlay {
                                        if let picked, picked.week == week, picked.day == day {
                                            RoundedRectangle(cornerRadius: cell * 0.22, style: .continuous).strokeBorder(accent, lineWidth: 1.5).padding(-1.5)
                                        }
                                    }
                                    .frame(width: cell, height: cell)
                                    .offset(x: step * CGFloat(week), y: step * CGFloat(day))
                            }
                        }
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { location in
                    let week = min(max(Int(location.x / step), 0), heatmap.weeks.count - 1), day = min(max(Int(location.y / step), 0), 6)
                    scrub(week, day)
                }, onEnded: {
                        Task { @MainActor in
                            try? await Task.sleep(for: .seconds(1))
                            withAnimation(Motion.small) { picked = nil }
                            state.reset()
                        }
                    })
            }
            .aspectRatio(CGFloat(heatmap.weeks.count) / 7, contentMode: .fit)
            if let caption = heatmap.caption {
                Text(caption).font(.thingText(FormType.note, weight: .bold)).thingInk(.tertiary).lineLimit(1).padding(.top, Space.pair)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 四档：没做、低、中、高。
    private func level(_ value: Double) -> Double {
        guard value > 0 else { return Fill.subtle + Fill.hairline }
        let share = value / heatmap.top
        return share < 1.0 / 3 ? Fill.strong : share < 2.0 / 3 ? Fill.faded + Fill.hairline : 1
    }

    private func scrub(_ week: Int, _ day: Int) {
        guard let date = heatmap.dates[week][day], let value = heatmap.weeks[week][day] else { return }
        if let picked, picked.week == week, picked.day == day { return }
        picked = (week, day)
        let when = date.formatted(.dateTime.month(.defaultDigits).day())
        let amount = value.formatted(.number.precision(.fractionLength(0...1)))
        state.note = value > 0
            ? String(localized: "form.heatmap.did", defaultValue: "\(when)，\(heatmap.verb) \(amount) \(heatmap.unit)", comment: "日历热力图拖到某天：那天做了多少（11 月 3 日，练了 40 分钟）")
            : String(localized: "form.heatmap.none", defaultValue: "\(when)，没\(String(heatmap.verb.prefix(1)))", comment: "日历热力图拖到某天：那天没做（没练）")
    }
}

// MARK: 1.7.4 散点

/// 每天一个点（横轴一样东西、竖轴另一样），要警惕那一侧的点红，一条虚线趋势线。
struct ScatterForm: View {
    let scatter: CardForm.Scatter
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let points = placed(in: proxy.size)
                ZStack(alignment: .topLeading) {
                    Path { path in
                        path.move(to: CGPoint(x: 0, y: proxy.size.height))
                        path.addLine(to: CGPoint(x: proxy.size.width, y: proxy.size.height))
                    }
                    .stroke(ink.opacity(Fill.regular), lineWidth: 1)
                    if scatter.trend, let line = trend(points) {
                        Path { $0.move(to: line.0); $0.addLine(to: line.1) }.stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 1.4, dash: [3, 3]))
                    }
                    ForEach(Array(points.enumerated()), id: \.offset) { index, point in
                        let dot = scatter.points[index]
                        Circle().fill(dot.highlight ? accent : ink.opacity(Fill.soft))
                            .frame(width: Space.pair * 2 + 1, height: Space.pair * 2 + 1)
                            .position(point)
                    }
                }
            }
            .frame(height: FormMetrics.chart + Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 横轴是整数时同一列左右错开一点，免得叠成一个点。
    private func placed(in size: CGSize) -> [CGPoint] {
        let xs = scatter.points.map(\.x), ys = scatter.points.map(\.y)
        let x = ValueScale(xs, height: size.width, inset: Space.inline), y = ValueScale(ys, height: size.height, inset: Space.pair)
        var seen: [Double: Int] = [:]
        return scatter.points.map { dot in
            let count = seen[dot.x, default: 0]
            seen[dot.x] = count + 1
            let nudge = dot.x.rounded() == dot.x ? CGFloat(count % 2 == 0 ? count / 2 : -(count + 1) / 2) * 4 : 0
            return CGPoint(x: size.width - x.y(dot.x) + nudge, y: y.y(dot.y))
        }
    }

    /// 最小二乘的一条线，两端到图边。
    private func trend(_ points: [CGPoint]) -> (CGPoint, CGPoint)? {
        let n = CGFloat(points.count)
        let mx = points.map(\.x).reduce(0, +) / n, my = points.map(\.y).reduce(0, +) / n
        let sxx = points.map { ($0.x - mx) * ($0.x - mx) }.reduce(0, +)
        guard sxx > 0, let lo = points.map(\.x).min(), let hi = points.map(\.x).max() else { return nil }
        let slope = points.map { ($0.x - mx) * ($0.y - my) }.reduce(0, +) / sxx
        return (CGPoint(x: lo, y: my + slope * (lo - mx)), CGPoint(x: hi, y: my + slope * (hi - mx)))
    }
}

// MARK: 1.7.5 四象限

/// 一个十字分出四格，右上角那格的名字红；每件事一个点（点上不写字），要先做的那件大红点。
struct QuadrantForm: View {
    let quadrant: CardForm.Quadrant
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let size = proxy.size
                // 上边留出右上角那行字的高度，点不压字。
                let top = Space.row + Space.pair, edge = Space.pair
                let point = { (dot: CardForm.Dot) in
                    CGPoint(x: edge + (size.width - edge * 2) * CGFloat(dot.x), y: top + (size.height - top - edge) * CGFloat(1 - dot.y))
                }
                ZStack(alignment: .topLeading) {
                    Path { path in
                        path.move(to: CGPoint(x: size.width / 2, y: 0)); path.addLine(to: CGPoint(x: size.width / 2, y: size.height))
                        path.move(to: CGPoint(x: 0, y: size.height / 2)); path.addLine(to: CGPoint(x: size.width, y: size.height / 2))
                    }
                    .stroke(ink.opacity(Fill.regular), lineWidth: 1)
                    PinnedText(text: quadrant.cornerLabel, at: CGPoint(x: size.width - 2, y: Space.pair), anchor: .trailing,
                               font: .thingText(FormType.tiny, weight: .heavy), color: accent)
                    ForEach(Array(quadrant.items.enumerated()), id: \.offset) { _, dot in
                        let side = dot.highlight ? Space.inline + 3 : Space.pair * 2 + 1
                        Circle().fill(dot.highlight ? accent : ink.opacity(Fill.soft))
                            .frame(width: side, height: side)
                            .position(point(dot))
                    }
                }
            }
            .frame(height: FormMetrics.chart + Space.row)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.7.10 周期环

/// 一个环是一个周期，着色的几段（红的最多一段）、其余灰，黑点是今天，右边图例。
struct CycleForm: View {
    let cycle: CardForm.Cycle
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.row - 2) {
                ring.frame(width: FormMetrics.cycle, height: FormMetrics.cycle)
                VStack(alignment: .leading, spacing: Space.pair) {
                    ForEach(Array(cycle.phases.enumerated()), id: \.offset) { _, phase in
                        HStack(spacing: 4) {
                            Circle().fill(color(phase)).frame(width: Space.pair * 2, height: Space.pair * 2)
                            Text(phase.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink.opacity(Fill.faded))
                        }
                    }
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var ring: some View {
        GeometryReader { proxy in
            let side = proxy.size.width, stroke = FormMetrics.ringStroke - 1
            let length = Double(cycle.length)
            ZStack {
                Circle().stroke(ink.opacity(Fill.regular), lineWidth: stroke)
                ForEach(Array(cycle.phases.enumerated()), id: \.offset) { _, phase in
                    Circle()
                        .trim(from: Double(phase.startDay - 1) / length, to: Double(phase.endDay) / length)
                        .stroke(color(phase), style: StrokeStyle(lineWidth: stroke, lineCap: .butt))
                        .rotationEffect(.degrees(-90))
                }
                let angle = (Double(cycle.today) - 0.5) / length * 2 * .pi - .pi / 2
                Circle().fill(ink)
                    .overlay(Circle().strokeBorder(Color.white, lineWidth: 1.5))
                    .frame(width: stroke + 3, height: stroke + 3)
                    .position(x: side / 2 + (side - stroke) / 2 * CGFloat(cos(angle)), y: side / 2 + (side - stroke) / 2 * CGFloat(sin(angle)))
                Text("\(cycle.today)").font(.thingDigits(FormType.middle, weight: .heavy)).foregroundStyle(ink)
            }
        }
    }

    private func color(_ phase: CardForm.Phase) -> Color { phase.red ? accent : ThingGround.klein.fill }
}
