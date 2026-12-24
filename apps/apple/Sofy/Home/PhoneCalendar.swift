import EventKit
import os
import SofyWire
import SofyLog

private let calendarLog = Logger.sofy("calendar")

/// 把日程写进手机自带的日历。后端的日历工具交给手机执行时走这里（DeviceTools），写没写成如实交回去。
/// 要完整的日历权限：只写权限加得进去，但取消、改时间时删不掉自己加的那条。
/// 权限在工具页点连接、或者第一次加日程时问（App Store 5.1.1(iv) 起不在进 App 时成批问）；以前给过只写权限的，下一次加日程时再问一次完整的。
/// 有完整权限时，接下来两周的安排随 device_context 交给 Sofy，她想事情时看得到面试、航班几点。
/// 没给权限时卡片上留着「放进日历」按钮，用系统的添加界面，不需要权限。
@MainActor
enum PhoneCalendar {
    private static let store = EKEventStore()

    enum Outcome { case added(identifier: String?), denied, failed }

    /// alarm：到点手机自己响一下（提醒用）。
    static func add(_ event: WireEvent, alarm: Bool = false) async -> Outcome {
        guard await authorized() else { return .denied }
        let draft = EKEvent(eventStore: store)
        draft.title = event.title
        draft.location = event.location
        draft.notes = event.notes
        draft.calendar = store.defaultCalendarForNewEvents
        if event.allDay {
            // 全天的日程是"哪一天"，不是某个时刻：按他的时区取日期，再放到这台设备的日历里。
            draft.isAllDay = true
            draft.startDate = localDay(event.start, timezone: event.timezone)
            draft.endDate = localDay(event.end, timezone: event.timezone)
        } else {
            draft.startDate = event.start
            draft.endDate = event.end
        }
        if alarm { draft.addAlarm(EKAlarm(relativeOffset: 0)) }
        do {
            try store.save(draft, span: .thisEvent)
            return .added(identifier: draft.eventIdentifier)
        } catch {
            calendarLog.error("event not saved: \(error.logReason, privacy: .public)")
            return .failed
        }
    }

    enum RemoveOutcome { case removed, denied, missing, failed }

    /// 删掉之前加的那条。他自己已经删了的算删掉了。
    static func remove(identifier: String) async -> RemoveOutcome {
        guard await authorized(), EKEventStore.authorizationStatus(for: .event) == .fullAccess else { return .denied }
        guard let event = store.event(withIdentifier: identifier) else { return .missing }
        do {
            try store.remove(event, span: .thisEvent)
            return .removed
        } catch {
            calendarLog.error("event not removed: \(error.logReason, privacy: .public)")
            return .failed
        }
    }

    /// 读接下来几天日程用的另一个 store（UpcomingReader），不在主线程上读。
    nonisolated private static let reader = UpcomingReader()

    /// 接下来两周的事，交给 Sofy（device_context）。没有完整权限是 nil，不是空数组。
    nonisolated static func upcoming(days: Int = 14, limit: Int = 40) async -> [WireCalendarEvent]? {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { return nil }
        return await Task.detached(priority: .utility) { await reader.upcoming(days: days, limit: limit) }.value
    }

    private static func authorized() async -> Bool {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: return true
        // 以前只给了写入：问一次完整的，不给也还能加。
        case .writeOnly:
            await calendarLog.attempt("upgrade calendar access") { try await store.requestFullAccessToEvents() }
            return true
        case .notDetermined: return await calendarLog.attempt("request calendar access") { try await store.requestFullAccessToEvents() } ?? false
        default: return false
        }
    }

    private static func localDay(_ date: Date, timezone: String) -> Date {
        var source = Calendar(identifier: .gregorian)
        source.timeZone = TimeZone(identifier: timezone) ?? .current
        let day = source.dateComponents([.year, .month, .day], from: date)
        var local = Calendar(identifier: .gregorian)
        local.timeZone = .current
        return local.date(from: day) ?? date
    }
}

/// 读接下来几天日程用的那个 EKEventStore，关在自己的 actor 里：events(matching:) 是同步的，日历一多要好几百毫秒，
/// 放在主线程上界面会卡；关起来以后也不会两处同时读它。
private actor UpcomingReader {
    private let store = EKEventStore()

    func upcoming(days: Int, limit: Int) -> [WireCalendarEvent] {
        let now = Date.now
        let predicate = store.predicateForEvents(withStart: now, end: now.addingTimeInterval(Double(days) * 86_400), calendars: nil)
        return store.events(matching: predicate)
            .filter { $0.status != .canceled && !($0.title ?? "").isEmpty }
            .sorted { $0.startDate < $1.startDate }
            .prefix(limit)
            .map { event in
                WireCalendarEvent(title: event.title ?? "", start: event.startDate.formatted(.iso8601), end: event.endDate.formatted(.iso8601),
                                  allDay: event.isAllDay, location: event.location?.isEmpty == false ? event.location : nil)
            }
    }
}
