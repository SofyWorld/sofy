import Foundation
import SofyWire

// 第六批（关系、结构、会动的）样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch6Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "1.3.16":
            guard let samples = data["samples"]?.numbers, samples.count >= 8, let reading = data["reading"]?.number, let text = data["readingText"]?.string else { return nil }
            return .wave(.init(samples: samples, reading: reading, readingText: text, playbackReadings: data["playbackReadings"]?.numbers ?? []))
        case "1.4.2":
            let rows = data["rows"]?.array?.compactMap { row -> CardForm.StandingRow? in
                guard let rank = row["rank"]?.int, let name = row["name"]?.string, let value = row["value"]?.number, let detail = row["detail"]?.string else { return nil }
                return .init(rank: rank, name: name, value: value, isMe: row["isMe"]?.bool ?? false, detail: detail)
            } ?? []
            guard (2...5).contains(rows.count), rows.filter(\.isMe).count == 1 else { return nil }
            return .standings(rows)
        case "1.4.4":
            guard let name = data["name"]?.string, let current = data["current"]?.string, let value = CardForm.number(current)?.value else { return nil }
            let ranges = data["ranges"]?.array?.compactMap { item -> CardForm.RangeSpan? in
                guard let caption = item["caption"]?.string, let low = item["low"]?.number, let high = item["high"]?.number, high > low,
                      let lowText = item["lowText"]?.string, let highText = item["highText"]?.string, let note = item["note"]?.string else { return nil }
                return .init(caption: caption, low: low, high: high, lowText: lowText, highText: highText, note: note)
            } ?? []
            guard ranges.count == 2 else { return nil }
            return .rangeBar(.init(name: name, current: current, value: value, ranges: ranges))
        case "1.5.5":
            guard let root = node(data["root"]) else { return nil }
            let children = data["children"]?.array?.compactMap(node) ?? []
            guard (2...3).contains(children.count) else { return nil }
            let expand = min(max(data["expand"]?.int ?? children.count / 2, 0), children.count - 1)
            return .tree(.init(root: root, children: children, expand: expand, grandchildren: Array((data["grandchildren"]?.array?.compactMap(node) ?? []).prefix(2))))
        case "1.5.6":
            let semis = data["semis"]?.array?.compactMap { item -> CardForm.Semi? in
                guard let top = item["top"]?.string, let bottom = item["bottom"]?.string, let winner = item["winner"]?.string, let detail = item["detail"]?.string else { return nil }
                return .init(top: top, bottom: bottom, topWins: winner == "top", detail: detail)
            } ?? []
            guard semis.count == 2, let finals = data["finalistDetails"]?.array?.compactMap(\.string), finals.count == 2,
                  let score = data["score"]?.string, let scoreDetail = data["scoreDetail"]?.string else { return nil }
            return .bracket(.init(semis: semis, finalistDetails: finals, score: score, scoreDetail: scoreDetail))
        case "1.5.7":
            let groups = data["groups"]?.array?.compactMap { slice($0, key: "key") } ?? []
            let parts = data["parts"]?.array?.compactMap { slice($0, key: nil) } ?? []
            guard (2...4).contains(groups.count), !parts.isEmpty, let legend = data["legend"]?.array?.compactMap(\.string) else { return nil }
            return .sunburst(.init(groups: groups, parts: parts, legend: Array(legend.prefix(3))))
        case "1.6.1":
            guard let name = data["center"]?["name"]?.string, let detail = data["center"]?["detail"]?.string else { return nil }
            let nodes = data["nodes"]?.array?.compactMap { item -> CardForm.Node? in
                guard let key = item["key"]?.string, let name = item["name"]?.string, let detail = item["detail"]?.string else { return nil }
                return .init(key: key, label: name, detail: detail)
            } ?? []
            let links = data["links"]?.array?.compactMap { item -> CardForm.Link? in
                guard let from = item["from"]?.string, let to = item["to"]?.string else { return nil }
                return .init(from: from, to: to, hot: item["hot"]?.bool ?? false)
            } ?? []
            guard (2...4).contains(nodes.count), !links.isEmpty else { return nil }
            return .network(.init(center: .init(key: "center", label: name, detail: detail), nodes: nodes, links: links))
        case "1.6.2":
            let steps = data["steps"]?.array?.compactMap(node) ?? []
            guard steps.count == 3 else { return nil }
            return .chain(.init(steps: steps, loop: data["loop"]?.bool ?? true))
        case "1.6.3":
            let sources = data["sources"]?.array?.compactMap { slice($0, key: "key", share: "value") } ?? []
            let targets = data["targets"]?.array?.compactMap { slice($0, key: "key", share: "value") } ?? []
            let flows = data["flows"]?.array?.compactMap { item -> CardForm.Flow? in
                guard let from = item["from"]?.string, let to = item["to"]?.string, let value = item["value"]?.number, value > 0 else { return nil }
                return .init(from: from, to: to, value: value)
            } ?? []
            guard (1...3).contains(sources.count), (2...5).contains(targets.count), !flows.isEmpty else { return nil }
            return .sankey(.init(sources: sources, targets: targets, flows: flows))
        case "1.7.7":
            let cells = data["cells"]?.array?.compactMap { item -> CardForm.District? in
                guard let row = item["row"]?.int, (0...3).contains(row), let col = item["col"]?.int, (0...2).contains(col), let label = item["label"]?.string,
                      let value = item["value"]?.number, let detail = item["detail"]?.string else { return nil }
                return .init(row: row, col: col, label: label, value: value, detail: detail, highlight: item["highlight"]?.bool ?? false)
            } ?? []
            guard cells.count >= 3 else { return nil }
            return .districts(cells)
        case "1.7.8":
            guard let subline = data["subline"]?.string, let leave = data["leaveAt"]?.string, let remind = data["remindAt"]?.string.flatMap(CardForm.minutes),
                  let done = data["doneLabel"]?.string else { return nil }
            return .route(.init(subline: subline, leaveAt: leave, handoff: .init(kind: .remind, text: "", at: upcoming(remind, now: now, calendar: calendar), doneLabel: done)))
        case "1.7.9":
            guard let start = data["startLabel"]?.string, let end = data["endLabel"]?.string else { return nil }
            let views = data["views"]?.array?.compactMap { item -> CardForm.DayView? in
                guard let title = item["title"]?.string, let from = item["start"]?.string.flatMap(CardForm.minutes), let to = item["end"]?.string.flatMap(CardForm.minutes),
                      let note = item["note"]?.string else { return nil }
                return .init(title: title, start: from, end: to, note: note)
            } ?? []
            guard views.count == 2 else { return nil }
            return .dayClock(.init(startLabel: start, endLabel: end, views: views))
        case "2.3.4":
            let lines = data["lines"]?.array?.compactMap { item -> CardForm.Utterance? in
                guard let text = item["text"]?.string else { return nil }
                return .init(mine: item["speaker"]?.string == "me", text: text, audio: item["audio"]?.string)
            } ?? []
            guard (2...4).contains(lines.count) else { return nil }
            return .dialogue(.init(lines: lines, audio: data["audio"]?.string))
        case "2.6.1":
            guard let center = data["center"]?.string else { return nil }
            let branches = data["branches"]?.array?.compactMap { item in item["text"]?.string.flatMap { text in item["explain"]?.string.map { CardForm.Node(label: text, detail: $0) } } } ?? []
            guard branches.count == 4 else { return nil }
            return .mindmap(.init(center: center, branches: branches))
        case "6.2.2":
            guard let line = data["line"]?.string, let suffix = data["lineSuffix"]?.string, let stations = data["stations"]?.array?.compactMap(\.string), stations.count == 5,
                  let here = data["here"]?.int, (1...3).contains(here) else { return nil }
            let directions = data["directions"]?.array?.compactMap { item in item["toward"]?.string.flatMap { toward in item["minutes"]?.int.map { CardForm.Direction(toward: toward, minutes: $0) } } } ?? []
            guard directions.count == 2 else { return nil }
            return .lineStrip(.init(line: line, lineSuffix: suffix, directions: directions, stations: stations, here: here))
        case "6.2.5":
            let hours = data["hours"]?.array?.compactMap { item -> CardForm.HourWeather? in
                guard let hour = item["hour"]?.int, let icon = item["icon"]?.string, let value = item["value"]?.number else { return nil }
                return .init(hour: hour, icon: icon, value: value, mark: item["mark"]?.bool ?? false)
            } ?? []
            guard (3...8).contains(hours.count) else { return nil }
            let remind = data["remindAt"]?.string.flatMap(CardForm.minutes).map { CardForm.Handoff(kind: .remind, text: "", at: upcoming($0, now: now, calendar: calendar)) }
            return .weatherStrip(.init(hours: hours, valueUnit: data["valueUnit"]?.string ?? "°", handoff: remind))
        case "6.2.6":
            guard let home = data["home"]?.string, let away = data["away"]?.string, let homeScore = data["homeScore"]?.int, let awayScore = data["awayScore"]?.int,
                  let clock = data["clock"]?.string, let progress = data["progress"]?.number else { return nil }
            let events = data["events"]?.array?.compactMap { item -> CardForm.Goal? in
                guard let at = item["at"]?.number, let text = item["text"]?.string else { return nil }
                return .init(at: min(max(at / 100, 0), 1), text: text, home: item["side"]?.string != "away")
            } ?? []
            return .score(.init(home: home, away: away, homeScore: homeScore, awayScore: awayScore, clock: clock, progress: min(max(progress / 100, 0), 1),
                                events: Array(events.prefix(4)), handoff: data["url"]?.string.map { .init(kind: .open, text: "", url: $0) }))
        case "新":
            guard let rounds = data["rounds"]?.int, (3...10).contains(rounds), let inhale = seconds(data["inhale"]), (3...6).contains(inhale),
                  let exhale = seconds(data["exhale"]), (4...8).contains(exhale), let idle = data["idleText"]?.string else { return nil }
            let hold = seconds(data["hold"]) ?? 0
            guard (0...7).contains(hold) else { return nil }
            return .breath(.init(rounds: rounds, inhale: inhale, hold: hold, exhale: exhale, idleText: idle))
        default:
            return batch7Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    static func node(_ value: JSONValue?) -> CardForm.Node? {
        guard let label = value?["label"]?.string, let detail = value?["detail"]?.string else { return nil }
        return .init(key: value?["key"]?.string ?? "", label: label, detail: detail, highlight: value?["highlight"]?.bool ?? false)
    }

    static func slice(_ value: JSONValue, key: String?, share: String = "share") -> CardForm.Portion? {
        guard let amount = value[share]?.number, amount > 0, let detail = value["detail"]?.string else { return nil }
        return .init(key: key.flatMap { value[$0]?.string } ?? "", group: value["group"]?.string ?? "", label: value["label"]?.string ?? "",
                     share: amount, detail: detail, highlight: value["highlight"]?.bool ?? false)
    }

    /// 呼吸几秒：数字或「4 秒」。
    static func seconds(_ value: JSONValue?) -> Int? {
        if let number = value?.int { return number }
        return value?.string.flatMap { Int($0.prefix { $0.isNumber }) }
    }

    /// 今天这个钟点；已经过了就是明天的。
    static func upcoming(_ minute: Int, now: Date, calendar: Calendar) -> Date? {
        guard let today = calendar.date(bySettingHour: minute / 60, minute: minute % 60, second: 0, of: now) else { return nil }
        return today > now ? today : calendar.date(byAdding: .day, value: 1, to: today)
    }
}
