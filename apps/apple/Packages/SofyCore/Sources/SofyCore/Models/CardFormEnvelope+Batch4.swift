import Foundation
import SofyWire

// 第四批样子的字段（forms.json 的 fields）。缺了必填的、交不出去的（没有链接）都当没有信封，回到兜底版。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch4Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "1.1.4":
            guard let value = data["value"]?.number, let name = data["readingName"]?.string, let low = data["min"]?.number, let high = data["max"]?.number, high > low
            else { return nil }
            let bands = data["bands"]?.array?.compactMap { band -> CardForm.Gauge.Band? in
                guard let from = band["from"]?.number, let to = band["to"]?.number, let level = band["level"]?.string.flatMap(CardForm.Gauge.Level.init) else { return nil }
                return .init(from: from, to: to, level: level)
            } ?? []
            guard bands.count == 3 else { return nil }
            return .gauge(.init(value: value, readingName: name, min: low, max: high, bands: bands, sentText: data["sentText"]?.string))
        case "1.1.6":
            guard let progress = data["progress"]?.number, let remaining = data["remainingText"]?.string, let verb = data["verb"]?.string,
                  let eta = data["etaText"]?.string, let marker = data["marker"]?.string, let start = data["startText"]?.string,
                  let end = data["endText"]?.string, let tap = data["tapLabel"]?.string else { return nil }
            return .eta(.init(progress: min(max(progress / 100, 0), 1), remainingText: remaining, verb: verb, etaText: eta, marker: marker,
                              startText: start, endText: end, tapLabel: tap))
        case "1.1.8":
            guard let now = wind(data["now"]), let later = wind(data["later"]), let unit = data["levelUnit"]?.string else { return nil }
            return .compass(.init(now: now, later: later, levelUnit: unit))
        case "1.3.7":
            guard let before = reading(data["before"]), let after = reading(data["after"]) else { return nil }
            return .beforeAfter(.init(before: before, after: after, unit: data["unit"]?.string))
        case "2.1.7":
            guard let label = data["resultLabel"]?.string, let constant = data["constant"]?.number, let variable = data["variableLabel"]?.string,
                  let name = data["variableName"]?.string, let unit = data["resultUnit"]?.string,
                  let values = data["values"]?.numbers, !values.isEmpty, !values.contains(0) else { return nil }
            return .formula(.init(resultLabel: label, constant: constant, variableLabel: variable, variableName: name,
                                  variableUnit: data["variableUnit"]?.string, resultUnit: unit, values: Array(values.prefix(5))))
        case "2.1.10":
            guard let app = data["appName"]?.string, let time = data["time"]?.string, let headline = data["headline"]?.string,
                  let url = data["openUrl"]?.string else { return nil }
            return .notice(.init(appName: app, appIcon: data["appIcon"]?.string, iconLetter: data["iconLetter"]?.string, time: time, headline: headline,
                                 body: data["body"]?.string, stacked: data["stacked"]?.bool ?? false, handoff: .init(kind: .open, text: "", url: url)))
        case "2.1.11":
            guard let heading = data["heading"]?.string, let amount = money(data["amount"]), let app = data["appName"]?.string,
                  let url = data["openUrl"]?.string else { return nil }
            return .transfer(.init(heading: heading, amount: amount, message: data["message"]?.string,
                                   expiresAt: data["expiresAt"]?.string.flatMap { date($0, calendar: calendar) }, appName: app,
                                   handoff: .init(kind: .open, text: "", url: url, doneLabel: data["doneLabel"]?.string)))
        case "2.1.13":
            guard let name = data["cardName"]?.string, let number = data["maskedNumber"]?.string, let balance = money(data["balance"]),
                  let app = data["appName"]?.string, let url = data["openUrl"]?.string else { return nil }
            return .storedCard(.init(cardName: name, region: data["region"]?.string, maskedNumber: number, balanceLabel: data["balanceLabel"]?.string,
                                     balance: balance, lowThreshold: money(data["lowThreshold"]), appName: app,
                                     handoff: .init(kind: .open, text: "", url: url, doneLabel: data["doneLabel"]?.string)))
        case "2.2.4":
            guard let sender = data["sender"]?.string, let time = data["time"]?.string, let subject = data["subject"]?.string,
                  let preview = data["preview"]?.string, let url = data["mailUrl"]?.string else { return nil }
            return .mail(.init(sender: sender, senderAvatar: data["senderAvatar"]?.string, senderInitial: data["senderInitial"]?.string, time: time,
                               subject: subject, preview: preview,
                               handoff: .init(kind: .open, text: "", url: mailLink(url, draft: data["replyDraft"]?.string), doneLabel: data["doneLabel"]?.string)))
        case "2.4.3":
            guard let total = money(data["total"]), let each = money(data["perPerson"]) else { return nil }
            let people = data["people"]?.array?.compactMap { person -> CardForm.Receipt.Person? in
                guard let initial = person["initial"]?.string, let name = person["name"]?.string else { return nil }
                return .init(initial: initial, name: name, paid: person["paid"]?.bool ?? false)
            } ?? []
            guard (2...4).contains(people.count) else { return nil }
            let lines = data["lines"]?.array?.compactMap { line in line["name"]?.string.flatMap { name in line["amount"]?.number.map { CardForm.Receipt.Line(name: name, amount: $0) } } } ?? []
            return .receipt(.init(total: total, perPerson: each, lines: Array(lines.prefix(3)), people: people))
        case "2.5.6":
            let devices = data["devices"]?.array?.compactMap { device -> CardForm.Device? in
                guard let name = device["name"]?.string, let state = device["state"]?.string else { return nil }
                return .init(name: name, state: state, canTurnOff: device["canTurnOff"]?.bool ?? false, deviceId: device["deviceId"]?.string)
            } ?? []
            guard (2...4).contains(devices.count) else { return nil }
            return .devices(devices)
        case "2.5.7":
            let badges = data["badges"]?.array?.compactMap { badge -> CardForm.Badge? in
                guard let short = badge["short"]?.string else { return nil }
                return .init(short: short, got: badge["got"]?.bool ?? false, isNew: badge["isNew"]?.bool ?? false, detail: badge["detail"]?.string)
            } ?? []
            guard (3...6).contains(badges.count) else { return nil }
            return .badges(badges)
        case "6.1.13":
            guard let headline = data["headline"]?.string, let site = data["site"]?.string, let url = data["url"]?.string else { return nil }
            return .link(.init(headline: headline, site: site, thumb: data["thumb"]?.string, handoff: .init(kind: .open, text: "", url: url)))
        case "6.1.14":
            guard let avatar = data["avatar"]?.string, let name = data["name"]?.string, let role = data["role"]?.string else { return nil }
            return .contact(.init(avatar: avatar, name: name, role: role, org: data["org"]?.string))
        case "6.2.1":
            guard let from = data["from"]?.string, let to = data["to"]?.string, let depart = data["depart"]?.string, let arrive = data["arrive"]?.string,
                  let status = data["status"]?.string, let lines = data["arriveLines"]?.string, let label = data["arriveLabel"]?.string else { return nil }
            return .flight(.init(from: from, to: to, depart: depart, arrive: arrive, status: status, gate: data["gate"]?.string, arriveLines: lines,
                                 arriveLabel: label, progress: min(max((data["progress"]?.number ?? 0) / 100, 0), 1)))
        case "6.2.3":
            let rows = data["rows"]?.array?.compactMap { row -> CardForm.Stops.Row? in
                guard let name = row["name"]?.string, let left = row["left"]?.int, let text = row["leftText"]?.string, let more = row["more"]?.string else { return nil }
                return .init(name: name, left: min(max(left, 1), 5), leftText: text, more: more)
            } ?? []
            guard (2...3).contains(rows.count) else { return nil }
            return .stops(.init(rows: rows, highlight: min(max(data["highlight"]?.int ?? 0, 0), rows.count - 1)))
        case "6.2.4":
            guard let from = data["fromName"]?.string, let to = data["toName"]?.string, let rate = data["rate"]?.number, rate > 0,
                  let amounts = data["amounts"]?.numbers, !amounts.isEmpty, let text = data["rateText"]?.string else { return nil }
            return .convert(.init(fromName: from, toName: to, rate: rate, amounts: Array(amounts.prefix(3)), rateText: text))
        case "6.6.4":
            // 词在 data.word，标题说第几次见到它；老卡词写在标题里。
            guard let word = data["word"]?.string?.trimmed.nonEmpty ?? title?["text"]?.string?.trimmed.nonEmpty, let meaning = data["meaning"]?.string, let context = data["context"]?.string,
                  let source = data["contextSource"]?.string else { return nil }
            return .dictionary(.init(lead: title?["lead"]?.string?.trimmed.nonEmpty, word: word, phonetic: data["phonetic"]?.string, pos: data["pos"]?.string,
                                     meaning: meaning, context: context, contextSource: source))
        default:
            return batch5Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    static func money(_ value: JSONValue?) -> CardForm.Money? {
        if let number = value?.number { return .init(value: number) }
        guard let number = value?["value"]?.number else { return nil }
        return .init(value: number, currency: value?["currency"]?.string ?? "CNY")
    }

    static func wind(_ value: JSONValue?) -> CardForm.Wind? {
        guard let direction = value?["direction"]?.number, let title = value?["title"]?.string, let level = value?["level"]?.int else { return nil }
        return .init(direction: direction, title: title, level: level, gust: value?["gust"]?.int, when: value?["when"]?.string)
    }

    static func reading(_ value: JSONValue?) -> CardForm.Reading? {
        guard let number = value?["value"]?.number, let when = value?["when"]?.string, let detail = value?["detail"]?.string else { return nil }
        return .init(value: number, when: when, detail: detail)
    }

    /// 回信草稿放进 mailto 的正文；别的邮件链接原样交出去（草稿交不过去就不带）。
    static func mailLink(_ url: String, draft: String?) -> String {
        guard let draft, url.lowercased().hasPrefix("mailto:"), var parts = URLComponents(string: url) else { return url }
        parts.queryItems = (parts.queryItems ?? []) + [URLQueryItem(name: "body", value: draft)]
        return parts.url?.absoluteString ?? url
    }
}
