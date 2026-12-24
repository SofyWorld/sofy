import EventKit
import SwiftUI
import os
import SofyWire
import SofyLog

private let macCalendarLog = Logger.sofy("calendar")

/// 卡片上「加进日历」在 Mac 上的样子。iPhone 用系统的新建日程界面（EventKitUI，Mac 上没有）；
/// Mac 上给一张小确认页，他点「加进日历」才要日历的写入权限、写进去。接口和 iPhone 那份一样。
struct EventEditor: View {
    let event: WireEvent
    let onFinish: (_ saved: Bool) -> Void

    @State private var failed = false

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            Text(event.title).font(.cardHeadline).foregroundStyle(Color.ink)
            Text(when).font(.body15).foregroundStyle(Color.mute)
            if let location = event.location, !location.isEmpty {
                Text(location).font(.body15).foregroundStyle(Color.mute)
            }
            if failed {
                Text("没能写进日历。到「系统设置 > 隐私与安全性 > 日历」里打开 Sofy 再试。")
                    .font(.small14).foregroundStyle(Color.mute)
            }
            HStack {
                Spacer()
                Button("取消") { onFinish(false) }.keyboardShortcut(.cancelAction)
                Button("加进日历") { Task { await save() } }.keyboardShortcut(.defaultAction)
            }
        }
        .padding(Space.card)
        .frame(width: 360)
    }

    /// 跟着 App 的语言写起止时间（同一天只写一次日期）；全天的日程按他那边的时区取那一天。
    private var when: String {
        if event.allDay {
            return localDay(event.start).formatted(Date.FormatStyle(date: .abbreviated, time: .omitted))
        }
        return (event.start..<max(event.start, event.end)).formatted(date: .abbreviated, time: .shortened)
    }

    private func save() async {
        let store = EKEventStore()
        do {
            guard try await store.requestWriteOnlyAccessToEvents() else { failed = true; return }
            let draft = EKEvent(eventStore: store)
            draft.title = event.title
            draft.location = event.location
            draft.notes = event.notes
            if event.allDay {
                // 全天的日程是"哪一天"，不是某个时刻：按他的时区取日期，再放到这台 Mac 的日历里（和 iPhone 那份一样）。
                draft.isAllDay = true
                draft.startDate = localDay(event.start)
                draft.endDate = localDay(event.end)
            } else {
                draft.startDate = event.start
                draft.endDate = event.end
            }
            draft.calendar = store.defaultCalendarForNewEvents
            try store.save(draft, span: .thisEvent)
            onFinish(true)
        } catch {
            macCalendarLog.error("event not saved: \(error.logReason, privacy: .public)")
            failed = true
        }
    }

    private func localDay(_ date: Date) -> Date {
        var source = Calendar(identifier: .gregorian)
        source.timeZone = TimeZone(identifier: event.timezone) ?? .current
        let day = source.dateComponents([.year, .month, .day], from: date)
        var local = Calendar(identifier: .gregorian)
        local.timeZone = .current
        return local.date(from: day) ?? date
    }
}
