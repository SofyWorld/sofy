import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 发卡前的关卡。
struct CardGateTests {
    @Test func aPhotoThatFailsFallsBackToAColourAndATitle() {
        let photo = ThingFace(ground: .photo("media/x"), title: .words("DeepSeek 开源 Agent 底座"), why: "DeepSeek 开源",
                              form: CardForm(id: "3.1.1", body: .photo(.init(image: "media/x", caption: nil, handoff: nil))))
        let shown = photo.withoutPicture()
        #expect(shown.ground == .color(.ink))
        #expect(shown.form == nil)
        #expect(shown.title == .words("DeepSeek 开源 Agent 底座"))
        #expect(shown.why == "DeepSeek 开源")
    }

    @Test func aWordFormOnAPhotoKeepsItsLayoutOnItsOwnColour() throws {
        let layout = try JSONDecoder().decode(JSONValue.self, from: Data(#"{"form":"2.1.1","background":"photo","title":{"style":"big","text":"周五去吃拉面"},"data":{"image":"media/r"}}"#.utf8))
        let form = try #require(CardFormEnvelope.decode(layout)).form
        let words = ThingFace(ground: .photo("media/r"), title: .words("周五去吃拉面"), form: form)
        let shown = words.withoutPicture()
        #expect(shown.ground == ThingFace.Ground.color(.cadmium))
        #expect(shown.form?.id == "2.1.1")
    }

    @Test func cardsAboutTheSamePairAreOneThing() throws {
        func card(_ key: String, _ a: String, _ b: String) throws -> WireCard {
            var wire = WireCard(key: key, title: key, shelf: .now)
            wire.compose = try JSONDecoder().decode(JSONValue.self, from: Data(#"{"layout":{"blocks":[{"type":"faceoff","a":{"name":"\#(a)"},"b":{"name":"\#(b)"}}]}}"#.utf8))
            return wire
        }
        #expect(TodayPicker.matchPair(try card("old", "RED", "BLU")) == TodayPicker.matchPair(try card("new", "BLU ", "red")))
        #expect(TodayPicker.matchPair(WireCard(key: "plain", title: "商汤新模型", shelf: .now)) == nil)
    }
}

extension CardGateTests {
    @Test func aCardWhosePhotoFailsIsRedrawnWithItsContent() throws {
        var wire = WireCard(key: "deep", title: "DeepSeek 开源 Agent 底座，拆成三块", shelf: .now)
        wire.compose = try JSONDecoder().decode(JSONValue.self, from: Data(#"{"layout":{"size":"square","kind":"study","paper":"white","blocks":[{"type":"title"},{"type":"steps","items":[{"label":"任务规划"},{"label":"工具调用"},{"label":"记忆管理"}]}],"assets":[{"key":"page|x","kind":"photo","src":"media/dead","ratio":1.91,"found":true}],"form":"3.1.1","background":"photo","title":{"style":"hidden"},"label":"DeepSeek 开源","data":{"image":"media/dead"}}}"#.utf8))
        wire.composedAt = .now
        let card = ThingCard(card: wire, itemId: "deep", pinned: false)
        let redrawn = try #require(card.faceWithoutPicture("media/dead"))
        if case .photo = redrawn.ground { Issue.record("图取不到还铺照片") }
        #expect(redrawn.form?.id != "3.1.1")
        #expect(redrawn.title == .words("DeepSeek 开源 Agent 底座，拆成三块"))
    }
}

extension CardGateTests {
    /// 后端照模板找来的 3.1.3 抠图是一张图（forms.json 的 image），不是黏土物件的名字（按模板空位找内容）。
    @Test func aTemplateCutoutCarriesItsImage() throws {
        let layout = try JSONDecoder().decode(JSONValue.self, from: Data(#"{"form":"3.1.3","background":"white","title":{"style":"big","text":"AirPods Pro 3"},"data":{"image":"media/s-abc"}}"#.utf8))
        let envelope = try #require(CardFormEnvelope.decode(layout))
        #expect(envelope.form.body == .cutout("media/s-abc"))
    }
}

extension CardGateTests {
    /// 视频下架退回的那一档要铺的图也取不到：两样一起去掉，剩下要点照样画。
    @Test func aGoneVideoAndADeadFallbackPhotoBothDrop() throws {
        var wire = WireCard(key: "expense", title: "两个现成模板，都能出分类明细", shelf: .now)
        wire.compose = try JSONDecoder().decode(JSONValue.self, from: Data(#"{"layout":{"size":"wide","kind":"life","paper":"white","job":"decide","blocks":[{"type":"list","items":[{"label":"飞书记账"},{"label":"Notion 记账"}]},{"type":"title","text":"两个现成模板，都能出分类明细"}],"assets":[{"key":"page|n","kind":"photo","src":"media/dead","ratio":1.91,"found":true}],"form":"4.1.2","background":"photo","title":{"style":"big","text":"两个记账模板"},"data":{"media":{"url":"https://player.bilibili.com/player.html?bvid=BV1","provider":"bilibili"}}}}"#.utf8))
        wire.composedAt = .now
        let card = ThingCard(card: wire, itemId: "expense", pinned: false)
        let video = "https://player.bilibili.com/player.html?bvid=BV1"
        let first = try #require(card.faceWithoutPicture(video))
        #expect(first.ground == .photo("media/dead"))
        let second = try #require(card.faceWithoutPictures([video, "media/dead"]))
        if case .photo = second.ground { Issue.record("两样都去掉了还铺照片") }
        #expect(second.form != nil || !second.content.isEmpty)
    }
}
