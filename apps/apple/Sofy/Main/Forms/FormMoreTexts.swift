import SwiftUI
import SofyCore

// 第二批字的样子：关键词标签 / 排名、状态追踪、分组清单、选择题、分格数字、当前天气、表格。

// MARK: 2.2.2 关键词标签、2.3.3 排名

/// 2.2.2：几个词排成胶囊。2.3.3：前三名一行一个，右边分数，第一名的名次红。
struct TagsForm: View {
    let id: String
    let tags: CardForm.Tags
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Group {
                if id == "2.3.3" { ranked } else { chips }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var chips: some View {
        FlowLayout(spacing: Space.pair + 1) {
            ForEach(Array(tags.items.enumerated()), id: \.offset) { _, tag in
                Text(tag.text)
                    .font(.thingText(FormType.item, weight: .heavy))
                    .foregroundStyle(ink)
                    .padding(.horizontal, Space.inline + 1)
                    .frame(height: FormMetrics.chip + 4)
                    .background(Capsule().fill(ink.opacity(Fill.subtle)))
            }
        }
    }

    private var ranked: some View {
        VStack(alignment: .leading, spacing: Space.pair + 2) {
            ForEach(Array(tags.items.enumerated()), id: \.offset) { index, tag in
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Text("\(index + 1)").font(.thingSerif(FormType.middle))
                        .foregroundStyle(index == (tags.highlight ?? 0) ? accent : ink.opacity(Fill.strong))
                        .frame(width: Space.row + 2, alignment: .leading)
                    Text(tag.text).font(.thingText(FormType.strong, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                    Spacer(minLength: Space.pair)
                    if let score = tag.score { Text(score).font(.thingSerif(FormType.value)).foregroundStyle(ink) }
                }
            }
        }
    }
}

/// 一行排不下就换行（关键词胶囊）。
struct FlowLayout: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: rows.last.map { $0.y + $0.height } ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for row in arrange(subviews, width: bounds.width) {
            var x = bounds.minX
            for index in row.items {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: bounds.minY + row.y), proposal: .unspecified)
                x += size.width + spacing
            }
        }
    }

    private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0; var y: CGFloat = 0 }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [Row] {
        var rows = [Row()]
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(.unspecified)
            let next = rows[rows.count - 1].width + (rows[rows.count - 1].items.isEmpty ? 0 : spacing) + size.width
            if next > width, !rows[rows.count - 1].items.isEmpty {
                let y = rows[rows.count - 1].y + rows[rows.count - 1].height + spacing
                rows.append(Row(y: y))
            }
            let last = rows.count - 1
            rows[last].width += (rows[last].items.isEmpty ? 0 : spacing) + size.width
            rows[last].height = max(rows[last].height, size.height)
            rows[last].items.append(index)
        }
        return rows
    }
}

// MARK: 2.3.5 状态追踪

/// 几站连成一条线：到过的实心、现在这站红圈、没到的空心，下面写站名。
struct TrackerForm: View {
    let stages: [CardForm.Stage]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(stages.enumerated()), id: \.offset) { index, stage in
                    VStack(spacing: Space.pair + 1) {
                        dot(stage)
                            .frame(maxWidth: .infinity)
                            .background(alignment: .center) {
                                HStack(spacing: 0) {
                                    Rectangle().fill(index == 0 ? .clear : ink.opacity(stage.state == .todo ? Fill.regular : 1))
                                    Rectangle().fill(index == stages.count - 1 ? .clear : ink.opacity(stages[index + 1].state == .todo ? Fill.regular : 1))
                                }
                                .frame(height: 2)
                            }
                        Text(stage.name)
                            .font(.thingText(FormType.tiny, weight: .bold))
                            .foregroundStyle(stage.state == .todo ? ink.opacity(Fill.faded) : ink)
                            .lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: FormType.tiny) * 0.95)
                    }
                }
            }
            .padding(.horizontal, -Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    @ViewBuilder private func dot(_ stage: CardForm.Stage) -> some View {
        let side = FormMetrics.timelineDot + 4
        switch stage.state {
        case .done: Circle().fill(ink).frame(width: side, height: side)
        case .now:
            Circle().fill(accent).frame(width: side, height: side)
                .background(Circle().fill(accent.opacity(Fill.strong)).padding(-3))
        case .todo: Circle().strokeBorder(ink.opacity(Fill.strong), lineWidth: 1.5).background(Circle().fill(paper)).frame(width: side, height: side)
        }
    }

    @Environment(\.thingPaper) private var paper
}

// MARK: 2.4.2 分组清单

/// 两组以内的小清单，组名小灰字，每项一个方框，做完的勾上。不在卡上点勾：只勾在手机上、没人记下来，是假的。
struct GroupsForm: View {
    let groups: [CardForm.ItemGroup]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: Space.inline) {
                ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(group.name).font(.thingText(FormType.tiny, weight: .bold)).foregroundStyle(Color.mute)
                        ForEach(Array(group.items.enumerated()), id: \.offset) { _, item in
                            let done = item.done
                            HStack(spacing: Space.pair + 1) {
                                RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                                    .fill(done ? ink : .clear)
                                    .overlay(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous).strokeBorder(ink.opacity(Fill.strong), lineWidth: done ? 0 : 1.4))
                                    .overlay { if done { Image(systemName: "checkmark").font(.glyph(.mini, weight: .heavy)).foregroundStyle(paper).scaleEffect(0.8) } }
                                    .frame(width: FormMetrics.todoBox - 2, height: FormMetrics.todoBox - 2)
                                Text(item.text).font(.thingText(FormType.note, weight: .heavy)).strikethrough(done)
                                    .foregroundStyle(done ? ink.opacity(Fill.strong) : ink).lineLimit(1)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 2.5.4 选择题

/// 几个选项两两一排。选对变黑，选错描红；左下角说对没对。再点同一个撤回重答。
struct ChoiceForm: View {
    let choice: CardForm.Choice
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.pair + 1), GridItem(.flexible())], spacing: Space.pair + 1) {
                ForEach(Array(choice.options.enumerated()), id: \.offset) { index, option in
                    let right = index == choice.answer
                    let chosen = picked == index
                    Text(option)
                        .font(.thingText(ThingType.button, weight: .heavy))
                        .foregroundStyle(chosen && right ? paper : ink)
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: ThingType.button))
                        .frame(maxWidth: .infinity)
                        .frame(height: ThingCardMetrics.button + 2)
                        .background(Capsule().fill(chosen && right ? ink : ink.opacity(Fill.subtle)))
                        .overlay(Capsule().strokeBorder(accent, lineWidth: chosen && !right ? 1.5 : 0))
                        .modifier(WrongShake(times: chosen && !right ? 1 : 0))
                        .onTapGesture { answer(index) }
                }
            }
            FormFooter(label: state.label, state: state).padding(.top, Space.pair)
        }
    }

    private func answer(_ index: Int) {
        let same = picked == index
        withAnimation(Motion.small) { picked = same ? nil : index }
        let right = index == choice.answer
        Haptics.play(right ? .success : .warning)
        let note = right ? choice.rightText ?? String(localized: "对了", comment: "选择题卡：选对了")
                         : choice.wrongText ?? String(localized: "不是这个", comment: "选择题卡：选错了")
        state.toggle(note, same: same)
    }
}

/// 选错时左右晃一下。
private struct WrongShake: GeometryEffect {
    var times: CGFloat
    var animatableData: CGFloat {
        get { times }
        set { times = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: 3 * sin(times * .pi * 4), y: 0))
    }
}

// MARK: 2.1.6 分格数字

/// 大数（标题）是还有几天，下面一行是哪天。
struct CountdownForm: View {
    let countdown: CardForm.Countdown
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 2) {
                ForEach(Array(String(countdown.days(from: .now)).enumerated()), id: \.offset) { _, digit in
                    Text(String(digit))
                        .font(.thingDigits(FormType.middle - 3, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 19, height: 28)
                        .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(Color.inkOnWhite.opacity(Fill.soft)))
                        .overlay(Rectangle().fill(.black.opacity(Fill.faded)).frame(height: 1))
                }
            }
            .padding(.top, Space.pair)
            if let date = countdown.dateText {
                Text(date).font(.thingText(FormType.lead, weight: .bold)).thingInk(.secondary).padding(.top, Space.pair)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.2.7 当前天气

/// 今天的天气：一个记号、大大的温度、一两行说明。
struct WeatherForm: View {
    let weather: CardForm.Weather
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        let sky = weather.today
        VStack(alignment: .leading, spacing: 0) {
            // 地点和天在卡框左上角的标题里；下面一行天气图标、气温，一句今天或明天怎么样。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: Space.inline) {
                Image(systemName: Self.symbol(sky.icon)).symbolRenderingMode(.hierarchical).font(.glyph(.xlarge, weight: .semibold)).foregroundStyle(ink)
                Text(sky.value).font(.thingSerif(FormType.code)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.code))
                Spacer(minLength: 0)
                Text(String(localized: "今天", comment: "天气卡：今天"))
                    .font(.thingText(FormType.lead, weight: .bold))
                    .thingInk(.secondary)
            }
            Text(sky.text).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).lineLimit(1).padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    static func symbol(_ icon: CardForm.Sky.Icon) -> String {
        switch icon {
        case .sun: "sun.max.fill"
        case .cloud: "cloud.fill"
        case .rain: "cloud.rain.fill"
        case .snow: "cloud.snow.fill"
        case .wind: "wind"
        case .fog: "cloud.fog.fill"
        case .moon: "moon.fill"
        }
    }
}

// MARK: 1.7.1 表格

/// 几列几行的小格子：表头小灰字，今天那一列底色深一点。
struct TableForm: View {
    let table: CardForm.Table
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(spacing: 0) {
            Grid(horizontalSpacing: 3, verticalSpacing: 3) {
                GridRow {
                    if !table.rowNames.isEmpty { Color.clear.gridCellUnsizedAxes([.horizontal, .vertical]) }
                    ForEach(Array(table.columns.enumerated()), id: \.offset) { index, column in
                        Text(column).font(.thingText(FormType.tiny, weight: .bold))
                            .foregroundStyle(index == table.highlightColumn ? ink : ink.opacity(Fill.faded))
                    }
                }
                ForEach(Array(table.rows.enumerated()), id: \.offset) { rowIndex, row in
                    GridRow {
                        if table.rowNames.indices.contains(rowIndex) {
                            Text(table.rowNames[rowIndex]).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.secondary)
                        }
                        ForEach(Array(row.enumerated()), id: \.offset) { columnIndex, cell in
                            cellView(cell, column: columnIndex)
                        }
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func cellView(_ cell: CardForm.Cell, column: Int) -> some View {
        let lit = column == table.highlightColumn
        return Text(cell.glyph)
            .font(.thingText(FormType.note, weight: .heavy))
            .foregroundStyle(ink)
            .frame(maxWidth: .infinity)
            .frame(height: FormMetrics.stepDot + 2)
            .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
                .fill(cell.glyph.isEmpty ? ink.opacity(Fill.subtle / 2) : ink.opacity(lit ? Fill.regular : Fill.subtle)))
    }
}
