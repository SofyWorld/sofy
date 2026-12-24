import Foundation
import SofyWire

// 样子信封（common.md「Shared layers」）：模型挑好样子以后输出的那一份 JSON。后端放在卡面版式里（WireCard.layout 带 form 字段），
// App 照它画。字段缺了、类型不对、这种样子还没做，都当没有信封，卡回到映射或兜底版（后端那边另有校验，这里只防坏数据）。

/// 一份样子信封读出来的东西。
public struct CardFormEnvelope: Equatable, Sendable {
    public let form: CardForm
    public let ground: ThingFace.Ground
    /// 左上角大标题；nil 是信封没写（老的卡），用卡自己的标题。
    public let title: ThingFace.Title?
    /// 左下角：为什么今天给你看。
    public let label: String?
    /// 右下角：后端说贴哪件黏土物件（corner.type 是 sticker）；none 是后端说不贴。nil 是没说。
    public var corner: Corner?

    public enum Corner: Equatable, Sendable {
        case sticker(String?)
        case none
    }

    /// 卡面版式里有样子信封就读出来；date 是卡片的日子（月历标今天、倒计时用）。
    /// highlight 是清单里的序号，从 0 数；超出清单的（模型从 1 数，5 项写了 5）当没给，照这种样子的默认那项亮。
    static func highlight(_ data: JSONValue, count: Int) -> Int? {
        data["highlight"]?.int.flatMap { (0..<count).contains($0) ? $0 : nil }
    }

    public static func decode(_ layout: JSONValue?, now: Date = .now, calendar: Calendar = .current) -> CardFormEnvelope? {
        guard let layout, let id = layout["form"]?.string, CardForm.built.contains(id), let data = layout["data"] else { return nil }
        guard let body = body(id: id, data: data, title: layout["title"], now: now, calendar: calendar) else { return nil }
        let corner = layout["corner"]
        let form = CardForm(id: id, body: body, buttonText: corner?["type"]?.string == "button" ? corner?["text"]?.string?.trimmed.nonEmpty : nil)
        guard let ground = ground(layout["background"]?.string, data: data, form: id) else { return nil }
        let label = layout["label"]?.string?.trimmed.nonEmpty
        let sticker: Corner? = switch corner?["type"]?.string {
        case "sticker": .sticker(corner?["object"]?.string?.trimmed.nonEmpty ?? corner?["text"]?.string?.trimmed.nonEmpty)
        case "none": Corner.none
        default: nil
        }
        return CardFormEnvelope(form: form, ground: ground, title: title(layout["title"]), label: label, corner: sticker)
    }

    static func ground(_ name: String?, data: JSONValue, form id: String) -> ThingFace.Ground? {
        switch name ?? "white" {
        case "black": return .color(.ink)
        case "white": return .color(.paper)
        case "blue": return .color(.klein)
        case "red": return .color(.cadmium)
        case "photo":
            let image = ["image", "photo", "poster", "cover"].lazy.compactMap { data[$0]?.string }.first
            // 照片做底的字样子没拿到照片，回到它自己的默认底；别的样子按黑卡。
            return image.map { .photo($0) } ?? .color(CardForm.photoBackground[id] ?? .ink)
        default: return nil
        }
    }

    /// 每张卡都是左上角大标题：老信封里的 small、hidden 一样照大标题读，没写字的是 nil。
    static func title(_ value: JSONValue?) -> ThingFace.Title? {
        guard let text = value?["text"]?.string?.trimmed.nonEmpty else { return nil }
        let lead = value?["lead"]?.string?.trimmed.nonEmpty
        let unit = value?["unit"]?.string?.trimmed.nonEmpty
        // 一个数（带不带上面那行字）留着数的结构，一两行话是话。
        if lead != nil || unit != nil || CardForm.number(text) != nil { return .figure(eyebrow: lead, value: text, unit: unit) }
        return .words(text)
    }

    // MARK: 每种样子的字段（forms.json 的 fields）

    // 一种样子一段，字段名照 forms.json；拆开反而看不出对应关系。
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.Body? {
        let titleText = title?["text"]?.string?.trimmed ?? ""
        switch id {
        case "1.1.1":
            guard let series = data["series"]?.numbers, series.count >= 6, let unit = data["unit"]?.string,
                  let start = data["seriesStart"]?.string.flatMap(CardForm.minutes),
                  let step = data["seriesStep"]?.string.flatMap(CardForm.duration) else { return nil }
            return .spark(.init(series: series, unit: unit, startMinute: start, stepMinutes: step))
        case "1.1.2":
            guard let done = data["done"]?.int, let total = data["total"]?.int, total >= 2, done <= total else { return nil }
            return .ring(.init(done: done, total: total, itemName: data["itemName"]?.string ?? "", doneText: data["doneText"]?.string))
        case "1.1.3":
            guard let current = data["current"]?.number, let target = data["target"]?.number, target > 0,
                  let lead = data["remainingLead"]?.string, let remaining = data["remainingText"]?.string,
                  let pace = data["paceText"]?.string else { return nil }
            return .progress(.init(current: current, target: target, format: format(data["format"]), unit: data["unit"]?.string,
                                   remainingLead: lead, remainingText: remaining, paceText: pace, photo: data["photo"]?.string))
        case "1.2.1":
            guard let items = data["items"]?.array?.compactMap(column), (2...4).contains(items.count) else { return nil }
            return .columns(.init(items: items, format: format(data["format"]), highlight: highlight(data, count: items.count)))
        case "1.3.3":
            guard let items = data["items"]?.array?.compactMap(column), items.count >= 4 else { return nil }
            return .bars(.init(items: Array(items.suffix(8)), format: format(data["format"]), verb: data["verb"]?.string ?? ""))
        case "1.4.1":
            let items = data["items"]?.array?.compactMap { item -> CardForm.RankItem? in
                guard let value = item["value"]?.number, let detail = item["detail"]?.string else { return nil }
                return .init(icon: item["icon"]?.string, label: item["label"]?.string, value: value, valueText: item["valueText"]?.string ?? "\(Int(value))", detail: detail)
            } ?? []
            guard items.count >= 2 else { return nil }
            return .ranking(.init(items: Array(items.prefix(4)), highlight: min(data["highlight"]?.int ?? 0, items.count - 1)))
        case "1.7.3":
            guard let streak = data["streak"]?.int, let pending = data["pendingLabel"]?.string, let doneLabel = data["doneLabel"]?.string else { return nil }
            let history = data["history"]?.array?.compactMap(\.bool) ?? []
            return .checkin(.init(streak: streak, history: history, doneToday: data["doneToday"]?.bool ?? false, pendingLabel: pending, doneLabel: doneLabel))
        case "1.7.6":
            let places = data["places"]?.array?.compactMap { item -> CardForm.Place? in
                guard let location = coordinate(item["location"]), let distance = item["distanceText"]?.string, let detail = item["detail"]?.string else { return nil }
                return .init(location: location, distanceText: distance, detail: detail, name: item["name"]?.string)
            } ?? []
            guard places.count >= 2 else { return nil }
            return .places(.init(origin: coordinate(data["origin"]), places: Array(places.prefix(4))))
        case "2.1.1":
            guard !titleText.isEmpty else { return nil }
            let due = data["dueAt"]?.string.flatMap { date($0, calendar: calendar) }
            let remind = data["remindAt"]?.string.flatMap { date($0, calendar: calendar) } ?? due.map { eveBefore($0, calendar: calendar) }
            let handoff = remind.map { CardForm.Handoff(kind: .remind, text: "", at: $0, doneLabel: data["doneLabel"]?.string) }
            return .headline(.init(text: titleText, handoff: due == nil ? nil : handoff))
        case "2.1.2":
            let kind = data["kind"]?.string.flatMap(CardForm.Figure.Kind.init(rawValue:)) ?? .score
            let breakdown = data["breakdown"]?.array?.compactMap(column) ?? []
            let handoff = data["openUrl"]?.string.map { CardForm.Handoff(kind: .open, text: "", url: $0, doneLabel: data["doneLabel"]?.string) }
            return .figure(.init(kind: kind, subline: data["subline"]?.string, breakdown: breakdown, handoff: handoff))
        case "2.1.3":
            guard let meaning = data["meaning"]?.string else { return nil }
            let word = data["word"]?.string ?? titleText
            guard !word.isEmpty else { return nil }
            return .word(.init(word: word, phonetic: data["phonetic"]?.string, meaning: meaning, audio: data["audio"]?["url"]?.string ?? data["audio"]?.string,
                               playingNote: data["playingNote"]?.string))
        case "2.1.4":
            // 那句话在 data.quote，标题说它是什么；老卡那句话写在标题里。
            guard let text = data["quote"]?.string?.trimmed.nonEmpty ?? titleText.nonEmpty, let source = data["source"]?.string else { return nil }
            return .quote(.init(text: text, source: source, sourceNote: data["sourceNote"]?.string))
        case "2.1.8":
            guard let code = data["code"]?.string, let expires = data["expiresAt"]?.string.flatMap({ date($0, calendar: calendar) }), expires > now else { return nil }
            return .coupon(.init(code: code, expiresAt: expires, codeNote: data["codeNote"]?.string))
        case "2.2.1":
            let items = data["items"]?.array?.compactMap { item in item["text"]?.string.map { CardForm.Point(text: $0, detail: item["detail"]?.string) } } ?? []
            guard items.count >= 2 else { return nil }
            return .points(.init(items: Array(items.prefix(4)), highlight: highlight(data, count: min(items.count, 4))))
        case "2.2.3":
            let rows = data["rows"]?.array?.compactMap { row -> CardForm.Pair? in
                guard let key = row["key"]?.string, let value = row["value"]?.string else { return nil }
                return .init(key: key, value: value)
            } ?? []
            guard !rows.isEmpty else { return nil }
            let place = coordinate(data["place"])
            let handoff = place.map { CardForm.Handoff(kind: .navigate, text: "", place: $0, placeName: data["place"]?["name"]?.string, doneLabel: data["doneLabel"]?.string) }
            return .pairs(.init(rows: Array(rows.prefix(4)), handoff: handoff))
        case "2.2.5":
            let items = data["items"]?.array?.compactMap { item -> CardForm.TodoItem? in
                guard let text = item["text"]?.string else { return nil }
                return .init(text: text, tag: item["tag"]?.string, tagRed: item["tagRed"]?.bool ?? false, done: item["done"]?.bool ?? false)
            } ?? []
            guard !items.isEmpty else { return nil }
            return .todo(.init(items: Array(items.prefix(3)), unit: data["unit"]?.string, allDoneText: data["allDoneText"]?.string))
        case "2.3.1":
            guard let steps = data["steps"]?.array?.compactMap(\.string), !steps.isEmpty else { return nil }
            let handoff = data["openUrl"]?.string.map { CardForm.Handoff(kind: .open, text: "", url: $0) }
            return .steps(.init(steps: Array(steps.prefix(3)), current: data["current"]?.int ?? 0, handoff: handoff))
        case "2.3.2":
            let events = data["events"]?.array?.compactMap { item -> CardForm.Event? in
                guard let time = item["time"]?.string, let text = item["text"]?.string else { return nil }
                let state = item["state"]?.string.flatMap(CardForm.Event.State.init(rawValue:)) ?? .next
                return .init(time: time, text: text, state: state, detail: item["detail"]?.string)
            } ?? []
            guard events.count >= 2 else { return nil }
            return .timeline(.init(events: Array(events.prefix(4))))
        case "2.5.5":
            guard let parsed = data["month"]?.string.flatMap(yearMonth) else { return nil }
            let (year, number) = parsed
            let marks = data["marks"]?.array?.compactMap { item -> CardForm.Mark? in
                guard let day = item["day"]?.int, let note = item["note"]?.string else { return nil }
                return .init(day: day, note: note, red: item["red"]?.bool ?? false)
            } ?? []
            let today = calendar.dateComponents([.year, .month, .day], from: now)
            return .month(.init(year: year, month: number, marks: Array(marks.prefix(5)),
                                today: today.year == year && today.month == number ? today.day : nil))
        case "3.1.3":
            // 抠出来的物件（去了底的商品图）：后端按模板找来的是一张图；对话里按字猜的还是黏土物件（CardFormMap）。
            guard let image = data["image"]?.string, !image.isEmpty else { return nil }
            return .cutout(image)
        case "3.1.1":
            guard let image = data["image"]?.string else { return nil }
            return .photo(.init(image: image, caption: nil, handoff: nil))
        case "4.1.2":
            // B 站的封面服务器上取不到（Workers 被风控），后端不给 poster，App 在手机上按 bvid 取（EmbedClipForm）。
            guard let url = data["media"]?["url"]?.string else { return nil }
            let poster = data["poster"]?.string ?? ""
            guard !poster.isEmpty || CardForm.Clip.bilibiliID(url) != nil else { return nil }
            return .clip(.init(title: titleText, url: url, poster: poster, duration: data["media"]?["duration"]?.number ?? 0, page: data["media"]?["page"]?.string,
                                bvids: data["media"]?["bvids"]?.array?.compactMap(\.string) ?? []))
        case "5.1.2":
            guard let url = data["audio"]?["url"]?.string, let duration = data["audio"]?["durationSec"]?.number else { return nil }
            return .episode(.init(url: url, duration: duration, position: data["positionSec"]?.number ?? 0, waveform: data["waveform"]?.numbers ?? [],
                                  preview: data["audio"]?["preview"]?.bool ?? false, openURL: data["audio"]?["openUrl"]?.string))
        case "6.1.10":
            guard let cover = data["cover"]?.string, let name = data["name"]?.string, let meta = data["meta"]?.string, let line = data["oneLine"]?.string else { return nil }
            return .entry(.init(cover: cover, name: name, score: data["score"]?.number, meta: meta, oneLine: line, synopsis: data["synopsis"]?.string))
        case "1.1.10":
            guard let tonight = moonNight(data["tonight"]) else { return nil }
            return .moon(.init(title: titleText, tonight: tonight, tomorrow: moonNight(data["tomorrow"])))
        default:
            return moreBody(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    static func column(_ item: JSONValue) -> CardForm.Column? {
        guard let label = item["label"]?.string, let value = item["value"]?.number else { return nil }
        return .init(label: label, value: value, trend: item["trend"]?.string.flatMap(CardForm.Trend.init(rawValue:)), detail: item["detail"]?.string)
    }

    static func format(_ value: JSONValue?) -> CardForm.NumberFormat {
        value?.string.flatMap(CardForm.NumberFormat.init(rawValue:)) ?? .integer
    }

    static func coordinate(_ value: JSONValue?) -> CardForm.Coordinate? {
        guard let lat = value?["lat"]?.number, let lng = value?["lng"]?.number else { return nil }
        return .init(lat: lat, lng: lng)
    }

    /// 「T18:00」按手机时区读。
    static func date(_ text: String, calendar: Calendar) -> Date? {
        let parts = text.split(separator: "T")
        guard let day = parts.first?.split(separator: "-").compactMap({ Int($0) }), day.count == 3 else { return nil }
        let minute = parts.count > 1 ? CardForm.minutes(String(parts[1].prefix(5))) ?? 0 : 0
        return calendar.date(from: DateComponents(year: day[0], month: day[1], day: day[2], hour: minute / 60, minute: minute % 60))
    }

    /// 没给提醒时刻就在前一晚 20:00 提醒。
    static func eveBefore(_ date: Date, calendar: Calendar) -> Date {
        let eve = calendar.date(byAdding: .day, value: -1, to: calendar.startOfDay(for: date)) ?? date
        return calendar.date(bySettingHour: 20, minute: 0, second: 0, of: eve) ?? eve
    }

    static func yearMonth(_ text: String) -> (Int, Int)? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 2, (1...12).contains(parts[1]) else { return nil }
        return (parts[0], parts[1])
    }
}

extension JSONValue {
    subscript(key: String) -> JSONValue? {
        if case .object(let fields) = self { fields[key] } else { nil }
    }

    var string: String? { if case .string(let text) = self { text } else { nil } }
    var number: Double? { if case .number(let value) = self { value } else { nil } }
    var int: Int? { number.map { Int($0) } }
    var bool: Bool? { if case .bool(let value) = self { value } else { nil } }
    var array: [JSONValue]? { if case .array(let items) = self { items } else { nil } }
    var numbers: [Double]? { array?.compactMap(\.number) }
}
