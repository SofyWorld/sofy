import SwiftUI
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 一天

/// 一天：月份、几号、星期几，跟着手机的语言写（中文是「10月」「28」「周三」）。
struct CalendarDay {
    var month: String
    var day: String
    var weekday: String

    init(month: String, day: String, weekday: String) {
        self.month = month
        self.day = day
        self.weekday = weekday
    }

    init(date: Date, timeZone: TimeZone = .current) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        calendar.locale = .current
        var monthStyle = Date.FormatStyle().month(.abbreviated)
        monthStyle.timeZone = timeZone
        var weekdayStyle = Date.FormatStyle().weekday(.abbreviated)
        weekdayStyle.timeZone = timeZone
        month = date.formatted(monthStyle)
        day = String(calendar.component(.day, from: date))
        weekday = date.formatted(weekdayStyle)
    }

    /// YYYY-MM-DD，按这台设备的时区取那一天。
    init(iso: String) {
        let pieces = iso.split(separator: "-").compactMap { Int($0) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        if pieces.count == 3, let date = calendar.date(from: DateComponents(year: pieces[0], month: pieces[1], day: pieces[2])) {
            self.init(date: date)
        } else {
            self.init(month: "", day: iso, weekday: "")
        }
    }

}

#Preview("卡片") {
    ScrollView {
        VStack(spacing: Space.row) {
            AUICardView(card: WireCard(title: "快递到了", detail: "小区东门丰巢，打印纸", sticker: .ticket(code: "4208")))
            AUICardView(card: WireCard(title: "明早冷 8 度", detail: "面试那身加件外套", sticker: .note(text: "9°")))
            AUICardView(card: WireCard(title: "房租 10 月 27 日前交", sticker: .stamp(text: "到期"),
                                       blocks: [.facts([.init(label: "金额", value: "6,800 元"), .init(label: "收款", value: "王姐，招行尾号 2231")])],
                                       actions: [WireCardAction(id: "a1", title: "交好了", primary: true, verb: .reply)]))
            AUICardView(card: WireCard(title: "搬家", detail: "11 月 15 日前", sticker: .checklist(done: 5, total: 9),
                                       blocks: [.steps((1...9).map { .init(text: "第 \($0) 步", done: $0 <= 5) })]))
        }
        .padding(PageLayout.margin)
    }
    .background(Color.canvas)
}
