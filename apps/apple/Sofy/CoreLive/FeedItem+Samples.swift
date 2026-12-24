import Foundation
import SofyWire
import SofyCore

extension FeedItem {
    /// 离线演示用的一段对话，和设计稿"首页 · 对话"一致，App Store 的截图也是它。
    /// 字都在字表里（demo.* 这些 key，原文就是这里的中文）。别的语言不直译：换成当地的一个人，名字、城市、在追的事都是那边常见的，
    /// 人设写在 packages/i18n/voice/<语言>.md 讲 demo. 的那节。同一个名字、同一件事在几处出现的，用同一个 key。
    /// 简中的原文是多伦多北约克的一家：简中商店页只有大陆以外的人看得到，首发主攻海外华人。
    /// 考雅思 G 类办移民、口语 5.5 到 6.5，女儿小雨四年级、英文应用题读不懂、周六上中文学校，妈妈在杭州差 13 个小时。
    /// 截图第一张（-demoChat goal）：他说一件想做成的事，Sofy 问清楚、排好练法，落成一张卡。只放这一段，整段在一屏里，
    /// 不会在顶上露半张卡。
    static let goalStory: [FeedItem] = [
        FeedItem(kind: .timestamp(SkillRunsSection.when(sampleTime(day: -1, 22, 10)))),
        FeedItem(kind: .user(String(localized: "demo.chat.goal", defaultValue: "我 12 月要考雅思 G 类办移民，口语现在 5.5 左右", comment: "演示对话，他说的：12 月要考一场试，现在的水平"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.askDate", defaultValue: "12 月几号考？口语想到几分？", comment: "演示对话，Sofy 问哪天、想到多少"))])),
        FeedItem(kind: .user(String(localized: "demo.chat.date", defaultValue: "6 号，想上 6.5。Part 2 老说不满两分钟", comment: "演示对话，他说的：12 月 6 日，想到多少，卡在哪"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.askTime", defaultValue: "还有 45 天，来得及。工作日晚上能抽多久？", comment: "演示对话，Sofy 问"))])),
        FeedItem(kind: .user(String(localized: "demo.chat.time", defaultValue: "十点以后半小时，一周三四次", comment: "演示对话，他说的"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.plan", defaultValue: "那就一三五晚上十点半，每次一道 Part 2，说满两分钟。\n\n明晚十点半我来找你，先练描述一个地方。", comment: "演示对话，Sofy 排好的练法；空一行之后是明晚先练什么"))])),
        FeedItem(kind: .card(WireCard(key: "goal-ielts", title: String(localized: "demo.goal.title", defaultValue: "12 月雅思口语 6.5", comment: "演示卡：在追的事的标题"),
                                      detail: String(localized: "demo.goal.detail", defaultValue: "12月6日，还有 45 天，一三五晚上半小时", comment: "演示卡：标题下面一行灰字"),
                                      sticker: .calendar(date: "2026-12-06"),
                                      blocks: [.facts([
                                          .init(label: String(localized: "demo.goal.nextLabel", defaultValue: "下次", comment: "演示卡上一行事实的名目：下一次练"),
                                                value: String(localized: "demo.goal.next", defaultValue: "今晚 22:30，Part 2 描述一个地方", comment: "演示卡：下一次练什么、几点")),
                                          .init(label: String(localized: "demo.goal.nowLabel", defaultValue: "现在", comment: "演示卡上一行事实的名目：现在的水平"),
                                                value: String(localized: "demo.goal.now", defaultValue: "口语 5.5", comment: "演示卡：现在的水平")),
                                          .init(label: String(localized: "demo.goal.stuckLabel", defaultValue: "卡在", comment: "演示卡上一行事实的名目：卡在哪"),
                                                value: String(localized: "demo.goal.stuck", defaultValue: "Part 2 说不满两分钟", comment: "演示卡：卡在哪")),
                                      ])],
                                      shelf: .now, at: Calendar.current.date(bySettingHour: 22, minute: 30, second: 0, of: .now), rank: 1))),
    ]

    static let sample: [FeedItem] = goalStory + laterToday

    /// 第二天白天的事：早上的话、提醒、快递、几件到点的事、孩子的事、这周怎么练。
    private static let laterToday: [FeedItem] = [
        FeedItem(kind: .timestamp(SkillRunsSection.when(sampleTime(day: 0, 8, 40)))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.morning", defaultValue: "早。今晚十点半那道描述地方的题，我想好了：说一个你常去的咖啡馆。白天路过时多看两眼。", comment: "演示对话，Sofy 早上主动说的：今晚练的题定好了，白天顺手准备一下"))])),
        FeedItem(kind: .user(String(localized: "demo.chat.mom", defaultValue: "晚上提醒我给妈打个电话", comment: "演示对话，他说的"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.momReply", defaultValue: "八点叫你，杭州那边正好早上九点。她上周说腰不舒服，打的时候问问。", comment: "演示对话，Sofy 说的"))])),
        FeedItem(kind: .systemNote(symbol: "bell", text: String(localized: "demo.chat.momNote", defaultValue: "今晚 20:00 提醒你", comment: "演示对话里的一行小字：定好了今晚 8 点的提醒"))),
        FeedItem(kind: .user(String(localized: "demo.chat.parcel", defaultValue: "快递到了，大堂包裹柜 4208", comment: "演示对话，他说的：快递到了，取件码 4208（数字不变）"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.parcelReply", defaultValue: "取件码放这儿了，下楼顺手拿。", comment: "演示对话，Sofy 说的"))])),
        FeedItem(kind: .card(WireCard(key: "sample-parcel", title: String(localized: "demo.parcel.title", defaultValue: "快递到了", comment: "演示卡：标题"),
                                      detail: String(localized: "demo.parcel.detail", defaultValue: "公寓大堂包裹柜，打印纸", comment: "演示卡：在哪取、买的什么"), sticker: .ticket(code: "4208"),
                                      shelf: .now, rank: 2, keepUntil: .now.addingTimeInterval(36 * 3600)))),
        FeedItem(kind: .card(sampleLayoutCard)),
        FeedItem(kind: .card(sampleEvent(title: String(localized: "demo.words.title", defaultValue: "背 30 个雅思单词", comment: "演示卡：今天要做的一件事"),
                                         detail: String(localized: "demo.words.detail", defaultValue: "第 12 组，地铁上背", comment: "演示卡：标题下面一行灰字"), minutes: 25,
                                         blocks: [.steps([.init(text: String(localized: "demo.words.step1", defaultValue: "先过一遍昨天错的 8 个", comment: "演示卡：第一步")),
                                                          .init(text: String(localized: "demo.words.step2", defaultValue: "新词 30 个，每个读两遍", comment: "演示卡：第二步"))])]))),
        FeedItem(kind: .card(sampleEvent(title: String(localized: "demo.run.title", defaultValue: "夜跑 3 公里", comment: "演示卡：今天要做的一件事"),
                                         detail: String(localized: "demo.run.detail", defaultValue: "公园外圈两圈半", comment: "演示卡：标题下面一行灰字：跑哪儿"), minutes: 35,
                                         blocks: [.steps([.init(text: String(localized: "demo.run.step1", defaultValue: "先走 5 分钟热身", comment: "演示卡：第一步")),
                                                          .init(text: String(localized: "demo.run.step2", defaultValue: "配速 6 分半，别冲", comment: "演示卡：第二步：每公里 6 分 30 秒，别跑太快"))])]))),
        FeedItem(kind: .user(String(localized: "demo.chat.read", defaultValue: "今晚睡前读会儿书", comment: "演示对话，他说的"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.readReply", defaultValue: "好，十几分钟后提醒你。读完按住那个键，我记一笔。", comment: "演示对话，Sofy 说的：卡上有个按住算读完的键"))])),
        FeedItem(kind: .card(sampleEvent(title: String(localized: "demo.read.title", defaultValue: "睡前读《被讨厌的勇气》", comment: "演示卡：今天要做的一件事，书用当地版本的书名"),
                                         detail: String(localized: "demo.read.detail", defaultValue: "读 20 页，到第三夜", comment: "演示卡：读到哪（这本书按「夜」分章）"), minutes: 15,
                                         blocks: [.facts([.init(label: String(localized: "demo.read.streakLabel", defaultValue: "连续", comment: "演示卡上一行事实的名目：连着做了几天（App 认这个词，别换成别的说法）"),
                                                                value: String(localized: "demo.read.streak", defaultValue: "6 天", comment: "演示卡：连着 6 天（数字后面跟「天」这个词，App 会让它滚动）"))])],
                                         actions: [WireCardAction(id: "done", title: String(localized: "demo.read.done", defaultValue: "读完了", comment: "演示卡上的按钮：按住算读完（App 按「读完、完成」这类词认它）"), primary: true, verb: .reply),
                                                   WireCardAction(id: "later", title: String(localized: "demo.read.later", defaultValue: "晚点", comment: "演示卡上的按钮：晚点再读"), primary: false, verb: .reply)]))),
        FeedItem(kind: .user(String(localized: "demo.chat.kid", defaultValue: "小雨下个月有数学单元测，我想让她别再错应用题", comment: "演示对话，他说的：女儿下个月数学测验，想让她别再错应用题"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.kidReply", defaultValue: "记下了。每天晚饭后十五分钟，一道应用题，先画图再列式。错的我记进错题本，隔天考她。", comment: "演示对话，Sofy 说的"))])),
        FeedItem(kind: .card(sampleKidGoal)),
        FeedItem(kind: .card(sampleKidWeek)),
        FeedItem(kind: .user(String(localized: "demo.chat.week", defaultValue: "这周想把口语练起来，怎么安排？", comment: "演示对话，他说的：这周怎么练前面那件事"))),
        FeedItem(kind: .sofy([.paragraph(String(localized: "demo.chat.weekReply", defaultValue: "排了三种练法，量都不大。挑一个，我排进今天。", comment: "演示对话，Sofy 说的；「近期」是主控台的近期标签"))])),
        FeedItem(kind: .choices([
            Choice(id: "plan-a", title: String(localized: "demo.choice.a", defaultValue: "每晚一道 Part 2", comment: "演示对话里的选项"), emphasis: .primary,
                   detail: String(localized: "demo.choice.a.detail", defaultValue: "十点半，说满两分钟，录下来听一遍", comment: "演示对话里选项下面的灰字")),
            Choice(id: "plan-b", title: String(localized: "demo.choice.b", defaultValue: "通勤跟读", comment: "演示对话里的选项"), emphasis: .secondary,
                   detail: String(localized: "demo.choice.b.detail", defaultValue: "早上地铁 20 分钟，跟读一段 CBC 新闻", comment: "演示对话里选项下面的灰字")),
            Choice(id: "plan-c", title: String(localized: "demo.choice.c", defaultValue: "周末集中练", comment: "演示对话里的选项"), emphasis: .secondary,
                   detail: String(localized: "demo.choice.c.detail", defaultValue: "周六下午一小时，三道题连着说", comment: "演示对话里选项下面的灰字")),
        ])),
        // 主控台里的样子（hubOnly，对话里不再出一遍）：在追的事照后端 goalCard 的样子带 goal 块，长期里一行一条进度。
        FeedItem(kind: .card(sampleGoalLive)),
        FeedItem(kind: .card(sampleRunGoal)),
        FeedItem(kind: .card(sampleBooksGoal)),
    ]

    /// 雅思那件事现在的样子：key 和对话里那张一样，主控台用这张（同一个 key 只留最新的）。昨晚才说的，时间刚走了一点。
    private static var sampleGoalLive: WireCard {
        var card = WireCard(key: "goal-ielts", title: String(localized: "demo.goal.title", defaultValue: "12 月雅思口语 6.5", comment: "演示卡：在追的事的标题"),
                            detail: String(localized: "demo.goal.rhythm", defaultValue: "一三五晚上半小时", comment: "演示卡：在追的事多久练一次（和 demo.goal.detail 后半句一样）"),
                            blocks: [.goal(.init(daysLeft: 45, elapsed: 0.02,
                                                 next: .init(when: String(localized: "demo.goal.nextWhen", defaultValue: "今晚 22:30", comment: "演示卡：下一次练的时间（和 demo.goal.next 前半句一样）"),
                                                             what: String(localized: "demo.goal.nextWhat", defaultValue: "Part 2 描述一个地方", comment: "演示卡：下一次练什么（和 demo.goal.next 后半句一样）")),
                                                 level: String(localized: "demo.goal.now", defaultValue: "口语 5.5", comment: "演示卡：现在的水平"),
                                                 sticking: String(localized: "demo.goal.stuck", defaultValue: "Part 2 说不满两分钟", comment: "演示卡：卡在哪")))],
                            shelf: .now, at: Calendar.current.date(bySettingHour: 22, minute: 30, second: 0, of: .now), rank: 1)
        card.hubOnly = true
        card.updatedAt = .now
        return card
    }

    /// 他自己追的另一件：明年 3 月的半马，练了一阵了。
    private static var sampleRunGoal: WireCard {
        var card = WireCard(key: "goal-half-marathon", title: String(localized: "demo.goalRun.title", defaultValue: "3 月跑完半马", comment: "演示卡：他在追的另一件事（明年 3 月跑一场半程马拉松）"),
                            detail: String(localized: "demo.goalRun.rhythm", defaultValue: "一周三次，周六拉长距离", comment: "演示卡：多久练一次"),
                            blocks: [.goal(.init(daysLeft: 144, elapsed: 0.38,
                                                 next: .init(when: String(localized: "demo.goalRun.nextWhen", defaultValue: "周六早上 7:00", comment: "演示卡：下一次跑的时间"),
                                                             what: String(localized: "demo.goalRun.nextWhat", defaultValue: "长距离 12 公里", comment: "演示卡：下一次跑什么")),
                                                 level: String(localized: "demo.goalRun.level", defaultValue: "最长跑过 15 公里", comment: "演示卡：现在跑到多远")))],
                            shelf: .now, rank: 2)
        card.hubOnly = true
        card.updatedAt = .now.addingTimeInterval(-2 * 86_400)
        return card
    }

    /// 今年读完 24 本：截止是今年最后一天，还剩几天、时间走了几成按今天算。
    private static var sampleBooksGoal: WireCard {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: .now)
        let year = calendar.component(.year, from: today)
        let start = calendar.date(from: DateComponents(year: year, month: 1, day: 1)) ?? today
        let end = calendar.date(from: DateComponents(year: year, month: 12, day: 31)) ?? today
        let days = calendar.dateComponents([.day], from: today, to: end).day ?? 0
        let total = max(calendar.dateComponents([.day], from: start, to: end).day ?? 1, 1)
        var card = WireCard(key: "goal-books", title: String(localized: "demo.goalBooks.title", defaultValue: "今年读完 24 本书", comment: "演示卡：他在追的另一件事（一年读 24 本书）"),
                            detail: String(localized: "demo.goalBooks.rhythm", defaultValue: "每天睡前读 20 页", comment: "演示卡：多久读一次"),
                            blocks: [.goal(.init(daysLeft: days, elapsed: 1 - Double(days) / Double(total),
                                                 level: String(localized: "demo.goalBooks.level", defaultValue: "读到第 19 本", comment: "演示卡：现在读到第几本")))],
                            shelf: .now, rank: 2)
        card.hubOnly = true
        card.updatedAt = .now.addingTimeInterval(-5 * 86_400)
        return card
    }

    /// 离线演示里的钟点：day 0 是今天，-1 是昨天。
    private static func sampleTime(day: Int, _ hour: Int, _ minute: Int) -> Date {
        let date = Calendar.current.date(byAdding: .day, value: day, to: .now) ?? .now
        return Calendar.current.date(bySettingHour: hour, minute: minute, second: 0, of: date) ?? date
    }

    /// 演示里替孩子追的那件事叫什么：卡的标题、每周小结、「排这周」都用它。
    private static var sampleKidGoalTitle: String {
        String(localized: "demo.kid.goal", defaultValue: "小雨数学单元测不错应用题", comment: "演示卡：替女儿在追的事的标题（下个月数学测验，应用题别再错）")
    }

    /// 演示里的孩子：卡上的 who、记忆里的人、按钮上的名字都是她。
    private static var sampleKidName: String {
        String(localized: "demo.kid.name", defaultValue: "小雨", comment: "演示里他女儿的名字，小学四年级")
    }

    /// 离线演示里他替女儿在追的一件事：goal 块带 who，长期里归到「小雨」那一组。
    /// 「这周」「错题」两行和两颗按钮照后端写在卡上的样子（apps/api/messages 的 goal.*），各语言跟着后端的说法。
    private static var sampleKidGoal: WireCard {
        let deadline = Calendar.current.date(byAdding: .day, value: 26, to: .now) ?? .now
        let next = String(localized: "demo.kid.step2", defaultValue: "一道两步应用题，先画条形图", comment: "演示卡：今天给女儿练的一道应用题（先画图）")
        var card = WireCard(key: "goal-kid-math", title: sampleKidGoalTitle,
                            detail: String(localized: "demo.kid.detail", defaultValue: "每天晚饭后 15 分钟", comment: "演示卡：标题下面一行灰字"),
                            blocks: [
                                .goal(.init(daysLeft: 26, elapsed: 0.2,
                                            next: .init(when: String(localized: "demo.kid.nextWhen", defaultValue: "今晚 19:30", comment: "演示卡：下一次练的时间"), what: next),
                                            sticking: String(localized: "demo.kid.sticking", defaultValue: "英文题目读不懂在问什么", comment: "演示卡：女儿卡在哪"), who: sampleKidName)),
                                .steps([.init(text: String(localized: "demo.kid.step1", defaultValue: "两道比较类应用题", comment: "演示卡：昨天练的"),
                                              detail: String(localized: "demo.kid.yesterday", defaultValue: "昨天", comment: "演示卡上一步的时间"), done: true),
                                        .init(text: next, detail: String(localized: "demo.kid.today", defaultValue: "今天", comment: "演示卡上一步的时间")),
                                        .init(text: String(localized: "demo.kid.step3", defaultValue: "错题重做", comment: "演示卡：把做错的题再做一遍"),
                                              detail: String(localized: "demo.kid.tomorrow", defaultValue: "明天", comment: "演示卡上一步的时间"))]),
                                .facts([.init(label: String(localized: "demo.kid.weekLabel", defaultValue: "这周", comment: "演示卡上一行事实的名目，照后端 goal.fact.week 的译法写（App 按它认这一行）"),
                                              value: String(localized: "demo.kid.week", defaultValue: "练了 2 次，一共 30 分钟", comment: "演示卡：这周练了几次、多久，照后端 goal.sessions 和 goal.minutes 的译法写")),
                                        .init(label: String(localized: "demo.kid.mistakesLabel", defaultValue: "错题", comment: "演示卡上一行事实的名目，照后端 goal.fact.mistakes 的译法写"),
                                              value: String(localized: "demo.kid.mistakes", defaultValue: "今天该复习 3 道", comment: "演示卡：照后端 goal.dueToday 的译法写"))]),
                            ],
                            actions: [WireCardAction(id: "start", title: String(localized: "demo.kid.start", defaultValue: "现在就开始", comment: "演示卡上的按钮，照后端 goal.startNow 的译法写"), primary: true, verb: .reply,
                                                     value: String(localized: "demo.kid.startSay", defaultValue: "现在就开始：一道两步应用题，先画条形图", comment: "按了上面那颗按钮替他发出去的话，照后端 goal.startNowSay 的译法写，冒号后面和 demo.kid.step2 一样")),
                                      WireCardAction(id: "review", title: String(localized: "demo.kid.quiz", defaultValue: "考小雨这 3 道", comment: "演示卡上的按钮：考女儿今天该复习的 3 道错题，照后端 goal.quizFor 的译法写"), primary: false, verb: .reply,
                                                     value: String(localized: "demo.kid.quizSay", defaultValue: "考考小雨今天该复习的错题", comment: "按了上面那颗按钮替他发出去的话，照后端 goal.quizForSay 的译法写"))],
                            shelf: .now, at: deadline, rank: 1)
        card.updatedAt = .now
        return card
    }

    /// 离线演示里上周的小结：key 是 week-<goalId>，没有 goal 块，跟着 goal-kid-math 归到小雨。
    private static var sampleKidWeek: WireCard {
        var card = WireCard(key: "week-kid-math", title: String(localized: "demo.kid.weekTitle", defaultValue: "小雨数学单元测不错应用题，上周练了 3 次", comment: "演示卡：上周小结的标题，照后端 goal.week.sessions 的译法写，前半句和 demo.kid.goal 一样"),
                            blocks: [.steps([.init(text: String(localized: "demo.kid.weekStep1", defaultValue: "比较类应用题两道", comment: "演示卡：上周一练的"),
                                                   detail: String(localized: "demo.kid.monday", defaultValue: "周一", comment: "演示卡上一步的时间"), done: true),
                                             .init(text: String(localized: "demo.kid.weekStep2", defaultValue: "周长应用题一道", comment: "演示卡：上周三练的"),
                                                   detail: String(localized: "demo.kid.wednesday", defaultValue: "周三", comment: "演示卡上一步的时间"), done: true),
                                             .init(text: String(localized: "demo.kid.step3", defaultValue: "错题重做", comment: "演示卡：把做错的题再做一遍"),
                                                   detail: String(localized: "demo.kid.fridayMissed", defaultValue: "周五，没做成", comment: "演示卡上一步的时间：周五那次没做，照后端 goal.week.missedDay 的译法写"))])],
                            actions: [WireCardAction(id: "plan", title: String(localized: "demo.kid.plan", defaultValue: "排这周", comment: "演示卡上的按钮，照后端 goal.week.plan 的译法写"), primary: true, verb: .reply,
                                                     value: String(localized: "demo.kid.planSay", defaultValue: "按上周的情况，帮我排一下这周的「小雨数学单元测不错应用题」", comment: "按了上面那颗按钮替他发出去的话，照后端 goal.week.planSay 的译法写，引号里和 demo.kid.goal 一样"))],
                            shelf: .now, rank: 2)
        card.hubOnly = true
        card.updatedAt = .now
        return card
    }

    /// 离线演示里一张带版式的卡：Sofy 写卡时一起挑了「一棵树」的模板。focus 是第二枝的第一项，两处同一个 key。
    private static var sampleLayoutCard: WireCard {
        let focus = String(localized: "demo.map.focus", defaultValue: "说满两分钟", comment: "演示卡（三枝的树）：第二枝的第一项，也是标出来的重点")
        var card = WireCard(key: "sample-ielts-map", title: String(localized: "demo.map.title", defaultValue: "口语 6.5 差在哪三块", comment: "演示卡：标题，离目标还差的三块"),
                            detail: String(localized: "demo.map.detail", defaultValue: "Part 2 最要紧，先把两分钟说满", comment: "演示卡：标题下面一行灰字"),
                            blocks: [.list([.init(text: String(localized: "demo.map.list1", defaultValue: "Part 2 说满两分钟", comment: "演示卡：清单第一条（和树的第二枝说的一样）")),
                                            .init(text: String(localized: "demo.map.list2", defaultValue: "Part 1 别只答一句", comment: "演示卡：清单第二条（树的第一枝）")),
                                            .init(text: String(localized: "demo.map.list3", defaultValue: "Part 3 给理由加例子", comment: "演示卡：清单第三条（树的第三枝）"))])],
                            shelf: .now, rank: 2)
        card.updatedAt = .now
        card.layout = .object([
            "t": .string("tree"),
            "slots": .object([
                "title": .string(String(localized: "demo.map.root", defaultValue: "口语到 6.5", comment: "演示卡（三枝的树）：树根，要到的目标，越短越好")),
                "branches": .array([
                    .object(["label": .string(String(localized: "demo.map.branch1", defaultValue: "Part 1", comment: "演示卡（三枝的树）：第一枝的名字，越短越好")),
                             "items": .array([.object(["label": .string(String(localized: "demo.map.branch1.item", defaultValue: "别只答一句", comment: "演示卡（三枝的树）：第一枝下的一项")),
                                                       "note": .string(String(localized: "demo.map.branch1.note", defaultValue: "每题两三句", comment: "演示卡（三枝的树）：上面那项的小注"))])])]),
                    .object(["label": .string(String(localized: "demo.map.branch2", defaultValue: "Part 2", comment: "演示卡（三枝的树）：第二枝的名字，越短越好")),
                             "items": .array([.object(["label": .string(focus),
                                                       "note": .string(String(localized: "demo.map.branch2.note", defaultValue: "一三五晚上练", comment: "演示卡（三枝的树）：重点那项的小注"))]),
                                              .object(["label": .string(String(localized: "demo.map.branch2.item", defaultValue: "录下来听", comment: "演示卡（三枝的树）：第二枝下的第二项")),
                                                       "note": .string(String(localized: "demo.map.branch2.note2", defaultValue: "找停顿", comment: "演示卡（三枝的树）：上面那项的小注"))])])]),
                    .object(["label": .string(String(localized: "demo.map.branch3", defaultValue: "Part 3", comment: "演示卡（三枝的树）：第三枝的名字，越短越好")),
                             "items": .array([.object(["label": .string(String(localized: "demo.map.branch3.item", defaultValue: "理由加例子", comment: "演示卡（三枝的树）：第三枝下的一项")),
                                                       "note": .string(String(localized: "demo.map.branch3.note", defaultValue: "别空讲观点", comment: "演示卡（三枝的树）：上面那项的小注"))])])]),
                ]),
                "focus": .string(focus),
                "say": .string(String(localized: "demo.map.say", defaultValue: "先补 Part 2，分最好拿。", comment: "演示卡（三枝的树）：Sofy 在树下面说的一句")),
            ]),
        ])
        return card
    }

    /// 离线演示里今天到点的一件事：几分钟后提醒，过了今天就压在今晚 23:59 前。
    private static func sampleEvent(title: String, detail: String, minutes: Int, blocks: [WireCardBlock] = [],
                                    actions: [WireCardAction] = []) -> WireCard {
        let endOfDay = Calendar.current.date(bySettingHour: 23, minute: 59, second: 0, of: .now) ?? .now
        let at = min(Date.now.addingTimeInterval(TimeInterval(minutes * 60)), endOfDay.addingTimeInterval(TimeInterval(minutes - 40)))
        // 带 key：和 Sofy 真摆的卡一样能收起。
        var card = WireCard(key: "sample-\(title)", title: title, detail: detail, blocks: blocks, actions: actions, shelf: .now, at: at, rank: 2)
        card.remind = WireCard.Remind(at: at, text: title)
        return card
    }

    /// 离线演示用的提醒：今天两件、明天一件。
    static var sampleReminders: [WireReminder] {
        let today = Calendar.current.startOfDay(for: .now)
        func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
            today.addingTimeInterval(TimeInterval(day * 86_400 + hour * 3600 + minute * 60))
        }
        return [
            WireReminder(id: "r2", at: max(at(0, 20), .now.addingTimeInterval(2 * 3600)), text: String(localized: "demo.reminder.mom", defaultValue: "给妈打电话", comment: "演示里的一条提醒")),
            WireReminder(id: "r1", at: max(at(0, 22, 30), .now.addingTimeInterval(3 * 3600)), text: String(localized: "demo.reminder.practice", defaultValue: "练雅思口语 Part 2", comment: "演示里的一条提醒：今晚练在追的那件事")),
            WireReminder(id: "r3", at: at(1, 10, 30), text: String(localized: "demo.reminder.next", defaultValue: "雅思口语 Part 3", comment: "演示里的一条提醒：明天练在追的那件事的另一块")),
        ]
    }

    /// 离线演示用的记忆。
    static let sampleMemories: [WireMemory] = [
        WireMemory(id: 1, kind: "situation", text: String(localized: "demo.memory.job", defaultValue: "在多伦多找设计方向的工作", comment: "演示里 Sofy 记得的他的一件事"), observedAt: .now, section: "work"),
        WireMemory(id: 7, kind: "fact", text: String(localized: "demo.memory.major", defaultValue: "大学学的工业设计", comment: "演示里 Sofy 记得的他的一件事"), observedAt: .now.addingTimeInterval(-40 * 86_400), section: "work"),
        WireMemory(id: 2, kind: "situation", text: String(localized: "demo.memory.rent", defaultValue: "房租合同下月到期，房东想涨一成", comment: "演示里 Sofy 记得的他的一件事"), observedAt: .now, section: "life"),
        WireMemory(id: 3, kind: "fact", text: String(localized: "demo.memory.home", defaultValue: "一家三口住北约克，养了只猫叫年糕", comment: "演示里 Sofy 记得的他的一件事：住哪个区、猫的名字"), observedAt: .now, section: "life"),
        WireMemory(id: 6, kind: "fact", text: String(localized: "demo.memory.run", defaultValue: "周末一般沿湖边步道跑步，十公里左右", comment: "演示里 Sofy 记得的他的一件事：周末在哪跑步"), observedAt: .now.addingTimeInterval(-20 * 86_400), section: "life"),
        WireMemory(id: 5, kind: "fact", text: String(localized: "demo.memory.taste", defaultValue: "不吃香菜，喝美式不加糖", comment: "演示里 Sofy 记得的他的一件事"), observedAt: .now.addingTimeInterval(-3 * 86_400), section: "interests"),
        WireMemory(id: 4, kind: "fact", text: String(localized: "demo.memory.mom", defaultValue: "妈妈在杭州，差 13 个小时，周日晚上视频", comment: "演示里 Sofy 记得的他的一件事：妈妈住哪个城市"), observedAt: .now, section: "people"),
        WireMemory(id: 8, kind: "fact", text: String(localized: "demo.memory.kid", defaultValue: "女儿小雨上四年级，周六还去中文学校", comment: "演示里 Sofy 记得的他女儿的事"), observedAt: .now.addingTimeInterval(-6 * 86_400), section: "people", personId: 1),
        WireMemory(id: 9, kind: "situation", text: String(localized: "demo.memory.kidStuck", defaultValue: "小雨英文应用题老是读不懂题意，计算没问题", comment: "演示里 Sofy 记得的他女儿的事"), observedAt: .now.addingTimeInterval(-86_400), section: "people", personId: 1),
        WireMemory(id: 10, kind: "fact", text: String(localized: "demo.memory.kidDraw", defaultValue: "小雨喜欢画画，讲题时画图她听得进去", comment: "演示里 Sofy 记得的他女儿的事"), observedAt: .now, section: "people", personId: 1),
    ]

    /// 离线演示里 Sofy 记得的人。
    static let samplePeople: [WirePerson] = [
        WirePerson(id: 1, name: sampleKidName, aliases: [String(localized: "demo.kid.alias", defaultValue: "雨雨", comment: "演示里他女儿的小名")],
                   relation: String(localized: "demo.kid.relation", defaultValue: "女儿", comment: "演示里一个人和他的关系"),
                   circle: String(localized: "demo.people.family", defaultValue: "家人", comment: "演示里人归的那一类（家人、同事……）")),
        WirePerson(id: 2, name: String(localized: "demo.mom.name", defaultValue: "妈妈", comment: "演示里他妈妈：他平时怎么叫她"),
                   relation: String(localized: "demo.mom.relation", defaultValue: "妈妈", comment: "演示里一个人和他的关系"),
                   circle: String(localized: "demo.people.family", defaultValue: "家人", comment: "演示里人归的那一类（家人、同事……）")),
    ]

    static let sampleMemorySections: [WireMemorySection] = [
        WireMemorySection(id: "work", summary: String(localized: "demo.section.work", defaultValue: "你大学学的是工业设计，最近在多伦多找设计方向的工作。", comment: "演示里记忆页「工作和学习」一段的小结，对他说")),
        WireMemorySection(id: "life", summary: String(localized: "demo.section.life", defaultValue: "你们一家三口住在北约克，养了只叫年糕的猫。房租合同下个月到期，房东想涨一成。周末你一般沿湖边步道跑十公里左右。", comment: "演示里记忆页「生活和健康」一段的小结，对他说")),
        WireMemorySection(id: "interests", summary: String(localized: "demo.section.interests", defaultValue: "你不吃香菜，喝美式不加糖。", comment: "演示里记忆页「喜欢的东西」一段的小结，对他说")),
        WireMemorySection(id: "people", summary: nil),
    ]
}
