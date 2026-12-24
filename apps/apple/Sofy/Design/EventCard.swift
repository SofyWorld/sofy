import SwiftUI
import SofyWire
import SofyCore

/// 事卡：提醒、打卡、预约这类"到点要做的一件事"。
/// 上半是任务色的色场：小字写哪天、哪一类，宋体大字写时间，下面一行离现在还有多久；一个巨大的宋体水印字从右下角溢出去。
/// 下半是宋体标题、一行灰字、这一周的七个方块，一个主按钮（墨色实心）加一个次按钮。
/// 做完了：色场变成「完成」的颜色，盖一个「完成」，撒一次彩纸。

// MARK: 从卡片读出一件事

/// 一张卡是不是事卡、事卡上写什么。只读现有的卡片数据（日程、本机提醒、钟和日历贴纸、取件码），不改数据格式。
struct EventFace {
    var tone: TaskTone
    /// 色场左上的小字：「今晚 · 学习」。
    var kicker: String
    /// 宋体大字：时间、日子或者取件码。
    var time: String
    /// 大字后面的小单位（全天的写"日"）。
    var unit: String?
    /// 大字写的是几号（全天的日程、日子贴纸）。判断用它，不去比 unit 上的字。
    var allDay = false
    /// 大字写的是取件码（取件码贴纸）。
    var isTicket = false
    /// 离现在还有多久，按数存着：主控台、小组件要换个说法时用它，不去拆这句话。
    var remaining: Countdown?
    /// 大字下面那行：离现在还有多久。
    var countdown: String? { remaining?.text }
    var date: Date?
    /// 大字写的是钟点（不是几号、取件码），排的时候上下午的字缩小，见 clockFace。
    var isClock: Bool { !allDay && !isTicket }

    init?(card: WireCard) {
        // 在追的事有自己的倒计时，是图卡。
        if card.key?.hasPrefix("goal-") == true || card.blocks.contains(where: { if case .goal = $0 { true } else { false } }) { return nil }
        let stickerIsEvent: Bool = switch card.sticker {
        case .calendar, .clock, .ticket: true
        default: false
        }
        guard card.event != nil || card.remind != nil || stickerIsEvent else { return nil }

        tone = TaskTone.guess(card.title, card.detail)
        var zone = TimeZone.current
        if let event = card.event {
            zone = TimeZone(identifier: event.timezone) ?? .current
            date = event.start
            if event.allDay {
                time = Self.dayNumber(event.start, zone)
                unit = Self.dayUnit
                allDay = true
            } else {
                time = Self.clock(event.start, zone)
            }
        } else if let remind = card.remind {
            date = remind.at
            time = Self.clock(remind.at, zone)
        } else {
            switch card.sticker {
            case .clock(let text):
                time = text
                date = card.at
            case .ticket(let code):
                time = code
                date = card.at
                isTicket = true
            case .calendar(let iso):
                let day = Self.isoDay(iso)
                // 卡的头一天（at）和贴纸那天不是同一天：这是一段日子（赛程、行程），不是到点的一件事，不当事卡。
                // 测试号：世界赛赛程卡 at 是今天、贴纸是 11/15 决赛，色场写着「今天」，大字却是「15 日」。
                if let at = card.at, let day, !Calendar.current.isDate(at, inSameDayAs: day) { return nil }
                time = CalendarDay(iso: iso).day
                unit = Self.dayUnit
                allDay = true
                // 大字写的是贴纸那天，眉上的哪天、倒计时也按贴纸那天算。
                date = day ?? card.at
            default:
                time = card.at.map { Self.clock($0, zone) } ?? ""
                date = card.at
            }
        }
        // 是哪一类已经由颜色说了，眉上只写哪天。
        kicker = date.map { Self.dayWord($0, zone) } ?? tone.name
        remaining = date.flatMap { Countdown(until: $0) }
    }

    /// 全天的事在几号后面跟的那个字（「28 日」），和小组件同一个字；不用这个字的语言译成空。
    static var dayUnit: String { WidgetCopy.allDayUnit }

    /// 取件码那张卡顶行写的字：大字是取件码时，顶行说它是什么。
    static var ticketKicker: String { String(localized: "取件码", comment: "事卡、主控台、小组件上取件码大字上面那行小字") }

    /// 贴纸上的 YYYY-MM-DD（公历），按这台设备的时区取那一天的零点。
    static func isoDay(_ iso: String) -> Date? {
        let pieces = iso.split(separator: "-").compactMap { Int($0) }
        guard pieces.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar.date(from: DateComponents(year: pieces[0], month: pieces[1], day: pieces[2]))
    }

    /// 钟点跟着手机的语言和 12/24 小时制：20:00 或 8:00 PM。
    static func clock(_ date: Date, _ zone: TimeZone) -> String {
        var style = Date.FormatStyle(date: .omitted, time: .shortened)
        style.timeZone = zone
        return date.formatted(style)
    }

    /// 钟点排成大字：数字（连同夹在数字中间的「:」「.」）用大字，「PM」「오후」「晚上」这类上下午的字用小字，同一条基线。
    /// 商店截图：英文的 8:30 PM 整个用 56 号字，把旁边那栏标题挤成了一个字母一行；24 小时制的语言没有这段字，不受影响。
    static func clockFace(_ time: String, digits: Font, period: Font) -> AttributedString {
        let characters = Array(time)
        var line = AttributedString()
        for (index, character) in characters.enumerated() {
            let between = ":.".contains(character) && index > 0 && index + 1 < characters.count
                && characters[index - 1].isNumber && characters[index + 1].isNumber
            var piece = AttributedString(String(character))
            piece.font = character.isNumber || between ? digits : period
            line += piece
        }
        return line
    }

    static func dayNumber(_ date: Date, _ zone: TimeZone) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return String(calendar.component(.day, from: date))
    }

    /// 那天离今天隔几天：0 是今天，1 是明天，过去的是负数。
    static func daysFromToday(_ date: Date, _ zone: TimeZone, now: Date = .now) -> Int {
        var calendar = Calendar.current
        calendar.timeZone = zone
        return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 0
    }

    /// 今天 / 今晚 / 明天 / 明晚 / 后天 / 周三 / 10月30日。
    static func dayWord(_ date: Date, _ zone: TimeZone, now: Date = .now) -> String {
        var calendar = Calendar.current
        calendar.timeZone = zone
        let evening = calendar.component(.hour, from: date) >= 18
        switch daysFromToday(date, zone, now: now) {
        case 0: return evening ? String(localized: "今晚") : String(localized: "今天")
        case 1: return evening ? String(localized: "明晚") : String(localized: "明天")
        case 2: return String(localized: "后天")
        case 3..<7:
            // 中文写「周三」，不写「星期三」；别的语言写全称。
            var style = Date.FormatStyle().weekday(Locale.current.language.languageCode == .chinese ? .abbreviated : .wide)
            style.timeZone = zone
            return date.formatted(style)
        default:
            var style = Date.FormatStyle().month(.abbreviated).day()
            style.timeZone = zone
            return date.formatted(style)
        }
    }

    /// 还有 3 小时 20 分 / 还有 2 天 / 刚刚开始；过了一小时以上是 nil。
    static func countdown(_ date: Date) -> String? { Countdown(until: date)?.text }

    /// 离一件事还有多久。存的是数，说成哪句话由 text / roughText 决定，别处不用拆字。
    enum Countdown: Equatable, Sendable {
        /// 开始了不到一小时。
        case justStarted
        case minutes(Int)
        /// 几小时几分；分钟不到 5 分时是 0，不写。
        case hours(Int, minutes: Int)
        case days(Int)

        init?(until date: Date, now: Date = .now) {
            let seconds = date.timeIntervalSince(now)
            if seconds < 0 {
                guard seconds > -3600 else { return nil }
                self = .justStarted
                return
            }
            let minutes = Int(seconds / 60)
            if minutes < 60 {
                self = .minutes(max(minutes, 1))
            } else if minutes < 24 * 60 {
                self = .hours(minutes / 60, minutes: minutes % 60 >= 5 ? minutes % 60 : 0)
            } else {
                self = .days(minutes / (24 * 60))
            }
        }

        /// 还剩几天（不到一天的是 0，已经开始的是 nil）。
        var daysLeft: Int? {
            switch self {
            case .justStarted: nil
            case .minutes, .hours: 0
            case .days(let days): days
            }
        }

        var text: String {
            switch self {
            case .justStarted: String(localized: "刚刚开始", comment: "事卡上一件事已经开始了不到一小时")
            case .minutes(let minutes): String(localized: "还有 \(minutes) 分钟")
            case .hours(let hours, 0): String(localized: "还有 \(hours) 小时")
            case .hours(let hours, let minutes): String(localized: "还有 \(hours) 小时 \(minutes) 分")
            case .days(let days): String(localized: "还有 \(days) 天")
            }
        }

        /// 只到小时的说法（主控台方块的顶行）：「还有 3 小时 20 分」写成「还有 3 小时」。
        var roughText: String {
            if case .hours(let hours, _) = self { return Countdown.hours(hours, minutes: 0).text }
            return text
        }
    }
}

// MARK: 事卡

struct EventCardView: View {
    let card: WireCard
    let face: EventFace
    var context: CardContext = .chat
    var onReply: (String) -> Void = { _ in }
    var onEventAdded: () -> Void = {}
    var onOpenWorld: (String) -> Void = { _ in }
    /// 他按住"读完了""交好了"这类键之后，这张卡就地变成完成的样子。
    @State private var done = false
    /// 键帽中心在卡里的位置：完成的绿色从这里铺开。
    @State private var keyCenter: CGPoint = .zero

    private var tone: TaskTone { done ? .done : face.tone }

    /// 意思是"做完了"的那个按钮：做成按住完成的键帽，其余按钮照常。
    private var completion: WireCardAction? {
        card.actions.first { $0.verb == .reply && Self.isCompletion($0.title) }
    }

    /// 卡上写着的连续天数（事实里的「连续 6 天」「已坚持 12 天」）：做完就像机械计数器那样滚到下一天。
    /// 事实是 Sofy 按他的语言写的，六种语言的说法都认。
    private var streak: Int? {
        for block in card.blocks {
            guard case .facts(let facts) = block else { continue }
            for fact in facts where Self.isStreakLabel(fact.label) {
                if let match = fact.value.firstMatch(of: /(\d+)\s*(?:天|日|일|[Dd]ays?|[Dd][íi]as?)/) { return Int(match.1) }
            }
        }
        return nil
    }

    /// 连续天数那条事实的名目：连续、坚持（简繁），連続（日），연속（韩），streak（英），racha、seguidos（西）。
    nonisolated static func isStreakLabel(_ label: String) -> Bool {
        ["连续", "坚持", "連續", "堅持", "連続", "연속", "streak", "racha", "seguid"].contains { label.localizedCaseInsensitiveContains($0) }
    }

    /// 「连续 6 天」：整句一个译文，数字那一段换成会滚动的数。按占位符把译好的句子切成前后两段。
    private static let streakMarker = "\u{FFFC}"
    private static var streakSentence: (before: String, after: String) {
        let sentence = String(localized: "连续 \(streakMarker) 天", comment: "事卡上连续做了几天，中间是会滚动的天数")
        guard let range = sentence.range(of: streakMarker) else { return (sentence, "") }
        return (String(sentence[..<range.lowerBound]), String(sentence[range.upperBound...]))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CardMetrics.zoneGap) {
            colorField
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(card.title)
                    .font(context == .detail ? .pageTitle : .cardHeadline)
                    .foregroundStyle(Color.ink)
                    .lineLimit(context.folded ? 2 : nil)
                    .fixedSize(horizontal: false, vertical: true)
                if let detail = card.detail {
                    Text(detail)
                        .sofyText(.caption)
                        .lineLimit(context.folded ? 2 : nil)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, CardMetrics.textInset - CardMetrics.padding)
            .padding(.top, Space.pair)
            WeekStrip(tone: tone, date: face.date, done: done)
                .padding(.horizontal, CardMetrics.textInset - CardMetrics.padding)
            if let streak {
                let sentence = Self.streakSentence
                HStack(alignment: .firstTextBaseline, spacing: Space.pair) {
                    let before = sentence.before.trimmingCharacters(in: .whitespaces)
                    let after = sentence.after.trimmingCharacters(in: .whitespaces)
                    if !before.isEmpty { Text(verbatim: before).sofyText(.caption) }
                    RollingNumber(value: streak + (done ? 1 : 0), font: .streakNumber)
                        .foregroundStyle(Color.ink)
                    if !after.isEmpty { Text(verbatim: after).sofyText(.caption) }
                }
                .padding(.horizontal, CardMetrics.textInset - CardMetrics.padding)
            }
            if !card.actions.isEmpty {
                actions
                    .padding(.horizontal, CardMetrics.textInset - CardMetrics.padding)
                    .padding(.bottom, CardMetrics.textInset - CardMetrics.padding)
            } else {
                Color.clear.frame(height: Space.pair)
            }
        }
        .padding(CardMetrics.padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { CardBackground() }
        .coordinateSpace(.named(Self.space))
    }

    nonisolated private static let space = "eventCard"

    @ViewBuilder
    private var actions: some View {
        if let completion {
            let rest = card.removingAction(completion.id)
            HStack(alignment: .center, spacing: Space.inline) {
                HoldKey(title: completion.title, latched: done) {
                    withAnimation(Motion.scene) { done = true }
                    onReply(completion.value ?? completion.title)
                }
                .onGeometryChange(for: CGPoint.self) { proxy in
                    let frame = proxy.frame(in: .named(Self.space))
                    return CGPoint(x: frame.midX, y: frame.midY)
                } action: { keyCenter = $0 }
                if !rest.actions.isEmpty && !done {
                    CardActions(card: rest, style: .event, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
                        .transition(.opacity)
                }
            }
        } else {
            CardActions(card: card, style: .event, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
        }
    }

    private var colorField: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.canvas, style: .continuous)
        // 色场在卡里的左上角是 (12, 12)：键帽的位置换算到色场里，绿色从键帽那儿铺上来。
        let origin = CGPoint(x: keyCenter.x - CardMetrics.padding, y: keyCenter.y - CardMetrics.padding)
        // 水印和字都放在覆盖层里，不参与排版：水印那么大，放进 ZStack 会把字挤出色场。
        return Color.clear
            .overlay {
                // 完成的颜色：一个从键帽中心长出来的圆，只动 scale。
                ToneField(tone: .done, cornerRadius: Radius.canvas)
                    .mask {
                        Circle()
                            .frame(width: 1400, height: 1400)
                            .scaleEffect(done ? 1 : 0.001)
                            .position(origin)
                    }
            }
            .overlay(alignment: .bottomTrailing) {
                // 水印：类型名的第一个字，白色 11%，从右下角溢出去。立了物件就不放。
                if object == nil {
                Text(tone.name.prefix(1))
                    .font(.toneWatermark)
                    .foregroundStyle(tone.onField.opacity(0.11))
                    .fixedSize()
                    .offset(x: 40, y: 70)
                    .contentTransition(.opacity)
                }
            }
            .overlay(alignment: .topLeading) {
            VStack(alignment: .leading, spacing: 0) {
                Text(face.kicker)
                    .font(.eyebrow)
                    .foregroundStyle(tone.onField.opacity(0.88))
                Spacer(minLength: Space.row)
                HStack(alignment: .firstTextBaseline, spacing: Space.pair) {
                    let digits = Font.sofySerif(context == .detail ? 76 : 64, relativeTo: .largeTitle).monospacedDigit()
                    Text(face.isClock ? EventFace.clockFace(face.time, digits: digits, period: .eventUnit) : AttributedString(face.time))
                        .font(digits)
                        .foregroundStyle(tone.onField)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    if let unit = face.unit {
                        Text(unit).font(.eventUnit).foregroundStyle(tone.onField.opacity(0.88))
                    }
                }
                if let line = done ? String(localized: "做完了，记上了") : face.countdown {
                    Text(line)
                        .font(.small14)
                        .foregroundStyle(tone.onField.opacity(0.88))
                        .contentTransition(.opacity)
                }
            }
            .padding(CardMetrics.textInset - CardMetrics.padding + Space.row)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
            .overlay(alignment: .topTrailing) {
            if done {
                Text("完成", comment: "事卡做完后盖在色场右上角的章")
                    .font(.doneStamp)
                    .tracking(2)
                    .foregroundStyle(TaskTone.done.color)
                    .padding(.horizontal, Space.row)
                    .frame(height: Control.chip)
                    .background(Capsule().fill(.white))
                    .rotationEffect(.degrees(-8))
                    .padding(Space.card)
                    .transition(.scale(scale: 1.6).combined(with: .opacity).animation(Motion.settle.delay(Motion.sceneSeconds * 0.6)))
            }
        }
        .frame(height: context == .detail ? 240 : 196)
        .clipShape(shape)
        // 底下是这件事自己的颜色：灯在正上方，影子是它自己的颜色笔直落下（Depth.swift）。
        .background { ToneField(tone: face.tone, cornerRadius: Radius.canvas) }
        // 认得出是什么事，就在色场右上角压一件黏土物件，越出边一点：和主控台桌面上同一件事立的是同一件物件。
        .overlay(alignment: .topTrailing) {
            if let object, !done {
                ClayObjectView(object: object, size: context == .detail ? 120 : 104)
                    .rotationEffect(.degrees(8))
                    .offset(x: Space.inline, y: -Space.row)
            }
        }
    }

    /// 和主控台、近期清单里同一个挑法（ClayObject.guess），同一件事两边是同一件物件。
    private var object: ClayObject? { ClayObject.guess(card.title, card.detail) }

    /// 这几种按钮的意思是"做完了"。按钮上的字是 Sofy 按他的语言写的，六种语言的常见说法都认。
    nonisolated static func isCompletion(_ text: String) -> Bool {
        if ["完成", "做完", "好了", "打卡", "搞定", "交了", "到了", "读完", "练完", "讀完", "練完",
            "完了", "済み", "できた", "終わった", "やった", "提出", "着いた",
            "완료", "끝냈", "다 했", "다 읽었", "제출", "도착"].contains(where: text.contains) { return true }
        let lowered = text.lowercased()
        return ["done", "finished", "complete", "check in", "checked in", "submitted", "arrived",
                "listo", "hecho", "terminé", "completé", "entregué", "llegué", "ya lo hice"].contains(where: lowered.contains)
    }
}

/// 这一周的七个方块：做完的实心任务色、今天一个圈、这件事那天是实心。没发生的日子是浅灰。
private struct WeekStrip: View {
    let tone: TaskTone
    let date: Date?
    let done: Bool

    var body: some View {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: .now)
        // 一周从这台手机设的那天排起（中国是周一），排的是这件事所在的那一周：周日说的"明天面试"落在下一周，
        // 按本周排就一格都标不上（七格全空，只框了今天）。
        let anchor = date.map { calendar.startOfDay(for: $0) } ?? today
        let sinceFirst = (calendar.component(.weekday, from: anchor) - calendar.firstWeekday + 7) % 7
        let first = calendar.date(byAdding: .day, value: -sinceFirst, to: anchor) ?? anchor
        // 周几的单字跟着语言走：一 二 三 / M T W。符号表从周日排起，按 firstWeekday 转一下。
        let symbols = calendar.veryShortStandaloneWeekdaySymbols
        let names = (0..<7).map { symbols[(calendar.firstWeekday - 1 + $0) % 7] }
        HStack(spacing: Space.inline) {
            ForEach(0..<7, id: \.self) { offset in
                let day = calendar.date(byAdding: .day, value: offset, to: first) ?? today
                let isToday = calendar.isDate(day, inSameDayAs: today)
                let isEvent = date.map { calendar.isDate($0, inSameDayAs: day) } ?? false
                let filled = isEvent || (isToday && done)
                VStack(spacing: Space.pair) {
                    RoundedRectangle(cornerRadius: Radius.slip, style: .continuous)
                        .fill(filled ? tone.color : Color.panel)
                        .overlay {
                            // 今天那格用墨色描边：类型色只上色场和主角，白卡上的铬黄描边也看不清。
                            if isToday && !filled {
                                RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).strokeBorder(Color.ink, lineWidth: 2)
                            }
                        }
                        .frame(height: 24)
                    Text(verbatim: names[offset])
                        .font(.small14)
                        .foregroundStyle(isToday ? Color.ink : Color.mute)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("这一周")
    }
}

extension WireCard {
    /// 这张卡上有按住完成的键帽：是事卡，按钮里有"做完了"那一个。
    var holdsToComplete: Bool {
        EventFace(card: self) != nil && actions.contains { $0.verb == .reply && EventCardView.isCompletion($0.title) }
    }

    /// 去掉一个按钮：键帽单独画了，剩下的照常排。
    func removingAction(_ id: String) -> WireCard {
        var copy = self
        copy.actions.removeAll { $0.id == id }
        return copy
    }
}
