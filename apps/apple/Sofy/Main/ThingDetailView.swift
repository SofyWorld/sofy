import SwiftUI
import SofyCore
import SofyWire

/// 详情：点任何一张卡都进它，就是这张卡展开。先定成五段：
/// 头部是卡放大；标题；引语是 Sofy 的一句话结论；正文只有小节标题一级；尾部放来源（外面的事才有）和相关卡片（长期、回顾有，今天没有）。
/// 现在是空架子：段落齐了，正文先用手里已有的数据（卡的详情报告或内容块、事的节奏和下一步），排法等卡片样子库定。
struct ThingDetailView: View {
    let card: ThingCard
    let related: [ThingCard]
    let stores: HomeStores
    let open: (ThingCard, MainDrawer.Tab) -> Void
    let leave: (@escaping @MainActor () -> Void) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.card) {
                header
                content
                // 有详情报告的，出处在报告末尾已经列了，这里不再列一遍。
                if report == nil, let source {
                    VStack(alignment: .leading, spacing: Space.pair) {
                        Text(String(localized: "thing.source", defaultValue: "来源", comment: "详情页尾部的小标题：这件事是从哪看来的")).sofyText(.eyebrow)
                        Link(source.host() ?? source.absoluteString, destination: source).sofyText(.body)
                    }
                }
                if !related.isEmpty {
                    RelatedThings(cards: related) { open($0, .long) }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        // 滚上去的正文到返回键底下就淡掉，不从按钮后面穿过去。
        .modifier(HubTopFade(ground: .drawer))
        // 在追的事那张卡要对上 long.goals 里的那一件才能改：进来先取一遍（线上 GoalPage 也是进页就取）。
        .task { if case .card(_, let wire) = card.source, wire.isGoal { stores.long.requestGoals() } }
        // 实底，和抽屉的玻璃一样深浅：推进来的一路上后面那页不从详情底下透出来。给导航容器，转场第一帧就实（solidPage）。
        .solidPage()
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    /// 这张卡点开有一篇详情报告：那篇就是这一页的正文。
    private var report: WireCard? {
        if case .card(_, let wire) = card.source, wire.hasReport { wire } else { nil }
    }

    /// 头部。以前是卡放大一张、下面再写一遍标题，标题出现两遍，像一张卡贴在一页字上面。
    /// 有报告的像新闻客户端的正文页：左上角一行小字和一个大标题，卡上的视频做头图，图表交给正文去画。
    /// 卡底的照片不做头图：多是配氛围的。
    /// 引语不再单写一段：报告的第一段就是结论，再写一遍是重复，粗的宋体三四行也太压人。
    /// 没有报告的（在追的事、提醒、成就）卡就是这一页的主角，居中放；卡上已经有标题和那句话，不再写一遍。
    @ViewBuilder
    private var header: some View {
        if report != nil || tracked {
            VStack(alignment: .leading, spacing: Space.inline) {
                if let eyebrow { Text(eyebrow).sofyText(.eyebrow) }
                Text(card.title).sofyText(.pageTitle).fixedSize(horizontal: false, vertical: true)
            }
            if report != nil { DetailHero(face: card.face) }
        } else {
            ThingCardView(card: card, scale: .large)
                .frame(maxWidth: .infinity)
        }
    }

    /// 在看的数（长期里点开的）：卡放大了是一块大半空着的方块，
    /// 改成和报告一样的大标题，数、几块、两周的柱子都在下面画。
    private var tracked: Bool {
        if case .tracked = card.source { true } else { false }
    }

    /// 标题上面那行小字：挂了人写人，有话题写话题；认不出话题（「其他」）就不写，写了等于没写。
    private var eyebrow: String? {
        card.person ?? (card.topic == .other ? nil : card.topic.title)
    }

    /// 正文：按这张卡是哪件事取。
    @ViewBuilder
    private var content: some View {
        switch card.source {
        case .card(let itemId, let wire):
            CardReportBody(card: wire, fallback: wire.blocks, onReply: reply(for: wire))
            if !wire.actions.isEmpty {
                CardActions(card: wire, onReply: reply(for: wire), onEventAdded: { stores.cards.eventAdded(itemId) },
                            onOpenWorld: { _ in })
            }
            // 在追的事那张卡（goal-…）：底下照线上接能改的几格和做完了、删掉。
            if wire.isGoal, let goal = stores.long.goals?.first(where: { "goal-\($0.id)" == wire.key }) {
                GoalEditor(long: stores.long, goalId: goal.id, fallback: goal, leave: { dismiss() })
            }
        case .goal(let goal):
            GoalEditor(long: stores.long, goalId: goal.id, fallback: goal, leave: { dismiss() })
        case .achievement(let achievement):
            goalSections(achievement.goal)
        case .reminder(let reminder):
            HubListCard(separatorInset: Space.card) {
                SofyRow(text: String(localized: "thing.when", defaultValue: "什么时候", comment: "详情页的小节标题：提醒到点的时间"),
                        // 今天 20:00、明天 09:00、周三 20:30，远的才写日子。
                        end: SkillRunsSection.when(reminder.at))
            }
        case .tracked(let tracked):
            ForEach(tracked.metrics) { metric in TrackedFacts(metric: metric) }
        }
    }

    /// 做完了的事（回顾里的成就）的几格：只看不改。还在追的事用 GoalEditor，能改、能做完、能删。
    private func goalSections(_ goal: WireGoal) -> some View {
        HubListCard(separatorInset: Space.card) {
            if let rhythm = goal.rhythm {
                SofyRow(text: String(localized: "thing.rhythm", defaultValue: "节奏", comment: "详情页的小节标题：这件事多久做一次"), end: rhythm)
            }
            if let next = goal.nextStep {
                SofyRow(text: String(localized: "thing.next", defaultValue: "下一步", comment: "详情页的小节标题：这件事下一次做什么"), end: next)
            }
            if let deadline = goal.deadline {
                SofyRow(text: String(localized: "thing.deadline", defaultValue: "截止", comment: "详情页的小节标题：这件事到哪天为止"), end: Self.deadlineText(deadline))
            }
        }
    }

    /// 截止日：后端给的是 写成「12月31日 周四」（线上在追的事那页的写法）。
    private static func deadlineText(_ raw: String) -> String {
        guard let date = Self.isoDay.date(from: raw) else { return raw }
        return date.formatted(.dateTime.month().day().weekday(.abbreviated))
    }

    private static let isoDay: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        return formatter
    }()

    /// 外面的事才有来源：卡上「打开」那个按钮指的网址。
    private var source: URL? {
        guard case .card(_, let wire) = card.source,
              let value = wire.actions.first(where: { $0.verb == .open })?.value else { return nil }
        return URL(string: value)
    }

    /// 在详情里回一句：先收起抽屉回到对话，再发。
    private func reply(for wire: WireCard) -> (String) -> Void {
        { text in leave { stores.chat.reply(text, card: wire.key) } }
    }
}

/// 详情的头图：卡上的视频（封面，点了在应用里看），铺满正文那一栏宽。别的卡没有头图。
private struct DetailHero: View {
    let face: ThingFace?

    var body: some View {
        if case .clip(let clip)? = face?.form?.body {
            // 封面：后端取到了就用；B 站的取不到（412），后端只给 BV 号，手机上按它取（和卡面同一个 BilibiliVideos）。
            // 以前把空的封面路径也当成一张图，取不到就一直是灰底。
            let poster = clip.poster.trimmingCharacters(in: .whitespaces)
            VideoPlate(cover: poster.isEmpty ? nil : WireCard.mediaURLs([poster]).first, bvid: clip.bilibiliCandidates.first,
                       link: URL(string: clip.page ?? clip.url), caption: nil, height: FaceMetrics.hero.detail, ink: Color.ink)
        }
    }
}

/// 在看的一个数点开（「记账 / 记了 2 天 / 记账 38.5」一件事说三遍，「睡眠 384」没单位）：
/// 最近那天的数写明是哪天、带单位，下面是平常的量、那天拆开的几笔，再往下按天列最近两周。卡上已经有的名字和那句话不再写。
private struct TrackedFacts: View {
    let metric: WireMetric

    private var days: [MetricFormat.Point] {
        // 按日子先后，最近的在最右。
        MetricFormat.lastDays(metric, count: 14).filter { $0.value != nil }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.card) {
            if let latest = metric.latest {
                HubListCard(separatorInset: Space.card) {
                    SofyRow(text: MetricFormat.when(metric), end: MetricFormat.text(metric, latest))
                    if let usual = MetricFormat.usualLine(metric) { SofyRow(text: usual) }
                }
            }
            // 最新那天拆成的几块（睡眠分期、一天花在哪几样）：一条按比例分开的横条。全是 0 的（没分期的睡眠）不画。
            let parts = metric.parts.filter { $0.value > 0 }
            if parts.count > 1 {
                let total = parts.map(\.value).reduce(0, +)
                ShareBar(parts: parts.map { ShareBar.Part(label: $0.label, value: $0.value, share: ($0.value / total).formatted(.percent.precision(.fractionLength(0))), note: MetricFormat.text(metric, $0.value)) },
                         lead: parts.indices.max { parts[$0].value < parts[$1].value } ?? 0)
                    .padding(Space.card)
                    .background { CardBackground() }
            }
            // 最近 14 天画成柱子，平常的量一道虚线。
            if days.count > 1 {
                DetailBars(bars: days.map { DetailBars.Bar(label: $0.date.formatted(.dateTime.month(.defaultDigits).day()), value: $0.value ?? 0, text: MetricFormat.barLabel(metric, $0.value ?? 0)) },
                           lead: days.count - 1,
                           usual: metric.usual ?? metric.band.map { ($0.low + $0.high) / 2 },
                           usualText: metric.usual.map { String(localized: "平常 \(MetricFormat.amount(metric, $0))", comment: "%@ 是平常的量") }
                               ?? metric.band.map { MetricFormat.usualRange(metric, $0) })
                    .padding(Space.card)
                    .background { CardBackground() }
            }
        }
    }
}
