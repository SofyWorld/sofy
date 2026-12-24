import Foundation
import SofyWire

// 第七批（照片类）样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch7Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "3.1.4":
            guard let avatar = data["avatar"]?.string, let aside = data["aside"]?.string else { return nil }
            return .portrait(.init(avatar: avatar, aside: aside))
        case "3.1.5":
            guard let code = data["code"]?.string, !code.isEmpty, let primary = data["primary"]?.string, let lines = data["lines"]?.array?.compactMap(\.string) else { return nil }
            return .qrCode(.init(code: code, primary: primary, lines: Array(lines.prefix(2)), detail: Array((data["detail"]?.array?.compactMap(\.string) ?? []).prefix(2))))
        case "3.2.1":
            let items = snaps(data["items"])
            guard items.count == 4 else { return nil }
            return .albums(items)
        case "3.2.2":
            let items = snaps(data["items"])
            guard (2...4).contains(items.count) else { return nil }
            return .pile(.init(items: items, doneLabel: data["doneLabel"]?.string))
        case "3.2.3":
            let people = data["people"]?.array?.compactMap { item in item["avatar"]?.string.flatMap { avatar in item["status"]?.string.map { CardForm.Face(avatar: avatar, status: $0) } } } ?? []
            guard (2...6).contains(people.count) else { return nil }
            return .faces(.init(people: people, highlight: min(max(data["highlight"]?.int ?? 0, 0), people.count - 1)))
        case "3.2.4":
            guard let before = data["before"]?.string, let after = data["after"]?.string else { return nil }
            return .photoPair(.init(before: before, after: after, beforeTag: data["beforeTag"]?.string, afterTag: data["afterTag"]?.string))
        case "3.2.5":
            let items = snaps(data["items"])
            guard items.count == 4 else { return nil }
            return .collage(items)
        case "3.2.6":
            guard let size = data["size"]?.int, (2...5).contains(size), let terms = data["terms"]?.string else { return nil }
            let joined = data["joined"]?.array?.compactMap(\.string) ?? []
            guard joined.count < size else { return nil }
            return .groupBuy(.init(size: size, joined: joined, terms: terms, doneLabel: data["doneLabel"]?.string))
        case "3.2.7":
            let cards = data["cards"]?.array?.compactMap { item -> CardForm.WalletCard? in
                guard let name = item["name"]?.string, let detail = item["detail"]?.string, let headline = item["headline"]?.string,
                      let reason = item["reason"]?.string else { return nil }
                return .init(name: name, detail: detail, headline: headline, reason: reason,
                             tint: item["color"]?.string.flatMap(CardForm.WalletCard.Tint.init) ?? .black)
            } ?? []
            guard (2...3).contains(cards.count) else { return nil }
            return .wallet(.init(cards: cards, hint: data["hint"]?.string))
        case "3.3.1":
            let options = data["options"]?.array?.compactMap { item -> CardForm.Spot? in
                guard let image = item["image"]?.string, let name = item["name"]?.string else { return nil }
                return .init(image: image, name: name, rating: item["rating"]?.number, place: coordinate(item["place"]), doneLabel: item["doneLabel"]?.string)
            } ?? []
            guard (2...4).contains(options.count), let text = title?["text"]?.string?.trimmed.nonEmpty else { return nil }
            return .swipe(.init(title: text, spots: options))
        case "3.3.2":
            let steps = data["steps"]?.array?.compactMap { item in item["image"]?.string.flatMap { image in item["tip"]?.string.map { CardForm.Snap(image: image, note: $0) } } } ?? []
            guard (2...3).contains(steps.count) else { return nil }
            return .stepper(.init(steps: steps, doneLabel: data["doneLabel"]?.string))
        case "3.3.3":
            let frames = snaps(data["frames"])
            guard (3...5).contains(frames.count) else { return nil }
            return .timelapse(frames)
        case "6.1.1":
            guard let image = data["image"]?.string else { return nil }
            let facts = data["facts"]?.array?.compactMap { item in item["label"]?.string.flatMap { label in item["value"]?.string.map { CardForm.Fact(label: label, value: $0, more: item["more"]?.string) } } } ?? []
            guard (2...3).contains(facts.count) else { return nil }
            return .person(.init(image: image, facts: facts))
        case "6.1.2":
            guard let photo = data["photo"]?.string, let name = data["name"]?.string else { return nil }
            let booking = data["booking"].map { CardForm.Booking(time: $0["time"]?.string.flatMap { date($0, calendar: calendar) }, people: $0["people"]?.int) }
            return .place(CardForm.Venue(photo: photo, name: name, rating: data["rating"]?.number, facts: Array((data["facts"]?.array?.compactMap(\.string) ?? []).prefix(3)), booking: booking))
        case "6.1.3":
            guard let photo = data["photo"]?.string, let when = data["when"]?.string, let place = data["place"]?.string, let seat = data["seat"]?.string,
                  let code = data["code"]?.string, !code.isEmpty else { return nil }
            return .ticket(.init(photo: photo, when: when, place: place, seatLabel: data["seatLabel"]?.string, seat: seat, code: code))
        case "6.1.9":
            guard let photo = data["photo"]?.string, let source = data["source"]?.string, let ago = data["ago"]?.string, let headline = data["headline"]?.string,
                  let summary = data["summary"]?.string else { return nil }
            return .news(.init(photo: photo, source: source, ago: ago, headline: headline, summary: summary))
        case "6.1.11":
            guard let price = money(data["price"]) ?? data["price"]?["amount"]?.number.map({ CardForm.Money(value: $0, currency: data["price"]?["currency"]?.string ?? "CNY") }),
                  let subline = data["subline"]?.string, let image = data["image"]?.string, let url = data["url"]?.string else { return nil }
            return .product(.init(price: price, subline: subline, image: image, handoff: .init(kind: .open, text: "", url: url)))
        case "6.1.12":
            guard let avatar = data["avatar"]?.string, let name = data["name"]?.string, let stars = data["stars"]?.int, (1...5).contains(stars),
                  let quote = data["quote"]?.string else { return nil }
            return .review(.init(avatar: avatar, name: name, stars: stars, quote: quote, photos: Array((data["photos"]?.array?.compactMap(\.string) ?? []).prefix(3))))
        default:
            return batch8Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    static func snaps(_ value: JSONValue?) -> [CardForm.Snap] {
        value?.array?.compactMap { item in
            // 图是这几种样子的主角，配的那句可以没有。
            item["image"]?.string.flatMap { image in image.isEmpty ? nil : CardForm.Snap(image: image, note: item["note"]?.string ?? "", tag: item["tag"]?.string) }
        } ?? []
    }
}
