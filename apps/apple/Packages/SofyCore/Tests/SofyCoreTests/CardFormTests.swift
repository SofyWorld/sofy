import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 卡片样子（卡片代码规范）：现有的内容块映射到哪种样子、样子信封怎么读。
struct CardFormTests {
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        return calendar
    }

    /// 13:00（上海）。
    private var now: Date { calendar.date(from: DateComponents(year: 2026, month: 11, day: 7, hour: 13)) ?? .now }

    private func wire(_ json: String) throws -> WireCard {
        try JSONDecoder().decode(WireCard.self, from: Data(json.utf8))
    }

    private func mapped(_ json: String) throws -> CardForm? {
        CardForm.mapped(try wire(json), now: now, calendar: calendar)
    }

    private func envelope(_ json: String) throws -> CardFormEnvelope? {
        CardFormEnvelope.decode(try JSONDecoder().decode(JSONValue.self, from: Data(json.utf8)), now: now, calendar: calendar)
    }

    // MARK: 映射

    @Test func aDoneOfTotalFigureIsARing() throws {
        let form = try #require(try mapped(#"{"title":"背单词","blocks":[{"type":"figure","value":"18","unit":"/ 30","caption":"今天背了"}]}"#))
        #expect(form.id == "1.1.2")
        #expect(form.body == .ring(.init(done: 18, total: 30, itemName: "")))
    }

    /// 横条排行行首没有图时画名目的头一个字；名目是日子、数字开头或者没写就不画字（取 detail 的头一个字画出了「1」）。
    @Test func rankingRowsWithoutIconsShowTheLabelsFirstCharacter() throws {
        let env = try #require(try envelope(#"{"form":"1.4.1","background":"white","title":{"style":"big","text":"两天 87.58\n打车最多"},"data":{"items":[{"label":"打车","value":26.08,"valueText":"¥26.08","detail":"11/5 打车 26.08"},{"label":"11/9","value":38.5,"valueText":"¥38.5","detail":"11/9 买东西"},{"value":16.9,"valueText":"¥16.9","detail":"吃饭 16.9"}]}}"#))
        guard case .ranking(let ranking) = env.form.body else { Issue.record("是横条排行"); return }
        #expect(ranking.items.map(\.initial) == ["打", nil, nil])
    }

    @Test func otherFiguresAreOneBigNumberOfTheRightKind() throws {
        #expect(CardForm.figureKind("562") == .score)
        #expect(CardForm.figureKind("08:30") == .clock)
        #expect(CardForm.figureKind("3-2-0918") == .code)
        let form = try #require(try mapped(#"{"title":"本月吃饭","blocks":[{"type":"figure","value":"2340","unit":"元"}]}"#))
        #expect(form.id == "2.1.2")
    }

    @Test func stepsShowThreeAroundTheCurrentOne() throws {
        let form = try #require(try mapped(#"{"title":"搬家","blocks":[{"type":"steps","items":[{"text":"打包","done":true},{"text":"叫车","done":true},{"text":"退押金"},{"text":"改地址"}]}]}"#))
        #expect(form.id == "2.3.1")
        guard case .steps(let steps) = form.body else { Issue.record("是步骤"); return }
        #expect(steps.current == 2)
        // 四步只放三步：做完的上一步、现在这步、下一步。
        #expect(steps.first == 1)
    }

    @Test func rowsBecomeATimelineSplitByTheClock() throws {
        let form = try #require(try mapped(#"{"title":"今天出门","blocks":[{"type":"rows","rows":[{"time":"09:00","title":"体检"},{"time":"12:00","title":"和妈妈吃饭"},{"time":"15:00","title":"取护照"}]}]}"#))
        #expect(form.id == "2.3.2")
        guard case .timeline(let timeline) = form.body else { Issue.record("是时间线"); return }
        #expect(timeline.events.map(\.state) == [.past, .now, .next])
    }

    @Test func numericFactsSitSideBySideOthersArePairs() throws {
        let money = try #require(try mapped(#"{"title":"这月水电","blocks":[{"type":"facts","rows":[{"label":"水","value":"¥42"},{"label":"电","value":"¥186"},{"label":"气","value":"¥68"}]}]}"#))
        #expect(money.id == "1.2.1")
        #expect(money.body == .columns(.init(items: [.init(label: "水", value: 42), .init(label: "电", value: 186), .init(label: "气", value: 68)], format: .money)))
        let words = try #require(try mapped(#"{"title":"老吉士","blocks":[{"type":"facts","rows":[{"label":"营业","value":"10:00–22:00"},{"label":"人均","value":"¥85"}]}]}"#))
        #expect(words.id == "2.2.3")
    }

    @Test func aQuoteNeedsItsSource() throws {
        #expect(try mapped(#"{"title":"一句话","blocks":[{"type":"quote","who":"","text":"人生如逆旅"}]}"#) == nil)
        #expect(try mapped(#"{"title":"一句话","blocks":[{"type":"quote","who":"苏轼","text":"人生如逆旅"}]}"#)?.id == "2.1.4")
    }

    @Test func aBookWithACoverIsAnEntry() throws {
        let form = try #require(try mapped(#"{"title":"这本","blocks":[{"type":"books","items":[{"title":"被讨厌的勇气","author":"岸见一郎","cover":"covers/a.jpg","rating":8.6}]}]}"#))
        #expect(form.id == "6.1.10")
        #expect(try mapped(#"{"title":"这本","blocks":[{"type":"books","items":[{"title":"没封面"}]}]}"#) == nil)
    }

    @Test func aShortSentenceIsTheBigHeadlineALongOneIsNot() throws {
        #expect(try mapped(#"{"title":"周五交方案"}"#)?.id == "2.1.1")
        #expect(try mapped(#"{"title":"周五之前把方案交给老板看"}"#) == nil)
    }

    @Test func aPhotoFillsTheCard() throws {
        let form = CardForm.mapped(try wire(#"{"title":"八坂塔"}"#), photo: "media/a.jpg", now: now, calendar: calendar)
        #expect(form?.id == "3.1.1")
    }

    @Test func blocksThatDontFitOneFormFallBack() throws {
        // 两块装不进一种样子：卡走兜底版，内容一样不丢。
        let card = ThingCard(card: try wire(#"{"title":"本月吃饭","blocks":[{"type":"figure","value":"2340"},{"type":"text","text":"外卖占了一半"}]}"#), itemId: "c1", pinned: false)
        #expect(card.face?.form == nil)
    }

    // MARK: 有图优先

    @Test func mediaComesBeforeText() throws {
        // 照片在，数字不在：照片铺满，哪怕内容是几步。
        let steps = try wire(#"{"title":"去八坂塔","blocks":[{"type":"steps","items":[{"text":"坐 100 路"},{"text":"走到二年坂"}]}]}"#)
        #expect(CardForm.mapped(steps, photo: "media/a.jpg", now: now, calendar: calendar)?.id == "3.1.1")
        // 数字是主角的卡还是数字，照片不抢。
        let figure = try wire(#"{"title":"本月吃饭","blocks":[{"type":"figure","value":"2340"}]}"#)
        #expect(CardForm.mapped(figure, photo: "media/a.jpg", now: now, calendar: calendar)?.id == "2.1.2")
        // 竖的封面：条目卡，名字是卡的标题。
        let cover = try wire(#"{"title":"三体","detail":"周六晚上更新"}"#)
        let entry = try #require(CardForm.mapped(cover, cover: "covers/p.jpg", now: now, calendar: calendar))
        #expect(entry.id == "6.1.10")
        #expect(entry.body == .entry(.init(cover: "covers/p.jpg", name: "三体", meta: "", oneLine: "周六晚上更新")))
        // 有物件、没有关键数字：物件当主角，盖过一句大字。
        #expect(try mapped(#"{"title":"给妈打电话","object":{"name":"phone"}}"#)?.id == "3.1.3")
        #expect(try mapped(#"{"title":"给妈打电话","object":{"name":"phone"},"blocks":[{"type":"steps","items":[{"text":"问体检"}]}]}"#)?.id == "2.3.1")
        // 都没有才是文字样子。
        #expect(try mapped(#"{"title":"周五交方案"}"#)?.id == "2.1.1")
    }

    @Test func aCoverFromTheComposedAssetsMakesAnEntryCard() throws {
        let card = ThingCard(card: try wire(#"{"title":"人类简史","detail":"读到第 3 章","compose":{"layout":{"assets":[{"src":"covers/s27814883.jpg","ratio":0.7}]}}}"#), itemId: "c1", pinned: false)
        #expect(card.face?.form?.id == "6.1.10")
        // 标题照样在左上角，封面和那一句在下面。
        #expect(card.face?.title == .words("人类简史"))
    }

    // MARK: 信封

    /// 后端给的视频是官方嵌入播放器（不能交给 AVPlayer），歌是带完整版地址的试听。
    @Test func playableMediaKeepsEmbedPageAndPreview() throws {
        let video = try #require(try envelope(#"{"form":"4.1.2","background":"photo","title":{"style":"big","text":"这期讲睡眠债"},"data":{"media":{"url":"https://www.youtube-nocookie.com/embed/abc","page":"https://www.youtube.com/watch?v=abc","provider":"youtube"},"poster":"media/p"}}"#))
        guard case .clip(let clip) = video.form.body else { Issue.record("4.1.2 应该是短片"); return }
        #expect(clip.isEmbed)
        #expect(clip.page == "https://www.youtube.com/watch?v=abc")
        #expect(!CardForm.Clip(title: "t", url: "https://cdn.example.com/a.mp4", poster: "p", duration: 3).isEmbed)
        let song = try #require(try envelope(#"{"form":"5.1.2","background":"black","title":{"style":"big","text":"晴天"},"data":{"audio":{"url":"https://audio.example.com/a.m4a","durationSec":30,"preview":true,"openUrl":"https://music.apple.com/x"}}}"#))
        guard case .episode(let episode) = song.form.body else { Issue.record("5.1.2 应该是节目"); return }
        #expect(episode.preview && episode.openURL == "https://music.apple.com/x" && episode.duration == 30)
    }

    @Test func anEnvelopeDrawsItsForm() throws {
        let env = try #require(try envelope(#"""
        {"form":"1.1.1","background":"white","title":{"style":"big","lead":"今天走了","text":"8,200","unit":"步"},"label":"比平时多 900 步",
         "data":{"value":8200,"unit":"步","series":[0,300,900,1800,2600,3900,5600,7400,8200],"seriesStart":"07:00","seriesStep":"1 小时"}}
        """#))
        #expect(env.form.body == .spark(.init(series: [0, 300, 900, 1800, 2600, 3900, 5600, 7400, 8200], unit: "步", startMinute: 420, stepMinutes: 60)))
        #expect(env.title == .figure(eyebrow: "今天走了", value: "8,200", unit: "步"))
        #expect(env.ground == .color(.paper))
        #expect(env.label == "比平时多 900 步")
    }

    @Test func aMonthIsLaidOutFromItsData() throws {
        let env = try #require(try envelope(#"{"form":"2.5.5","title":{"style":"big","text":"三笔还款"},"data":{"month":"2026-11","marks":[{"day":15,"note":"信用卡 3,280","red":true}]}}"#))
        #expect(env.form.body == .month(.init(year: 2026, month: 11, marks: [.init(day: 15, note: "信用卡 3,280", red: true)], today: 7)))
    }

    @Test func badOrUnbuiltEnvelopesAreIgnored() throws {
        // 还没做的样子、缺必填字段、过期的券：都当没有信封。
        #expect(try envelope(#"{"form":"1.6.3","data":{}}"#) == nil)
        #expect(try envelope(#"{"form":"1.1.1","data":{"value":1,"unit":"步","series":[1,2]}}"#) == nil)
        #expect(try envelope(#"{"form":"2.1.8","title":{"text":"30"},"data":{"code":"1","expiresAt":"T23:59"}}"#) == nil)
        #expect(try envelope(#"{"template":"poster","data":{}}"#) == nil)
    }

    @Test func aPhotoBackgroundUsesTheFormsImage() throws {
        let env = try #require(try envelope(#"{"form":"4.1.2","background":"photo","title":{"text":"饺子这样捏"},"data":{"media":{"url":"v.mp4","duration":372},"poster":"p.jpg"}}"#))
        #expect(env.ground == .photo("p.jpg"))
        // 标题在左上角，封面在下面。
        #expect(env.title == .words("饺子这样捏"))
    }

    @Test func textFormsTakeAPhotoBackgroundAndFallBackToTheirOwnGround() throws {
        // 2.1.1 一句大字：有照片铺照片；说了照片做底却没给照片，回到它的默认红底，不是黑卡。
        let photo = try #require(try envelope(#"{"form":"2.1.1","background":"photo","title":{"text":"周五交方案"},"data":{"image":"media/a.jpg"}}"#))
        #expect(photo.ground == .photo("media/a.jpg"))
        let missing = try #require(try envelope(#"{"form":"2.1.1","background":"photo","title":{"text":"周五交方案"},"data":{}}"#))
        #expect(missing.ground == .color(.cadmium))
        #expect(CardForm.photoBackground.keys.sorted() == ["2.1.1", "2.1.2", "2.1.4", "2.1.5", "2.1.6", "2.1.8", "2.2.1", "2.2.2", "2.2.3", "2.4.1", "4.2.3", "6.6.4"])
    }

    @Test func verticalTextNeedsTwoShortLinesAndTheirMeanings() throws {
        let env = try #require(try envelope(#"{"form":"2.1.5","background":"red","title":{"style":"hidden"},"label":"周日去爬终南山","data":{"lines":["春风入户","福满人间"],"author":"春联","meanings":["春风吹进家门","福气满人间"]}}"#))
        #expect(env.form.body == .vertical(.init(lines: ["春风入户", "福满人间"], author: "春联", meanings: ["春风吹进家门", "福气满人间"])))
        // 老信封写了藏起标题：没有字，用卡自己的标题。
        #expect(env.title == nil)
        // 竖排只给很短的：两列加起来超过 8 个字（五言两句）就不是竖排（换 2.1.4 一句引语）。
        #expect(try envelope(#"{"form":"2.1.5","data":{"lines":["行到水穷处","坐看云起时"],"author":"王维","meanings":["a","b"]}}"#) == nil)
        #expect(try envelope(#"{"form":"2.1.5","data":{"lines":["明月几时有把酒","问青天"],"author":"苏轼","meanings":["a","b"]}}"#) == nil)
    }

    @Test func thirdBatchEnvelopesDecode() throws {
        // forms.json 里每种样子的 example（和 App 的 -demoForms 样张同一份）都读得出来。
        let samples = [
            #"{"form":"1.1.5","background":"white","title":{"style":"small","text":"水还差两杯"},"label":"点一下记一杯","data":{"done":6,"total":8,"itemName":"水","measure":"杯","doneText":"今天的水喝够了"}}"#,
            #"{"form":"1.1.7","background":"white","title":{"style":"small","text":"空气轻度污染"},"label":"比昨天差了一档","data":{"value":146,"min":0,"max":250,"ticks":[{"at":0,"text":"优"},{"at":100,"text":"良"},{"at":250,"text":"重度"}],"bandFrom":101,"bandTo":150,"bandText":"轻度到 150，再高 5 是中度"}}"#,
            #"{"form":"1.1.9","background":"white","title":{"style":"big","text":"还有 1 小时\n天黑"},"label":"你说今天要去跑步","data":{"start":"06:32","end":"17:08","now":"16:08","endText":"天黑了"}}"#,
            #"{"form":"1.1.10","background":"black","title":{"style":"big","text":"今晚满月"},"label":"今晚晴，适合看","data":{"tonight":{"phase":0.5,"rise":"17:21","direction":"正东方向"},"tomorrow":{"phase":0.53,"rise":"18:09","direction":"东偏北","title":"明晚少一点","note":"比今晚晚 48 分钟"}}}"#,
            #"{"form":"1.2.3","background":"white","title":{"style":"big","text":"日语\n口语最弱"},"label":"周一有口语考试","data":{"items":[{"label":"听","value":88},{"label":"说","value":52,"detail":"口语 52 分，上次 48"},{"label":"读","value":80},{"label":"写","value":64}],"scaleMin":20,"scaleMax":100,"highlight":1}}"#,
            #"{"form":"1.2.6","background":"white","title":{"style":"big","text":"妈妈那边\n是早上"},"label":"上次通话是 12 天前","data":{"items":[{"label":"上海","timeZone":"Asia/Shanghai","isHome":true},{"label":"伦敦","timeZone":"Europe/London"},{"label":"纽约","timeZone":"America/New_York"}]}}"#,
            #"{"form":"1.3.6","background":"white","title":{"style":"big","text":"月底\n剩 ¥3,260"},"label":"比上月多剩 ¥800","data":{"start":{"label":"月初","value":2100},"steps":[{"label":"工资","value":12000},{"label":"房租","value":-4500},{"label":"吃","value":-2680},{"label":"其他","value":-3660}],"endLabel":"月底","format":"money"}}"#,
            #"{"form":"1.3.8","background":"blue","title":{"style":"big","text":"主队\n升到第 2"},"label":"周日主场打蓝月","data":{"items":[{"label":"主队","ranks":[4,3,3,2,2],"detail":"主队从第 4 升到第 2"},{"label":"蓝月","ranks":[1,1,2,1,1],"detail":"蓝月一直在前两名"},{"label":"枪手","ranks":[2,2,1,3,3],"detail":"枪手掉到第 3"},{"label":"热刺","ranks":[3,4,4,4,4],"detail":"热刺垫底四轮了"}],"focus":0}}"#,
            #"{"form":"1.4.6","background":"black","title":{"style":"big","text":"十月\n花超了"},"label":"比赚的多花了 1,800","data":{"leftLabel":"花","rightLabel":"赚","rows":[{"label":"7月","left":6200,"right":8000},{"label":"8月","left":5800,"right":8000},{"label":"9月","left":6400,"right":8200},{"label":"10月","left":9800,"right":8000}],"highlight":3}}"#,
            #"{"form":"1.5.3","background":"red","title":{"style":"big","text":"一百块\n存下 23 块"},"label":"比上月多存 5 块","data":{"whole":"一百块","groups":[{"count":23,"heading":"存下 23 块","detail":"比上月多存 5 块"},{"count":28,"heading":"房租 28 块","detail":"房租每月雷打不动"},{"count":31,"heading":"吃饭 31 块","detail":"吃饭比上月多 3 块"},{"count":18,"heading":"其他 18 块","detail":"其他里一半是打车"}]}}"#,
            #"{"form":"2.4.1","background":"white","title":{"style":"big","text":"第三章\n成本"},"label":"上次看到 3.2","data":{"sections":[{"title":"3.1 什么是成本","children":["机会成本"],"detail":"3.1 读完了"},{"title":"3.2 边际","children":["边际成本"],"current":true,"detail":"3.2 还剩 6 页"}]}}"#,
            #"{"form":"2.5.1","background":"white","title":{"style":"big","text":"两双\n跑鞋"},"label":"B 这周降了 200","data":{"columns":[{"short":"A","name":"飞驰 3","summary":"A 缓震更软，跑长距离"},{"short":"B","name":"Boston 12","summary":"B 轻 45g，便宜 200"}],"rows":[{"label":"重量","values":["280g","235g"],"better":1},{"label":"缓震","values":["软","中"],"better":0},{"label":"价格","values":["¥899","¥699"],"better":1}],"recommended":1}}"#,
            #"{"form":"2.5.2","background":"white","title":{"style":"big","text":"iCloud\n月付还是年付"},"label":"下周三扣费","corner":{"type":"button","text":"改年付"},"data":{"options":[{"price":"¥21","caption":"每月"},{"price":"¥198","caption":"每年，
        ]
        for sample in samples {
            let id = try #require(sample.firstRange(of: #/"form":"([0-9.]+)"/#).map { String(sample[$0]) })
            #expect(try envelope(sample) != nil, "\(id) 没读出来")
        }
    }

    @Test func headlineRemindsTheEveningBefore() throws {
        let env = try #require(try envelope(#"{"form":"2.1.1","background":"red","title":{"text":"周五交方案"},"data":{"dueAt":"2026-11-13T18:00"}}"#))
        guard case .headline(let headline) = env.form.body, let at = headline.handoff?.at else { Issue.record("有截止就能提醒"); return }
        #expect(calendar.dateComponents([.day, .hour], from: at) == DateComponents(day: 12, hour: 20))
    }

    @Test func secondBatchEnvelopesDecode() throws {
        let line = try #require(try envelope(#"{"form":"1.3.1","title":{"text":"62.4"},"data":{"value":62.4,"unit":"公斤","series":[64,63,62.4],"seriesEnd":"2026-11-07","target":60.8}}"#))
        guard case .line(let body) = line.form.body else { Issue.record("是折线"); return }
        #expect(body.labels.count == 3)
        #expect(body.target == 60.8)
        let signed = try #require(try envelope(#"{"form":"1.3.4","title":{"text":"¥400"},"data":{"items":[{"label":"1 月","value":1500},{"label":"2 月","value":-1100},{"label":"3 月","value":400}],"format":"money","posWord":"赚了","negWord":"亏了"}}"#))
        guard case .bars(let bars) = signed.form.body else { Issue.record("是正负柱"); return }
        #expect(bars.signed?.negative == "亏了")
        // 天气信封里的一天可以是只有一个对象的数组。
        let weather = try #require(try envelope(#"{"form":"6.2.7","title":{"style":"hidden"},"data":{"today":[{"value":"14°","icon":"rain","lines":"小雨"}]}}"#))
        #expect(weather.form.body == .weather(.init(today: .init(value: "14°", icon: .rain, text: "小雨"))))
        // 表格每行的格数要和列数一样，不一样的行不要。
        #expect(try envelope(#"{"form":"1.7.1","title":{"text":"课"},"data":{"columns":["一","二"],"rows":[{"cells":[{"glyph":"数"}]}]}}"#) == nil)
        // 选择题的答案要在选项里。
        #expect(try envelope(#"{"form":"2.5.4","title":{"text":"题"},"data":{"options":["a","b"],"answer":3}}"#) == nil)
        #expect(try envelope(#"{"form":"2.4.2","title":{"text":"2"},"data":{"groups":[{"name":"厨房","items":[{"text":"装箱","done":true},{"text":"擦灶台"}]}]}}"#) != nil)
    }

    // MARK: 小算术

    @Test func clockAndDurationParsing() {
        #expect(CardForm.minutes("07:30") == 450)
        #expect(CardForm.minutes("25:00") == nil)
        #expect(CardForm.duration("1 小时") == 60)
        #expect(CardForm.duration("30 分钟") == 30)
        #expect(CardForm.duration("一会") == nil)
    }

    @Test func checkinPadsMissingDaysAsNotDone() {
        let checkin = CardForm.Checkin(streak: 2, history: [true, true], doneToday: false, pendingLabel: "", doneLabel: "")
        #expect(checkin.days.count == CardForm.Checkin.span)
        #expect(checkin.days.prefix(18).allSatisfy { !$0 })
        #expect(checkin.days.suffix(2) == [true, true])
    }
}

extension CardFormTests {
    /// 服务器确认不了的 B 站视频带几个备选（data.media.bvids）：候选按顺序、不重复，换一个时地址和原页跟着换。
    @Test func bilibiliBackupsAreCandidatesInOrder() throws {
        let envelope = try #require(try envelope(#"{"form":"4.1.2","background":"photo","title":{"style":"big","text":"记账模板"},"data":{"media":{"url":"https://player.bilibili.com/player.html?bvid=BV1aaaaaaaaa&autoplay=0","page":"https://www.bilibili.com/video/BV1aaaaaaaaa/","provider":"bilibili","bvids":["BV1aaaaaaaaa","BV1bbbbbbbbb"]}}}"#))
        guard case .clip(let clip) = envelope.form.body else { Issue.record("不是短片"); return }
        #expect(clip.bilibiliCandidates == ["BV1aaaaaaaaa", "BV1bbbbbbbbb"])
        let backup = clip.bilibili("BV1bbbbbbbbb")
        #expect(CardForm.Clip.bilibiliID(backup.url) == "BV1bbbbbbbbb")
        #expect(backup.page == "https://www.bilibili.com/video/BV1bbbbbbbbb/")
        #expect(backup.poster.isEmpty)
    }
}

extension CardFormTests {
    /// 一摞里有一张没配字也照样是一摞，不退回列表。
    @Test func aPileKeepsAPhotoWithoutANote() throws {
        let envelope = try #require(try envelope(#"{"form":"3.2.2","background":"white","title":{"style":"big","text":"这周练习收尾"},"data":{"items":[{"image":"media/s-a","note":"剪贴字"},{"image":"media/s-b"}]}}"#))
        guard case .more(.pile(let pile)) = envelope.form.body else { Issue.record("不是一摞"); return }
        #expect(pile.items.count == 2)
    }
}
