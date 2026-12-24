import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 后端排好的卡面积木（compose.layout）挑样子：samples/compose/arranged.json 是后端 arrange 真排出来的（一类一条），
/// samples/server 里是沙盒录的真帧。读不出主体的卡交回兜底版（nil）。
struct CardComposeTests {
    private static let samples = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "packages/protocol/samples")

    private static func arranged() throws -> [String: (title: String, compose: JSONValue)] {
        let frames = try JSONDecoder().decode([JSONValue].self, from: Data(contentsOf: samples.appending(path: "compose/arranged.json")))
        return Dictionary(uniqueKeysWithValues: frames.compactMap { frame in
            frame["name"]?.string.flatMap { name in frame["title"]?.string.flatMap { title in frame["compose"].map { (name, (title, $0)) } } }
        })
    }

    private func face(_ name: String, event: Date? = nil) throws -> ComposedFace? {
        let frame = try #require(try Self.arranged()[name], "arranged.json 里没有 \(name)")
        return ComposedFace.read(frame.compose, fallbackTitle: frame.title, event: event, now: Date(timeIntervalSince1970: 1_800_000_000))
    }

    @Test func eachBlockPicksItsForm() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func body(_ name: String, event: Date? = nil) throws -> CardForm.Body? { try face(name, event: event)?.form?.body }
        guard case .more(.faceoff(let score))? = try body("score") else { Issue.record("score 没出比分"); return }
        #expect(score.mid == "2 : 1" && score.a.name == "申花")
        guard case .more(.faceoff(let faceoff))? = try body("faceoff") else { Issue.record("faceoff 没出对阵"); return }
        #expect(faceoff.mid == "19:35")
        guard case .countdown? = try body("when", event: now.addingTimeInterval(5 * 86_400)) else { Issue.record("几天后的事没出倒计时"); return }
        #expect(try face("when", event: now.addingTimeInterval(3_600))?.title == .time(eyebrow: "雅思口语考试", at: now.addingTimeInterval(3_600)))
        guard case .more(.placeMap(let place))? = try body("map") else { Issue.record("map 没出地图"); return }
        #expect(place.query == "上海浦东美术馆")
        guard case .bars(let bars)? = try body("bars") else { Issue.record("bars 没出柱子"); return }
        #expect(bars.items.count == 5)
        #expect(try face("bars")?.title == .figure(eyebrow: "这周跑了 18 公里", value: "18", unit: "公里"))
        guard case .weather(let weather)? = try body("weather") else { Issue.record("weather 没出天气"); return }
        #expect(weather.today.value == "12°" && weather.today.icon == .rain)
        guard case .weather(let sky)? = try body("sky") else { Issue.record("sky 没出天气"); return }
        #expect(sky.today.icon == .rain)
        guard case .ring(let ring)? = try body("cells") else { Issue.record("cells 没出格子"); return }
        #expect(ring.done == 4 && ring.total == 7)
        #expect(try face("meter")?.content == [.meter(0.62)])
        guard case .steps(let steps)? = try body("steps") else { Issue.record("steps 没出步骤"); return }
        #expect(steps.steps.count == 3)
        guard case .points(let points)? = try body("list") else { Issue.record("list 没出要点"); return }
        #expect(points.items.map(\.text) == ["牛奶", "鸡蛋", "番茄"])
        guard case .more(.qrCode(let code))? = try body("qr") else { Issue.record("qr 没出码"); return }
        #expect(code.code == "8-3-2041")
        guard case .more(.beforeAfter(let change))? = try body("change") else { Issue.record("change 没出前后"); return }
        #expect(change.before.value == 2180 && change.after.value == 1460)
        // 带商品图的事实卡：有图一律先用图，照片铺满，事实留给详情。
        #expect(try face("facts")?.form?.id == "3.1.1")
        let photo = try #require(try face("image"))
        #expect(photo.photo?.hasPrefix("media/") == true)
        guard case .more(.collage(let snaps))? = try body("images") else { Issue.record("images 没出拼贴"); return }
        #expect(snaps.count == 3)
        guard case .quote? = try body("quote") else { Issue.record("quote 没出引语"); return }
        let display = try #require(try face("display"))
        #expect(display.form == nil)
        #expect(display.title == .figure(eyebrow: "这个月花了", value: "¥4,820", unit: nil))
    }

    @Test func recordedFrames() throws {
        let frame = try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: Self.samples.appending(path: "server/shelf-2.json")))
        var composes: [String: JSONValue] = [:]
        func walk(_ value: JSONValue) {
            if let title = value["title"]?.string, let compose = value["compose"], compose["layout"] != nil || compose["blocks"] != nil { composes[title] = compose }
            if case .object(let fields) = value { fields.values.forEach(walk) }
            if case .array(let items) = value { items.forEach(walk) }
        }
        walk(frame)
        // 对阵积木（录的真帧）出对阵。
        let faceoff = try #require(composes["五周，每天半小时，把口语拉到 6.5"])
        guard case .more(.faceoff)? = ComposedFace.read(faceoff, fallbackTitle: "")?.form?.body else { Issue.record("录的对阵卡没出对阵"); return }
        // 带书封的卡：条目卡；只有物件和标题的卡读不出主体，交回兜底版。
        let book = try #require(composes["《掌控习惯》：靠机制，不靠意志力"])
        guard case .entry(let entry)? = ComposedFace.read(book, fallbackTitle: "")?.form?.body else { Issue.record("带书封的卡没出条目卡"); return }
        #expect(entry.cover == "covers/s33565235.jpg")
        let plain = try #require(composes["12 月雅思口语考到 6.5"])
        #expect(ComposedFace.read(plain, fallbackTitle: "") == nil)
    }

    @Test func numbersInText() {
        #expect(ComposedFace.number("¥1,299") == 1299)
        #expect(ComposedFace.number("72.5 kg") == 72.5)
        #expect(ComposedFace.number("5′48″") == nil)
        #expect(ComposedFace.number("周二下午") == nil)
    }
}
