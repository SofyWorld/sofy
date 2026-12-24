import SwiftUI
import SofyWire
import SofyCore

/// 主控台用的数据，都从对话流和提醒里算出来。
struct Digest {
    /// 有确切时间的一件事：提醒，或者卡片上的日程。
    struct Entry: Identifiable {
        let id: String
        let at: Date
        let allDay: Bool
        let title: String
        let detail: String?
    }

    /// 放在主控台的一张卡，id 是对话流里那一条的 id。
    struct Shelved: Identifiable {
        let id: String
        let card: WireCard
        /// 在对话流里的位置，越大越新。
        let order: Int
    }

    /// 还没过去的提醒和日程，按时间先后。
    var upcoming: [Entry] = []
    /// 近期里的卡（不含日程，日程并进时间行），没过期的。
    var shelved: [Shelved] = []
    /// Sofy 理好的资料（shelf 是 tools 的卡），放在近期最后，最新的在前。
    var made: [Shelved] = []

    init(feed: [FeedItem], reminders: [WireReminder]) {
        let now = Date.now
        var seenKeys = Set<String>()
        for (index, item) in feed.enumerated().reversed() {
            guard case .card(let card) = item.kind else { continue }
            // 同一个 key 只留最新的一张。
            if let key = card.key {
                if seenKeys.contains(key) { continue }
                seenKeys.insert(key)
            }
            if let until = card.keepUntil, until <= now { continue }
            switch card.shelf {
            case .now:
                if let event = card.event {
                    if event.end > now || (event.allDay && Calendar.current.isDateInToday(event.start)) {
                        upcoming.append(Entry(id: item.id, at: event.start, allDay: event.allDay, title: event.title, detail: event.location))
                    }
                } else {
                    shelved.append(Shelved(id: item.id, card: card.withoutPastGoalStep(now: now), order: index))
                }
            case .tools:
                made.append(Shelved(id: item.id, card: card, order: index))
            case .memory, nil:
                break
            }
        }
        // 同一件事只摆一次：一张卡已经带着这个钟点（日程、本机提醒、钟），后端那条同一分钟的提醒就不再单独摆一块，
        // 不然桌面上会出现两块一样的"20:00"。
        let cardMinutes = Set((upcoming.map(\.at) + shelved.compactMap { $0.card.remind?.at ?? $0.card.at }).map(Self.minute))
        for reminder in reminders where reminder.at > now && !cardMinutes.contains(Self.minute(reminder.at)) {
            upcoming.append(Entry(id: reminder.id, at: reminder.at, allDay: false, title: reminder.text, detail: reminder.repeats))
        }
        upcoming.sort { $0.at < $1.at }
    }

    private static func minute(_ date: Date) -> Int { Int(date.timeIntervalSince1970 / 60) }

    var today: [Entry] { upcoming.filter { Calendar.current.isDateInToday($0.at) } }
    var tomorrow: [Entry] { upcoming.filter { Calendar.current.isDateInTomorrow($0.at) } }
    var later: [Entry] { upcoming.filter { !Calendar.current.isDateInToday($0.at) && !Calendar.current.isDateInTomorrow($0.at) } }

}

extension Digest.Entry {
    var timeText: String {
        allDay ? String(localized: "全天", comment: "时间那一栏：这件事是全天的，没有钟点") : at.formatted(Date.FormatStyle().hour().minute())
    }

    /// "周六""27 日""11月15日"：之后几天的事右边写哪天。不在这个月的写上月份，免得「15 日」看不出是哪个月。
    var dayText: String {
        let calendar = Calendar.current
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: .now), to: calendar.startOfDay(for: at)).day ?? 0
        if days < 7 { return at.formatted(Date.FormatStyle().weekday(.abbreviated)) }
        if calendar.isDate(at, equalTo: .now, toGranularity: .month) { return at.formatted(.dateTime.day()) }
        return at.formatted(.dateTime.month().day())
    }

    var row: RowsView.Row { RowsView.Row(time: timeText, title: title, detail: detail) }
}
