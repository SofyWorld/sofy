import Foundation
import SofyWire

// 第三批样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch3Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.Body? {
        switch id {
        case "1.1.5":
            guard let done = data["done"]?.int, let total = data["total"]?.int, (2...12).contains(total), done <= total,
                  let item = data["itemName"]?.string, let measure = data["measure"]?.string else { return nil }
            return .ring(.init(done: done, total: total, itemName: item, doneText: data["doneText"]?.string, measure: measure))
        case "1.1.7":
            guard let value = data["value"]?.number, let low = data["min"]?.number, let high = data["max"]?.number, high > low,
                  let from = data["bandFrom"]?.number, let to = data["bandTo"]?.number, let text = data["bandText"]?.string else { return nil }
            let ticks = data["ticks"]?.array?.compactMap { tick in tick["at"]?.number.flatMap { at in tick["text"]?.string.map { CardForm.Tick(at: at, text: $0) } } } ?? []
            return .scale(.init(value: value, min: low, max: high, ticks: ticks, bandFrom: from, bandTo: to, bandText: text))
        case "1.1.9":
            guard let start = data["start"]?.string.flatMap(CardForm.minutes), let end = data["end"]?.string.flatMap(CardForm.minutes), end > start,
                  let text = data["endText"]?.string else { return nil }
            let current = data["now"]?.string.flatMap(CardForm.minutes) ?? calendar.component(.hour, from: now) * 60 + calendar.component(.minute, from: now)
            return .arc(.init(start: start, end: end, now: current, endText: text))
        case "1.2.3":
            guard let items = data["items"]?.array?.compactMap(column), (3...6).contains(items.count),
                  let low = data["scaleMin"]?.number, let high = data["scaleMax"]?.number, high > low else { return nil }
            return .radar(.init(items: items, scaleMin: low, scaleMax: high, highlight: highlight(data, count: items.count)))
        case "1.2.6":
            let clocks = data["items"]?.array?.compactMap { item -> CardForm.WorldClock? in
                guard let label = item["label"]?.string, let zone = item["timeZone"]?.string, TimeZone(identifier: zone) != nil else { return nil }
                return .init(label: label, timeZone: zone, isHome: item["isHome"]?.bool ?? false)
            } ?? []
            guard (2...4).contains(clocks.count) else { return nil }
            return .clocks(clocks)
        case "1.3.6":
            guard let start = column(data["start"] ?? .null), let steps = data["steps"]?.array?.compactMap(column), (2...6).contains(steps.count),
                  let end = data["endLabel"]?.string else { return nil }
            return .waterfall(.init(start: start, steps: steps, endLabel: end, format: format(data["format"])))
        case "1.3.8":
            let lines = data["items"]?.array?.compactMap { item -> CardForm.RankLine? in
                guard let label = item["label"]?.string, let ranks = item["ranks"]?.numbers?.map({ Int($0) }), ranks.count >= 2 else { return nil }
                return .init(label: label, ranks: ranks, detail: item["detail"]?.string)
            } ?? []
            guard (2...5).contains(lines.count) else { return nil }
            return .ranks(.init(items: lines, focus: min(data["focus"]?.int ?? 0, lines.count - 1)))
        case "1.4.6":
            let rows = data["rows"]?.array?.compactMap { row -> CardForm.Meter? in
                guard let label = row["label"]?.string, let left = row["left"]?.number, let right = row["right"]?.number else { return nil }
                return .init(label: label, value: right, reference: left, detail: row["detail"]?.string)
            } ?? []
            guard rows.count >= 2, let left = data["leftLabel"]?.string, let right = data["rightLabel"]?.string else { return nil }
            return .meters(.init(items: Array(rows.prefix(5)), highlight: highlight(data, count: min(rows.count, 5)), beforeLabel: left, afterLabel: right))
        case "1.5.3":
            guard let whole = data["whole"]?.string else { return nil }
            let groups = data["groups"]?.array?.compactMap { group -> CardForm.HundredGroup? in
                guard let count = group["count"]?.int, let heading = group["heading"]?.string, let detail = group["detail"]?.string else { return nil }
                return .init(count: count, heading: heading, detail: detail)
            } ?? []
            guard (2...4).contains(groups.count), groups.map(\.count).reduce(0, +) <= 100 else { return nil }
            return .hundred(.init(whole: whole, groups: groups))
        case "2.4.1":
            let sections = data["sections"]?.array?.compactMap { item -> CardForm.Section? in
                guard let title = item["title"]?.string else { return nil }
                return .init(title: title, children: item["children"]?.array?.compactMap(\.string) ?? [], current: item["current"]?.bool ?? false, detail: item["detail"]?.string)
            } ?? []
            guard sections.count >= 2 else { return nil }
            return .outline(Array(sections.prefix(4)))
        case "2.5.1":
            let columns = data["columns"]?.array?.compactMap { item -> CardForm.CompareColumn? in
                guard let short = item["short"]?.string, let name = item["name"]?.string, let summary = item["summary"]?.string else { return nil }
                return .init(short: short, name: name, summary: summary)
            } ?? []
            guard (2...3).contains(columns.count) else { return nil }
            let rows = data["rows"]?.array?.compactMap { row -> CardForm.CompareRow? in
                guard let label = row["label"]?.string, let values = row["values"]?.array?.compactMap(\.string), values.count == columns.count else { return nil }
                return .init(label: label, values: values, better: row["better"]?.int)
            } ?? []
            guard !rows.isEmpty else { return nil }
            return .compare(.init(columns: columns, rows: Array(rows.prefix(4)), recommended: data["recommended"]?.int))
        case "2.5.2":
            let options = data["options"]?.array?.compactMap { item -> CardForm.Option? in
                guard let price = item["price"]?.string, let caption = item["caption"]?.string else { return nil }
                return .init(price: price, caption: caption)
            } ?? []
            guard options.count == 2, let recommended = data["recommended"]?.int, options.indices.contains(recommended) else { return nil }
            let handoff = data["openUrl"]?.string.map { CardForm.Handoff(kind: .open, text: "", url: $0, doneLabel: data["doneLabel"]?.string) }
            return .options(.init(options: options, recommended: recommended, handoff: handoff))
        case "2.5.3":
            guard let pros = data["pros"]?.array?.compactMap(\.string), let cons = data["cons"]?.array?.compactMap(\.string), !pros.isEmpty, !cons.isEmpty else { return nil }
            return .proscons(.init(pros: Array(pros.prefix(4)), cons: Array(cons.prefix(4)), proWins: data["proWins"]?.string, conWins: data["conWins"]?.string))
        case "2.1.9":
            guard let name = data["fileName"]?.string, let type = data["fileType"]?.string, let url = data["fileUrl"]?.string else { return nil }
            return .file(.init(name: name, type: type, pages: data["pageCount"]?.int, size: data["fileSize"]?.string,
                               handoff: .init(kind: .open, text: "", url: url)))
        case "2.1.5":
            // 竖排只给很短的（两列加起来 8 个字以内）、信封明确要竖排的；多了换 2.1.4 一句引语。自动映射一律不选竖排。
            guard let lines = data["lines"]?.array?.compactMap(\.string), lines.count == 2, lines.allSatisfy({ (1...4).contains($0.count) }),
                  lines.reduce(0, { $0 + $1.count }) <= 8,
                  let author = data["author"]?.string?.trimmed.nonEmpty,
                  let meanings = data["meanings"]?.array?.compactMap(\.string), meanings.count == 2 else { return nil }
            return .vertical(.init(lines: lines, author: author, meanings: meanings))
        case "2.1.12":
            guard let number = data["number"]?.string, let ahead = data["ahead"]?.int, let unit = data["aheadUnit"]?.string else { return nil }
            return .queue(.init(heading: data["heading"]?.string, number: number, ahead: ahead, aheadUnit: unit,
                                waitMinutes: data["waitMinutes"]?.int, remindAtAhead: data["remindAtAhead"]?.int))
        default:
            return batch4Body(id: id, data: data, title: title, now: now, calendar: calendar).map { .more($0) }
        }
    }

    static func moonNight(_ value: JSONValue?) -> CardForm.MoonNight? {
        guard let phase = value?["phase"]?.number, let rise = value?["rise"]?.string, let direction = value?["direction"]?.string else { return nil }
        return .init(phase: phase, rise: rise, direction: direction, title: value?["title"]?.string, note: value?["note"]?.string)
    }
}
