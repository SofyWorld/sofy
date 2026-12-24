import SwiftUI
import SofyCore

// 第三批字的样子：竖排文字、缩进目录、对照表、二选一两栏、优缺点两列、文件卡、排队取号。

// MARK: 2.1.5 竖排文字

/// 两句短的古典文字竖着排，从右往左读，作者竖排在左下。
struct VerticalForm: View {
    let vertical: CardForm.Vertical
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 标题在卡框左上角，竖排的字按剩下的高度挑字号：放得下 23 就 23，放不下一档档往下。
            // 几档写成固定的几个子视图：ViewThatFits 里放 ForEach 会撞 SwiftUI 的断言闪退（柱子卡就是这样崩的）。
            ViewThatFits(in: .vertical) {
                lines(FormType.quote)
                lines(FormType.title)
                lines(FormType.value)
                lines(FormType.item)
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .padding(.top, ThingCardMetrics.gap)
            FormFooter(label: state.label, state: state)
        }
    }

    private func lines(_ size: CGFloat) -> some View {
        HStack(alignment: .top, spacing: Space.pair) {
            Spacer(minLength: 0)
            // 竖排的作者在最左，往下贴底。
            column(vertical.author, size: FormType.tiny, spacing: 2)
                .thingInk(.secondary)
                .frame(maxHeight: .infinity, alignment: .bottom)
                .padding(.bottom, Space.pair)
            ForEach(Array(vertical.lines.enumerated()).reversed(), id: \.offset) { _, line in
                column(line, size: size, spacing: 1)
                    .foregroundStyle(ink)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(line)
            }
        }
    }

    /// 一列竖排：一个字占一个字高（竖排不要行距，样张 5 个字正好 120 高）。
    private func column(_ text: String, size: CGFloat, spacing: CGFloat) -> some View {
        VStack(spacing: spacing) {
            ForEach(Array(text.enumerated()), id: \.offset) { _, character in
                Text(String(character)).font(.thingSerif(size)).frame(height: size)
            }
        }
        .fixedSize()
    }
}

// MARK: 2.4.1 缩进目录

/// 一级条目一行，下面缩进一条小节，读到的那条前面一个红点。
struct OutlineForm: View {
    let sections: [CardForm.Section]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 1) {
                ForEach(Array(sections.enumerated()), id: \.offset) { _, section in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(section.title).font(.thingSerif(FormType.item)).foregroundStyle(ink).lineLimit(1)
                        ForEach(Array(section.children.prefix(1).enumerated()), id: \.offset) { _, child in
                            Text(section.current ? "● \(child)" : child)
                                .font(.thingText(FormType.lead, weight: .bold))
                                .foregroundStyle(section.current ? accent : ink.opacity(Fill.faded))
                                .lineLimit(1)
                                .padding(.leading, Space.row + 2)
                        }
                    }
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 2.5.1 对照表

/// 两三样东西的几项参数排成表，推荐那一列占优的格子红字。
struct CompareForm: View {
    let compare: CardForm.Compare
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private var marked: Int? { compare.recommended }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Grid(alignment: .center, horizontalSpacing: Space.pair, verticalSpacing: 0) {
                GridRow {
                    Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                    ForEach(Array(compare.columns.enumerated()), id: \.offset) { index, column in
                        Text(column.short)
                            .font(.thingDigits(FormType.strong, weight: .black))
                            .foregroundStyle(index == marked ? accent : ink.opacity(Fill.strong))
                            .frame(maxWidth: .infinity)
                            .padding(.bottom, 2)
                    }
                }
                ForEach(Array(compare.rows.enumerated()), id: \.offset) { _, row in
                    Divider().overlay(ink.opacity(Fill.hairline))
                    GridRow {
                        Text(row.label)
                            .font(.thingText(FormType.lead, weight: .bold))
                            .thingInk(.tertiary)
                            .lineLimit(1)
                            .gridColumnAlignment(.leading)
                        ForEach(Array(row.values.enumerated()), id: \.offset) { index, value in
                            Text(value)
                                .font(.thingDigits(FormType.lead, weight: .heavy))
                                .foregroundStyle(index == marked && row.better == index ? accent : ink)
                                .lineLimit(1)
                                .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 1)
                        }
                    }
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 2.5.2 二选一两栏

/// 两个价钱并排，中间一个「或」，推荐那边实心。右下角交给真的设置去改（有链接时）。
struct OptionsForm: View {
    let options: CardForm.Options
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair) {
                ForEach(Array(options.options.enumerated()), id: \.offset) { index, option in
                    if index > 0 {
                        Text(String(localized: "或", comment: "二选一两栏中间：两个里挑一个"))
                            .font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                    }
                    let on = index == options.recommended
                    VStack(alignment: .leading, spacing: 2) {
                        Text(option.price).font(.thingDigits(FormType.middle, weight: .bold)).lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.middle))
                        Text(option.caption).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary).lineLimit(1)
                            .minimumScaleFactor(ThingType.shrink(from: FormType.tiny))
                    }
                    .foregroundStyle(on ? paper : ink)
                    .padding(.horizontal, Space.inline)
                    .padding(.vertical, Space.pair + 2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(on ? ink : .clear))
                    .overlay(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).strokeBorder(on ? Color.clear : ink.opacity(Fill.regular), lineWidth: 1.5))
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let handoff = options.handoff { HandoffButton(handoff: handoff, state: state) } else { FormCorner(state: state) }
            }
        }
    }
}

// MARK: 2.5.3 优缺点两列

/// 左边好处、右边坏处（「−」号红）。
struct ProsConsForm: View {
    let prosCons: CardForm.ProsCons
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: Space.pair + 2) {
                side(sign: "+", items: prosCons.pros, red: false)
                side(sign: "−", items: prosCons.cons, red: true)
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func side(sign: String, items: [String], red: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(sign).font(.thingText(FormType.strong, weight: .heavy)).foregroundStyle(red ? accent : ink)
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                Text(item)
                    .font(.thingText(FormType.lead, weight: .heavy))
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
            }
        }
        .padding(.horizontal, Space.pair + 2)
        .padding(.top, Space.pair - 1)
        .padding(.bottom, Space.pair)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(ink.opacity(Fill.subtle)))
    }
}

// MARK: 2.1.9 文件卡

/// 一块浅底上一个文件图标（印着类型）、文件名、页数和大小。左下角红字说指出的那处问题，右下角交给文件 App 打开。
struct FileForm: View {
    let file: CardForm.FileItem
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.inline + 1) {
                FileIcon(type: file.type)
                    .frame(width: FormMetrics.fileIcon.width, height: FormMetrics.fileIcon.height)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.name).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(2)
                    if let meta { Text(meta).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).lineLimit(1) }
                }
                Spacer(minLength: 0)
            }
            .padding(Space.inline + 1)
            .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(ink.opacity(Fill.subtle)))
            Spacer(minLength: 0)
            FormFooter(label: state.label, accent: state.note == nil, lines: 2) {
                HandoffButton(handoff: file.handoff, state: state)
            }
        }
    }

    /// 「12 页，2.4 MB」：有几样写几样。
    private var meta: String? {
        let pages = file.pages.map { String(localized: "form.file.pages", defaultValue: "\($0) 页", comment: "文件卡：这份文件几页") }
        let parts = [pages, file.size].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: String(localized: "，", comment: "文件卡里页数和大小之间的逗号"))
    }
}

/// 文件图标：右上折角的一页纸，下半印着类型（PDF）。
private struct FileIcon: View {
    let type: String
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        GeometryReader { proxy in
            let fold = proxy.size.width * 0.28
            ZStack(alignment: .bottom) {
                FileOutline(fold: fold).fill(ink)
                Path { path in
                    path.move(to: CGPoint(x: proxy.size.width - fold, y: 0))
                    path.addLine(to: CGPoint(x: proxy.size.width - fold, y: fold))
                    path.addLine(to: CGPoint(x: proxy.size.width, y: fold))
                    path.closeSubpath()
                }
                .fill(paper.opacity(Fill.faded))
                Text(type.uppercased())
                    .font(.thingText(FormType.tiny, weight: .black))
                    .foregroundStyle(paper)
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.tiny))
                    .padding(.bottom, proxy.size.height * 0.18)
            }
        }
        .accessibilityHidden(true)
    }
}

private struct FileOutline: Shape {
    let fold: CGFloat

    func path(in rect: CGRect) -> Path {
        let corner = Radius.bar
        return Path { path in
            path.move(to: CGPoint(x: rect.minX + corner, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX - fold, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + fold))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - corner))
            path.addQuadCurve(to: CGPoint(x: rect.maxX - corner, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX + corner, y: rect.maxY))
            path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - corner), control: CGPoint(x: rect.minX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + corner))
            path.addQuadCurve(to: CGPoint(x: rect.minX + corner, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
            path.closeSubpath()
        }
    }
}

// MARK: 2.1.12 排队取号

/// 上面一行小字，一个大号码，下面「前面还有 6 桌、约 25 分钟」（还有几桌那个数红底）。
/// 有预计等多久时，右下角「提醒我」按排队速度估一个钟点到点提醒（剩 2 桌时叫你）；再点取消。
struct QueueForm: View {
    let queue: CardForm.Queue
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 哪家、还要等多久在卡框的标题里；下面号码大字，旁边前面还有几桌、约几分钟。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: Space.inline) {
                Text(queue.number)
                    .font(.thingDigits(FormType.gauge, weight: .bold))
                    .tracking(-FormType.gauge * 0.03)
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.gauge))
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: Space.pair) {
                        Text(String(localized: "前面还有", comment: "排队取号：前面还有几桌，后面跟数"))
                        Text("\(queue.ahead)")
                            .font(.thingText(FormType.item, weight: .heavy))
                            .foregroundStyle(accent == ink ? paper : Color.white)
                            .padding(.horizontal, Space.pair)
                            .frame(minWidth: Space.row + 4)
                            .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(accent == ink ? ink : accent))
                        Text(queue.aheadUnit)
                    }
                    if let wait = queue.waitMinutes {
                        Text(String(localized: "form.queue.wait", defaultValue: "约 \(wait) 分钟", comment: "排队取号：预计还要等几分钟"))
                    }
                }
                .font(.thingText(FormType.lead, weight: .heavy))
                .foregroundStyle(ink)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let handoff { HandoffButton(handoff: handoff, state: state) } else { FormCorner(state: state) }
            }
        }
    }

    /// 剩 remindAtAhead 个时提醒：按预计等的分钟数平摊到每一个，估出那一刻。没有预计等多久就不给按钮（不假装能叫你）。
    private var handoff: CardForm.Handoff? {
        guard let wait = queue.waitMinutes, queue.ahead > 0 else { return nil }
        let at = max(queue.remindAtAhead ?? 0, 0)
        guard at < queue.ahead else { return nil }
        let minutes = Double(wait) * Double(queue.ahead - at) / Double(queue.ahead)
        let done = String(localized: "form.queue.remind", defaultValue: "剩 \(at) \(queue.aheadUnit)时叫你", comment: "排队取号设好提醒后左下角：剩几桌时提醒")
        return CardForm.Handoff(kind: .remind, text: "", at: .now.addingTimeInterval(minutes * 60), doneLabel: done)
    }
}
