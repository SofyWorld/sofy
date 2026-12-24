import Foundation

// 第七批：照片类的样子（CardForm.More 里的 portrait…review），字段名照 forms.json。

extension CardForm {
    /// 一张照片加一句话（宫格、一摞、拼贴、分步图、时间推移共用）。
    public struct Snap: Equatable, Sendable {
        public var image: String
        public var note: String
        public var tag: String?
        public init(image: String, note: String, tag: String? = nil) { self.image = image; self.note = note; self.tag = tag }
    }

    public struct Portrait: Equatable, Sendable {
        public var avatar: String
        public var aside: String
        public init(avatar: String, aside: String) { self.avatar = avatar; self.aside = aside }
    }

    public struct QRCode: Equatable, Sendable {
        public var code: String
        public var primary: String
        public var lines: [String]
        public var detail: [String]
        public init(code: String, primary: String, lines: [String], detail: [String] = []) { self.code = code; self.primary = primary; self.lines = lines; self.detail = detail }
    }

    public struct Pile: Equatable, Sendable {
        public var items: [Snap]
        public var doneLabel: String?
        public init(items: [Snap], doneLabel: String? = nil) { self.items = items; self.doneLabel = doneLabel }
    }

    public struct Face: Equatable, Sendable {
        public var avatar: String
        public var status: String
        public init(avatar: String, status: String) { self.avatar = avatar; self.status = status }
    }

    public struct Faces: Equatable, Sendable {
        public var people: [Face]
        public var highlight: Int
        public init(people: [Face], highlight: Int) { self.people = people; self.highlight = highlight }
    }

    public struct PhotoPair: Equatable, Sendable {
        public var before: String
        public var after: String
        public var beforeTag: String?
        public var afterTag: String?
        public init(before: String, after: String, beforeTag: String? = nil, afterTag: String? = nil) { self.before = before; self.after = after; self.beforeTag = beforeTag; self.afterTag = afterTag }
    }

    public struct GroupBuy: Equatable, Sendable {
        public var size: Int
        public var joined: [String]
        public var terms: String
        public var doneLabel: String?
        public init(size: Int, joined: [String], terms: String, doneLabel: String? = nil) { self.size = size; self.joined = joined; self.terms = terms; self.doneLabel = doneLabel }
        public var missing: Int { max(size - joined.count, 0) }
    }

    public struct WalletCard: Equatable, Sendable {
        public enum Tint: String, Equatable, Sendable { case black, blue, red }
        public var name: String
        public var detail: String
        public var headline: String
        public var reason: String
        public var tint: Tint
        public init(name: String, detail: String, headline: String, reason: String, tint: Tint) {
            self.name = name; self.detail = detail; self.headline = headline; self.reason = reason; self.tint = tint
        }
    }

    public struct Wallet: Equatable, Sendable {
        public var cards: [WalletCard]
        public var hint: String?
        public init(cards: [WalletCard], hint: String? = nil) { self.cards = cards; self.hint = hint }
    }

    public struct Spot: Equatable, Sendable {
        public var image: String
        public var name: String
        public var rating: Double?
        public var place: Coordinate?
        public var doneLabel: String?
        public init(image: String, name: String, rating: Double? = nil, place: Coordinate? = nil, doneLabel: String? = nil) {
            self.image = image; self.name = name; self.rating = rating; self.place = place; self.doneLabel = doneLabel
        }
    }

    /// 3.3.1 左右滑：照片铺满整张卡，标题压在照片上，所以标题字留在这里由样子自己画。
    public struct Swipe: Equatable, Sendable {
        public var title: String
        public var spots: [Spot]
        public init(title: String, spots: [Spot]) { self.title = title; self.spots = spots }
    }

    public struct Stepper: Equatable, Sendable {
        public var steps: [Snap]
        public var doneLabel: String?
        public init(steps: [Snap], doneLabel: String? = nil) { self.steps = steps; self.doneLabel = doneLabel }
    }

    public struct Fact: Equatable, Sendable {
        public var label: String
        public var value: String
        public var more: String?
        public init(label: String, value: String, more: String? = nil) { self.label = label; self.value = value; self.more = more }
    }

    public struct Person: Equatable, Sendable {
        public var image: String
        public var facts: [Fact]
        public init(image: String, facts: [Fact]) { self.image = image; self.facts = facts }
    }

    public struct Booking: Equatable, Sendable {
        public var time: Date?
        public var people: Int?
        public init(time: Date? = nil, people: Int? = nil) { self.time = time; self.people = people }
    }

    public struct Venue: Equatable, Sendable {
        public var photo: String
        public var name: String
        public var rating: Double?
        public var facts: [String]
        public var booking: Booking?
        public init(photo: String, name: String, rating: Double? = nil, facts: [String], booking: Booking? = nil) {
            self.photo = photo; self.name = name; self.rating = rating; self.facts = facts; self.booking = booking
        }
    }

    public struct Ticket: Equatable, Sendable {
        public var photo: String
        public var when: String
        public var place: String
        public var seatLabel: String?
        public var seat: String
        public var code: String
        public init(photo: String, when: String, place: String, seatLabel: String? = nil, seat: String, code: String) {
            self.photo = photo; self.when = when; self.place = place; self.seatLabel = seatLabel; self.seat = seat; self.code = code
        }
    }

    public struct News: Equatable, Sendable {
        public var photo: String
        public var source: String
        public var ago: String
        public var headline: String
        public var summary: String
        public init(photo: String, source: String, ago: String, headline: String, summary: String) {
            self.photo = photo; self.source = source; self.ago = ago; self.headline = headline; self.summary = summary
        }
    }

    public struct Product: Equatable, Sendable {
        public var price: Money
        public var subline: String
        public var image: String
        public var handoff: Handoff
        public init(price: Money, subline: String, image: String, handoff: Handoff) { self.price = price; self.subline = subline; self.image = image; self.handoff = handoff }
    }

    public struct Review: Equatable, Sendable {
        public var avatar: String
        public var name: String
        public var stars: Int
        public var quote: String
        public var photos: [String]
        public init(avatar: String, name: String, stars: Int, quote: String, photos: [String]) {
            self.avatar = avatar; self.name = name; self.stars = stars; self.quote = quote; self.photos = photos
        }
    }
}
