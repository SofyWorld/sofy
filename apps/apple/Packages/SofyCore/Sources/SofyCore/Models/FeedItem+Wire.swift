import Foundation
import SofyWire

// 后端传来的条目映射成对话流里的 FeedItem。第一版的日程、计划、整理按卡片规范换成一张卡，换的时候要几句给人看的字，
// 由 App 照手机语言给（StoreWords）。

extension FeedItem {
    public init(wire: WireItem, words: StoreWords) {
        self.init(id: wire.id, kind: Self.kind(for: wire.body, words: words))
        if case .user(_, let clientId, let images, let files, let reaction, let voiceSeconds) = wire.body {
            photos = images.map { FeedPhoto(remoteId: $0.id, local: nil, width: $0.width, height: $0.height) }
            self.files = files
            self.reaction = reaction
            voice = voiceSeconds.map { VoiceClip(seconds: $0, clientId: clientId) }
        }
        if case .sofy(_, let userReaction) = wire.body { reaction = userReaction }
    }

    public static func kind(for body: WireBody, words: StoreWords) -> Kind {
        switch body {
        case .timestamp(let text): .timestamp(text)
        case .scene(let text): .scene(text)
        case .sofy(let blocks, _): .sofy(blocks.map(Block.init(wire:)))
        case .host(_, let text): .host(text)
        case .user(let text, _, _, _, _, _): .user(text)
        case .choices(let choices):
            .choices(choices.map { Choice(id: $0.id, title: $0.title, emphasis: $0.emphasis == "primary" ? .primary : .secondary, detail: $0.detail) })
        case .note(let symbol, let text): .systemNote(symbol: symbol, text: text)
        case .nudge(let fromSofy): .nudge(fromSofy: fromSofy)
        case .invite(let invite): .invite(invite)
        case .journey(let journey): .journey(journey)
        case .draft(let draft): .draft(draft)
        case .document(let file, let summary): .document(file, summary: summary)
        // 第一版的日程、计划、整理都按卡片规范画成一张卡。
        case .event(let event): .card(WireCard(legacyEvent: event, words: words))
        case .plan(let plan): .card(WireCard(legacyPlan: plan))
        case .notes(let notes): .card(WireCard(legacyNotes: notes, words: words))
        case .card(let card): .card(card)
        case .page(let page): .page(page)
        }
    }
}

private extension FeedItem.Block {
    init(wire: WireBlock) {
        switch wire {
        case .heading(let text): self = .heading(text)
        case .paragraph(let text): self = .paragraph(text)
        case .numbered(let items): self = .numbered(items)
        case .source(let symbol, let title): self = .source(symbol: symbol, title: title)
        }
    }
}

extension WireEvent {
    /// 日程那天（按他的时区），写成 YYYY-MM-DD 给日历贴纸。
    public var isoDay: String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: timezone) ?? .current
        let parts = calendar.dateComponents([.year, .month, .day], from: start)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}

extension WireCard {
    /// 第一版的日程条目：日历贴纸、时间和地点写在详情里、一个"放进日历"。
    public init(legacyEvent event: WireEvent, words: StoreWords) {
        let detail: String? = switch (event.when, event.location) {
        case let (when?, location?): words(.legacyEventWhenWhere(when: when, location: location))
        case let (when, location): when ?? location
        }
        self.init(title: event.title,
                  detail: detail ?? "",
                  sticker: .calendar(date: event.isoDay),
                  blocks: event.notes.map { [.text($0)] } ?? [],
                  actions: [WireCardAction(id: "a1", title: words(.legacyAddToCalendar), primary: true, verb: .calendar)],
                  shelf: .now,
                  at: event.start,
                  keepUntil: event.allDay ? event.end.addingTimeInterval(86_400) : event.end,
                  event: event)
    }

    /// 第一版的计划：一块步骤。
    public init(legacyPlan plan: WirePlan) {
        self.init(title: plan.title,
                  detail: plan.goal,
                  sticker: plan.sticker ?? .checklist(done: 0, total: plan.steps.count),
                  blocks: [.steps(plan.steps.map { WireCardBlock.Step(text: $0.text, detail: $0.when) })],
                  shelf: .now,
                  rank: 2)
    }

    /// 第一版的整理：都有短名目就是事实，不然是列表。
    public init(legacyNotes notes: WireNotes, words: StoreWords) {
        let labeled = notes.points.allSatisfy { ($0.label?.count ?? 9) <= 4 } && notes.points.count <= 5
        let block: WireCardBlock = labeled
            ? .facts(notes.points.map { WireCardBlock.Fact(label: $0.label ?? "", value: $0.text) })
            : .list(notes.points.map { point in
                WireCardBlock.ListItem(text: point.label.map { words(.legacyNoteItem(label: $0, text: point.text)) } ?? point.text)
            })
        self.init(title: notes.title, detail: notes.summary, sticker: notes.sticker, blocks: [block], shelf: .tools)
    }
}
