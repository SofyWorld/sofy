import SwiftUI
import SofyCore

// 第五批（二）：甘特条、日程块、堆叠柱、区间柱、直方图、堆叠条。

// MARK: 1.3.11 甘特条

/// 每行一件事一根条，今天一条红竖线；要紧那行黑。
struct GanttForm: View {
    let gantt: CardForm.Gantt
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private let labelWidth = Space.row * 3 - 2

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            VStack(spacing: Space.pair) {
                ForEach(Array(gantt.items.enumerated()), id: \.offset) { index, item in
                    let on = gantt.focus == index
                    HStack(spacing: Space.pair + 1) {
                        Text(item.label).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(on ? ink : ink.opacity(Fill.faded))
                            .frame(width: labelWidth, alignment: .leading).lineLimit(1)
                        GeometryReader { proxy in
                            Capsule().fill(on ? ink : ink.opacity(Fill.strong))
                                .frame(width: max(proxy.size.width * CGFloat(item.end - item.start), FormMetrics.rankBar))
                                .offset(x: proxy.size.width * CGFloat(item.start))
                        }
                        .frame(height: FormMetrics.rankBar + 2)
                    }
                }
            }
            .overlay(alignment: .leading) {
                if let today = gantt.today {
                    GeometryReader { proxy in
                        let room = proxy.size.width - labelWidth - Space.pair - 1
                        Rectangle().fill(accent).frame(width: 2).padding(.vertical, -4)
                            .offset(x: labelWidth + Space.pair + 1 + room * CGFloat(today) - 1)
                    }
                    .allowsHitTesting(false)
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.3.12 日程块

/// 竖着一天 9 小时，左边整点，右边一块一块的会；最要紧那块黑。
struct AgendaForm: View {
    let agenda: CardForm.Agenda
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                let start = Double(agenda.dayStart * 60), span = 9.0 * 60
                let y = { (minute: Double) in proxy.size.height * CGFloat((minute - start) / span) }
                let left = Space.row * 2 - 1
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(ink.opacity(Fill.regular)).frame(width: 1, height: proxy.size.height).offset(x: Space.row + 5)
                    ForEach(Array(stride(from: 0, through: 8, by: 2)), id: \.self) { hour in
                        Text("\(agenda.dayStart + hour)").font(.thingDigits(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                            .offset(y: y(start + Double(hour * 60)) - 1)
                    }
                    ForEach(Array(agenda.items.enumerated()), id: \.offset) { index, item in
                        let on = agenda.focus == index
                        HStack {
                            Text(item.label).font(.thingText(FormType.note - 0.5, weight: .heavy))
                            Spacer(minLength: 0)
                            Text(minuteClock(Int(item.start))).font(.thingDigits(FormType.tiny, weight: .bold)).thingFade(.secondary)
                        }
                        .lineLimit(1)
                        .foregroundStyle(on ? paper : ink)
                        .padding(.horizontal, Space.pair + 2)
                        .frame(width: proxy.size.width - left, height: max(y(item.end) - y(item.start), Space.row + 2))
                        .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(on ? ink : ink.opacity(Fill.subtle)))
                        .offset(x: left, y: y(item.start))
                    }
                }
            }
            .padding(.top, Space.pair)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.3.13 堆叠柱

/// 每天一根柱，从上往下几类叠起来（第一类黑，下面两类浅灰），上面图例；要标的那天第一类的块红。
struct StackDaysForm: View {
    let stack: CardForm.StackDays
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline) {
                ForEach(Array(stack.categories.enumerated()), id: \.offset) { index, name in
                    HStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous).fill(color(index, top: false)).frame(width: Space.pair * 2, height: Space.pair * 2)
                        Text(name).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                    }
                }
            }
            .padding(.top, 2)
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let top = max(stack.days.map { $0.values.reduce(0, +) }.max() ?? 1, 0.01)
                let shown = stack.highlight
                HStack(alignment: .bottom, spacing: Space.pair) {
                    ForEach(Array(stack.days.enumerated()), id: \.offset) { index, day in
                        VStack(spacing: Space.pair) {
                            VStack(spacing: 1.5) {
                                ForEach(Array(day.values.enumerated()), id: \.offset) { part, value in
                                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                                        .fill(part == 0 && index == shown ? accent : color(part, top: true))
                                        .frame(height: max((proxy.size.height - Space.row - 4) * CGFloat(value / top) - 1.5, 1))
                                }
                            }
                            .frame(maxHeight: .infinity, alignment: .bottom)
                            Text(day.label).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).lineLimit(1)
                        }
                    }
                }
            }
            .frame(height: FormMetrics.chart)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func color(_ part: Int, top: Bool) -> Color {
        part == 0 ? ink : ink.opacity(part == 1 ? Fill.strong : Fill.regular)
    }
}

// MARK: 1.3.15 区间柱

/// 每个时段一根从最低到最高的细柱（心率），要标的那根红、柱顶写一行小字，下面左中右三处时刻。
/// 按住左右拖，那一段亮起来，左下角说最低到最高；松手复原。
struct RangesForm: View {
    let ranges: CardForm.Ranges
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let items = ranges.items
                let scale = ValueScale(items.flatMap { [$0.low, $0.high] }, height: proxy.size.height, inset: Space.row)
                let step = proxy.size.width / CGFloat(items.count)
                ZStack(alignment: .topLeading) {
                    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                        let tint = index == ranges.highlight ? accent : picked == index ? ink : ink.opacity(picked == nil ? Fill.soft : Fill.strong)
                        Capsule().fill(tint)
                            .frame(width: max(step * 0.55, 2), height: max(scale.y(item.low) - scale.y(item.high), 2))
                            .position(x: step * (CGFloat(index) + 0.5), y: (scale.y(item.low) + scale.y(item.high)) / 2)
                    }
                    if let highlight = ranges.highlight, let tag = ranges.highlightTag {
                        PinnedText(text: tag, at: CGPoint(x: min(max(step * (CGFloat(highlight) + 0.5), Space.row * 2), proxy.size.width - Space.row * 2),
                                                          y: scale.y(items[highlight].high) - Space.inline),
                                   font: .thingText(FormType.tiny, weight: .heavy), color: accent)
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { pick(scrubIndex($0.x, width: proxy.size.width, count: items.count)) },
                       onEnded: { withAnimation(Motion.small) { picked = nil }; state.reset() })
            }
            .frame(height: FormMetrics.chart)
            HStack {
                ForEach(Array(ranges.axisLabels.enumerated()), id: \.offset) { index, label in
                    if index > 0 { Spacer() }
                    Text(label)
                }
            }
            .font(.thingText(FormType.tiny, weight: .bold))
            .thingInk(.tertiary)
            .padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func pick(_ index: Int) {
        guard picked != index else { return }
        picked = index
        let item = ranges.items[index]
        let low = item.low.formatted(.number.precision(.fractionLength(0))), high = item.high.formatted(.number.precision(.fractionLength(0)))
        state.note = String(localized: "form.ranges.slot", defaultValue: "\(item.label) \(low) 到 \(high)", comment: "区间柱拖到某段：那段最低到最高")
    }
}

// MARK: 1.4.3 直方图

/// 一排等宽的柱是每一段有多少人，你在的那段红、上面写「你 128」。
struct HistogramForm: View {
    let histogram: CardForm.Histogram
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let top = CGFloat(max(histogram.bins.map(\.count).max() ?? 1, 1))
                let room = proxy.size.height - Space.row - 2
                HStack(alignment: .bottom, spacing: 2) {
                    ForEach(Array(histogram.bins.enumerated()), id: \.offset) { index, bin in
                        let you = index == histogram.markerBin
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(you ? accent : ink.opacity(Fill.regular))
                            .frame(height: max(room * CGFloat(bin.count) / top, 2))
                            .overlay(alignment: .top) {
                                if you {
                                    Text(histogram.markerText).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(accent).fixedSize()
                                        .offset(y: -Space.row - 2)
                                }
                            }
                            .frame(maxHeight: .infinity, alignment: .bottom)
                    }
                }
            }
            .frame(height: FormMetrics.chart + Space.row)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 1.5.2 堆叠条

/// 一夜首尾相接的一条：浅睡最高最淡、深睡最矮最亮，特别的那一刻是一根红竖线；下面两头时刻。
/// 按住在图上拖，左下角显示那一刻几点、在哪一档；松手一秒后复原。
struct SleepBarForm: View {
    let bar: CardForm.SleepBar
    let state: FormState
    @State private var minute: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let total = CGFloat(bar.length)
                ZStack(alignment: .bottomLeading) {
                    ForEach(Array(offsets.enumerated()), id: \.offset) { index, offset in
                        let segment = bar.segments[index]
                        let x = proxy.size.width * CGFloat(offset) / total, width = proxy.size.width * CGFloat(segment.minutes) / total
                        if segment.level == .mark {
                            Rectangle().fill(accent).frame(width: 2, height: proxy.size.height).offset(x: x)
                        } else {
                            Rectangle().fill(ink.opacity(opacity(segment.level)))
                                .frame(width: max(width, 1), height: proxy.size.height * height(segment.level))
                                .offset(x: x)
                        }
                    }
                    if let minute {
                        Rectangle().fill(ink).frame(width: 1, height: proxy.size.height).offset(x: proxy.size.width * CGFloat(minute) / total)
                    }
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { scrub(Int($0.x / proxy.size.width * total)) }, onEnded: {
                        Task { @MainActor in
                            try? await Task.sleep(for: .seconds(1))
                            withAnimation(Motion.small) { minute = nil }
                            state.reset()
                        }
                    })
            }
            .frame(height: FormMetrics.chart - Space.inline)
            HStack {
                Text(minuteClock(bar.start))
                Spacer()
                Text(minuteClock(bar.end))
            }
            .font(.thingDigits(FormType.tiny, weight: .bold))
            .thingInk(.secondary)
            .padding(.top, 4)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var offsets: [Int] { bar.segments.indices.map { index in bar.segments.prefix(index).reduce(0) { $0 + $1.minutes } } }

    private func height(_ level: CardForm.SleepBar.Level) -> CGFloat {
        switch level {
        case .low: 1
        case .mid: 0.7
        case .high, .mark: 0.42
        }
    }

    private func opacity(_ level: CardForm.SleepBar.Level) -> Double {
        switch level {
        case .low: Fill.strong
        case .mid: Fill.faded
        case .high, .mark: Fill.soft + Fill.hairline * 3
        }
    }

    private func scrub(_ at: Int) {
        let clamped = min(max(at, 0), bar.length - 1)
        minute = clamped
        let index = offsets.lastIndex { $0 <= clamped } ?? 0
        let segment = bar.segments[index]
        let name = segment.level == .mark ? bar.markName : bar.levelNames[segment.level]
        state.note = [minuteClock(bar.start + clamped), name].compactMap { $0 }.joined(separator: "  ")
    }
}
