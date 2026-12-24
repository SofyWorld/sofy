import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 卡的五层（ThingFace）：现有的卡片数据怎么套进底、标题、内容、左下角、右下角（卡片设计规范）。
struct ThingFaceTests {
    private func wire(_ json: String) throws -> WireCard {
        try JSONDecoder().decode(WireCard.self, from: Data(json.utf8))
    }

    private func face(_ json: String, pinned: Bool = false) throws -> ThingFace? {
        ThingCard(card: try wire(json), itemId: "c1", pinned: pinned).face
    }

    @Test func emptyTitleGetsNoCard() throws {
        #expect(try face(#"{"title":"  ","blocks":[{"type":"text","text":"只有正文"}]}"#) == nil)
    }

    @Test func oneSentenceIsEnoughForAFallbackCard() throws {
        // 两行四个字放不下的一句话（短的是 2.1.1 一句大字，见 CardFormTests）。
        let face = try #require(try face(#"{"title":"下午出门记得把伞带上"}"#))
        // 兜底版：大样式的一两行话，没有内容时黏土物件挪进内容当主角，右下角就空着。
        #expect(face.form == nil)
        #expect(face.title == .words("下午出门记得把伞带上"))
        #expect(face.content == [.object(nil)])
        #expect(face.corner == .none)
    }

    @Test func aFigureBecomesTheBigTitle() throws {
        let face = try #require(try face(#"{"title":"本月吃饭","detail":"比上月多花了 600","blocks":[{"type":"figure","value":"2340","unit":"元","caption":"本月吃饭"},{"type":"text","text":"外卖占了一半"}]}"#))
        #expect(face.title == .figure(eyebrow: "本月吃饭", value: "2340", unit: "元"))
        #expect(face.why == "比上月多花了 600")
        #expect(face.content == [.text(["外卖占了一半"])])
    }

    @Test func aCountdownGoalShowsDaysAndElapsedMeter() throws {
        let face = try #require(try face(#"{"title":"离考研","blocks":[{"type":"goal","daysLeft":43,"elapsed":0.7}]}"#))
        #expect(face.title == .countdown(eyebrow: "离考研", days: 43))
        #expect(face.content == [.meter(0.7)])
    }

    @Test func anEventBecomesATimeTitle() throws {
        let face = try #require(try face(#"{"title":"牙医","event":{"title":"牙医","start":"2026-11-07T07:30:00Z","end":"2026-11-07T08:30:00Z","allDay":false,"timezone":"Asia/Shanghai"}}"#))
        guard case .time(let eyebrow, _) = face.title else { Issue.record("有日程的卡标题是钟点"); return }
        #expect(eyebrow == "牙医")
    }

    @Test func denseContentKeepsTheBigTitle() throws {
        let face = try #require(try face(#"{"title":"今天的课","blocks":[{"type":"rows","rows":[{"time":"08:00","title":"高数"},{"time":"10:00","title":"英语"},{"time":"14:00","title":"物理"},{"time":"16:00","title":"体育"}]},{"type":"text","text":"带上体育服"}]}"#))
        // 一块时间行是 2.3.2 时间线；和别的块一起装不进一种样子，走兜底版。
        #expect(face.form == nil)
        // 每张卡都是左上角大标题，密的卡也不换小字。
        #expect(face.title == .words("今天的课"))
        // 时间行只放卡上放得下的几行，再多是详情的事。
        guard case .rows(let rows) = face.content.first else { Issue.record("内容是时间行"); return }
        #expect(rows.count == ThingFace.Budget.rows)
    }

    @Test func longDetailMovesIntoContentNotTheCorner() throws {
        let long = "今天下午三点半以后会下大雨，出门前把伞放进包里"
        let face = try #require(try face(#"{"title":"记得带伞","detail":"\#(long)"}"#))
        #expect(face.why == nil)
        #expect(face.content.first == .text([long]))
    }

    @Test func buttonLeavesRoomForAShortTag() throws {
        let card = #"{"title":"取快递","detail":"%@","actions":[{"id":"a1","title":"导航","do":"reply"}]}"#
        let short = try #require(try face(card.replacingOccurrences(of: "%@", with: "8 点前取")))
        #expect(short.why == "8 点前取")
        guard case .action = short.corner else { Issue.record("有按钮时右下角是按钮"); return }
        // 一句短话加按钮是 2.1.1 一句大字，按钮照放。
        #expect(short.form?.id == "2.1.1")
        // 旁边有按钮时左下角只剩 5 到 8 个字：放不下就不放（不截成省略号），话挪进内容。
        let long = try #require(try face(card.replacingOccurrences(of: "%@", with: "今晚 8 点前到楼下驿站取")))
        #expect(long.why == nil)
        #expect(long.content.first == .text(["今晚 8 点前到楼下驿站取"]))
    }

    @Test func buttonAndStickerNeverBoth() throws {
        let face = try #require(try face(#"{"title":"取快递","blocks":[{"type":"text","text":"驿站 3 号柜"}],"actions":[{"id":"a1","title":"导航","do":"reply"}],"object":{"name":"box"}}"#))
        guard case .action = face.corner else { Issue.record("有按钮放按钮"); return }
        #expect(!face.content.contains(.object("box")))
    }

    @Test func aStickerStaysInTheCornerWhenThereIsContent() throws {
        // 物件加一段话是物件当主角（有图优先，CardFormTests）；物件加一串内容走兜底版，物件留在角上当贴纸。
        let face = try #require(try face(#"{"title":"今晚看月亮","blocks":[{"type":"rows","rows":[{"time":"20:00","title":"月出"}]},{"type":"text","text":"今晚晴"}],"object":{"name":"moon"}}"#))
        #expect(face.form == nil)
        #expect(face.corner == .sticker("moon"))
    }

    @Test func aFullPhotoPutsABigTitleOnThePhoto() throws {
        // 卡片库 3.1.1 铺满做底：标题默认大字压在照片上，左下角说为什么今天给你看。
        let face = try #require(try face(#"{"title":"京都红叶","detail":"这周末最红","compose":{"layout":{"assets":[{"src":"/media/a.jpg","ratio":1.5}]}}}"#))
        #expect(face.ground == .photo("/media/a.jpg"))
        #expect(face.form?.id == "3.1.1")
        #expect(face.title == .words("京都红叶"))
        #expect(face.why == "这周末最红")
    }

    @Test func aLongPhotoTitleStaysTopLeft() throws {
        // 照片上的标题也在左上角，长了由 App 缩字，不藏、不挪去左下角。
        let long = "清水寺附近这周末的红叶最好看，早上去人少"
        let photo = try #require(try face(#"{"title":"\#(long)","compose":{"layout":{"assets":[{"src":"/media/a.jpg","ratio":1.5}]}}}"#))
        #expect(photo.title == .words(long))
    }

    @Test func wideSharePhotosFillTheCardDiagramsShowWhole() {
        // 网页分享图 1.91、公众号头图 2.35 是普通照片：铺满。以前比例过 1.8 就当示意图，AI 播客那篇被缩在白卡中间。
        #expect(!ComposedFace.wholeImage(type: "page", kind: "photo", ratio: 1.91))
        #expect(!ComposedFace.wholeImage(type: "page", kind: "photo", ratio: 2.35))
        #expect(!ComposedFace.wholeImage(type: "image", kind: "photo", ratio: 0.5))
        // 电路图、截图、文档、图表看种类，不看比例；标志、图标裁了就不认得；后端都不收的细条也完整显示。
        #expect(ComposedFace.wholeImage(type: "diagram", kind: "photo", ratio: 1.1))
        #expect(ComposedFace.wholeImage(type: "screen", ratio: 1.5))
        #expect(ComposedFace.wholeImage(type: "app", kind: "photo", ratio: 0.46))
        #expect(ComposedFace.wholeImage(type: "chart", ratio: 1.6))
        #expect(ComposedFace.wholeImage(type: "product", kind: "logo", ratio: 1.2))
        #expect(ComposedFace.wholeImage(type: "page", kind: "photo", ratio: 3.2))
    }

    @Test func aWidePageImageInAnEnvelopeIsThePhotoGround() throws {
        // AI 播客那张：信封说 3.1.1 照片做底，图是网页的 2.35 头图，要铺满加大标题，不是白卡中间一小块。
        let json = #"{"title":"AI 播客实测","layout":{"form":"3.1.1","background":"photo","title":{"style":"big","text":"AI 播客\n能听了"},"label":"FlowPix 2026 实测","corner":{"type":"none"},"data":{"image":"media/pod.jpg"},"assets":[{"key":"page|FlowPix","kind":"photo","src":"media/pod.jpg","ratio":2.35}]}}"#
        let face = try #require(try face(json))
        #expect(face.ground == .photo("media/pod.jpg"))
        #expect(face.title == .words("AI 播客\n能听了"))
        #expect(face.why == "FlowPix 2026 实测")
    }

    @Test func portraitCoversAndLogosAreNotGrounds() throws {
        let cover = try wire(#"{"title":"书","compose":{"layout":{"assets":[{"src":"/media/cover.jpg","ratio":0.7}]}}}"#)
        let logo = try wire(#"{"title":"银行","compose":{"layout":{"assets":[{"src":"/media/logo.png","ratio":1.2,"key":"org|icbc"}]}}}"#)
        #expect(ThingCard.photo(cover) == nil)
        #expect(ThingCard.photo(logo) == nil)
    }

    @Test func blocksAreCappedToWhatFitsOnACard() throws {
        let face = try #require(try face(#"{"title":"三件事","blocks":[{"type":"text","text":"一"},{"type":"text","text":"二"},{"type":"text","text":"三"}]}"#))
        #expect(face.content.count == ThingFace.Budget.blocks)
    }

    @Test func stepsCountDoneAndShowNextOnes() throws {
        let face = try #require(try face(#"{"title":"搬家","blocks":[{"type":"steps","items":[{"text":"打包","done":true},{"text":"叫车"},{"text":"退押金"},{"text":"改地址"}]},{"type":"text","text":"周六搬"}]}"#))
        #expect(face.content.first == .steps(done: 1, total: 4, next: ["叫车", "退押金"]))
    }

    @Test func reminderIsATimeCard() {
        let at = Date(timeIntervalSince1970: 1_800_000_000)
        let card = ThingCard(reminder: WireReminder(id: "r1", at: at, text: "交水费"), pinned: false)
        let face = card.face
        #expect(face?.title == .time(eyebrow: "交水费", at: at))
        #expect(face?.corner == .sticker("bell"))
    }

    @Test func goalWithDeadlineCountsDownAndShortNextStepIsTheTag() throws {
        let goal = try JSONDecoder().decode(WireGoal.self, from: Data(#"{"id":"g1","title":"日语 N2","deadline":"2099-12-01","level":"语法过完一半","nextStep":"背第 5 课","status":"active"}"#.utf8))
        let face = try #require(ThingCard(goal: goal).face)
        guard case .countdown(let eyebrow, let days) = face.title else { Issue.record("有截止日的事标题是倒计时"); return }
        #expect(eyebrow == "日语 N2")
        #expect(days > 0)
        #expect(face.why == "背第 5 课")
        #expect(face.content == [.text(["语法过完一半"])])
    }

    @Test func daysLeftCountsCalendarDays() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Asia/Shanghai"))
        let now = try #require(ISO8601DateFormatter().date(from: "2026-11-07T15:00:00Z"))  // 上海 11-07 23:00
        #expect(ThingCard.daysLeft("", now: now, calendar: calendar) == 1)
        #expect(ThingCard.daysLeft("", now: now, calendar: calendar) == 0)
        #expect(ThingCard.daysLeft("不是日子", now: now, calendar: calendar) == nil)
    }

    @Test func tagWidthCountsHanAsOneAndLatinAsHalf() {
        #expect(ThingFace.width("周日踢利物浦") == 6)
        #expect(ThingFace.width("8 点前取") < 5)
        #expect(ThingFace.why("  ", besideButton: false) == nil)
    }

    // MARK: 替谁追的

    private func personFace(detail: String, button: Bool = false, title: String = "体检") throws -> ThingFace? {
        let actions = button ? #","actions":[{"id":"a1","title":"问问","do":"reply"}]"# : ""
        return try face(#"{"title":"\#(title)","detail":"\#(detail)","blocks":[{"type":"goal","who":"妈妈"}]\#(actions)}"#)
    }

    @Test func personAndReasonBecomeOneSentence() throws {
        let face = try #require(try personFace(detail: "明天出报告"))
        #expect(face.why == .person("妈妈", reason: "明天出报告"))
    }

    @Test func besideAButtonPersonKeepsTheReasonsHead() throws {
        // 旁边有按钮只放得下 7 个字：人名加原因的头一截，剩下的进内容。
        let face = try #require(try personFace(detail: "明早出报告，记得提醒她空腹", button: true))
        #expect(face.why == .person("妈妈", reason: "明早出报告"))
        #expect(face.content.first == .text(["记得提醒她空腹"]))
    }

    @Test func personWithNoRoomForTheReasonIsStillNamed() throws {
        let long = "下周三上午在省人民医院复查甲状腺"
        let face = try #require(try personFace(detail: long, button: true))
        #expect(face.why == .watching("妈妈"))
        #expect(face.content.first == .text([long]))
    }

    @Test func personAlreadyInTheTitleIsNotRepeated() throws {
        let face = try #require(try personFace(detail: "明天出报告", title: "妈妈的体检"))
        #expect(face.why == "明天出报告")
    }

    @Test func goalForSomeoneNamesThemInTheTag() throws {
        let goal = try JSONDecoder().decode(WireGoal.self, from: Data(#"{"id":"g2","title":"钢琴考级","nextStep":"周六上课","who":"孩子","status":"active"}"#.utf8))
        let face = try #require(ThingCard(goal: goal).face)
        #expect(face.why == .person("孩子", reason: "周六上课"))
    }

    // MARK: 方卡放不下

    private let room = ThingFace.Room(side: 174, padding: 14, gap: 8, line: 4, body: 13, floor: 9.5, words: 20,
                                      fact: 17, tag: 11, footer: 26, object: 64, meter: 6)

    @Test func whatFitsIsLeftAlone() {
        let face = ThingFace(ground: .color(.paper), title: .words("记得带伞"), content: [.list(["伞", "钥匙"])])
        let fitted = face.fitted(in: room)
        // 放得下的不裁；下半截空着，填满检查把物件挪进来当主角。
        #expect(fitted.face.content == [.list(["伞", "钥匙"]), .object(nil)])
        #expect(fitted.body == room.body)
    }

    @Test func aLongListShrinksThenDropsWholeLines() {
        let items = (1...12).map { "第 \($0) 件要带的东西" }
        let face = ThingFace(ground: .color(.paper), title: .words("出门清单"), content: [.list(items)], why: "明早 7 点走", corner: .action(.calendar))
        let fitted = face.fitted(in: room)
        // 先缩到 9.5 再减条数：留下的条数比原字号多，但不是全部。
        #expect(fitted.body == room.floor)
        guard case .list(let kept) = fitted.face.content.first else { Issue.record("清单还在"); return }
        #expect(kept.count < items.count)
        #expect(kept == Array(items.prefix(kept.count)))
        #expect(height(of: fitted, kept: kept.count) <= room.inner)
    }

    @Test func aParagraphThatDoesNotFitIsDroppedNotCut() {
        let long = String(repeating: "这一段话很长很长，", count: 20)
        let face = ThingFace(ground: .color(.paper), title: .words("一件事"), content: [.list(["一", "二"]), .text([long])])
        let fitted = face.fitted(in: room)
        #expect(fitted.face.content.first == .list(["一", "二"]))
        #expect(!fitted.face.content.contains(.text([long])))
    }

    @Test func aBiggerCardKeepsMoreRows() {
        let rows = (0..<8).map { ThingFace.Row(time: "0\($0):00", title: "第 \($0) 节") }
        let face = ThingFace(ground: .color(.paper), title: .words("课表"), content: [.rows(rows)])
        var big = room
        big.side = 300
        func count(_ fitted: ThingFace.Fitted) -> Int { if case .rows(let kept) = fitted.face.content.first { kept.count } else { 0 } }
        #expect(count(face.fitted(in: big)) > count(face.fitted(in: room)))
    }

    /// 清单卡按估算的高度加起来，不超过方卡的里面。
    private func height(of fitted: ThingFace.Fitted, kept: Int) -> Double {
        let row = fitted.body * 1.25
        return fitted.face.titleHeight(room) + room.gap + Double(kept) * row + Double(kept - 1) * room.line + room.gap + room.footer
    }
}
