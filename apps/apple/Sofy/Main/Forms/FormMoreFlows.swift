import SwiftUI
import SofyCore

// 第六批（一）：连续波形、积分榜、区间条、树状图、对阵图、旭日图。

/// 照片上那块半透明玻璃（积分榜、区间条）。
private struct GlassPanel: ViewModifier {
    func body(content: Content) -> some View {
        content
            .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(.ultraThinMaterial))
            .overlay(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).strokeBorder(Color.white.opacity(Fill.strong), lineWidth: 0.5))
            .environment(\.colorScheme, .dark)
    }
}

// MARK: 1.3.16 连续波形

/// 黑卡上一段红色的波形（设备的原始采样），下面大数和一行小字。
struct WaveForm: View {
    let wave: CardForm.Wave
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let scale = ValueScale(wave.samples, height: proxy.size.height, inset: 2)
                ZStack {
                    Path { path in
                        for line in 1..<4 {
                            let y = proxy.size.height * CGFloat(line) / 4
                            path.move(to: CGPoint(x: 0, y: y)); path.addLine(to: CGPoint(x: proxy.size.width, y: y))
                        }
                        for column in 1..<8 {
                            let x = proxy.size.width * CGFloat(column) / 8
                            path.move(to: CGPoint(x: x, y: 0)); path.addLine(to: CGPoint(x: x, y: proxy.size.height))
                        }
                    }
                    .stroke(accent.opacity(Fill.regular), lineWidth: 0.5)
                    Path { path in
                        let step = proxy.size.width / CGFloat(max(wave.samples.count - 1, 1))
                        path.addLines(wave.samples.enumerated().map { CGPoint(x: CGFloat($0.offset) * step, y: scale.y($0.element)) })
                    }
                    .stroke(accent, style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
                }
            }
            .frame(height: FormMetrics.chart - Space.pair)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(wave.reading.formatted(.number.precision(.fractionLength(0)))).font(.thingDigits(FormType.entry, weight: .heavy))
                Text(wave.readingText).font(.thingText(FormType.note, weight: .bold)).thingFade(.secondary).lineLimit(1)
            }
            .foregroundStyle(ink)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: 1.4.2 积分榜

/// 照片上一块玻璃，几行名次、名字、分数，你那一行白底。
struct StandingsForm: View {
    let rows: [CardForm.StandingRow]
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    let lit = row.isMe
                    HStack(spacing: Space.pair + 1) {
                        Text("\(row.rank)").font(.thingDigits(FormType.note - 0.5, weight: .bold)).thingFade(.tertiary).frame(width: Space.inline)
                        Text(row.name).font(.thingText(FormType.lead, weight: .heavy)).lineLimit(1)
                        Spacer(minLength: 0)
                        Text(row.value.formatted(.number.precision(.fractionLength(0)))).font(.thingDigits(FormType.item - 0.5, weight: .heavy))
                    }
                    .foregroundStyle(lit ? Color.inkOnWhite : Color.white)
                    .padding(.horizontal, Space.pair + 2)
                    .frame(height: Space.row * 2 - 4)
                    .background(RoundedRectangle(cornerRadius: Radius.slip - 1, style: .continuous).fill(lit ? Color.white : .clear))
                }
            }
            .padding(4)
            .modifier(GlassPanel())
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.4.4 区间条

/// 照片上一块玻璃：一根条从最低到最高，红钮停在当前值，下面两端的数和当前值大字。标题第二行是哪个时段（第一个）。
struct RangeBarForm: View {
    let bar: CardForm.RangeBar
    let state: FormState
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let span = bar.ranges[0]
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                GeometryReader { proxy in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(Fill.faded)).frame(height: Space.pair * 2)
                        Capsule().fill(accent).overlay(Capsule().strokeBorder(Color.white, lineWidth: 2))
                            .frame(width: Space.inline, height: Space.row + 6)
                            .offset(x: proxy.size.width * CGFloat(bar.position(0)) - Space.inline / 2)
                    }
                    .frame(maxHeight: .infinity)
                }
                .frame(height: Space.row + 6)
                HStack {
                    Text(span.lowText)
                    Spacer()
                    Text(span.highText)
                }
                .font(.thingText(FormType.tiny, weight: .bold))
                .opacity(Fill.soft + Fill.regular)
                .padding(.top, Space.pair)
                Text(bar.current).font(.thingDigits(FormType.middle, weight: .heavy)).padding(.top, 1)
            }
            .foregroundStyle(Color.white)
            .padding(.horizontal, Space.inline)
            .padding(.top, Space.pair + 2)
            .padding(.bottom, Space.pair)
            .modifier(GlassPanel())
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .onAppear { state.heading = .words("\(bar.name)\n\(bar.ranges[0].caption)") }
    }
}

// MARK: 1.5.5 树状图

/// 一个根节点、下面两三个子节点、展开那个下面再两个，节点是圆角胶囊连着线。要说的那个红（没有就根节点黑）。
struct TreeForm: View {
    let tree: CardForm.Tree
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let childX = tree.children.indices.map { 26 + CGFloat($0) * (94 / CGFloat(max(tree.children.count - 1, 1))) }
                let parentX = childX[tree.expand]
                let grandX = tree.grandchildren.count == 1 ? [parentX] : tree.grandchildren.indices.map { min(max(parentX - 23 + CGFloat($0) * 46, 22), 124) }
                ZStack(alignment: .topLeading) {
                    Path { path in
                        path.move(to: canvas.point(73, 16)); path.addLine(to: canvas.point(73, 22))
                        path.move(to: canvas.point(childX.first ?? 26, 22)); path.addLine(to: canvas.point(childX.last ?? 120, 22))
                        for x in childX { path.move(to: canvas.point(x, 22)); path.addLine(to: canvas.point(x, 27)) }
                        if !grandX.isEmpty {
                            path.move(to: canvas.point(parentX, 43)); path.addLine(to: canvas.point(parentX, 48))
                            path.move(to: canvas.point(grandX.first ?? parentX, 48)); path.addLine(to: canvas.point(grandX.last ?? parentX, 48))
                            for x in grandX { path.move(to: canvas.point(x, 48)); path.addLine(to: canvas.point(x, 54)) }
                        }
                    }
                    .stroke(ink.opacity(Fill.strong), lineWidth: 1.2)
                    pill(tree.root, at: canvas.point(73, 8), width: canvas.length(44), height: canvas.length(16), root: true)
                    ForEach(Array(tree.children.enumerated()), id: \.offset) { index, child in
                        pill(child, at: canvas.point(childX[index], 35), width: canvas.length(40), height: canvas.length(16), root: false)
                    }
                    ForEach(Array(tree.grandchildren.enumerated()), id: \.offset) { index, child in
                        pill(child, at: canvas.point(grandX[index], 62), width: canvas.length(40), height: canvas.length(16), root: false)
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var anyHighlight: Bool { tree.grandchildren.contains(where: \.highlight) || tree.children.contains(where: \.highlight) }

    private func pill(_ node: CardForm.Node, at point: CGPoint, width: CGFloat, height: CGFloat, root: Bool) -> some View {
        let fill: Color = node.highlight ? accent : root && !anyHighlight ? ink : paper
        let solid = node.highlight || (root && !anyHighlight)
        return Text(node.label)
            .font(.thingText(FormType.note - 0.5, weight: .heavy))
            .foregroundStyle(solid ? (node.highlight ? Color.white : paper) : ink)
            .lineLimit(1)
            .minimumScaleFactor(ThingType.shrink(from: FormType.note))
            .frame(width: width, height: height)
            .background(Capsule().fill(fill))
            .overlay(Capsule().strokeBorder(solid ? Color.clear : ink.opacity(Fill.strong), lineWidth: 1.2))
            .position(point)
    }
}

// MARK: 1.5.6 对阵图

/// 左边第一轮两组（赢的白字、输的淡），中间进决赛的两方，右边红胶囊写比分。
struct BracketForm: View {
    let bracket: CardForm.Bracket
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
                        for y in [CGFloat(9), 43] {
                            path.move(to: canvas.point(27, y)); path.addLine(to: canvas.point(34, y)); path.addLine(to: canvas.point(34, y + 18)); path.addLine(to: canvas.point(27, y + 18))
                            path.move(to: canvas.point(34, y + 9)); path.addLine(to: canvas.point(41, y + 9))
                        }
                        path.move(to: canvas.point(71, 18)); path.addLine(to: canvas.point(78, 18)); path.addLine(to: canvas.point(78, 52)); path.addLine(to: canvas.point(71, 52))
                        path.move(to: canvas.point(78, 35)); path.addLine(to: canvas.point(86, 35))
                    }
                    .stroke(ink.opacity(Fill.faded), lineWidth: 1.5)
                    ForEach(Array(bracket.semis.enumerated()), id: \.offset) { index, semi in
                        let top = CGFloat(index) * 34
                        team(semi.top, won: semi.topWins, at: canvas.point(0, top + 9))
                        team(semi.bottom, won: !semi.topWins, at: canvas.point(0, top + 27))
                        team(semi.winner, won: true, at: canvas.point(44, top + 18))
                    }
                    Text(bracket.score)
                        .font(.thingText(FormType.lead, weight: .heavy))
                        .foregroundStyle(Color.white)
                        .frame(width: canvas.length(52), height: canvas.length(22))
                        .background(Capsule().fill(accent))
                        .position(canvas.point(114, 35))
                }
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func team(_ name: String, won: Bool, at point: CGPoint) -> some View {
        Text(name)
            .font(.thingText(FormType.note, weight: won ? .heavy : .semibold))
            .foregroundStyle(ink.opacity(won ? 1 : Fill.faded - Fill.hairline))
            .fixedSize()
            .frame(width: 1, alignment: .leading)
            .position(x: point.x, y: point.y)
    }
}

// MARK: 1.5.7 旭日图

/// 里圈大类、外圈小类（同一大类深浅一样），要说的小类红，右边三项图例写名字和百分比。
struct SunburstForm: View {
    let sunburst: CardForm.Sunburst
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.pair + 2) {
                rings.frame(width: FormMetrics.sunburst, height: FormMetrics.sunburst)
                VStack(alignment: .leading, spacing: Space.pair + 1) {
                    ForEach(sunburst.legend, id: \.self) { name in
                        if let slice = find(name) {
                            HStack(spacing: 4) {
                                Circle().fill(color(of: slice)).frame(width: Space.pair * 2, height: Space.pair * 2)
                                Text("\(slice.label) \(slice.share.formatted(.number.precision(.fractionLength(0))))%")
                                    .font(.thingText(FormType.tiny, weight: .bold))
                                    .fixedSize()
                                    .foregroundStyle(slice.highlight ? accent : ink)
                                    .lineLimit(1)
                            }
                        }
                    }
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var total: Double { max(sunburst.groups.map(\.share).reduce(0, +), 1) }

    private var rings: some View {
        GeometryReader { proxy in
            let side = proxy.size.width
            ZStack {
                ForEach(Array(arcs(sunburst.groups).enumerated()), id: \.offset) { _, arc in
                    ring(arc, inner: side * 0.2, outer: side * 0.34, side: side, color: color(of: arc.slice))
                }
                ForEach(Array(arcs(sunburst.parts).enumerated()), id: \.offset) { _, arc in
                    ring(arc, inner: side * 0.36, outer: side * 0.5, side: side, color: color(of: arc.slice))
                }
            }
        }
    }

    private struct Arc { let slice: CardForm.Portion; let start: Double; let end: Double }

    private func arcs(_ slices: [CardForm.Portion]) -> [Arc] {
        var at = 0.0
        return slices.map { slice in
            defer { at += slice.share / total }
            return Arc(slice: slice, start: at, end: at + slice.share / total)
        }
    }

    private func ring(_ arc: Arc, inner: CGFloat, outer: CGFloat, side: CGFloat, color: Color) -> some View {
        let path = Path { path in
            let center = CGPoint(x: side / 2, y: side / 2)
            let a0 = Angle.degrees(arc.start * 360 - 90), a1 = Angle.degrees(arc.end * 360 - 90)
            path.addArc(center: center, radius: outer, startAngle: a0, endAngle: a1, clockwise: false)
            path.addArc(center: center, radius: inner, startAngle: a1, endAngle: a0, clockwise: true)
            path.closeSubpath()
        }
        return path.fill(color)
            .overlay(path.stroke(Color.white, lineWidth: 0.8))
    }

    /// 大类由深到浅；小类跟着它的大类，要说的那个红。
    private func color(of slice: CardForm.Portion) -> Color {
        if slice.highlight { return accent }
        let groupKey = slice.group.isEmpty ? slice.key : slice.group
        let index = sunburst.groups.firstIndex { $0.key == groupKey } ?? 0
        return ink.opacity([1, Fill.faded, Fill.strong, Fill.regular][min(index, 3)])
    }

    private func find(_ name: String) -> CardForm.Portion? {
        sunburst.groups.first { $0.key == name || $0.label == name } ?? sunburst.parts.first { $0.label == name }
    }
}
