import Foundation
import SofyWire

// 第二批样子的字段（forms.json 的 fields），和 CardFormEnvelope.body 一样一种一段。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func moreBody(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.Body? {
        switch id {
        case "1.3.1":
            guard let series = data["series"]?.numbers, series.count >= 3, let unit = data["unit"]?.string else { return nil }
            let end = data["seriesEnd"]?.string.flatMap { date($0, calendar: calendar) } ?? now
            let labels = series.indices.map { index -> String in
                let day = calendar.date(byAdding: .day, value: index - (series.count - 1), to: end) ?? end
                return day.formatted(.dateTime.month(.defaultDigits).day())
            }
            return .line(.init(series: series, unit: unit, labels: labels, target: data["target"]?.number))
        case "1.3.2":
            guard let series = data["series"]?.numbers, let plan = data["plan"]?.numbers, series.count >= 3,
                  let names = data["periodNames"]?.array?.compactMap(\.string), names.count == series.count else { return nil }
            return .line(.init(series: series, unit: data["unit"]?.string ?? "", labels: names, plan: plan))
        case "1.3.4":
            guard let items = data["items"]?.array?.compactMap(column), items.count >= 3,
                  let positive = data["posWord"]?.string, let negative = data["negWord"]?.string else { return nil }
            return .bars(.init(items: Array(items.suffix(12)), format: format(data["format"]), verb: "", signed: (positive, negative)))
        case "1.2.2":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Meter? in
                guard let value = item["value"]?.number, let target = item["target"]?.number, target > 0 else { return nil }
                return .init(label: item["unit"]?.string ?? "", value: value, reference: target, unit: item["unit"]?.string, detail: item["detail"]?.string)
            } ?? []
            guard (2...3).contains(items.count) else { return nil }
            return .rings(items)
        case "1.2.5":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Meter? in
                guard let label = item["label"]?.string, let value = item["value"]?.number, let limit = item["limit"]?.number, limit > 0 else { return nil }
                return .init(label: label, value: value, reference: limit, detail: item["detail"]?.string)
            } ?? []
            guard items.count >= 2 else { return nil }
            return .meters(.init(items: Array(items.prefix(4))))
        case "1.4.5":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Meter? in
                guard let label = item["label"]?.string, let before = item["before"]?.number, let after = item["after"]?.number else { return nil }
                return .init(label: label, value: after, reference: before, detail: item["detail"]?.string)
            } ?? []
            guard items.count >= 2, let before = data["beforeLabel"]?.string, let after = data["afterLabel"]?.string else { return nil }
            return .meters(.init(items: Array(items.prefix(4)), highlight: highlight(data, count: min(items.count, 4)), beforeLabel: before, afterLabel: after))
        case "1.4.7":
            let items = data["stages"]?.array?.compactMap { item -> CardForm.Meter? in
                guard let label = item["label"]?.string, let value = item["value"]?.number else { return nil }
                return .init(label: label, value: value, reference: value, detail: item["detail"]?.string)
            } ?? []
            guard items.count >= 3 else { return nil }
            return .meters(.init(items: Array(items.prefix(5)), highlight: highlight(data, count: min(items.count, 5))))
        case "1.5.1":
            guard let total = data["totalText"]?.string else { return nil }
            let slices = data["segments"]?.array?.compactMap { item -> CardForm.Slice? in
                guard let label = item["label"]?.string, let share = item["share"]?.number, let value = item["valueText"]?.string else { return nil }
                return .init(label: label, share: share, valueText: value, detail: item["detail"]?.string)
            } ?? []
            guard (2...4).contains(slices.count) else { return nil }
            return .donut(.init(totalText: total, slices: slices))
        case "2.2.2", "2.3.3":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Tag? in
                guard let text = item["word"]?.string ?? item["name"]?.string else { return nil }
                return .init(text: text, score: item["score"]?.string, detail: item["explain"]?.string ?? item["detail"]?.string ?? text)
            } ?? []
            guard items.count >= 2 else { return nil }
            return .tags(.init(items: Array(items.prefix(id == "2.3.3" ? 3 : 4)), highlight: highlight(data, count: min(items.count, id == "2.3.3" ? 3 : 4))))
        case "2.3.5":
            let stages = data["stages"]?.array?.compactMap { item -> CardForm.Stage? in
                guard let name = item["name"]?.string, let state = item["state"]?.string.flatMap(CardForm.Stage.State.init(rawValue:)) else { return nil }
                return .init(name: name, state: state, detail: item["detail"]?.string)
            } ?? []
            guard (2...5).contains(stages.count) else { return nil }
            return .tracker(stages)
        case "2.4.2":
            let groups = data["groups"]?.array?.compactMap { group -> CardForm.ItemGroup? in
                guard let name = group["name"]?.string else { return nil }
                let items = group["items"]?.array?.compactMap { item in
                    item["text"]?.string.map { CardForm.TodoItem(text: $0, done: item["done"]?.bool ?? false) }
                } ?? []
                return items.isEmpty ? nil : .init(name: name, items: Array(items.prefix(3)))
            } ?? []
            guard !groups.isEmpty else { return nil }
            return .groups(Array(groups.prefix(2)))
        case "2.5.4":
            guard let options = data["options"]?.array?.compactMap(\.string), (2...4).contains(options.count),
                  let answer = data["answer"]?.int, options.indices.contains(answer) else { return nil }
            return .choice(.init(options: options, answer: answer, rightText: data["rightText"]?.string, wrongText: data["wrongText"]?.string))
        case "2.1.6":
            guard let target = data["targetAt"]?.string.flatMap({ date($0, calendar: calendar) }), target > now,
                  let back = data["backTitle"]?.string else { return nil }
            return .countdown(.init(target: target, backTitle: back, backNote: data["backNote"]?.string, dateText: data["dateText"]?.string))
        case "6.2.7":
            guard let today = sky(data["today"]) else { return nil }
            return .weather(.init(today: today, tomorrow: sky(data["tomorrow"])))
        case "1.7.1":
            guard let columns = data["columns"]?.array?.compactMap(\.string), !columns.isEmpty else { return nil }
            let rows = data["rows"]?.array?.compactMap { row -> [CardForm.Cell]? in
                let cells = row["cells"]?.array?.map { CardForm.Cell(glyph: $0["glyph"]?.string ?? "", detail: $0["detail"]?.string) } ?? []
                return cells.count == columns.count ? cells : nil
            } ?? []
            guard !rows.isEmpty else { return nil }
            let names = data["rows"]?.array?.compactMap { $0["name"]?.string } ?? []
            return .table(.init(columns: columns, rows: Array(rows.prefix(3)), rowNames: names, highlightColumn: data["highlightColumn"]?.int))
        case "1.2.4":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Mini? in
                guard let label = item["label"]?.string, let series = item["series"]?.numbers, series.count >= 3, let change = item["change"]?.string else { return nil }
                return .init(label: label, series: series, change: change, detail: item["detail"]?.string)
            } ?? []
            guard items.count >= 2 else { return nil }
            return .minis(.init(items: Array(items.prefix(3)), highlight: highlight(data, count: min(items.count, 3))))
        case "1.2.7":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Mini? in
                guard let label = item["label"]?.string, let price = item["price"]?.string, let pct = item["changePct"]?.string else { return nil }
                return .init(label: label, value: price, change: pct, alternate: item["changeAmt"]?.string)
            } ?? []
            guard items.count >= 2 else { return nil }
            return .minis(.init(items: Array(items.prefix(4)), highlight: highlight(data, count: min(items.count, 4)), alternateNote: data["amtText"]?.string))
        default:
            return batch3Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    /// 天气的一天：信封里可能是一个对象，也可能是只有一个对象的数组。
    static func sky(_ value: JSONValue?) -> CardForm.Sky? {
        let item = value?.array?.first ?? value
        guard let text = item?["value"]?.string, let icon = item?["icon"]?.string.flatMap(CardForm.Sky.Icon.init(rawValue:)) else { return nil }
        return .init(value: text, icon: icon, text: item?["lines"]?.string ?? item?["text"]?.string ?? "")
    }
}
