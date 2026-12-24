import Foundation
import SofyWire

// 第五批（图表）样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch5Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "1.3.5":
            let candles = data["candles"]?.array?.compactMap { item -> CardForm.Candle? in
                guard let day = item["date"]?.string.flatMap({ date($0, calendar: calendar) }), let open = item["open"]?.number, let high = item["high"]?.number,
                      let low = item["low"]?.number, let close = item["close"]?.number, high >= low else { return nil }
                return .init(date: day, open: open, high: high, low: low, close: close)
            } ?? []
            guard (2...12).contains(candles.count), let prev = data["prevClose"]?.number else { return nil }
            return .candles(.init(candles: candles, prevClose: prev, alertLine: data["alertLine"]?.number))
        case "1.3.9":
            guard let mine = data["mine"]?.numbers, let reference = data["reference"]?.numbers, mine.count >= 2, mine.count == reference.count,
                  let mineName = data["mineName"]?.string, let referenceName = data["referenceName"]?.string, let point = data["pointName"]?.string else { return nil }
            return .linePair(.init(mine: mine, reference: reference, mineName: mineName, referenceName: referenceName, pointName: point, unit: data["unit"]?.string))
        case "1.3.10":
            let layers = data["layers"]?.array?.compactMap { item -> CardForm.Layer? in
                guard let label = item["label"]?.string, let values = item["values"]?.numbers, values.count >= 4 else { return nil }
                return .init(label: label, values: values, detail: item["detail"]?.string)
            } ?? []
            guard (2...4).contains(layers.count), Set(layers.map(\.values.count)).count == 1 else { return nil }
            return .layers(.init(layers: layers, focus: min(max(data["focus"]?.int ?? 0, 0), layers.count - 1)))
        case "1.3.11":
            guard let from = data["rangeStart"]?.string.flatMap({ date($0, calendar: calendar) }), let to = data["rangeEnd"]?.string.flatMap({ date($0, calendar: calendar) }),
                  to > from else { return nil }
            let span = to.timeIntervalSince(from)
            let place = { (day: Date) in min(max(day.timeIntervalSince(from) / span, 0), 1) }
            let items = data["items"]?.array?.compactMap { item -> CardForm.Span? in
                guard let label = item["label"]?.string, let start = item["start"]?.string.flatMap({ date($0, calendar: calendar) }),
                      let end = item["end"]?.string.flatMap({ date($0, calendar: calendar) }), end >= start else { return nil }
                return .init(label: label, start: place(start), end: place(end), detail: item["detail"]?.string, dates: start...end)
            } ?? []
            guard (2...5).contains(items.count) else { return nil }
            let today = now >= from && now <= to ? place(now) : nil
            return .gantt(.init(items: items, today: today, focus: min(max(data["focus"]?.int ?? 0, 0), items.count - 1)))
        case "1.3.12":
            guard let dayStart = data["dayStart"]?.int, (0...23).contains(dayStart) else { return nil }
            let window = (dayStart * 60)...(dayStart * 60 + 9 * 60)
            let items = data["items"]?.array?.compactMap { item -> CardForm.Span? in
                guard let label = item["label"]?.string, let start = item["start"]?.string.flatMap(CardForm.minutes),
                      let end = item["end"]?.string.flatMap(CardForm.minutes), end > start, window.contains(start), window.contains(end) else { return nil }
                return .init(label: label, start: Double(start), end: Double(end), detail: item["detail"]?.string)
            } ?? []
            guard (1...6).contains(items.count) else { return nil }
            return .agenda(.init(dayStart: dayStart, items: items, focus: min(max(data["focus"]?.int ?? 0, 0), items.count - 1)))
        case "1.3.13":
            guard let categories = data["categories"]?.array?.compactMap(\.string), (2...3).contains(categories.count), let unit = data["unit"]?.string else { return nil }
            let days = data["days"]?.array?.compactMap { item -> CardForm.StackDay? in
                guard let label = item["label"]?.string, let values = item["values"]?.numbers, values.count == categories.count else { return nil }
                return .init(label: label, values: values)
            } ?? []
            guard (3...10).contains(days.count) else { return nil }
            return .stackDays(.init(categories: categories, days: days, unit: unit, highlight: min(max(data["highlight"]?.int ?? 0, 0), days.count - 1)))
        case "1.3.14":
            guard let start = data["start"]?.string.flatMap(CardForm.minutes), let end = data["end"]?.string.flatMap(CardForm.minutes),
                  let subline = data["subline"]?.string else { return nil }
            let levels = data["levels"]?.array?.compactMap { item in item["key"]?.string.flatMap { key in item["name"]?.string.map { CardForm.Stairs.Level(key: key, name: $0) } } } ?? []
            let length = (end - start + 1440) % 1440
            let steps = data["segments"]?.array?.compactMap { item -> CardForm.Stairs.Step? in
                guard let key = item["level"]?.string, let level = levels.firstIndex(where: { $0.key == key }), let at = item["at"]?.string.flatMap(CardForm.minutes) else { return nil }
                return .init(level: level, at: (at - start + 1440) % 1440)
            } ?? []
            guard (2...5).contains(levels.count), !steps.isEmpty, length > 0 else { return nil }
            return .stairs(.init(start: start, length: length, levels: levels, steps: steps, subline: subline))
        case "1.3.15":
            let names = data["slotNames"]?.array?.compactMap(\.string) ?? []
            let items = data["items"]?.array?.enumerated().compactMap { index, item -> CardForm.Range? in
                guard let low = item["low"]?.number, let high = item["high"]?.number, high >= low else { return nil }
                return .init(label: names.indices.contains(index) ? names[index] : "\(index)", low: low, high: high)
            } ?? []
            guard (4...31).contains(items.count), let axis = data["axisLabels"]?.array?.compactMap(\.string), axis.count == 3 else { return nil }
            let highlight = data["highlight"]?["index"]?.int.flatMap { items.indices.contains($0) ? $0 : nil }
            return .ranges(.init(items: items, axisLabels: axis, highlight: highlight, highlightTag: data["highlight"]?["tag"]?.string))
        case "1.3.17":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Range? in
                guard let label = item["label"]?.string, let low = item["low"]?.number, let high = item["high"]?.number, high >= low else { return nil }
                return .init(label: label, low: low, high: high)
            } ?? []
            guard (3...10).contains(items.count), let unit = data["unit"]?.string else { return nil }
            return .bands(.init(items: items, unit: unit))
        case "1.3.18":
            let items = data["items"]?.array?.compactMap { item -> CardForm.DualPoint? in
                guard let label = item["label"]?.string, let bar = item["bar"]?.number, let line = item["line"]?.number else { return nil }
                return .init(label: label, bar: bar, line: line)
            } ?? []
            guard (3...14).contains(items.count), let barName = data["barName"]?.string, let lineName = data["lineName"]?.string,
                  let barUnit = data["barUnit"]?.string, let lineUnit = data["lineUnit"]?.string else { return nil }
            return .dual(.init(items: items, barName: barName, lineName: lineName, barUnit: barUnit, lineUnit: lineUnit,
                               highlight: min(max(data["highlight"]?.int ?? 0, 0), items.count - 1)))
        case "1.4.3":
            let bins = data["bins"]?.array?.compactMap { item -> CardForm.Bin? in
                guard let low = item["low"]?.number, let high = item["high"]?.number, let count = item["count"]?.int else { return nil }
                return .init(low: low, high: high, count: count)
            } ?? []
            guard (3...12).contains(bins.count), let unit = data["unit"]?.string, let countUnit = data["countUnit"]?.string,
                  let marker = data["markerBin"]?.int, bins.indices.contains(marker), let text = data["markerText"]?.string else { return nil }
            return .histogram(.init(bins: bins, unit: unit, countUnit: countUnit, markerBin: marker, markerText: text, markerDetail: data["markerDetail"]?.string))
        case "1.5.2":
            guard let start = data["start"]?.string.flatMap(CardForm.minutes), let end = data["end"]?.string.flatMap(CardForm.minutes) else { return nil }
            let segments = data["segments"]?.array?.compactMap { item -> CardForm.SleepBar.Segment? in
                guard let level = item["level"]?.string.flatMap(CardForm.SleepBar.Level.init), let minutes = item["minutes"]?.int ?? item["minutes"]?.string.flatMap(CardForm.duration),
                      minutes > 0 else { return nil }
                return .init(level: level, minutes: minutes)
            } ?? []
            guard segments.count >= 2 else { return nil }
            var names: [CardForm.SleepBar.Level: String] = [:]
            for level in [CardForm.SleepBar.Level.low, .mid, .high] { names[level] = data["levelNames"]?[level.rawValue]?.string }
            return .sleepBar(.init(start: start, end: end, segments: segments, levelNames: names, markName: data["markName"]?.string))
        case "1.5.4":
            let tiles = data["tiles"]?.array?.compactMap { item -> CardForm.Tile? in
                guard let label = item["label"]?.string, let share = item["share"]?.number, share > 0, let change = item["change"]?.number,
                      let detail = item["detail"]?.string else { return nil }
                return .init(label: label, share: share, change: change, changeText: item["changeText"]?.string, detail: detail)
            } ?? []
            guard (2...6).contains(tiles.count) else { return nil }
            return .treemap(tiles.sorted { $0.share > $1.share })
        case "1.6.4":
            guard let left = data["leftName"]?.string, let right = data["rightName"]?.string, let both = data["bothCount"]?.int,
                  let leftDetail = data["leftDetail"]?.string, let rightDetail = data["rightDetail"]?.string, let bothDetail = data["bothDetail"]?.string else { return nil }
            return .venn(.init(leftName: left, rightName: right, bothCount: both, leftDetail: leftDetail, rightDetail: rightDetail, bothDetail: bothDetail))
        case "1.7.2":
            guard let unit = data["unit"]?.string, let verb = data["verb"]?.string else { return nil }
            var values: [Date: Double] = [:]
            for item in data["days"]?.array ?? [] {
                if let day = item["date"]?.string.flatMap({ date($0, calendar: calendar) }), let value = item["value"]?.number { values[calendar.startOfDay(for: day)] = value }
            }
            guard !values.isEmpty else { return nil }
            let grid = heatGrid(values, now: now, calendar: calendar)
            return .heatmap(.init(weeks: grid.values, dates: grid.dates, unit: unit, verb: verb, caption: data["caption"]?.string))
        case "1.7.4":
            let points = data["points"]?.array?.compactMap { item -> CardForm.Dot? in
                guard let x = item["x"]?.number, let y = item["y"]?.number, let detail = item["detail"]?.string else { return nil }
                return .init(x: x, y: y, highlight: item["highlight"]?.bool ?? false, detail: detail)
            } ?? []
            guard points.count >= 3 else { return nil }
            return .scatter(.init(points: Array(points.prefix(24)), trend: data["trend"]?.bool ?? true))
        case "1.7.5":
            let items = data["items"]?.array?.compactMap { item -> CardForm.Dot? in
                guard let x = item["x"]?.number, let y = item["y"]?.number, let detail = item["detail"]?.string else { return nil }
                return .init(x: min(max(x, 0), 1), y: min(max(y, 0), 1), highlight: item["highlight"]?.bool ?? false, detail: detail)
            } ?? []
            guard (2...8).contains(items.count), let corner = data["cornerLabel"]?.string else { return nil }
            return .quadrant(.init(cornerLabel: corner, items: items))
        case "1.7.10":
            guard let length = data["length"]?.int, length > 1, let today = data["today"]?.int, (1...length).contains(today) else { return nil }
            let phases = data["phases"]?.array?.compactMap { item -> CardForm.Phase? in
                guard let label = item["label"]?.string, let start = item["startDay"]?.int, let end = item["endDay"]?.int, start <= end,
                      (1...length).contains(start), (1...length).contains(end), let detail = item["detail"]?.string else { return nil }
                return .init(label: label, startDay: start, endDay: end, red: item["tone"]?.string == "red", detail: detail)
            } ?? []
            guard !phases.isEmpty else { return nil }
            return .cycle(.init(length: length, today: today, todayDetail: data["todayDetail"]?.string, phases: phases))
        default:
            return batch6Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    /// 日历热力图的格子：最近 25 周，一列一周（周日在上），今天以后空着；没记的天算 0。
    static func heatGrid(_ values: [Date: Double], now: Date, calendar: Calendar) -> (values: [[Double?]], dates: [[Date?]]) {
        var gregorian = calendar
        gregorian.firstWeekday = 1
        let today = gregorian.startOfDay(for: now)
        let weekday = gregorian.component(.weekday, from: today) - 1
        guard let first = gregorian.date(byAdding: .day, value: -(24 * 7 + weekday), to: today) else { return ([], []) }
        var weeks: [[Double?]] = [], dates: [[Date?]] = []
        for week in 0..<25 {
            var column: [Double?] = [], days: [Date?] = []
            for day in 0..<7 {
                guard let date = gregorian.date(byAdding: .day, value: week * 7 + day, to: first), date <= today else { column.append(nil); days.append(nil); continue }
                column.append(values[date] ?? 0)
                days.append(date)
            }
            weeks.append(column)
            dates.append(days)
        }
        return (weeks, dates)
    }
}
