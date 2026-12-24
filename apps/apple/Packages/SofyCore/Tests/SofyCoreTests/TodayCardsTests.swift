import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 每张该用哪种样子，不能出现裸数当主角、下半截空、竖排、省略号；一屏里有蓝或红，带图的卡留着图，没按钮的卡有物件。
struct TodayCardsTests {
    private static let samples = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "packages/protocol/samples/compose/today-cards.json")

    private struct Frame: Decodable {
        let name: String
        let title: String
        let compose: JSONValue
        var hubOnly: Bool?
        var eventHour: Int?
        let expect: Expect
    }

    private struct Expect: Decodable {
        let expect: String
        var ground: String?
        var object: Bool?
        var whole: Bool?
    }

    /// 早上九点看这一屏。
    private static let now: Date = {
        var parts = DateComponents()
        (parts.year, parts.month, parts.day, parts.hour) = (2026, 11, 7, 9)
        return Calendar.current.date(from: parts) ?? .now
    }()

    /// 事的钟点：样本里写的是那天几点。排卡面时「现在」一路传进去（不看真钟），日子可以写死。
    private static func start(hour: Int) -> Date {
        Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: now) ?? now
    }

    /// 174 的方卡，字号照 App 的 token（ThingFaceView.room）。
    private static let room = ThingFace.Room(side: 174, padding: 14, gap: 8, line: 4, body: 13, floor: 9.5, words: 20,
                                             fact: 17, tag: 11, footer: 36, object: 64, meter: 6, item: 18, quote: 23, quoteMax: 44)

    private static func frames() throws -> [Frame] {
        try JSONDecoder().decode([Frame].self, from: Data(contentsOf: samples))
    }

    private static func cards() throws -> [(frame: Frame, card: ThingCard)] {
        let frames = try frames()
        let cards = frames.enumerated().map { index, frame in
            let start = frame.eventHour.map(Self.start(hour:))
            let clay = (frame.compose["stickers"]?.array ?? []).first { $0["type"]?.string == "clay" }?["text"]?.string
            var wire = WireCard(key: "card-\(index)", title: frame.title, shelf: .now, at: now, hubOnly: frame.hubOnly ?? false,
                                object: clay.map { WireCard.CardObject(name: $0) },
                                event: start.map { WireEvent(title: frame.title, start: $0, end: $0.addingTimeInterval(3_600), allDay: false, timezone: TimeZone.current.identifier) })
            wire.compose = frame.compose
            wire.composedAt = now
            wire.updatedAt = now.addingTimeInterval(-60)
            return ThingCard(card: wire, itemId: "card-\(index)", pinned: false, now: now)
        }
        return Array(zip(frames, TodayPicker.painted(cards, now: now)))
    }

    @Test func eachCardPicksTheRightLook() throws {
        for (frame, card) in try Self.cards() {
            let face = try #require(card.face, "\(frame.name) 没出卡")
            let fitted = face.fitted(in: Self.room)
            switch frame.expect.expect {
            case "any": break
            case "plain": #expect(fitted.face.form == nil || fitted.face.form?.id == "3.1.3", "\(frame.name) 应该是大字标题加物件")
            case "time":
                guard case .time = fitted.face.title else { Issue.record("\(frame.name) 应该是钟点标题"); continue }
            case "photo":
                #expect(fitted.face.form?.id == "3.1.1" || CardForm.photoBackground[fitted.face.form?.id ?? ""] != nil, "\(frame.name) 应该用图")
            default: #expect(fitted.face.form?.id == frame.expect.expect, "\(frame.name) 应该是 \(frame.expect.expect)，实际 \(fitted.face.form?.id ?? "兜底版")")
            }
            // 兜底版的内容整份装得进方卡（事实名字长时上下两行排，不挤成竖字、不截）。
            if fitted.face.form == nil {
                let used = fitted.face.titleHeight(Self.room) + fitted.face.contentHeight(room: Self.room, body: fitted.body)
                let hasObject = fitted.face.content.contains { if case .object = $0 { true } else { false } }
                if !hasObject { #expect(used <= Self.room.inner, "\(frame.name) 内容装不下（\(Int(used))）") }
            }
            // 竖排不出现在自动映射里。
            #expect(fitted.face.form?.id != "2.1.5", "\(frame.name) 不该竖排")
            // 裸数不当主角：标题是大数时，数得带单位。
            if case .figure(_, let value, let unit) = fitted.face.title {
                #expect(unit != nil || !value.allSatisfy { $0.isNumber || $0 == "." }, "\(frame.name) 把裸数 \(value) 当了主角")
            }
            // 下半截不空：内容至少占卡高七成（照片、图自己铺满，不算）。
            if case .color = fitted.face.ground {
                #expect(fitted.fill >= ThingFace.fillTarget, "\(frame.name) 下半截空着（\(Int(fitted.fill * 100))%）")
            }
            // 左下角不放日期。
            if let why = fitted.face.why?.plainText { #expect(why.range(of: #"\d+月\d+日"#, options: .regularExpression) == nil, "\(frame.name) 左下角放了日期 \(why)") }
            if let ground = frame.expect.ground { #expect(card.ground.rawValue == ground, "\(frame.name) 底色应该是 \(ground)，实际 \(card.ground)") }
            if frame.expect.whole == true {
                guard case .picture = fitted.face.ground else { Issue.record("\(frame.name) 的图应该完整显示、四周留白"); continue }
            }
        }
    }

    @Test func screenIsMixedAndKeepsPicturesAndObjects() throws {
        let cards = try Self.cards()
        let grounds = cards.map(\.card.ground)
        #expect(grounds.contains(.klein) || grounds.contains(.cadmium), "一屏里没有蓝也没有红")
        #expect(grounds.filter { $0 == .cadmium }.count <= 1, "一屏红超过一张")
        #expect(Set(grounds).count >= 3, "一屏颜色不够混排：\(grounds)")
        for (frame, card) in cards {
            let face = try #require(card.face)
            let assets = frame.compose["assets"]?.array ?? []
            if !assets.isEmpty {
                let pictured = switch face.ground { case .photo, .picture: true; case .color: false }
                #expect(pictured, "\(frame.name) 带图却没用图")
            }
            if frame.expect.object == true {
                let fitted = face.fitted(in: Self.room)
                let corner = if case .sticker = fitted.face.corner { true } else { false }
                let inside = fitted.face.content.contains { if case .object = $0 { true } else { false } }
                let cutout = if case .cutout = fitted.face.form?.body { true } else { false }
                #expect(corner || inside || cutout, "\(frame.name) 没按钮也没物件")
            }
        }
    }

    /// 后端 把样子信封并进 compose.layout（samples/server/card-envelope.json）：App 照信封画，照片铺底、标题大字。
    @Test func envelopeInsideComposeIsDrawn() throws {
        let url = Self.samples.deletingLastPathComponent().deletingLastPathComponent().appending(path: "server/card-envelope.json")
        let frame = try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: url))
        let body = try #require(frame["item"]?["body"])
        var wire = try JSONDecoder().decode(WireCard.self, from: JSONEncoder().encode(body))
        wire.composedAt = wire.updatedAt
        let face = try #require(ThingCard(card: wire, itemId: "envelope", pinned: false, now: Self.now).face)
        #expect(face.form?.id == "2.2.1")
        guard case .photo = face.ground else { Issue.record("信封说照片做底，没铺照片"); return }
        #expect(face.why == .said("去年今天"))
    }

    /// 样子信封解不开（这里睡眠的数据是坏的）：照兜底版画，左下角照样写信封里那句，不只剩一个大标题。
    @Test func brokenEnvelopeKeepsItsLabel() throws {
        let json = #"{"type":"card","key":"sleep","title":"昨晚睡了多久","shelf":"now","updatedAt":"2026-11-07T08:00:00.000Z","layout":{"form":"1.2.1","background":"white","title":{"style":"big","text":"昨晚睡了多久"},"label":"比平时少一小时","data":{"bars":"坏的"}}}"#
        let wire = try JSONDecoder().decode(WireCard.self, from: Data(json.utf8))
        let face = try #require(ThingCard(card: wire, itemId: "sleep", pinned: false, now: Self.now).face)
        #expect(face.why == .said("比平时少一小时"))
    }

    @Test func bareNumbersFromTheTitleAreNotHeroes() {
        #expect(ComposedFace.hero("8", headline: "一份记忆喂 8 个工具") == nil)
        #expect(ComposedFace.hero("2.6", headline: "GPT-Image-2.6 上线") == nil)
        #expect(ComposedFace.hero("18", headline: "这周跑了 18 公里")! == ("18", "公里"))
        #expect(ComposedFace.hero("¥4,820", headline: "这个月花了")! == ("¥4,820", nil))
        #expect(ComposedFace.withoutDates("11月7日") == nil)
        #expect(ComposedFace.withoutDates("11月7日　36氪") == "36氪")
    }

    /// 两张蓝底对阵卡挨着。深底和左右、上面的邻居撞色就换一色；白、红和照片不动。
    @Test func darkGroundsDoNotTouch() {
        #expect(ThingGround.balance([.klein, .klein, .paper]) == [.klein, .ink, .paper])
        #expect(ThingGround.balance([.ink, .paper, .ink]) == [.ink, .paper, .klein])
        #expect(ThingGround.balance([.klein, .klein], photo: [false, true]) == [.klein, .klein])
        #expect(ThingGround.balance([.paper, .paper, .klein]) == [.paper, .paper, .klein])
    }

    @Test func groundRules() {
        #expect(ThingGround.pick(.init(job: "do", timedToday: true)) == .cadmium)
        #expect(ThingGround.pick(.init(job: "know", kind: "life")) == .klein)
        #expect(ThingGround.pick(.init(kind: "study")) == .klein)
        #expect(ThingGround.pick(.init(job: "keep", kind: "rest", proactive: true)) == .ink)
        #expect(ThingGround.pick(.init(job: "keep", kind: "life")) == .paper)
        #expect(ThingGround.pick(.init(job: "know", paper: "ink")) == .ink)
        #expect(ThingGround.balance([.cadmium, .cadmium, .klein]) == [.cadmium, .paper, .klein])
        #expect(Set(ThingGround.balance([.paper, .paper, .paper, .paper])).count >= 2)
    }
}

private extension ThingFace.Why {
    var plainText: String {
        switch self {
        case .said(let text): text
        case .person(let person, let reason): person + reason
        case .watching(let person): person
        }
    }
}
