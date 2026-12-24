import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 对话流的几条纯规则：服务端来的一条怎么并进来、流式的字怎么接、哪些不显示。
@MainActor
struct FeedMergeTests {
    private func wire(_ json: String) throws -> WireItem {
        try JSONDecoder().decode(WireItem.self, from: Data(json.utf8))
    }

    @Test func newItemIsAppended() throws {
        let incoming = try wire(Wire.sofy("s1", "早", seq: 1))
        let step = FeedMerge.step(for: incoming, item: FeedItem(wire: incoming, words: testWords), in: [], movedToEnd: false)
        guard case .append(let item) = step else { Issue.record("应该接在最后：\(step)"); return }
        #expect(item.id == "s1")
    }

    @Test func confirmationKeepsTheOptimisticIdAndLocalPhotos() throws {
        var mine = FeedItem(id: "client-1", kind: .user("看这张"))
        mine.photos = [FeedPhoto(remoteId: nil, local: nil, width: 3, height: 4)]
        let echoed = try wire(#"{"id":"srv-1","seq":4,"at":"2026-11-05T08:00:00.000Z","body":{"type":"user","text":"看这张","clientId":"client-1","images":[{"id":"img-1","width":3,"height":4}]}}"#)
        let step = FeedMerge.step(for: echoed, item: FeedItem(wire: echoed, words: testWords), in: [mine], movedToEnd: false)
        guard case .replace(let index, let confirmed) = step else { Issue.record("应该原地换掉：\(step)"); return }
        #expect(index == 0)
        #expect(confirmed.id == "client-1")
        #expect(confirmed.photos.count == 1)
    }

    @Test func unchangedConfirmationLeavesTheFeedAlone() throws {
        let echoed = try wire(Wire.user("srv-1", "你好", seq: 2, clientId: "client-1"))
        var mine = FeedItem(wire: echoed, words: testWords)
        mine.id = "client-1"
        #expect(FeedMerge.step(for: echoed, item: FeedItem(wire: echoed, words: testWords), in: [mine], movedToEnd: false) == .unchanged)
    }

    @Test func movedCardGoesToTheEnd() throws {
        let card = try wire(Wire.card("c1", key: "goal-run", title: "跑步", seq: 9))
        let feed = [FeedItem(wire: card, words: testWords), FeedItem(id: "u1", kind: .user("嗯"))]
        let step = FeedMerge.step(for: card, item: FeedItem(wire: card, words: testWords), in: feed, movedToEnd: true)
        guard case .moveToEnd(let index, _) = step else { Issue.record("应该挪到最后：\(step)"); return }
        #expect(index == 0)
        #expect(FeedMerge.goalCard(in: FeedItem(wire: card, words: testWords))?.key == "goal-run")
    }

    @Test func deltasContinueTheLastParagraph() {
        #expect(FeedMerge.appending("好", to: .sofy([.paragraph("你")])) == .sofy([.paragraph("你好")]))
        #expect(FeedMerge.appending("好", to: .sofy([.heading("标题")])) == .sofy([.heading("标题"), .paragraph("好")]))
        #expect(FeedMerge.appending("哈", to: .host("嗯")) == .host("嗯哈"))
        #expect(FeedMerge.appending("x", to: .user("我")) == nil)
        #expect(FeedMerge.isBlank(FeedItem(kind: .sofy([.paragraph("")]))))
        #expect(FeedMerge.isBlank(FeedItem(kind: .sofy([]))))
        #expect(!FeedMerge.isBlank(FeedItem(kind: .sofy([.paragraph("在")]))))
    }

    @Test func answeredChoicesAndBlankBubblesAreHidden() {
        let choices = FeedItem(id: "ch1", kind: .choices([.init(id: "a", title: "好", emphasis: .primary)]))
        let blank = FeedItem(id: "s0", kind: .sofy([.paragraph("")]))
        let hubOnly = FeedItem(id: "c1", kind: .card(WireCard(key: "k", title: "后台写的")))
        var hidden = hubOnly
        if case .card(var card) = hidden.kind {
            card.hubOnly = true
            hidden.kind = .card(card)
        }
        let feed = [choices, blank, hidden, FeedItem(id: "u1", kind: .user("嗯"))]
        let shown = FeedMerge.visible(feed, live: true, answered: [])
        // 他之后又说了话：选项收起；空气泡、只放主控台的卡不显示。
        #expect(shown.map(\.id) == ["u1"])
        // 离线演示原样显示。
        #expect(FeedMerge.visible(feed, live: false, answered: []).count == 4)
        // 最后一条就是选项：点过（answered）才收起。
        #expect(FeedMerge.visible([choices], live: true, answered: []).map(\.id) == ["ch1"])
        #expect(FeedMerge.visible([choices], live: true, answered: ["ch1"]).isEmpty)
    }
}
