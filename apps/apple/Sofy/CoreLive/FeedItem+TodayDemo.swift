#if DEBUG
import Foundation
import SofyWire
import SofyCore

extension FeedItem {
    /// -demoToday：定目标那段对话，接着今天六张卡（四种底色，五层骨架里的大数、倒计时、步骤、时间行、事实、按钮各有一张）（只给截图看首页右上角文件夹里的投射，不进字表）。
    /// 四张都带排好的卡面：克莱因蓝配黏土物件、墨配黏土物件、一张书的封面、镉朱配黏土物件。
    static var todayFour: [FeedItem] {
        goalStory.dropLast() + [
            card("today-words", "背 30 个雅思单词", detail: "第 12 组，地铁上背", hour: 8, kind: "study", paper: "field", object: "headphones",
                 blocks: [.figure(value: "18", unit: "/ 30", caption: "今天背了")]),
            card("today-mom", "给妈打个电话", detail: "杭州早上九点", hour: 12, kind: "life", paper: "ink", object: "phone",
                 actions: [WireCardAction(id: "call", title: "提醒我", primary: true, verb: .reply)]),
            // 替妈妈追的事：左下角人名和原因并成一句「妈妈明天出报告」，旁边是按钮。
            card("today-checkup", "体检报告", detail: "明天出报告", hour: 10, kind: "health", paper: "red", object: "heart",
                 blocks: [.goal(.init(who: "妈妈"))], actions: [WireCardAction(id: "ask", title: "问结果", primary: true, verb: .reply)]),
            card("today-read", "睡前读《被讨厌的勇气》", detail: "读 20 页，到第三夜", hour: 19, kind: "rest", paper: "white", cover: "covers/s33828853.jpg",
                 blocks: [.steps([.init(text: "第一夜", done: true), .init(text: "第二夜", done: true), .init(text: "第三夜"), .init(text: "第四夜")])]),
            card("today-run", "夜跑 3 公里", detail: "比上周快了 40 秒", hour: 21, kind: "move", paper: "field", object: "shoe",
                 blocks: [.text("公园外圈两圈半，跑完拉伸十分钟")]),
            card("today-exam", "离考研", detail: "按现在的速度来得及", hour: 7, kind: "study", paper: "field",
                 blocks: [.goal(.init(daysLeft: 43, elapsed: 0.62))]),
            card("today-spend", "这个月吃饭", detail: "比上月多花了 600", hour: 9, kind: "life", paper: "white",
                 blocks: [.facts([.init(label: "外卖", value: "¥1,420"), .init(label: "堂食", value: "¥920")])]),
        ].map { FeedItem(kind: .card($0)) } + formSamples.map { FeedItem(kind: .card($0)) }
    }

    /// -demoComposed <路径>：今天摆后端真排出来的卡面（packages/protocol/samples/compose/arranged.json，一类积木一张），
    /// 看 App 按积木挑出来的样子是不是多样的。读不到文件就是空的今天。
    static func composedDemo(path: String) -> [FeedItem] {
        struct Frame: Decodable {
            let name: String
            let title: String
            let compose: JSONValue
            /// today-cards.json：后台自己写的卡、今天几点的日程。
            var hubOnly: Bool?
            var eventHour: Int?
        }
        let frames: [Frame]
        do { frames = try JSONDecoder().decode([Frame].self, from: Data(contentsOf: URL(fileURLWithPath: path))) } catch { return [] }
        let kinds = ["study", "move", "rest", "life"]
        return frames.enumerated().map { index, frame in
            let at = Calendar.current.date(bySettingHour: 7, minute: index * 3, second: 0, of: .now)
            let start = Date.now.addingTimeInterval(4 * 86_400)
            let today = frame.eventHour.flatMap { Calendar.current.date(bySettingHour: $0, minute: 0, second: 0, of: .now) }
            let eventStart = today ?? (frame.name == "when" ? start : nil)
            let clay = (frame.compose["stickers"]?.arrayValue ?? []).first { $0["type"]?.stringValue == "clay" }?["text"]?.stringValue
            var card = WireCard(key: "composed-\(index)", title: frame.title, shelf: .now, at: at, rank: 2, hubOnly: frame.hubOnly ?? false,
                                object: clay.map { WireCard.CardObject(name: $0) },
                                event: eventStart.map { WireEvent(title: frame.title, start: $0, end: $0.addingTimeInterval(3_600), allDay: false,
                                                                  timezone: TimeZone.current.identifier) })
            var layout = frame.compose
            if case .object(var fields) = frame.compose, fields["kind"] == nil {
                fields["kind"] = .string(kinds[index % kinds.count])
                layout = .object(fields)
            }
            card.compose = layout
            card.composedAt = .now
            card.updatedAt = .now.addingTimeInterval(-60)
            return FeedItem(kind: .card(card))
        }
    }

    /// 后端给了样子信封的几张（卡片代码规范的 1.1.1、1.3.3、2.2.5、2.5.5、2.1.8）：看样子按数据排出来。
    private static var formSamples: [WireCard] {
        let today = Date.now.formatted(.iso8601.year().month().day().dateSeparator(.dash))
        let envelopes: [(String, String, String)] = [
            ("form-ramen", "楼下那家拉面", #"{"form":"3.1.1","background":"photo","title":{"style":"hidden"},"label":"楼下新开的豚骨拉面，排队不到十分钟","data":{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw"}}"#),
            ("form-airpods", "AirPods Pro 降价", #"{"form":"3.1.1","background":"photo","title":{"style":"hidden"},"label":"AirPods Pro 降到 ¥1,499","data":{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw"}}"#),
            ("form-santi", "三体", #"{"form":"6.1.10","background":"white","title":{"style":"hidden"},"label":"周六晚上更新两集","data":{"cover":"covers/p2886492021.jpg","name":"三体","score":8.7,"meta":"2023，杨磊","oneLine":"汪淼卷进一场倒计时","synopsis":"纳米科学家汪淼眼前出现倒计时，他被卷进一场跨越几百年的对峙。"}}"#),
            ("form-sapiens", "人类简史", #"{"form":"6.1.10","background":"white","title":{"style":"hidden"},"label":"读到第 3 章","data":{"cover":"covers/s27814883.jpg","name":"人类简史","score":9.1,"meta":"2014，赫拉利","oneLine":"七万年里人怎么走到今天","synopsis":"从认知革命、农业革命到科学革命，讲智人怎么一步步改变世界。"}}"#),
            ("form-steps", "今天走了", #"{"form":"1.1.1","background":"white","title":{"style":"big","lead":"今天走了","text":"8,200","unit":"步"},"label":"比平时多 900 步","data":{"value":8200,"unit":"步","series":[0,300,900,1800,2600,3900,4300,5600,6200,7400,8200],"seriesStart":"07:00","seriesStep":"1 小时"}}"#),
            ("form-todo", "今天还要办", #"{"form":"2.2.5","background":"white","title":{"style":"big","lead":"今天还要办","text":"3","unit":"件"},"data":{"items":[{"text":"取快递","tag":"21:00 关门","tagRed":true},{"text":"回妈妈电话"},{"text":"买猫粮"}],"unit":"件","allDoneText":"今天的都办完了"}}"#),
            ("form-spend", "这个月花了", #"{"form":"1.3.3","background":"black","title":{"style":"big","lead":"这个月花了","text":"¥8,420"},"label":"比平时多 ¥2,100","data":{"items":[{"label":"6 月","value":6100},{"label":"7 月","value":6800},{"label":"8 月","value":5900},{"label":"9 月","value":6300},{"label":"10 月","value":6400},{"label":"这个月","value":8420}],"format":"money","verb":"花了"}}"#),
            ("form-coupon", "巴奴的券", #"{"form":"2.1.8","background":"red","title":{"style":"big","lead":"巴奴的券满 200 可用","text":"¥30"},"label":"今晚过期","data":{"amount":{"value":30,"currency":"CNY"},"expiresAt":"TODAYT23:59","code":"8264 1937","codeNote":"给店员扫一下"}}"#),
            ("form-gym", "附近的健身房", #"{"form":"1.7.6","background":"photo","title":{"style":"hidden"},"label":"下班顺路就有一家","data":{"origin":{"lat":31.2304,"lng":121.4737},"places":[{"location":{"lat":31.2356,"lng":121.4801},"distanceText":"800 米","detail":"下班顺路就有一家"},{"location":{"lat":31.2401,"lng":121.4652},"distanceText":"1.6 公里","detail":"这家有团课，周末人多"},{"location":{"lat":31.2231,"lng":121.4689},"distanceText":"1.2 公里","detail":"这家 24 小时开"}]}}"#),
            ("form-book", "这本", #"{"form":"6.1.10","background":"white","title":{"style":"hidden"},"label":"豆瓣 8.6，你收藏过","data":{"cover":"covers/s33828853.jpg","name":"被讨厌的勇气","score":8.6,"meta":"2015，岸见一郎","oneLine":"一个青年和哲人的五夜对话","synopsis":"青年带着对人生的疑问去找哲人，五个晚上把阿德勒心理学讲透。"}}"#),
            ("form-fund", "首付攒到", #"{"form":"1.1.3","background":"black","title":{"style":"big","lead":"首付攒到","text":"64","unit":"%"},"label":"明年 3 月够","data":{"current":32000,"target":50000,"format":"money","remainingLead":"首付还差","remainingText":"1.8万","paceText":"每月存 ¥4,500，再 4 个月"}}"#),
        ]
        return envelopes.enumerated().compactMap { index, envelope in
            let (key, title, json) = envelope
            let layout: JSONValue
            // 样张是写死的 JSON，读不出来就是样张写错了：不出这张。
            do { layout = try JSONDecoder().decode(JSONValue.self, from: Data(json.replacingOccurrences(of: "TODAY", with: today).utf8)) } catch { return nil }
            // 和上面七张错开钟点：今天按钟点排，图卡和字卡穿插着摆。
            let at = Calendar.current.date(bySettingHour: 7 + index, minute: 45, second: 0, of: .now)
            return WireCard(key: key, title: title, shelf: .now, at: at, rank: 2, layout: layout)
        }
    }

    private static func card(_ key: String, _ title: String, detail: String, hour: Int, kind: String, paper: String,
                             object: String? = nil, cover: String? = nil, blocks wireBlocks: [WireCardBlock] = [],
                             actions: [WireCardAction] = []) -> WireCard {
        let at = Calendar.current.date(bySettingHour: hour, minute: 30, second: 0, of: .now)
        var card = WireCard(key: key, title: title, detail: detail, blocks: wireBlocks, actions: actions, shelf: .now, at: at, rank: 2,
                            object: object.map { WireCard.CardObject(name: $0) })
        var blocks: [JSONValue] = []
        if cover != nil { blocks.append(.object(["type": .string("image"), "image": .number(0), "role": .string("thumb")])) }
        blocks.append(.object(["type": .string("title"), "text": .string(title)]))
        blocks.append(.object(["type": .string("body"), "text": .string(detail)]))
        var face: [String: JSONValue] = ["size": .string("square"), "kind": .string(kind), "paper": .string(paper), "blocks": .array(blocks)]
        if let object { face["stickers"] = .array([.object(["type": .string("clay"), "text": .string(object)])]) }
        if let cover { face["assets"] = .array([.object(["src": .string(cover), "ratio": .number(0.7)])]) }
        card.compose = .object(face)
        card.composedAt = .now
        card.updatedAt = .now.addingTimeInterval(-60)
        return card
    }
}
#endif
