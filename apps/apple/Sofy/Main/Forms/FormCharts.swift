import SwiftUI
import SofyCore
import SofyWire

// 数的样子（第 1 组）：走势、环、进度条、几列、柱、排行、打卡格。照 library.html 的模板 1:1 移植，点按也照它。

// MARK: 1.1.1 大数加迷你走势

/// 一条一天里怎么涨上来的线，贴着卡的左右边。按住拖读几点到多少，松手复原；点一下是整张卡进详情。
struct SparkForm: View {
    let spark: CardForm.Spark
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { proxy in
                let points = SparkGeometry.points(spark.series, in: proxy.size)
                ZStack(alignment: .topLeading) {
                    SparkGeometry.area(points, height: proxy.size.height).fill(ink.opacity(Fill.subtle))
                    SparkGeometry.line(points).stroke(ink, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    if let picked, points.indices.contains(picked) {
                        Rectangle().fill(ink.opacity(Fill.strong)).frame(width: 1, height: proxy.size.height).offset(x: points[picked].x)
                        Circle().fill(ink).frame(width: Space.inline, height: Space.inline)
                            .position(points[picked])
                    } else if let last = points.last {
                        Circle().fill(ink).frame(width: Space.inline, height: Space.inline).position(last)
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { pick(at: $0.x, width: proxy.size.width) }, onEnded: clear)
            }
            .frame(height: FormMetrics.spark)
            .padding(.horizontal, -ThingCardMetrics.padding)
            .padding(.top, Space.pair * 1.5)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityLabel(Text(state.label ?? ""))
    }

    private func index(at x: CGFloat, width: CGFloat) -> Int {
        let count = spark.series.count
        guard count > 1, width > 0 else { return 0 }
        return min(max(Int((x / width * CGFloat(count - 1)).rounded()), 0), count - 1)
    }

    private func pick(at x: CGFloat, width: CGFloat) {
        let next = index(at: x, width: width)
        guard next != picked else { return }
        picked = next
        let minute = spark.startMinute + next * spark.stepMinutes
        let clock = String(format: "%d:%02d", (minute / 60) % 24, minute % 60)
        let value = ChartNumber(spark.series).text(spark.series[next])
        state.note = String(localized: "form.spark.at", defaultValue: "\(clock) 到 \(value) \(spark.unit)", comment: "走势卡上按住拖到一点时左下角：几点累计到多少（「10:00 到 3,900 步」）")
        Haptics.play(.select)
    }

    private func clear() {
        withAnimation(Motion.small) { picked = nil }
        state.reset()
    }
}

/// 走势线的几何：上下留 3 点，最低到最高铺满。
enum SparkGeometry {
    static func points(_ series: [Double], in size: CGSize) -> [CGPoint] {
        guard series.count > 1, let low = series.min(), let high = series.max() else { return [] }
        let span = max(high - low, 1)
        let inset: CGFloat = 3
        return series.enumerated().map { index, value in
            CGPoint(x: size.width * CGFloat(index) / CGFloat(series.count - 1),
                    y: inset + (size.height - inset * 2) * (1 - CGFloat((value - low) / span)))
        }
    }

    static func line(_ points: [CGPoint]) -> Path {
        Path { path in path.addLines(points) }
    }

    static func area(_ points: [CGPoint], height: CGFloat) -> Path {
        Path { path in
            guard let first = points.first, let last = points.last else { return }
            path.move(to: CGPoint(x: first.x, y: height))
            path.addLines(points)
            path.addLine(to: CGPoint(x: last.x, y: height))
            path.closeSubpath()
        }
    }
}

// MARK: 1.1.2 环形进度

/// 一个环：做了几个、一共几个。卡上不能记：记了哪儿都不存，是假装办成了。
struct RingForm: View {
    let ring: CardForm.Ring
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var done: Int { min(ring.done, ring.total) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                Circle().stroke(ink.opacity(Fill.strong), lineWidth: FormMetrics.ringStroke)
                Circle()
                    .trim(from: 0, to: CGFloat(done) / CGFloat(max(ring.total, 1)))
                    .stroke(ink, style: StrokeStyle(lineWidth: FormMetrics.ringStroke, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    Text("\(done)").font(.thingSerif(FormType.middle)).contentTransition(.numericText())
                    Text("/\(ring.total)").font(.thingSerif(FormType.lead)).thingInk(.tertiary)
                }
                .foregroundStyle(ink)
            }
            .padding(FormMetrics.ringStroke / 2)
            .frame(width: FormMetrics.ring, height: FormMetrics.ring)
            .padding(.top, Space.inline)
            .padding(.leading, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.1.3 进度条

/// 大数是完成了几成，下面一块玻璃片上一根条和两端的数。
struct ProgressForm: View {
    let progress: CardForm.Progress
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: Space.pair + 1) {
                GeometryReader { proxy in
                    Capsule().fill(ink.opacity(Fill.strong))
                        .overlay(alignment: .leading) { Capsule().fill(ink).frame(width: proxy.size.width * progress.fraction) }
                }
                .frame(height: FormMetrics.progress)
                HStack {
                    Text(progress.format.text(progress.current, unit: progress.unit))
                    Spacer(minLength: Space.pair)
                    Text(String(localized: "form.progress.target", defaultValue: "目标 \(progress.format.text(progress.target, unit: progress.unit))",
                                comment: "进度条右端：目标是多少"))
                }
                .font(.thingText(FormType.tiny, weight: .bold))
                .thingInk(.secondary)
                .lineLimit(1)
            }
            .padding(.horizontal, FormMetrics.glassPadding)
            .padding(.vertical, Space.inline)
            .background(.ultraThinMaterial.opacity(Fill.soft), in: RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.2.1 几个数并排

/// 两到四列：柱、数、名字。变化最大的一列红。
struct ColumnsForm: View {
    let columns: CardForm.Columns
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let top = max(columns.items.map(\.value).max() ?? 1, 1)
        // 柱下的名字和左下角那句之间空一行的距离，不贴在一起。
        VStack(spacing: Space.row) {
            // 柱子按卡上剩下的高度画：最高那根顶到标题下面，两三根柱子时不再缩成一小截。
            GeometryReader { proxy in
                let room = max(FormMetrics.column, proxy.size.height - Self.labels)
                bars(top: top, room: room, width: proxy.size.width)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            }
            FormFooter(label: state.label, state: state)
        }
    }

    /// 柱子下面那两行（数、名字）大约占多高。
    private static let labels: CGFloat = ThingType.fact + FormType.note + Space.pair * 3

    /// 柱顶数字试的字号：从事实的字号一档档缩到最小。
    private static let valueSizes: [CGFloat] = Array(stride(from: ThingType.fact, to: ThingType.floor, by: -2)) + [ThingType.floor]

    /// 柱、数、名字各排一行，每列一样宽：柱子共用一条底边（数缩了字也不把柱子顶高顶低），
    /// 柱顶的数整排一个字号，按最长那个定；最小字号还放不下才去掉「¥」，不出省略号。
    private func bars(top: Double, room: CGFloat, width: CGFloat) -> some View {
        let count = CGFloat(max(columns.items.count, 1))
        let cell = max((width - Space.pair * (count - 1)) / count, 1)
        return VStack(spacing: Space.pair) {
            HStack(alignment: .bottom, spacing: Space.pair) {
                ForEach(Array(columns.items.enumerated()), id: \.offset) { index, item in
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(tint(index))
                        .frame(width: FormMetrics.columnWidth, height: max(room * CGFloat(item.value / top), Space.pair))
                        .frame(maxWidth: .infinity)
                }
            }
            // 字号和要不要「¥」按真字宽现算。以前是 ViewThatFits 里套两层 ForEach 一档档试，进长期页 SwiftUI 断言闪退
            //（main 601f77f：SizeFittingState.applyChildren 的 precondition，ViewThatFits 认不了会变的子视图列表）。
            let style = valueStyle(cell: cell)
            valueRow(size: style.size, yen: style.yen, cell: cell)
            HStack(spacing: Space.pair) {
                ForEach(Array(columns.items.enumerated()), id: \.offset) { _, item in
                    Text(item.label + arrow(item.trend))
                        .font(.thingText(FormType.note, weight: .bold))
                        .thingInk(.secondary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                }
            }
        }
    }

    /// 柱顶那排数用哪个字号、带不带「¥」：从大到小试，每个数（连「¥」）都放得进一格宽的那一档；最小字号带「¥」还放不下才去掉「¥」。
    private func valueStyle(cell: CGFloat) -> (size: CGFloat, yen: Bool) {
        let texts = columns.items.map { columns.format.digits($0.value) }
        for yen in columns.format == .money ? [true, false] : [false] {
            let mark = yen ? Self.yenWidth + 1 : 0
            for size in Self.valueSizes where texts.allSatisfy({ Self.serifWidth($0, size: size) + mark <= cell }) {
                return (size, yen)
            }
        }
        return (ThingType.floor, false)
    }

    /// 「¥」和柱顶的数一样画（valueRow），量出来的宽。
    private static var yenWidth: CGFloat {
        #if os(iOS)
        ("¥" as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: FormType.tiny, weight: .bold)]).width
        #else
        FormType.tiny * 0.6
        #endif
    }

    private static func serifWidth(_ text: String, size: CGFloat) -> CGFloat {
        #if os(iOS)
        // 和 .thingSerif 同一个字体（跟着动态字体放大）。
        (text as NSString).size(withAttributes: [.font: UIFont.sofySerif(size, relativeTo: .title2)]).width.rounded(.up)
        #else
        CGFloat(text.count) * size * 0.62
        #endif
    }

    /// 一排柱顶的数，同一个字号（valueStyle 挑好的），每格至少一列宽。
    private func valueRow(size: CGFloat, yen: Bool, cell: CGFloat) -> some View {
        HStack(spacing: Space.pair) {
            ForEach(Array(columns.items.enumerated()), id: \.offset) { index, item in
                HStack(alignment: .firstTextBaseline, spacing: 1) {
                    if yen { Text("¥").font(.thingText(FormType.tiny, weight: .bold)) }
                    Text(columns.format.digits(item.value)).font(.thingSerif(size))
                }
                .foregroundStyle(index == columns.highlight ? accent : ink)
                .lineLimit(1)
                .fixedSize()
                .frame(minWidth: cell)
            }
        }
    }

    private func tint(_ index: Int) -> Color {
        index == columns.highlight ? accent : ink.opacity(Fill.strong)
    }

    private func arrow(_ trend: CardForm.Trend?) -> String {
        switch trend {
        case .up: " ↑"
        case .down: " ↓"
        case .flat, nil: ""
        }
    }
}

// MARK: 1.3.3 按天按月的柱

/// 几期的柱，最后一根是本期（红）。
struct BarsForm: View {
    let bars: CardForm.Bars
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        // 正负柱（1.3.4）以零为界：上面是正的、下面是负的，按绝对值最大的那根定比例。
        let top = max(bars.items.map { abs($0.value) }.max() ?? 1, 1)
        let low = bars.signed == nil ? 0 : abs(min(bars.items.map(\.value).min() ?? 0, 0))
        let span = bars.signed == nil ? top : max(top, max(bars.items.map(\.value).max() ?? 0, 0) + low)
        let base = FormMetrics.bars * CGFloat(low / span)
        let last = bars.items.count - 1
        VStack(spacing: 0) {
            HStack(alignment: .bottom, spacing: Space.pair) {
                ForEach(Array(bars.items.enumerated()), id: \.offset) { index, item in
                    let tint = index == last ? accent : ink.opacity(item.value < 0 ? Fill.regular : Fill.strong)
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(tint)
                        .frame(height: max(FormMetrics.bars * CGFloat(abs(item.value) / span), Space.pair))
                        .offset(y: item.value < 0 ? FormMetrics.bars * CGFloat(abs(item.value) / span) : 0)
                        .padding(.bottom, base)
                        .frame(maxWidth: .infinity, maxHeight: FormMetrics.bars, alignment: .bottom)
                }
            }
            .frame(height: FormMetrics.bars)
            .overlay(alignment: .bottom) {
                if bars.signed != nil { Rectangle().fill(ink.opacity(Fill.strong)).frame(height: 1).padding(.bottom, base) }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.4.1 横条排行

/// 两到四行：图标、一根条、数。亮着的一行是左下角说的那一项。
struct RankingForm: View {
    let ranking: CardForm.Ranking
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        let top = max(ranking.items.map(\.value).max() ?? 1, 1)
        let lit = ranking.highlight
        VStack(spacing: 0) {
            VStack(spacing: Space.pair * 1.5) {
                ForEach(Array(ranking.items.enumerated()), id: \.offset) { index, item in
                    HStack(spacing: Space.pair * 1.75) {
                        FormThumb(src: item.icon, letter: item.initial, side: FormMetrics.rankIcon)
                        GeometryReader { proxy in
                            Capsule().fill(ink.opacity(Fill.subtle))
                                .overlay(alignment: .leading) {
                                    Capsule().fill(index == lit ? ink : ink.opacity(Fill.strong)).frame(width: proxy.size.width * CGFloat(item.value / top))
                                }
                        }
                        .frame(height: FormMetrics.rankBar)
                        Text(item.valueText)
                            .font(.thingDigits(FormType.lead, weight: .bold))
                            .foregroundStyle(index == lit ? ink : Color.mute)
                            .lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                            .frame(width: FormMetrics.rankValue, alignment: .trailing)
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label ?? ranking.items[safe: ranking.highlight]?.detail, state: state)
        }
    }
}

// MARK: 1.7.3 打卡格

/// 大数是连着几天，下面七列的格子：之前二十天做没做，最后一格是今天。卡上不能打卡：打了哪儿都不存。
struct CheckinForm: View {
    let checkin: CardForm.Checkin
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private var done: Bool { checkin.doneToday }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(FormMetrics.checkCell), spacing: FormMetrics.checkGap), count: 7),
                      alignment: .leading, spacing: FormMetrics.checkGap) {
                ForEach(Array(checkin.days.enumerated()), id: \.offset) { _, day in
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(day ? ink : ink.opacity(Fill.regular))
                        .frame(width: FormMetrics.checkCell, height: FormMetrics.checkCell)
                }
                RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                    .fill(done ? accent : .clear)
                    .overlay(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous).strokeBorder(accent, lineWidth: done ? 0 : 1.5))
                    .frame(width: FormMetrics.checkCell, height: FormMetrics.checkCell)
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: done ? checkin.doneLabel : checkin.pendingLabel, state: state)
        }
    }
}

// MARK: 小件

/// 一张方的小图（排行的图标）；没有图写名字的头一个字。
struct FormThumb: View {
    let src: String?
    /// 没有图时画的字；没有就只留一块底色。
    let letter: String?
    let side: CGFloat
    @Environment(\.thingInk) private var ink

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
        Group {
            if let src, let url = WireCard.mediaURLs([src]).first {
                CollageImage(url: url)
            } else {
                ink.opacity(Fill.regular).overlay {
                    if let letter, let first = letter.first { Text(String(first)).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink) }
                }
            }
        }
        .frame(width: side, height: side)
        .clipShape(shape)
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
