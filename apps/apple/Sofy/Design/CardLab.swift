import SofyLog
#if DEBUG
import SwiftUI
import os
import SofyWire

private let labLog = Logger.sofy("lab")

/// 只在调试构建里有的卡片对比页，不用连后端聊天就能截图。启动参数 `-cardLab [后端地址]`，
/// 封面图走这个后端的 /covers/（默认本机共享后端 127.0.0.1:8795）。
/// 一屏放不下，分页截：`-cardLabPage 1…11`（对话里的书单、目标，记忆和事实卡，主控台的今天明天，方块，
/// 对话里的图卡，事卡，近期，主控台方块，另外几种图，日程卡在对话里和点开后）。不给页码就是全部连着排。
struct CardLab: View {
    private let page = UserDefaults.standard.integer(forKey: "cardLabPage")
    /// 行点开推进的详情页，和主控台里一样。
    @State private var opened: [WireCard] = []

    init(server: String?) {
        SofyVoice.shared.baseURL = URL(string: server ?? "http://127.0.0.1:8795")
    }

    var body: some View {
        NavigationStack {
            lab
                .navigationDestination(isPresented: Binding(get: { !opened.isEmpty }, set: { if !$0 { opened = [] } })) {
                    if let card = opened.last { CardDetailView(card: card).background(Color.canvas.ignoresSafeArea()) }
                }
        }
        .environment(\.openCard, OpenCardAction { card, _ in opened = [card] })
    }

    private var lab: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if shows(1) { books }
                if shows(2) { goal }
                if shows(3) { memoryAndFacts }
                if shows(4) { shelf }
                if shows(5) { tiles }
                if shows(6) { chartChat }
                if shows(7) { eventChat }
                if shows(8) { recent }
                if shows(9) { desk }
                if shows(11) { schedule }
            }
            .padding(.top, 40)
        }
        .background(Color.canvas.ignoresSafeArea())
    }

    private func shows(_ number: Int) -> Bool { page == 0 || page == number }

    /// 对话里的书单卡：页边距和对话流一样。
    private var books: some View {
        VStack(alignment: .leading, spacing: 14) {
            LabBubble(text: "睡前别刷手机了，这两本都不厚，翻几页就能睡。")
            AUICardView(card: Self.books) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
        }
        .padding(PageLayout.margin)
    }

    /// 对话里的目标卡。
    private var goal: some View {
        VStack(alignment: .leading, spacing: 14) {
            LabBubble(text: "记下了，明晚八点我来找你练。")
            AUICardView(card: Self.goal) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
        }
        .padding(PageLayout.margin)
    }

    /// 主控台记忆页的一张卡、页脚那句话，和一张带按钮的事实卡：页边距和主控台一样。
    private var memoryAndFacts: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            CardShell(title: "关于你") {
                VStack(spacing: 0) {
                    ForEach(Self.memories, id: \.self) { text in
                        ListRow(text: text)
                            .overlay(alignment: .top) { Hairline() }
                    }
                }
                .paddedRowEdge()
                MoreRow(text: "全部 9 条") {}
            }
            Text("想让 Sofy 忘掉哪件，直接跟它说\u{201C}忘掉……\u{201D}。")
                .sofyText(.caption)
                .padding(.horizontal, PageLayout.outsideInset)
            AUICardView(card: Self.rent, context: .chat)
        }
        .padding(.horizontal, PageLayout.margin)
    }

    /// 主控台近期页：今天一组、明天一组。
    private var shelf: some View {
        VStack(alignment: .leading, spacing: Space.group) {
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: "今天")
                VStack(spacing: Space.row) {
                    DayCard(title: "今天", entries: Self.entries(dayOffset: 0, [("09:30", "交房租", "招行尾号 2231"), ("14:00", "牙医复查", "仁爱医院 3 楼"), ("19:30", "雅思口语 Part 2", nil)]))
                    AUICardView(card: Self.weather, context: .chat)
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: "明天")
                DayCard(title: "明天", entries: Self.entries(dayOffset: 1, [("08:00", "面试", "望京 SOHO T2"), ("20:00", "给妈妈打电话", nil)]))
            }
        }
        .padding(.horizontal, PageLayout.margin)
    }

    /// 两个方块并排。
    private var tiles: some View {
        HStack(spacing: Space.row) {
            AUICardView(card: Self.parcel)
            AUICardView(card: Self.meeting)
        }
        .padding(.horizontal, PageLayout.margin)
    }

    /// 对话里的图卡：一张步骤图，一张关系图。
    private var chartChat: some View {
        VStack(alignment: .leading, spacing: 14) {
            LabBubble(text: "交稿前这几个人都得过一遍，卡在设计那边。")
            AUICardView(card: Self.plan) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
            // 折掉了东西的卡：一张有「全部 7 条」，一张事实第 6 条起被收着、卡面原来没提示。点了都在原地往下长。
            AUICardView(card: Self.packing) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
            AUICardView(card: Self.flat) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
            // 四行都在卡面上，点了不该弹任何东西；日子不折行。
            AUICardView(card: Self.worlds) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
        }
        .padding(PageLayout.margin)
    }

    /// 对话里的事卡：一张今晚的提醒，一张做完了的。
    private var eventChat: some View {
        VStack(alignment: .leading, spacing: 14) {
            LabBubble(text: "好，今晚九点半我提醒你，读二十页就行。")
            AUICardView(card: Self.reading) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
            // 卡面没画的（要带的东西、怎么走）：接在事卡下面一块，收着时一行。
            AUICardView(card: Self.dentist) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
        }
        .padding(PageLayout.margin)
    }

    /// 近期：今天一组（折起来的卡、时间行），明天一组。
    private var recent: some View {
        VStack(alignment: .leading, spacing: Space.group) {
            Text("近期").sofyText(.pageTitle).padding(.horizontal, PageLayout.outsideInset)
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: "今天")
                VStack(spacing: Space.row) {
                    LabCollapsed(cards: [Self.goal, Self.reading, Self.plan])
                    DayCard(title: "今天", entries: Self.entries(dayOffset: 0, [("09:30", "交房租", "招行尾号 2231"), ("14:00", "牙医复查", "仁爱医院 3 楼")]))
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: "明天")
                VStack(spacing: Space.row) {
                    LabCollapsed(cards: [Self.run, Self.sleepBars])
                }
            }
        }
        .padding(.horizontal, PageLayout.margin)
    }

    /// 主控台：两列 1x1 方块，下面一张 2x1 宽的柱子图。
    private var desk: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            Text("主控台").sofyText(.pageTitle).padding(.horizontal, PageLayout.outsideInset)
                .padding(.bottom, Space.card)
            HStack(spacing: ModuleGrid.gutter) {
                AUICardView(card: Self.parcel)
                AUICardView(card: Self.meeting)
            }
            HStack(spacing: ModuleGrid.gutter) {
                AUICardView(card: WireCard(size: .tile, title: "睡眠", detail: "这周平均 6.4 小时", blocks: [.figure(value: "6.4", unit: "小时", caption: nil)]))
                AUICardView(card: WireCard(size: .tile, title: "雅思口语", detail: "还有 44 天", blocks: [.steps([.init(text: "a")])]))
            }
            AUICardView(card: Self.sleepBars, context: .chat)
        }
        .padding(.horizontal, PageLayout.margin)
    }

    /// 日程卡：对话里一张，点开后同一张（标题 20 和 28 是同一个字重，日期一行写完）。
    private var schedule: some View {
        VStack(alignment: .leading, spacing: 14) {
            LabBubble(text: "早睡这条我记着，不用跟我报备。")
            AUICardView(card: Self.worldSeries) { labLog.debug("card lab reply \($0)") }
                .frame(maxWidth: .infinity)
            AUICardView(card: Self.worldSeries, context: .detail)
                .padding(PageLayout.margin)
                .background(Color.paper, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        }
        .padding(PageLayout.margin)
    }

    static let worldSeries = WireCard(
        title: "世界赛剩下的关键日子", detail: "都在美国打，北京时间凌晨，挑着看",
        blocks: [.rows([.init(time: "10/24 起", title: "瑞士轮", detail: "得州，凌晨 1 点到 4 点开"),
                        .init(time: "11/4–7", title: "四分之一决赛", detail: "北京时间早上 6 点"),
                        .init(time: "11/8–9", title: "半决赛", detail: "早上 6 点"),
                        .init(time: "11/15", title: "总决赛", detail: "纽约，凌晨 3 点")])])

    static let plan = WireCard(
        title: "交稿前还差哪一步？", detail: "周五 18:00 前交给客户",
        blocks: [.steps([.init(text: "定方向", detail: "老周 · 周一", done: true), .init(text: "出设计稿", detail: "设计 · 周三"),
                         .init(text: "法务看合同", detail: "周四上午"), .init(text: "客户验收", detail: "周五")])],
        actions: [WireCardAction(id: "again", title: "换个看法", primary: false, verb: .reply),
                  WireCardAction(id: "remind", title: "周三提醒我", primary: false, verb: .reply)])

    static let reading: WireCard = {
        var card = WireCard(title: "睡前读《被讨厌的勇气》", detail: "读 20 页，到第三夜",
                            actions: [WireCardAction(id: "done", title: "读完了", primary: true, verb: .reply),
                                      WireCardAction(id: "later", title: "晚点再说", primary: false, verb: .reply)])
        let tonight = Calendar.current.date(bySettingHour: 21, minute: 30, second: 0, of: .now) ?? .now
        card.remind = WireCard.Remind(at: tonight, text: "该读书了")
        card.at = tonight
        return card
    }()

    static let packing = WireCard(
        title: "去大阪要带什么？", detail: "三天两晚，周五早上出发",
        blocks: [.list(["护照和日元", "转换插头", "充电宝", "雨伞", "常用药", "一件薄外套", "回程的车票截图"].map { .init(text: $0) })])

    static let flat = WireCard(
        title: "望京那套房子怎么样？",
        blocks: [.facts([.init(label: "租金", value: "6,800 元一个月"), .init(label: "面积", value: "62 平，一室一厅"),
                         .init(label: "楼层", value: "12 层，共 18 层"), .init(label: "通勤", value: "14 号线 25 分钟"),
                         .init(label: "朝向", value: "南北通透"), .init(label: "中介费", value: "一个月租金，可以谈")])])

    static let worlds = WireCard(
        title: "世界赛剩下的关键日子", detail: "上海开打，决赛在成都",
        blocks: [.rows([.init(time: "10/24 起", title: "瑞士轮", detail: "五天打完，前八出线"),
                        .init(time: "11/4–7", title: "四分之一决赛", detail: "单场淘汰，五局三胜"),
                        .init(time: "11/8–9", title: "半决赛", detail: "两场，都在晚上"),
                        .init(time: "11/15", title: "总决赛", detail: "成都，下午四点开始")])])

    static let dentist: WireCard = {
        var card = WireCard(title: "牙医复查", detail: "仁爱医院 3 楼",
                            blocks: [.text("带上上次拍的片子，挂号单在微信里。到了先去 3 楼东边的分诊台报到。"),
                                     .list([.init(text: "医保卡"), .init(text: "上次的片子")])],
                            actions: [WireCardAction(id: "ok", title: "知道了", primary: true, verb: .reply)])
        let afternoon = Calendar.current.date(bySettingHour: 14, minute: 0, second: 0, of: .now) ?? .now
        card.remind = WireCard.Remind(at: afternoon, text: "该去牙医了")
        card.at = afternoon
        return card
    }()

    static let run: WireCard = {
        var card = WireCard(title: "早上跑 5 公里", detail: "朝阳公园东门")
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.date(bySettingHour: 7, minute: 0, second: 0, of: .now) ?? .now) ?? .now
        card.remind = WireCard.Remind(at: tomorrow, text: "去跑步")
        card.at = tomorrow
        return card
    }()

    static let sleepBars = WireCard(
        title: "周三为什么睡得最少？", detail: "这周每天睡了几个小时",
        blocks: [.figure(value: "4.1", unit: "小时", caption: "比其他天少 2.3"),
                 .facts([.init(label: "周一", value: "6.8"), .init(label: "周二", value: "7.1"), .init(label: "周三", value: "4.1"),
                         .init(label: "周四", value: "6.5"), .init(label: "周五", value: "7.4")])],
        actions: [WireCardAction(id: "again", title: "换个看法", primary: false, verb: .reply)])

    static let books = WireCard(
        title: "今晚先翻这两本", detail: "都是一晚上能读进去的，挑一本",
        blocks: [.books([
            .init(title: "被讨厌的勇气", author: "[日] 岸见一郎", cover: "covers/s33828853.jpg", rating: 8.5, ratingCount: 148445,
                  pages: 194, minutes: 290, year: "2015", note: "你说最近老在意别人怎么看你，这本就是讲这个的，对话体，读着不累。"),
            .init(title: "也许你该找个人聊聊", author: "[美] 洛莉·戈特利布", cover: "covers/s33944153.jpg", rating: 9.0, ratingCount: 65028,
                  pages: 460, minutes: 690, year: "2021", note: "心理咨询师自己去做咨询的故事。"),
        ])])

    static let goal = WireCard(
        key: "goal-demo", title: "12 月雅思口语 6.5", detail: "每周 3 次，每次 20 分钟",
        blocks: [.goal(.init(daysLeft: 44, deadline: "12月6日 周六", elapsed: 0.38,
                             next: .init(when: "明晚 8:00", what: "Part 2 描述一个你常去的地方"),
                             level: "口语 5.5，Part 2 说不满两分钟", sticking: "一紧张就想不起词"))],
        actions: [WireCardAction(id: "start", title: "现在就开始", primary: true, verb: .reply, value: "现在就开始")])

    static let memories = ["在望京上班，坐 14 号线通勤", "不吃香菜，喝咖啡不加糖", "养了一只叫豆包的柯基", "12 月要考雅思，目标口语 6.5"]

    static let rent = updated(hoursAgo: 3, WireCard(
        title: "房租 10 月 27 日前交", sticker: .stamp(text: "到期"),
        blocks: [.facts([.init(label: "金额", value: "6,800 元"), .init(label: "收款", value: "王姐 · 招行尾号 2231"), .init(label: "备注", value: "写上 11 月房租")])],
        actions: [WireCardAction(id: "paid", title: "交好了", primary: true, verb: .reply),
                  WireCardAction(id: "copy", title: "复制账号", primary: false, verb: .copy, value: "6222 0000 0000 2231")]))

    static let weather = updated(hoursAgo: 1, WireCard(
        title: "明早冷 8 度", detail: "面试那身加件外套，地铁口风大", sticker: .note(text: "8°")))

    /// 主控台上的卡底下写什么时候更新的。
    static func updated(hoursAgo: Double, _ card: WireCard) -> WireCard {
        var card = card
        card.updatedAt = .now.addingTimeInterval(-hoursAgo * 3600)
        return card
    }

    static let parcel = WireCard(size: .tile, title: "快递到了", detail: "东门丰巢 4208", sticker: .ticket(code: "4208"))
    static let meeting = WireCard(size: .tile, title: "周会", detail: "周五 10:00", sticker: .calendar(date: "2026-10-30"))

    static func entries(dayOffset: Int, _ items: [(String, String, String?)]) -> [Digest.Entry] {
        let day = Calendar.current.date(byAdding: .day, value: dayOffset, to: Calendar.current.startOfDay(for: .now)) ?? .now
        return items.enumerated().map { index, item in
            let parts = item.0.split(separator: ":").compactMap { Int($0) }
            let at = Calendar.current.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: day) ?? day
            return Digest.Entry(id: "lab-\(dayOffset)-\(index)", at: at, allDay: false, title: item.1, detail: item.2)
        }
    }
}

private struct LabCollapsed: View {
    let cards: [WireCard]

    var body: some View {
        CardShell(title: nil) {
            VStack(spacing: 0) {
                ForEach(Array(cards.enumerated()), id: \.offset) { index, card in
                    CollapsedCardRow(card: card)
                        .padding(.vertical, Space.inline)
                        .overlay(alignment: .top) { if index > 0 { Hairline().padding(.leading, 56 + Space.row) } }
                }
            }
            .paddedRowEdge()
        }
    }
}

private struct LabBubble: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.body)
            .foregroundStyle(Color.ink)
            .padding(.vertical, 4)
    }
}
#endif
