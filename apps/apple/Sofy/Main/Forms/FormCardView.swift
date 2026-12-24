import SwiftUI
import SofyCore
import SofyWire
import UserNotifications
import SofyLog
import os

private let formLog = Logger.sofy("card-form")

/// 有样子的卡的标题、内容和最下面一行（底、圆角、置顶点还是 ThingFaceView 画）。
/// 样子按 body 选版式（FormCharts、FormTexts、FormMedia 里几种可复用的版式，靠编号微调），点卡就看细节。
/// 版式里只留真做事的：播放、交给别的 App 或设备、答题、按住拖着读数（改左下角那句和标题：note、heading），不假装事情办成了。
struct FormCardView: View {
    let form: CardForm
    let context: FormContext
    /// 点按时左下角换成的那句；nil 是原来的为什么今天给你看。
    @State private var note: String?
    /// 点按时标题换成的样子（点一根柱子大数换成那期）；nil 是原来的标题。
    @State private var heading: ThingFace.Title?
    @Environment(\.thingInk) private var ink

    var body: some View {
        let state = FormState(note: $note, heading: $heading, context: context, buttonText: form.buttonText)
        Group {
            if case .coupon(let coupon) = form.body {
                // 券翻出来的条码盖住整张卡（连标题），所以标题由券自己排。
                CouponForm(coupon: coupon, state: state, title: heading ?? context.title)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    ThingTitleView(title: heading ?? context.title, large: context.large, maxLines: 2)
                    if let note = context.note {
                        // 填满检查放进来的那句补充：内容下半截空着时才有（ThingFace.fitted）。
                        content(state)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(note)
                            .font(.thingText(ThingType.body, weight: .medium))
                            .thingInk(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.top, ThingCardMetrics.gap)
                        Spacer(minLength: 0)
                    } else {
                        content(state)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func content(_ state: FormState) -> some View {
        switch form.body {
        case .spark(let spark): SparkForm(spark: spark, state: state)
        case .ring(let ring):
            if form.id == "1.1.5" { CupsForm(ring: ring, state: state) } else { RingForm(ring: ring, state: state) }
        case .progress(let progress): ProgressForm(progress: progress, state: state)
        case .columns(let columns): ColumnsForm(columns: columns, state: state)
        case .bars(let bars): BarsForm(bars: bars, state: state)
        case .ranking(let ranking): RankingForm(ranking: ranking, state: state)
        case .checkin(let checkin): CheckinForm(checkin: checkin, state: state)
        case .places(let places): PlacesForm(places: places, state: state)
        case .headline(let headline): HeadlineForm(headline: headline, state: state)
        case .figure(let figure): FigureForm(figure: figure, state: state)
        case .word(let word): WordForm(word: word, state: state)
        case .quote(let quote): QuoteForm(quote: quote, state: state)
        case .coupon: EmptyView()
        case .points(let points): PointsForm(points: points, state: state)
        case .pairs(let pairs): PairsForm(pairs: pairs, state: state)
        case .todo(let todo): TodoForm(todo: todo, state: state)
        case .steps(let steps): StepsForm(steps: steps, state: state)
        case .timeline(let timeline): TimelineForm(timeline: timeline, state: state)
        case .month(let month): MonthForm(month: month, state: state)
        case .photo(let photo): PhotoForm(photo: photo, state: state)
        case .clip(let clip):
            if clip.isEmbed { EmbedClipForm(clip: clip, state: state) } else { ClipForm(clip: clip, state: state) }
        case .episode(let episode): EpisodeForm(episode: episode, state: state)
        case .entry(let entry): EntryForm(entry: entry, state: state)
        case .line(let line): LineForm(line: line, state: state)
        case .rings(let rings): RingsForm(rings: rings, state: state)
        case .meters(let meters): MetersForm(id: form.id, meters: meters, state: state)
        case .donut(let donut): DonutForm(donut: donut, state: state)
        case .tags(let tags): TagsForm(id: form.id, tags: tags, state: state)
        case .tracker(let stages): TrackerForm(stages: stages, state: state)
        case .groups(let groups): GroupsForm(groups: groups, state: state)
        case .choice(let choice): ChoiceForm(choice: choice, state: state)
        case .countdown(let countdown): CountdownForm(countdown: countdown, state: state)
        case .weather(let weather): WeatherForm(weather: weather, state: state)
        case .table(let table): TableForm(table: table, state: state)
        case .minis(let minis): MinisForm(id: form.id, minis: minis, state: state)
        case .cutout(let object): CutoutForm(object: object, state: state)
        case .scale(let scale): ScaleForm(scale: scale, state: state)
        case .arc(let arc): ArcForm(arc: arc, state: state)
        case .moon(let moon): MoonForm(moon: moon, state: state)
        case .radar(let radar): RadarForm(radar: radar, state: state)
        case .clocks(let clocks): ClocksForm(clocks: clocks, state: state)
        case .waterfall(let waterfall): WaterfallForm(waterfall: waterfall, state: state)
        case .ranks(let ranks): RanksForm(ranks: ranks, state: state)
        case .hundred(let hundred): HundredForm(hundred: hundred, state: state)
        case .outline(let sections): OutlineForm(sections: sections, state: state)
        case .compare(let compare): CompareForm(compare: compare, state: state)
        case .options(let options): OptionsForm(options: options, state: state)
        case .proscons(let prosCons): ProsConsForm(prosCons: prosCons, state: state)
        case .file(let file): FileForm(file: file, state: state)
        case .queue(let queue): QueueForm(queue: queue, state: state)
        case .vertical(let vertical): VerticalForm(vertical: vertical, state: state)
        case .more(let more): MoreFormView(more: more, state: state)
        }
    }
}

/// 卡外面给样子的东西：卡的标题、左下角原来那句、卡上原有的按钮。
struct FormContext {
    let title: ThingFace.Title
    let why: String?
    let corner: ThingFace.Corner
    let onAction: ((ThingAction) -> Bool)?
    let large: Bool
    /// 这张卡的名字：提醒的标识、读屏。
    let name: String
    /// 内容下面补的那句（填满检查放进来的），nil 是不补。
    var note: String?
}

/// 版式改得动的那几样：左下角、标题，和卡外面的东西。
@MainActor
struct FormState {
    @Binding var note: String?
    @Binding var heading: ThingFace.Title?
    let context: FormContext
    /// 信封里按钮上的字。
    let buttonText: String?

    /// 左下角现在写什么。
    var label: String? { note ?? context.why }

    /// 答题、分段视频：左下角换成这一项的话，再点同一项回原样。
    func toggle(_ next: String?, heading nextHeading: ThingFace.Title? = nil, same: Bool) {
        withAnimation(Motion.small) {
            note = same ? nil : next
            heading = same ? nil : nextHeading
        }
        Haptics.play(.select)
    }

    func reset() {
        guard note != nil || heading != nil else { return }
        withAnimation(Motion.small) {
            note = nil
            heading = nil
        }
    }
}

// MARK: 最下面一行

/// 最下面一行：左下角一句，右边一个按钮（样子自己的，或卡上原有的）。
struct FormFooter<Trailing: View>: View {
    let label: String?
    /// 左下角是这张卡唯一的红（「能退 1,260」）。
    var accent = false
    var lines = 1
    @ViewBuilder var trailing: Trailing
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var red
    @Environment(\.thingOnDark) private var onDark

    var body: some View {
        HStack(alignment: .bottom, spacing: Space.pair * 1.5) {
            if let label, lines > 1 {
                // 照片上的两行：换行放，缩到 9.5 为止。
                Text(label)
                    .font(.thingText(FormType.lead, weight: .bold))
                    .foregroundStyle(accent ? red : ink.opacity(InkLevel.secondary.thingAlpha(onDark: onDark)))
                    .lineLimit(lines)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                    .fixedSize(horizontal: false, vertical: true)
                    .layoutPriority(1)
            } else if let label {
                // 放不下就不放（缩到 9.5 还放不下也不截成省略号）。
                ViewThatFits(in: .horizontal) {
                    Text(label)
                        .font(.thingText(FormType.lead, weight: .bold))
                        .foregroundStyle(accent ? red : ink.opacity(InkLevel.secondary.thingAlpha(onDark: onDark)))
                        .lineLimit(lines)
                        .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                        .fixedSize(horizontal: lines == 1, vertical: false)
                        .contentTransition(.opacity)
                    Color.clear.frame(width: 0, height: 0)
                }
                .layoutPriority(1)
            }
            Spacer(minLength: 0)
            trailing
        }
        .frame(minHeight: ThingCardMetrics.button, alignment: .bottom)
    }
}

extension FormFooter where Trailing == FormCorner {
    /// 右边放卡上原有的按钮（没有就空着）。
    init(label: String?, accent: Bool = false, state: FormState) {
        self.init(label: label, accent: accent) { FormCorner(state: state) }
    }
}

/// 卡上原有的按钮（对话里给的动作），走和别处一样的 ThingActionRoute。
struct FormCorner: View {
    let state: FormState
    @State private var done = false
    @Environment(\.thingObjectBare) private var objectBare

    var body: some View {
        if case .action(let action) = state.context.corner {
            FormButton(title: done ? String(localized: "办好了", comment: "事卡右下角的按钮点过以后：事办完了") : action.title, done: done) {
                guard let onAction = state.context.onAction, !done else { return }
                if onAction(action) { withAnimation(Motion.quick) { done = true } }
            }
            .allowsHitTesting(state.context.onAction != nil)
        } else if case .sticker(let name) = state.context.corner, let name = ClayObject.corner(name, title: state.context.name) {
            // 右下角没有按钮：这张卡的黏土物件。
            NamedClayObjectView(name: name, size: ThingCardMetrics.sticker, bare: objectBare)
                .frame(width: ThingCardMetrics.sticker, height: ThingCardMetrics.sticker)
                .accessibilityHidden(true)
        }
    }
}

/// 样子里的按钮：高 26 的胶囊，底上的字色做底；办完是描边加勾（README「Button」）。
struct FormButton: View {
    let title: String
    var done = false
    var glyph: String?
    let action: () -> Void
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        Button(action: action) {
            HStack(spacing: Space.pair) {
                if let glyph { Image(systemName: glyph).font(.glyph(.mini, weight: .bold)) }
                Text(title)
                    .font(.thingText(ThingType.button, weight: .heavy))
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: ThingType.button))
                    .contentTransition(.opacity)
            }
            .padding(.horizontal, Space.row)
            .frame(height: ThingCardMetrics.button)
            .foregroundStyle(done ? ink : paper)
            .background(Capsule().fill(done ? Color.clear : ink))
            .overlay(Capsule().strokeBorder(ink, lineWidth: done ? 1.5 : 0))
        }
        .buttonStyle(PressableStyle())
        .fixedSize()
    }
}

// MARK: 去办

/// 去办：交给真的 App 或设备。交出去以后按钮写交出去了（已提醒、已打开），再点撤回（提醒删掉；打开过的 App 收不回，只是按钮回原样）。
struct HandoffButton: View {
    let handoff: CardForm.Handoff
    let state: FormState
    /// 这种样子自己的按钮字和完成态（「去收」「已打开微信」）；nil 按交出去的种类写。
    var label: String?
    var doneLabel: String?
    @State private var handed = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        FormButton(title: handed ? doneLabel ?? doneText : state.buttonText ?? label ?? title, done: handed) {
            Task { await toggle() }
        }
    }

    private var title: String {
        switch handoff.kind {
        case .remind: String(localized: "提醒我", comment: "卡片右下角：到点提醒他")
        case .navigate: String(localized: "导航", comment: "卡片右下角：交给地图导航过去")
        case .save: String(localized: "存到行程", comment: "卡片右下角：放进手机日历")
        case .call: String(localized: "打电话", comment: "卡片右下角：交给电话")
        case .share: String(localized: "叫朋友", comment: "卡片右下角：分享给朋友")
        case .open, .checkin: String(localized: "打开", comment: "卡片右下角：交给别的 App 去办")
        }
    }

    private var doneText: String {
        switch handoff.kind {
        case .remind: String(localized: "已提醒", comment: "卡片右下角的按钮点过：提醒设好了")
        case .navigate: String(localized: "已打开地图", comment: "卡片右下角的按钮点过：交给地图了")
        case .save: String(localized: "已存", comment: "卡片右下角的按钮点过：放进日历了")
        case .share: String(localized: "已分享", comment: "卡片右下角的按钮点过：分享出去了")
        case .open, .checkin, .call: String(localized: "已打开", comment: "卡片右下角的按钮点过：交给别的 App 了")
        }
    }

    @MainActor private func toggle() async {
        if handed {
            if handoff.kind == .remind { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [reminderID]) }
            withAnimation(Motion.small) { handed = false; state.note = nil }
            return
        }
        guard await handOff() else { return }
        Haptics.play(.success)
        withAnimation(Motion.small) {
            handed = true
            state.note = handoff.doneLabel ?? doneLabel ?? doneText
        }
    }

    private var reminderID: String { "form-remind-\(state.context.name)" }

    /// 真的交出去了才算（没给权限、没有链接都不算）。
    @MainActor private func handOff() async -> Bool {
        switch handoff.kind {
        case .remind:
            guard let at = handoff.at, at > .now else { return false }
            let center = UNUserNotificationCenter.current()
            do {
                guard try await center.requestAuthorization(options: [.alert, .sound]) else { return false }
                let content = UNMutableNotificationContent()
                content.title = state.context.name
                content.sound = .default
                let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: at)
                try await center.add(UNNotificationRequest(identifier: reminderID, content: content,
                                                           trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
                return true
            } catch {
                formLog.error("card reminder not scheduled: \(error.logReason, privacy: .public)")
                return false
            }
        case .navigate:
            guard let place = handoff.place, let url = MapsLink.directions(to: place, name: handoff.placeName) else { return false }
            openURL(url)
            return true
        case .open, .checkin, .call, .save, .share:
            guard let link = handoff.url, let url = URL(string: link) else { return false }
            openURL(url)
            return true
        }
    }
}

/// 交给苹果地图的链接。
enum MapsLink {
    static func directions(to place: CardForm.Coordinate, name: String?) -> URL? {
        var parts = URLComponents(string: "maps://")
        parts?.queryItems = [URLQueryItem(name: "daddr", value: "\(place.lat),\(place.lng)")] + (name.map { [URLQueryItem(name: "q", value: $0)] } ?? [])
        return parts?.url
    }
}

// MARK: 数怎么写

extension CardForm.NumberFormat {
    func text(_ value: Double, unit: String? = nil) -> String {
        switch self {
        case .money: "¥" + Self.money(value)
        case .decimal: value.formatted(.number.precision(.fractionLength(1)))
        case .percent: value.formatted(.number.precision(.fractionLength(0))) + "%"
        case .integer, .time: value.formatted(.number.precision(.fractionLength(0))) + (unit.map { " \($0)" } ?? "")
        }
    }

    /// 只要数，货币符号单独排小号（「¥」比数小一号）。
    func digits(_ value: Double) -> String {
        switch self {
        case .decimal: value.formatted(.number.precision(.fractionLength(1)))
        case .money: Self.money(value)
        default: value.formatted(.number.precision(.fractionLength(0)))
        }
    }

    /// 钱照原值写，最多两位小数、去掉末尾的 0。和长期页同一个写法。
    private static func money(_ value: Double) -> String {
        MetricFormat.amount(value)
    }
}

/// 几秒写成「6:12」。
func clockText(_ seconds: Double) -> String {
    let whole = max(Int(seconds.rounded()), 0)
    return String(format: "%d:%02d", whole / 60, whole % 60)
}

/// 卡的外形：圆角方卡；券面在左右边正中各咬掉一个半圆（library.html 的 .nq）。偶奇填充，咬掉的圆是空的。
struct CardOutline: Shape {
    let notched: Bool

    func path(in rect: CGRect) -> Path {
        var path = Path(roundedRect: rect, cornerRadius: ThingCardMetrics.radius, style: .continuous)
        guard notched else { return path }
        let bite = FormMetrics.ticketNotch
        for x in [rect.minX, rect.maxX] {
            path.addEllipse(in: CGRect(x: x - bite, y: rect.midY - bite, width: bite * 2, height: bite * 2))
        }
        return path
    }
}

// MARK: 3.1.3 物件当主角

/// 这件事的黏土物件放大铺在卡中间，标题在上、左下角一句话（3.1.3 抠出来的物件的版式，拿 App 画的黏土物件代替抠图）。
/// 右下角是卡上原有的按钮（去办），没有就空着。
struct CutoutForm: View {
    let object: String?
    let state: FormState

    var body: some View {
        VStack(spacing: 0) {
            if let object, object.contains("/"), let url = WireCard.mediaURLs([object]).first {
                // 后端照模板找来的抠图（3.1.3 的 image）：居中完整显示，带一点投影，像放在桌上。
                let side = state.context.large ? ThingCardMetrics.object.large * 1.6 : ThingCardMetrics.object.tile * 1.4
                CollageImage(url: url, fit: true)
                    .frame(width: side, height: side)
                    .shadow(color: .black.opacity(Fill.faded), radius: Space.inline, y: Space.pair)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .layoutPriority(-1)
                    .accessibilityHidden(true)
            } else if let name = ClayObject.corner(object, title: state.context.name) {
                let side = state.context.large ? ThingCardMetrics.object.large * 1.4 : ThingCardMetrics.object.tile * 1.25
                NamedClayObjectView(name: name, size: side, bare: true)
                    .frame(width: side, height: side)
                    .rotationEffect(.degrees(-6))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .layoutPriority(-1)
                    .accessibilityHidden(true)
            } else {
                Spacer(minLength: 0)
            }
            FormFooter(label: state.label, state: state)
        }
    }
}
