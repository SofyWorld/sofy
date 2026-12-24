import SwiftUI
import SofyCore
import SofyWire
import CoreImage.CIFilterBuiltins

// 字的样子（第 2 组）：一句大字、一个大数、一个词、引语、券、要点、键值、待办、步骤、时间线、月历。照 library.html 1:1 移植。

// MARK: 2.1.1 一句大字

/// 那句话就是左上角的大标题（卡框画）；下面只有左下角那句，有截止时间就放「提醒我」。
struct HeadlineForm: View {
    let headline: CardForm.Headline
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            if let handoff = headline.handoff {
                FormFooter(label: state.label) { HandoffButton(handoff: handoff, state: state) }
            } else {
                FormFooter(label: state.label, state: state)
            }
        }
    }
}

// MARK: 2.1.2 一个大数

/// 大数在标题里；下面一行说它的意思。钟点、号码的按钮交给 App。
struct FigureForm: View {
    let figure: CardForm.Figure
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let subline = figure.subline {
                Text(subline)
                    .font(.thingText(FormType.lead, weight: .bold))
                    .thingInk(.secondary)
                    .lineLimit(1)
                    .padding(.top, Space.pair * 1.5)
            }
            Spacer(minLength: 0)
            if let handoff = figure.handoff {
                FormFooter(label: state.label) { HandoffButton(handoff: handoff, state: state) }
            } else {
                FormFooter(label: state.label, state: state)
            }
        }
    }
}

// MARK: 2.1.3 一个词加注释

/// 词、音标、一句意思（红）。点「听一遍」读一遍，左下角换成读的时候那句；读完复原，读的时候再点停下。
struct WordForm: View {
    let word: CardForm.Word
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 左上角的大标题说为什么今天看它（卡框画），词和音标一行排在下面。
            HStack(alignment: .firstTextBaseline, spacing: Space.pair * 1.5) {
                Text(word.word)
                    .font(.thingSerif(FormType.word))
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.word))
                    .layoutPriority(1)
                if let phonetic = word.phonetic {
                    Text(phonetic).font(.thingSerif(FormType.lead)).foregroundStyle(Color.mute).lineLimit(1)
                }
            }
            .padding(.top, Space.pair)
            Text(word.meaning)
                .font(.thingSerif(FormType.strong))
                .foregroundStyle(accent)
                .padding(.top, Space.pair * 1.75)
            Spacer(minLength: 0)
            FormFooter(label: player.playing ? word.playingNote ?? state.label : state.label) {
                if let audio = word.audio {
                    FormButton(title: player.playing ? String(localized: "停", comment: "读词的卡：正在读，点了停下")
                                                     : state.buttonText ?? String(localized: "听一遍", comment: "读词的卡：读一遍这个词"),
                               done: player.playing) {
                        if let url = WireCard.mediaURLs([audio]).first { player.toggle(url, rewind: true) }
                    }
                } else {
                    FormCorner(state: state)
                }
            }
        }
        .onDisappear { player.stop() }
    }
}

// MARK: 2.1.4 一句引语

/// 一句衬线大字，左上角一个淡的引号；左下角是出处，没有出处写为什么今天给你看。
struct QuoteForm: View {
    let quote: CardForm.Quote
    let state: FormState
    @Environment(\.thingInk) private var ink
    /// 填满检查算的字号：短的引语放大铺满（ThingFace.fitted）。
    @Environment(\.formQuoteSize) private var filledSize

    private var size: CGFloat { filledSize ?? FormType.quote }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            Text(quote.text)
                .font(.thingSerif(size))
                .foregroundStyle(ink)
                .lineSpacing(size * 0.2)
                .minimumScaleFactor(ThingType.shrink(from: size) * 1.5)
                .overlay(alignment: .topLeading) {
                    Text("“").font(.thingSerif(ThingType.figure.tile)).foregroundStyle(ink.opacity(Fill.strong)).offset(x: -2, y: -size * 1.2)
                }
            Spacer(minLength: 0)
            FormFooter(label: quote.source.isEmpty ? state.label : quote.source, state: state)
        }
    }
}

// MARK: 2.1.8 优惠券

/// 券面：面额在标题里，下面倒数还剩多久和「去用」。点「去用」从下面翻上来一张白纸，印着条码给店员扫；「收起」回去。
struct CouponForm: View {
    let coupon: CardForm.Coupon
    let state: FormState
    let title: ThingFace.Title
    @State private var shown = false
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ThingTitleView(title: title, large: state.context.large)
            Spacer(minLength: 0)
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(state.label ?? String(localized: "还剩", comment: "券面：离过期还剩多久"))
                        .font(.thingText(FormType.lead, weight: .bold))
                        .thingInk(.secondary)
                        .lineLimit(1)
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(Self.countdown(to: coupon.expiresAt, now: context.date))
                            .font(.thingDigits(FormType.value, weight: .bold))
                            .foregroundStyle(ink)
                    }
                }
                Spacer(minLength: 0)
                FormButton(title: state.buttonText ?? String(localized: "去用", comment: "券面右下角：拿出条码给店员扫")) {
                    withAnimation(Motion.move) { shown = true }
                    Haptics.play(.press)
                }
            }
        }
        .overlay {
            if shown {
                codePanel
                    .padding(-ThingCardMetrics.padding)
                    .transition(.move(edge: .bottom))
            }
        }
    }

    /// 白纸上的条码：按券码现做，不是图。
    private var codePanel: some View {
        VStack(alignment: .leading, spacing: Space.pair * 1.5) {
            Spacer(minLength: 0)
            Text(coupon.codeNote ?? String(localized: "给店员扫一下", comment: "券的条码上面：给店员扫"))
                .font(.thingText(FormType.lead, weight: .bold))
                .foregroundStyle(Color.mute)
            Barcode(code: coupon.code).frame(height: FormMetrics.barcode)
            Text(coupon.code).font(.thingDigits(ThingType.fact, weight: .bold)).tracking(1.4).foregroundStyle(Color.inkOnWhite)
            Button(String(localized: "收起", comment: "券的条码收回去")) { withAnimation(Motion.move) { shown = false } }
                .font(.thingText(FormType.lead, weight: .bold))
                .underline()
                .foregroundStyle(Color.mute)
                .buttonStyle(.plain)
        }
        .padding(ThingCardMetrics.padding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
        .background(Color.white)
        .environment(\.colorScheme, .light)
    }

    static func countdown(to end: Date, now: Date) -> String {
        let left = max(Int(end.timeIntervalSince(now)), 0)
        guard left < 86_400 else { return String(localized: "form.coupon.days", defaultValue: "\(left / 86_400) 天", comment: "券还有几天过期") }
        return String(format: "%02d:%02d:%02d", left / 3600, left / 60 % 60, left % 60)
    }
}

/// 按券码现做的 Code 128 条码。
struct Barcode: View {
    let code: String

    var body: some View {
        if let image = Self.image(code) {
            Image(decorative: image, scale: 1).interpolation(.none).resizable()
        }
    }

    static func image(_ code: String) -> CGImage? {
        let filter = CIFilter.code128BarcodeGenerator()
        filter.message = Data(code.filter { !$0.isWhitespace }.utf8)
        filter.quietSpace = 0
        guard let output = filter.outputImage else { return nil }
        return CIContext().createCGImage(output, from: output.extent)
    }
}

// MARK: 2.2.1 要点

/// 并列的几条，每条前一个圆点，跟他有关的那条圆点红。
/// 不编号：要点没有先后，编号会让人以为是第一步第二步。
struct PointsForm: View {
    let points: CardForm.Points
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingOnDark) private var onDark

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: Space.pair + 1) {
                ForEach(Array(points.items.enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                        Text(verbatim: "•")
                            .font(.thingSerif(ThingType.fact))
                            .foregroundStyle(index == points.highlight ? accent : ink.opacity(onDark ? Fill.secondaryOnDark : Fill.strong))
                            .frame(width: Space.row, alignment: .leading)
                        Text(item.text).font(.thingText(FormType.item, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: FormType.item))
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 2.2.3 键值信息

/// 几行属性：左边小灰字，右边衬线的值。有地点放「导航」交给地图。
struct PairsForm: View {
    let pairs: CardForm.Pairs
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: Space.pair) {
                ForEach(Array(pairs.rows.enumerated()), id: \.offset) { _, row in
                    HStack(alignment: .firstTextBaseline) {
                        Text(row.key).font(.thingText(FormType.lead, weight: .bold)).foregroundStyle(Color.mute).lineLimit(1)
                        Spacer(minLength: Space.pair)
                        Text(row.value)
                            .font(.thingSerif(FormType.value))
                            .foregroundStyle(ink)
                            .lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: FormType.value))
                    }
                }
            }
            .padding(.top, Space.pair * 1.5)
            Spacer(minLength: 0)
            if let handoff = pairs.handoff {
                FormFooter(label: state.label) { HandoffButton(handoff: handoff, state: state) }
            } else {
                FormFooter(label: state.label, state: state)
            }
        }
    }
}

// MARK: 2.2.5 待办

/// 大数是还有几件，下面几件事带方框，办完的勾上划掉。卡上不能勾：勾了不记到任何地方，等于假装办成了。
struct TodoForm: View {
    let todo: CardForm.Todo
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        // 一张卡只许一处红：几件都标了急的，只红第一件。
        let firstRed = todo.items.firstIndex(where: \.tagRed)
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            ForEach(Array(todo.items.enumerated()), id: \.offset) { index, item in
                let ticked = item.done
                HStack(spacing: Space.pair * 1.75) {
                    RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
                        .fill(ticked ? ink : .clear)
                        .overlay(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).strokeBorder(ink.opacity(Fill.strong), lineWidth: ticked ? 0 : 1.6))
                        .overlay { if ticked { Image(systemName: "checkmark").font(.glyph(.mini, weight: .heavy)).foregroundStyle(paper) } }
                        .frame(width: FormMetrics.todoBox, height: FormMetrics.todoBox)
                    Text(item.text)
                        .font(.thingText(FormType.item, weight: .heavy))
                        .strikethrough(ticked)
                        .foregroundStyle(ticked ? ink.opacity(Fill.strong) : ink)
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: FormType.item))
                    Spacer(minLength: Space.pair)
                    if let tag = item.tag {
                        Text(tag)
                            .font(.thingText(FormType.note, weight: .bold))
                            .foregroundStyle(ticked ? ink.opacity(Fill.strong) : index == firstRed ? accent : Color.mute)
                            .lineLimit(1)
                    }
                }
                .padding(.vertical, 3)
            }
        }
    }
}

// MARK: 2.3.1 步骤

/// 三步以内的圆圈序号：做完的描边、现在这步实心、没到的灰。「开始」交给 App。
struct StepsForm: View {
    let steps: CardForm.Steps
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: Space.pair + 1) {
                ForEach(Array(steps.steps.enumerated().dropFirst(steps.first).prefix(3)), id: \.offset) { index, step in
                    let current = index == steps.current
                    let done = index < steps.current
                    HStack(spacing: Space.pair * 1.75) {
                        Text("\(index + 1)")
                            .font(.thingText(FormType.note, weight: .heavy))
                            .foregroundStyle(current ? paper : ink.opacity(done ? 1 : Fill.faded))
                            .frame(width: FormMetrics.stepDot, height: FormMetrics.stepDot)
                            .background(Circle().fill(current ? ink : done ? Color.clear : ink.opacity(Fill.subtle)))
                            .overlay(Circle().strokeBorder(ink, lineWidth: done ? 1.5 : 0))
                        Text(step)
                            .font(.thingText(ThingType.button, weight: .heavy))
                            .foregroundStyle(current || done ? ink : ink.opacity(Fill.faded))
                            .lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: ThingType.button))
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            if let handoff = steps.handoff {
                FormFooter(label: state.label, accent: true) { HandoffButton(handoff: handoff, state: state) }
            } else {
                FormFooter(label: state.label, state: state)
            }
        }
    }

    @Environment(\.thingPaper) private var paper
}

// MARK: 2.3.2 时间线

/// 一根竖线串起几件事：过去的划掉、正在的红点、接下来的灰。
struct TimelineForm: View {
    let timeline: CardForm.Timeline
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                ForEach(Array(timeline.events.enumerated()), id: \.offset) { index, event in
                    row(event)
                }
            }
            .padding(.leading, FormMetrics.timelineIndent)
            .background(alignment: .leading) {
                Rectangle().fill(ink.opacity(Fill.hairline * 1.5)).frame(width: 1.5).padding(.vertical, Space.pair * 1.5).padding(.leading, Space.pair)
            }
            .padding(.top, Space.pair * 1.75)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func row(_ event: CardForm.Event) -> some View {
        let now = event.state == .now
        return HStack(alignment: .firstTextBaseline, spacing: Space.pair * 1.5) {
            Text(event.time).font(.thingDigits(FormType.item, weight: .bold))
            Text(event.text).font(.thingText(ThingType.button, weight: .heavy)).lineLimit(1).minimumScaleFactor(ThingType.shrink(from: ThingType.button))
        }
        .strikethrough(event.state == .past)
        .foregroundStyle(now ? ink : ink.opacity(Fill.faded))
        .opacity(event.state == .past ? Fill.soft : 1)
        .overlay(alignment: .leading) {
            Circle()
                .fill(now ? accent : ink.opacity(Fill.strong))
                .frame(width: FormMetrics.timelineDot, height: FormMetrics.timelineDot)
                .background(Circle().fill(accent.opacity(now ? Fill.strong : 0)).padding(-3))
                .offset(x: -FormMetrics.timelineIndent + 1)
        }
    }
}

// MARK: 2.5.5 月历标记

/// 一个月的格子按数据排（周日在前，天数按那个月），圈出几天，今天下划线。
struct MonthForm: View {
    let month: CardForm.Month
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let grid = MonthGrid(year: month.year, month: month.month)
        VStack(spacing: 0) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 1) {
                ForEach(Array(MonthGrid.weekdays.enumerated()), id: \.offset) { _, day in
                    Text(day).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                }
                ForEach(-grid.leading..<0, id: \.self) { _ in Color.clear.frame(height: FormMetrics.calendarDot - 2) }
                ForEach(1...grid.days, id: \.self) { day in cell(day) }
            }
            .padding(.top, Space.pair + 1)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    @ViewBuilder private func cell(_ day: Int) -> some View {
        if let mark = month.marks.first(where: { $0.day == day }) {
            let tint = mark.red ? accent : ink
            Text("\(day)")
                .font(.thingDigits(FormType.tiny, weight: .bold))
                .foregroundStyle(paper)
                .frame(width: FormMetrics.calendarDot, height: FormMetrics.calendarDot)
                .background(Circle().fill(tint))
                .frame(height: FormMetrics.calendarDot - 2)
        } else {
            Text("\(day)")
                .font(.thingDigits(FormType.note, weight: .bold))
                .underline(day == month.today)
                .foregroundStyle(ink)
                .frame(height: FormMetrics.calendarDot - 2)
        }
    }

    @Environment(\.thingPaper) private var paper
}

/// 一个月在格子里怎么排：第一天前空几格、一共几天。
struct MonthGrid {
    let leading: Int
    let days: Int

    init(year: Int, month: Int, calendar: Calendar = Calendar(identifier: .gregorian)) {
        let first = calendar.date(from: DateComponents(year: year, month: month, day: 1)) ?? .now
        leading = calendar.component(.weekday, from: first) - 1
        days = calendar.range(of: .day, in: .month, for: first)?.count ?? 30
    }

    /// 星期的头一个字，周日在前（照手机语言）。
    static var weekdays: [String] { Calendar.current.veryShortStandaloneWeekdaySymbols }
}
