import SwiftUI
import SofyCore

// 第五批（一）：K 线、几条线对比、堆叠面积、阶梯线、区间带、双轴图。

/// 横向拖读图：手指在第几格（count 格均分宽度）。
func scrubIndex(_ x: CGFloat, width: CGFloat, count: Int) -> Int {
    guard count > 0, width > 0 else { return 0 }
    return min(max(Int(x / width * CGFloat(count)), 0), count - 1)
}

/// 一组数在高 height 的图里的纵坐标（大的在上），上下各留 inset。
struct ValueScale {
    let low: Double
    let high: Double
    let height: CGFloat
    var inset: CGFloat = 4

    init(_ values: [Double], height: CGFloat, inset: CGFloat = 4, floorZero: Bool = false) {
        let lo = values.min() ?? 0, hi = values.max() ?? 1
        low = floorZero ? min(lo, 0) : lo
        high = hi > low ? hi : low + 1
        self.height = height
        self.inset = inset
    }

    func y(_ value: Double) -> CGFloat { inset + (height - inset * 2) * CGFloat(1 - (value - low) / (high - low)) }
}

// MARK: 1.3.5 K 线

/// 一根蜡烛一天：涨的空心、跌的实心，影线是最高最低；用户设的价位一条虚线。按住左右拖，那天的蜡烛变红，左下角说那天收多少、涨跌几个点；松手回到最近一天。
struct CandlesForm: View {
    let candles: CardForm.Candles
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let bars = candles.candles
                let scale = ValueScale(bars.flatMap { [$0.high, $0.low] } + [candles.alertLine].compactMap { $0 }, height: proxy.size.height)
                let step = proxy.size.width / CGFloat(bars.count)
                let shown = picked ?? bars.count - 1
                ZStack(alignment: .topLeading) {
                    if let alert = candles.alertLine {
                        Path { $0.move(to: CGPoint(x: 0, y: scale.y(alert))); $0.addLine(to: CGPoint(x: proxy.size.width, y: scale.y(alert))) }
                            .stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 1, dash: [2, 3]))
                        Text(alert.formatted(.number.precision(.fractionLength(0...1)))).font(.thingDigits(FormType.tiny)).thingInk(.tertiary)
                            .position(x: Space.inline, y: scale.y(alert) - Space.pair - 1)
                    }
                    ForEach(Array(bars.enumerated()), id: \.offset) { index, bar in
                        let x = step * (CGFloat(index) + 0.5), up = bar.close > bar.open
                        let tint = index == shown ? accent : ink
                        let top = scale.y(max(bar.open, bar.close)), bottom = scale.y(min(bar.open, bar.close))
                        Rectangle().fill(tint).frame(width: 1.4, height: max(scale.y(bar.low) - scale.y(bar.high), 1)).position(x: x, y: (scale.y(bar.high) + scale.y(bar.low)) / 2)
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(up ? paper : tint)
                            .overlay(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous).strokeBorder(tint, lineWidth: 1.3))
                            .frame(width: min(step * 0.5, Space.inline), height: max(bottom - top, 1.6))
                            .position(x: x, y: (top + bottom) / 2)
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { pick(scrubIndex($0.x, width: proxy.size.width, count: bars.count)) },
                       onEnded: { withAnimation(Motion.small) { picked = nil }; state.reset() })
            }
            .frame(height: FormMetrics.chart)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func pick(_ index: Int) {
        guard picked != index else { return }
        picked = index
        let bar = candles.candles[index]
        let day = bar.date.formatted(.dateTime.month(.defaultDigits).day())
        let change = candles.change(index)
        let sign = change >= 0 ? "+" : "−"
        let close = bar.close.formatted(.number.precision(.fractionLength(1)))
        let percent = abs(change).formatted(.number.precision(.fractionLength(1)))
        state.note = String(localized: "form.candles.day", defaultValue: "\(day) 收 \(close)，\(sign)\(percent)%", comment: "K 线拖到某天：那天收盘多少、涨跌几个点")
    }
}

// MARK: 1.3.9 几条线对比

/// 自己一条实线，参照一条灰虚线，线尾写名字，自己最新那点红。按住左右拖，看第几个点自己多少、比参照高还是低；松手复原。
struct LinePairForm: View {
    let pair: CardForm.LinePair
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let room = proxy.size.width - Space.row * 2.5
                let scale = ValueScale(pair.mine + pair.reference, height: proxy.size.height)
                let point = { (series: [Double], index: Int) in
                    CGPoint(x: Space.pair + room * CGFloat(index) / CGFloat(max(series.count - 1, 1)), y: scale.y(series[index]))
                }
                let mine = pair.mine.indices.map { point(pair.mine, $0) }, reference = pair.reference.indices.map { point(pair.reference, $0) }
                ZStack(alignment: .topLeading) {
                    Path { $0.addLines(reference) }.stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 2, dash: [3, 3]))
                    Path { $0.addLines(mine) }.stroke(ink, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                    if let last = mine.last {
                        Circle().fill(accent).frame(width: Space.inline + 1, height: Space.inline + 1).position(last)
                        PinnedText(text: pair.mineName, at: CGPoint(x: last.x + Space.inline, y: last.y), anchor: .leading, font: .thingText(FormType.note, weight: .heavy), color: ink)
                    }
                    if let last = reference.last {
                        PinnedText(text: pair.referenceName, at: CGPoint(x: last.x + Space.inline, y: last.y), anchor: .leading, color: ink.opacity(Fill.faded))
                    }
                    if let picked, mine.indices.contains(picked) {
                        Rectangle().fill(ink.opacity(Fill.strong)).frame(width: 1, height: proxy.size.height).position(x: mine[picked].x, y: proxy.size.height / 2)
                        Circle().fill(paper).overlay(Circle().strokeBorder(ink, lineWidth: 2)).frame(width: Space.inline, height: Space.inline).position(mine[picked])
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { location in
                    let index = Int(((location.x - Space.pair) / room * CGFloat(max(pair.mine.count - 1, 1))).rounded())
                    pick(min(max(index, 0), pair.mine.count - 1))
                }, onEnded: { withAnimation(Motion.small) { picked = nil }; state.reset() })
            }
            .frame(height: FormMetrics.chart)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func pick(_ index: Int) {
        guard picked != index else { return }
        picked = index
        let value = pair.mine[index], gap = value - pair.reference[index]
        let number = value.formatted(.number.precision(.fractionLength(0...1))) + (pair.unit ?? "")
        let diff = abs(gap).formatted(.number.precision(.fractionLength(0...1)))
        state.note = gap >= 0
            ? String(localized: "form.lines.higher", defaultValue: "第 \(index + 1) \(pair.pointName) \(number)，高 \(diff)", comment: "几条线对比拖到某点：自己多少，比参照高多少")
            : String(localized: "form.lines.lower", defaultValue: "第 \(index + 1) \(pair.pointName) \(number)，低 \(diff)", comment: "几条线对比拖到某点：自己多少，比参照低多少")
    }
}

// MARK: 1.3.10 堆叠面积

/// 几层从下往上叠的面积，深浅不同；要说的那层亮着、名字写在右边。
struct LayersForm: View {
    let layers: CardForm.Layers
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let count = layers.layers.first?.values.count ?? 0
                let totals = (0..<count).map { column in layers.layers.reduce(0) { $0 + $1.values[column] } }
                let top = max(totals.max() ?? 1, 1)
                let x = { (column: Int) in proxy.size.width * CGFloat(column) / CGFloat(max(count - 1, 1)) }
                let y = { (value: Double) in proxy.size.height * CGFloat(1 - value / top) }
                let shown = layers.focus
                ZStack(alignment: .topLeading) {
                    ForEach(Array(layers.layers.enumerated()), id: \.offset) { index, layer in
                        let below = (0..<count).map { column in layers.layers.prefix(index).reduce(0) { $0 + $1.values[column] } }
                        let above = (0..<count).map { below[$0] + layer.values[$0] }
                        let shape = Self.band((0..<count).map { CGPoint(x: x($0), y: y(above[$0])) }, (0..<count).map { CGPoint(x: x($0), y: y(below[$0])) })
                        shape
                            .fill(index == shown ? ink : ink.opacity(Fill.strong - Fill.hairline * Double(index)))
                        if index == shown, count > 0 {
                            PinnedText(text: layer.label, at: CGPoint(x: proxy.size.width - Space.pair, y: (y(above[count - 1]) + y(below[count - 1])) / 2),
                                       anchor: .trailing, font: .thingText(FormType.note, weight: .heavy), color: ThingGround.klein.fill)
                        }
                    }
                }
            }
            .frame(height: FormMetrics.chart)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 上沿从左到右、下沿从右到左，连成一块。
    private static func band(_ top: [CGPoint], _ bottom: [CGPoint]) -> Path {
        Path { path in
            guard let first = top.first else { return }
            path.move(to: first)
            for point in top.dropFirst() { path.addLine(to: point) }
            for point in bottom.reversed() { path.addLine(to: point) }
            path.closeSubpath()
        }
    }
}

// MARK: 1.3.14 阶梯线

/// 一夜从上到下几档（醒着、做梦、浅睡、深睡），一条阶梯线走过去，最后一档（要突出的）的段红。
/// 大数下面一行小字；按住拖看那一刻在哪一档，松手复原。
struct StairsForm: View {
    let stairs: CardForm.Stairs
    let state: FormState
    @State private var minute: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(minute.map(reading) ?? stairs.subline)
                .font(.thingText(FormType.lead, weight: .bold))
                .thingInk(.secondary)
                .contentTransition(.opacity)
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let rows = CGFloat(stairs.levels.count)
                let rowHeight = proxy.size.height / rows
                let x = { (at: Int) in proxy.size.width * CGFloat(at) / CGFloat(stairs.length) }
                let last = stairs.levels.count - 1
                ZStack(alignment: .topLeading) {
                    ForEach(Array(stairs.steps.enumerated()), id: \.offset) { index, step in
                        let end = index + 1 < stairs.steps.count ? stairs.steps[index + 1].at : stairs.length
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(step.level == last ? accent : ink)
                            .frame(width: max(x(end) - x(step.at), 1.5), height: rowHeight * 0.55)
                            .position(x: (x(step.at) + x(end)) / 2, y: rowHeight * (CGFloat(step.level) + 0.5))
                    }
                    if let minute {
                        Rectangle().fill(ink).frame(width: 1, height: proxy.size.height).position(x: x(minute), y: proxy.size.height / 2)
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { minute = min(max(Int($0.x / proxy.size.width * CGFloat(stairs.length)), 0), stairs.length - 1) },
                       onEnded: { withAnimation(Motion.small) { minute = nil } })
            }
            // 标题占两行大字时图跟着矮下来，左下角那句不被挤出卡外。
            .frame(minHeight: FormMetrics.chart / 2, maxHeight: FormMetrics.chart - Space.row - 2)
            HStack {
                Text(minuteClock(stairs.start))
                Spacer()
                Text(minuteClock(stairs.start + stairs.length))
            }
            .font(.thingDigits(FormType.tiny, weight: .bold))
            .thingInk(.tertiary)
            .padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func reading(_ minute: Int) -> String {
        "\(minuteClock(stairs.start + minute))  \(stairs.levels[stairs.level(at: minute)].name)"
    }
}

// MARK: 1.3.17 区间带

/// 每天一根从最低到最高的竖条连成一条带，两头写首日和末日的中间值，最后一天的点红。按住左右拖，看哪天最低多少、最高多少；松手复原。
struct BandsForm: View {
    let bands: CardForm.Bands
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let items = bands.items
                let scale = ValueScale(items.flatMap { [$0.low, $0.high] }, height: proxy.size.height - Space.row - 2, inset: Space.pair)
                let step = proxy.size.width / CGFloat(items.count)
                ZStack(alignment: .topLeading) {
                    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                        let x = step * (CGFloat(index) + 0.5)
                        Capsule().fill(index == picked ? ink : ink.opacity(Fill.strong))
                            .frame(width: min(step * 0.42, Space.inline), height: max(scale.y(item.low) - scale.y(item.high), Space.pair))
                            .position(x: x, y: (scale.y(item.low) + scale.y(item.high)) / 2)
                        Text(item.label).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                            .position(x: x, y: proxy.size.height - Space.pair)
                    }
                    if let last = items.last {
                        let mid = (last.low + last.high) / 2
                        Circle().fill(accent).frame(width: Space.inline - 1, height: Space.inline - 1)
                            .position(x: step * (CGFloat(items.count) - 0.5), y: scale.y(mid))
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { pick(scrubIndex($0.x, width: proxy.size.width, count: items.count)) },
                       onEnded: { withAnimation(Motion.small) { picked = nil }; state.reset() })
            }
            .frame(height: FormMetrics.chart + Space.row)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func pick(_ index: Int) {
        guard picked != index else { return }
        picked = index
        let item = bands.items[index]
        let low = item.low.formatted(.number.precision(.fractionLength(0))) + bands.unit
        let high = item.high.formatted(.number.precision(.fractionLength(0))) + bands.unit
        state.note = String(localized: "form.bands.day", defaultValue: "\(item.label) 最低 \(low)，最高 \(high)", comment: "区间带拖到某天：那天最低最高")
    }
}

// MARK: 1.3.18 双轴图

/// 每个时段一根柱（雨量）加一条线（气温），上面图例，首尾写时段名；要说的那根柱红。
struct DualForm: View {
    let dual: CardForm.Dual
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline) {
                legend(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous).fill(ink.opacity(Fill.strong)).frame(width: Space.pair * 2, height: Space.pair * 2), dual.barName)
                legend(Capsule().fill(ink).frame(width: Space.inline + 1, height: 2), dual.lineName)
            }
            .padding(.top, 2)
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let items = dual.items
                let step = proxy.size.width / CGFloat(items.count)
                let bars = ValueScale(items.map(\.bar), height: proxy.size.height, inset: 0, floorZero: true)
                let line = ValueScale(items.map(\.line), height: proxy.size.height, inset: Space.pair)
                let shown = dual.highlight
                ZStack(alignment: .topLeading) {
                    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(index == shown ? accent : ink.opacity(Fill.strong))
                            .frame(width: step * 0.62, height: max(proxy.size.height - bars.y(item.bar), 1))
                            .position(x: step * (CGFloat(index) + 0.5), y: (proxy.size.height + bars.y(item.bar)) / 2)
                    }
                    Path { $0.addLines(items.indices.map { CGPoint(x: step * (CGFloat($0) + 0.5), y: line.y(items[$0].line)) }) }
                        .stroke(ink, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                }
            }
            .frame(height: FormMetrics.chart)
            HStack {
                Text(dual.items.first?.label ?? "")
                Spacer()
                Text(dual.items.last?.label ?? "")
            }
            .font(.thingText(FormType.tiny, weight: .bold))
            .thingInk(.tertiary)
            .padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func legend(_ mark: some View, _ text: String) -> some View {
        HStack(spacing: 4) {
            mark
            Text(text).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
        }
    }
}
