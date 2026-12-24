import SwiftUI
import SofyCore

// 第六批（二）：关系图、因果链、桑基图、热力地图、路线图、24 小时钟面。

// MARK: 1.6.1 关系图

/// 中心一个人（黑底），四个人围着（左上、右上、左下、右下），连线；要说的那条红。
struct NetworkForm: View {
    let network: CardForm.Network
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    private static let spots: [CGPoint] = [CGPoint(x: 16, y: 14), CGPoint(x: 128, y: 17), CGPoint(x: 20, y: 59), CGPoint(x: 126, y: 59)]

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let places = places(canvas)
                ZStack(alignment: .topLeading) {
                    ForEach(Array(network.links.enumerated()), id: \.offset) { _, link in
                        if let from = places[link.from], let to = places[link.to] {
                            Path { $0.move(to: from); $0.addLine(to: to) }
                                .stroke(link.hot ? accent : ink.opacity(Fill.strong), lineWidth: link.hot ? 2.4 : 1.6)
                        }
                    }
                    node(network.center, at: places["center"] ?? .zero, radius: canvas.length(17), center: true)
                    ForEach(Array(network.nodes.prefix(4).enumerated()), id: \.offset) { _, person in
                        node(person, at: places[person.key] ?? .zero, radius: canvas.length(14), center: false)
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 74, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func places(_ canvas: FormCanvas) -> [String: CGPoint] {
        var out = ["center": canvas.point(73, 37)]
        for (index, person) in network.nodes.prefix(4).enumerated() { out[person.key] = canvas.point(Self.spots[index].x, Self.spots[index].y) }
        return out
    }

    private func node(_ person: CardForm.Node, at point: CGPoint, radius: CGFloat, center: Bool) -> some View {
        let solid = center
        return Text(person.label)
            .font(.thingText(center ? FormType.note : FormType.tiny, weight: .heavy))
            .foregroundStyle(solid ? paper : ink)
            .lineLimit(1)
            .minimumScaleFactor(FormMetrics.tightShrink)
            .padding(.horizontal, 2)
            .frame(width: radius * 2, height: radius * 2)
            .background(Circle().fill(solid ? ink : paper))
            .overlay(Circle().strokeBorder(solid ? Color.clear : ink.opacity(Fill.strong), lineWidth: 1.4))
            .position(point)
    }
}

// MARK: 1.6.2 因果链

/// 三个圈一字排开（起因红），中间箭头，下面一道虚线从最后一环绕回第一环（成循环）。
struct ChainForm: View {
    let chain: CardForm.Chain
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                ZStack(alignment: .topLeading) {
                    Path { path in
                        for x in [CGFloat(46), 98] {
                            path.move(to: canvas.point(x, 22)); path.addLine(to: canvas.point(x + 3, 25)); path.addLine(to: canvas.point(x, 28))
                        }
                    }
                    .stroke(ink, style: StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round))
                    if chain.loop {
                        Path { path in
                            path.move(to: canvas.point(120, 48))
                            path.addCurve(to: canvas.point(24, 50), control1: canvas.point(110, 72), control2: canvas.point(34, 72))
                        }
                        .stroke(ink.opacity(Fill.faded), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
                        Path { path in
                            path.move(to: canvas.point(20, 52)); path.addLine(to: canvas.point(24, 49)); path.addLine(to: canvas.point(27, 54))
                        }
                        .stroke(ink.opacity(Fill.faded), style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
                    }
                    ForEach(Array(chain.steps.enumerated()), id: \.offset) { index, step in
                        Text(step.label)
                            .font(.thingText(FormType.tiny, weight: .heavy))
                            .foregroundStyle(Color.white)
                            .lineLimit(1)
                            .minimumScaleFactor(FormMetrics.tightShrink)
                            .padding(.horizontal, 3)
                            .frame(width: canvas.length(42), height: canvas.length(42))
                            .background(Circle().fill(index == 0 ? accent : ink.opacity(Fill.regular)))
                            .position(canvas.point(21 + CGFloat(index) * 52, 25))
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.6.3 桑基图

/// 左边来源、右边去向两排块，中间一条条带子按量粗细连起来；要说的去向和流向它的带子红。
struct SankeyForm: View {
    let sankey: CardForm.Sankey
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private let blockWidth: CGFloat = 5

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let layout = Layout(sankey: sankey, size: proxy.size, labelWidth: Space.row * 2, gap: 3)
                ZStack(alignment: .topLeading) {
                    ForEach(Array(layout.bands.enumerated()), id: \.offset) { _, band in
                        let hot = sankey.targets.first { $0.key == band.flow.to }?.highlight ?? false
                        band.path.fill((hot ? accent : ink).opacity(hot ? Fill.soft : Fill.strong))
                    }
                    ForEach(Array(sankey.sources.enumerated()), id: \.offset) { _, source in
                        if let rect = layout.blocks[source.key] { block(source, rect, left: true) }
                    }
                    ForEach(Array(sankey.targets.enumerated()), id: \.offset) { _, target in
                        if let rect = layout.blocks[target.key] { block(target, rect, left: false) }
                    }
                }
            }
            .frame(height: FormMetrics.chart + Space.row)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func block(_ slice: CardForm.Portion, _ rect: CGRect, left: Bool) -> some View {
        ZStack(alignment: left ? .trailing : .leading) {
            Rectangle().fill(slice.highlight ? accent : ink).frame(width: blockWidth, height: rect.height)
            if !slice.label.isEmpty, rect.height >= Space.row {
                Text(slice.label).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(slice.highlight ? accent : ink).fixedSize()
                    .offset(x: left ? -blockWidth - 3 : blockWidth + 3)
            }
        }
        .frame(width: blockWidth, height: rect.height, alignment: left ? .trailing : .leading)
        .position(x: rect.midX, y: rect.midY)
    }

    /// 块的位置和带子的形状：两边按量等比分高，块间留缝；带子从来源块右沿按顺序出，进去向块左沿按顺序进。
    private struct Layout {
        struct Band { let flow: CardForm.Flow; let path: Path }
        var blocks: [String: CGRect] = [:]
        var bands: [Band] = []

        init(sankey: CardForm.Sankey, size: CGSize, labelWidth: CGFloat, gap: CGFloat) {
            let leftX = labelWidth, rightX = size.width - labelWidth - 5
            func stack(_ slices: [CardForm.Portion], x: CGFloat) -> [String: CGRect] {
                let total = max(slices.map(\.share).reduce(0, +), 1)
                let room = size.height - gap * CGFloat(max(slices.count - 1, 0))
                var y: CGFloat = 0, out: [String: CGRect] = [:]
                for slice in slices {
                    let height = room * CGFloat(slice.share / total)
                    out[slice.key] = CGRect(x: x, y: y, width: 5, height: height)
                    y += height + gap
                }
                return out
            }
            let left = stack(sankey.sources, x: leftX), right = stack(sankey.targets, x: rightX)
            blocks = left.merging(right) { first, _ in first }
            var outUsed: [String: CGFloat] = [:], inUsed: [String: CGFloat] = [:]
            for flow in sankey.flows {
                guard let from = left[flow.from], let to = right[flow.to],
                      let source = sankey.sources.first(where: { $0.key == flow.from }), let target = sankey.targets.first(where: { $0.key == flow.to }) else { continue }
                let outHeight = from.height * CGFloat(flow.value / source.share), inHeight = to.height * CGFloat(flow.value / target.share)
                let y0 = from.minY + outUsed[flow.from, default: 0], y1 = to.minY + inUsed[flow.to, default: 0]
                outUsed[flow.from, default: 0] += outHeight
                inUsed[flow.to, default: 0] += inHeight
                let x0 = from.maxX, x1 = to.minX, mid = (x0 + x1) / 2
                let path = Path { path in
                    path.move(to: CGPoint(x: x0, y: y0))
                    path.addCurve(to: CGPoint(x: x1, y: y1), control1: CGPoint(x: mid, y: y0), control2: CGPoint(x: mid, y: y1))
                    path.addLine(to: CGPoint(x: x1, y: y1 + inHeight))
                    path.addCurve(to: CGPoint(x: x0, y: y0 + outHeight), control1: CGPoint(x: mid, y: y1 + inHeight), control2: CGPoint(x: mid, y: y0 + outHeight))
                    path.closeSubpath()
                }
                bands.append(Band(flow: flow, path: path))
            }
        }
    }
}

// MARK: 1.7.7 热力地图

/// 3 列 × 4 行的小格按大致方位摆着地名，越深数越大，要说的那格红。
struct DistrictsForm: View {
    let cells: [CardForm.District]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        let low = cells.map(\.value).min() ?? 0, high = max(cells.map(\.value).max() ?? 1, low + 1)
        VStack(spacing: 0) {
            Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                ForEach(0..<4, id: \.self) { row in
                    GridRow {
                        ForEach(0..<3, id: \.self) { col in
                            if let index = cells.firstIndex(where: { $0.row == row && $0.col == col }) {
                                let cell = cells[index], share = (cell.value - low) / (high - low)
                                Text(cell.label)
                                    .font(.thingText(FormType.tiny, weight: .heavy))
                                    .foregroundStyle(cell.highlight || share > 0.45 ? paper : ink)
                                    .lineLimit(1)
                                    .frame(width: FormMetrics.district.width, height: FormMetrics.district.height)
                                    .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
                                        .fill(cell.highlight ? accent : ink.opacity(Fill.regular + (1 - Fill.regular) * share)))
                            } else {
                                Color.clear.frame(width: FormMetrics.district.width, height: FormMetrics.district.height)
                            }
                        }
                    }
                }
            }
            .padding(.top, Space.pair)
            .frame(maxWidth: .infinity)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.7.8 路线图

/// 一道点点虚线从起点（白点）弯到终点（红点），下面一行路上的变化。右下角「8:12 出门」设出门提醒，左下角换成几点叫你；再点取消。
struct RouteForm: View {
    let route: CardForm.Route
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                ZStack(alignment: .topLeading) {
                    Path { path in
                        path.move(to: canvas.point(6, 32))
                        path.addCurve(to: canvas.point(70, 10), control1: canvas.point(30, 30), control2: canvas.point(40, 8))
                        path.addCurve(to: canvas.point(140, 8), control1: canvas.point(100, 12), control2: canvas.point(110, 22))
                    }
                    .stroke(ink, style: StrokeStyle(lineWidth: 4, lineCap: .round, dash: [0.1, 7.5]))
                    Circle().fill(ink).frame(width: canvas.length(11), height: canvas.length(11)).position(canvas.point(6, 32))
                    Circle().fill(accent).overlay(Circle().strokeBorder(ink, lineWidth: 2.5)).frame(width: canvas.length(14), height: canvas.length(14)).position(canvas.point(140, 8))
                }
            }
            .aspectRatio(FormMetrics.canvas / 40, contentMode: .fit)
            .padding(.top, Space.inline)
            Text(route.subline).font(.thingText(FormType.lead, weight: .bold)).foregroundStyle(ink.opacity(Fill.soft + Fill.hairline)).lineLimit(1).padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                HandoffButton(handoff: route.handoff, state: state,
                              label: String(localized: "form.route.leave", defaultValue: "\(route.leaveAt) 出门", comment: "路线图右下角：几点出门（点了设出门提醒）"),
                              doneLabel: String(localized: "已提醒", comment: "卡片右下角的按钮点过：提醒设好了"))
            }
        }
    }
}

// MARK: 1.7.9 24 小时钟面

/// 一个 24 小时的钟面，从开始到结束那段弧亮着，开始那点红；右边开始、结束两个钟点（第一个视图）。
struct DayClockForm: View {
    let clock: CardForm.DayClock
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let view = clock.views[0]
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.inline) {
                face(view).aspectRatio(1, contentMode: .fit).frame(maxWidth: FormMetrics.dayClock, maxHeight: FormMetrics.dayClock)
                Grid(alignment: .leading, horizontalSpacing: 3, verticalSpacing: 4) {
                    GridRow {
                        Text(minuteClock(view.start)).font(.thingDigits(FormType.value, weight: .heavy)).fixedSize()
                        Text(clock.startLabel).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.tertiary)
                    }
                    GridRow {
                        Text(minuteClock(view.end)).font(.thingDigits(FormType.value, weight: .heavy)).fixedSize()
                        Text(clock.endLabel).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.tertiary)
                    }
                }
                .foregroundStyle(ink)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func face(_ view: CardForm.DayView) -> some View {
        let start = Double(view.start) / 1440, end = Double(view.end) / 1440
        let length = (end - start + 1).truncatingRemainder(dividingBy: 1)
        return GeometryReader { proxy in
            let side = proxy.size.width, stroke = FormMetrics.ringStroke
            let radius = (side - stroke) / 2
            let angle = start * 2 * .pi - .pi / 2
            ZStack {
                Circle().stroke(ink.opacity(Fill.regular), lineWidth: stroke)
                Circle().trim(from: 0, to: length).stroke(ink, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                    .rotationEffect(.degrees(start * 360 - 90))
                ForEach([0, 6, 12, 18], id: \.self) { hour in
                    Text("\(hour)").font(.thingDigits(FormType.tiny - 1, weight: .bold)).thingInk(.tertiary)
                        .position(x: side / 2 + (radius - stroke - 4) * CGFloat(sin(Double(hour) / 24 * 2 * .pi)),
                                  y: side / 2 - (radius - stroke - 4) * CGFloat(cos(Double(hour) / 24 * 2 * .pi)))
                }
                Circle().fill(accent).frame(width: stroke + 2, height: stroke + 2)
                    .position(x: side / 2 + radius * CGFloat(cos(angle)), y: side / 2 + radius * CGFloat(sin(angle)))
            }
        }
        .accessibilityHidden(true)
    }
}
