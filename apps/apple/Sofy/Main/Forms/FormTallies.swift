import SwiftUI
import SofyCore

// 第三批数的样子（二）：瀑布图、名次升降、百格图、象形图。

// MARK: 1.3.6 瀑布图

/// 起点一根柱，中间几笔加的实心、减的浅灰，终点一根柱（终点值是算出来的）。
/// 点哪根柱子，别的变淡，左下角说这一笔是多少；再点或点空白复原。
struct WaterfallForm: View {
    let waterfall: CardForm.Waterfall
    let state: FormState
    @Environment(\.thingInk) private var ink

    private struct Bar {
        let label: String
        let from: Double
        let to: Double
        let kind: Kind
        enum Kind { case start, up, down, end }
    }

    private var bars: [Bar] {
        var run = waterfall.start.value
        var out = [Bar(label: waterfall.start.label, from: 0, to: run, kind: .start)]
        for step in waterfall.steps {
            out.append(Bar(label: step.label, from: run, to: run + step.value, kind: step.value >= 0 ? .up : .down))
            run += step.value
        }
        out.append(Bar(label: waterfall.endLabel, from: 0, to: run, kind: .end))
        return out
    }

    var body: some View {
        let bars = bars
        let top = max(bars.map { max($0.from, $0.to) }.max() ?? 1, 1)
        let floor = min(bars.map { min($0.from, $0.to) }.min() ?? 0, 0)
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let width = FormMetrics.canvas / CGFloat(bars.count)
                let y = { (value: Double) in 54 - CGFloat((value - floor) / (top - floor)) * 52 }
                HStack(spacing: 0) {
                    ForEach(Array(bars.enumerated()), id: \.offset) { index, bar in
                        let high = y(max(bar.from, bar.to)), low = y(min(bar.from, bar.to))
                        ZStack(alignment: .top) {
                            RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                                .fill(color(bar.kind))
                                .frame(width: canvas.length(width - 6), height: canvas.length(max(low - high, 2)))
                                .offset(y: canvas.length(high))
                            Text(bar.label)
                                .font(.thingText(FormType.tiny, weight: .bold))
                                .thingInk(.tertiary)
                                .lineLimit(1)
                                .minimumScaleFactor(ThingType.shrink(from: FormType.tiny))
                                .offset(y: canvas.length(60))
                        }
                        .frame(width: canvas.length(width), height: proxy.size.height, alignment: .top)
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func color(_ kind: Bar.Kind) -> Color {
        switch kind {
        case .start: ink.opacity(Fill.regular)
        case .up, .end: ink
        case .down: ink.opacity(Fill.strong)
        }
    }
}

// MARK: 1.3.8 名次升降

/// 每个对象一条折线，越往上名次越前；重点那条加粗，最后一轮的点红。
struct RanksForm: View {
    let ranks: CardForm.Ranks
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private var rounds: Int { ranks.items.map(\.ranks.count).max() ?? 2 }
    private var places: Int { max(ranks.items.flatMap(\.ranks).max() ?? ranks.items.count, 2) }

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let shown = ranks.focus
                ZStack(alignment: .topLeading) {
                    ForEach(Array(ranks.items.enumerated()).reversed(), id: \.offset) { index, line in
                        let points = self.points(line, canvas: canvas)
                        let on = index == shown
                        ZStack(alignment: .topLeading) {
                            Path { $0.addLines(points) }
                                .stroke(ink, style: StrokeStyle(lineWidth: on ? 3.2 : 2, lineJoin: .round))
                            ForEach(points.indices, id: \.self) { round in
                                Circle().fill(ink).frame(width: canvas.length(6.4), height: canvas.length(6.4)).position(points[round])
                            }
                        }
                        .opacity(on ? 1 : Fill.strong)
                    }
                    if let last = points(ranks.items[ranks.focus], canvas: canvas).last {
                        Circle().fill(accent)
                            .overlay(Circle().strokeBorder(ink, lineWidth: 1.5))
                            .frame(width: canvas.length(11), height: canvas.length(11))
                            .position(last)
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 64, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func points(_ line: CardForm.RankLine, canvas: FormCanvas) -> [CGPoint] {
        let stepX = 130 / CGFloat(max(rounds - 1, 1)), stepY = 52 / CGFloat(places - 1)
        return line.ranks.enumerated().map { round, rank in canvas.point(8 + CGFloat(round) * stepX, 6 + CGFloat(rank - 1) * stepY) }
    }
}

// MARK: 1.5.3 百格图

/// 一百个点代表整体，第 0 组从第一格起亮着。标题第一行是整体，第二行是亮着那组。
struct HundredForm: View {
    let hundred: CardForm.Hundred
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var side: CGFloat { FormMetrics.hundredDot * 10 + FormMetrics.hundredGap * 9 }

    var body: some View {
        let cells = hundred.cells
        VStack(alignment: .leading, spacing: 0) {
            // 格子靠右上；标题两行占得多时按剩下的高度等比缩小，左下角那行不被挤出去。
            GeometryReader { proxy in
                let fit = min(side, proxy.size.height, proxy.size.width)
                grid(cells)
                    .frame(width: side, height: side)
                    .scaleEffect(fit / side, anchor: .topTrailing)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            }
            .padding(.vertical, Space.pair)
            FormFooter(label: state.label, state: state)
        }
        .onAppear { title() }
    }

    private func grid(_ cells: [Int?]) -> some View {
        VStack(spacing: FormMetrics.hundredGap) {
            ForEach(0..<10, id: \.self) { row in
                HStack(spacing: FormMetrics.hundredGap) {
                    ForEach(0..<10, id: \.self) { column in
                        Circle()
                            .fill(cells[row * 10 + column] == 0 ? ink : ink.opacity(Fill.strong))
                            .frame(width: FormMetrics.hundredDot, height: FormMetrics.hundredDot)
                    }
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func title() {
        guard let first = hundred.groups.first else { return }
        state.heading = .words("\(hundred.whole)\n\(first.heading)")
    }
}

// MARK: 1.1.5 象形图

/// 一排四格，一格一份（一杯水），满的蓝、空的淡。不在卡上点着记：只记在手机上、没人收到，是假的。
struct CupsForm: View {
    let ring: CardForm.Ring
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var count: Int { ring.done }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.inline + 1), count: 4), spacing: Space.inline - 1) {
                ForEach(0..<ring.total, id: \.self) { index in
                    CupShape()
                        .fill(index < count ? ThingGround.klein.fill : ThingGround.klein.fill.opacity(Fill.regular))
                        .frame(height: FormMetrics.cup)
                        .accessibilityLabel(ring.measure ?? ring.itemName)
                        .accessibilityAddTraits(index < count ? .isSelected : [])
                }
            }
            .padding(.top, Space.row)
            .padding(.horizontal, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

/// 一杯：上宽下窄的梯形（样张的 clip-path：底边两头各收 14%）。
private struct CupShape: Shape {
    func path(in rect: CGRect) -> Path {
        let inset = rect.width * 0.14
        return Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX - inset, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX + inset, y: rect.maxY))
            path.closeSubpath()
        }
    }
}
