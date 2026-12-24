import SwiftUI

/// 冷启动那手牌摆哪几张：跟着他在引导页选的几类走，选了理财的不再看到雅思。
/// 牌上写的是交给 Sofy 盯着的事，不是学习计划：Sofy 是长期懂他、会自己来找他的 personal agent。
/// 每类两张，按他选的顺序一类一张轮着发，最多四张；不够四张（只选了一类）拿默认的补；一类都没选（跳过了、老用户）发默认那四张。
enum StarterDeck {
    /// 引导页选的几类，id 和 IntroFlow 的 FocusPage、后端 intro.ts 的 INTRO_FOCUSES 一样。退出登录、清空数据时清掉。
    static let focusesKey = "introFocuses"
    static let handSize = 4

    struct Entry {
        let id: String
        let object: ClayObject
        let title: String
        /// 点了以后写进输入框的开头，他接着往下写。
        let opening: String
    }

    static func cards(focuses: [String], start: @escaping (String) -> Void) -> [StarterCard] {
        entries(focuses: focuses).enumerated().map { index, entry in
            StarterCard(id: entry.id, object: entry.object, title: entry.title,
                        tint: tints[index % tints.count]) { start(entry.opening) }
        }
    }

    static func entries(focuses: [String]) -> [Entry] {
        let piles = focuses.compactMap { pool[$0] }
        guard !piles.isEmpty else { return fallback }
        var hand: [Entry] = []
        var round = 0
        while hand.count < handSize, round < 2 {
            for pile in piles where hand.count < handSize && round < pile.count {
                hand.append(pile[round])
            }
            round += 1
        }
        // 只选了一类只有两张：拿默认那几张补满四张，一手牌不显得空。
        for entry in fallback where hand.count < handSize && !hand.contains(where: { $0.id == entry.id }) {
            hand.append(entry)
        }
        return hand
    }

    private static let tints = [
        Color(light: 0xFFEDB3, dark: 0x3A341F),
        Color(light: 0xDCE7EE, dark: 0x25313A),
        Color(light: 0xF6DEDB, dark: 0x3A2624),
        Color(light: 0xF5E9DC, dark: 0x3A2E26),
    ]

    private static var fallback: [Entry] {
        [pool["work"]![0], pool["health"]![0], pool["money"]![0], pool["interest"]![0]]
    }

    private static var pool: [String: [Entry]] {
        // 两种说明都要写成字面量（String(localized:comment:) 的说明只收 StaticString）。
        return [
            "study": [
                Entry(id: "study-exam", object: .gradcap,
                      title: String(localized: "盯着我的备考", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "我在准备一场考试，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "study-book", object: .book,
                      title: String(localized: "陪我读完一本书", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "我想读完一本书，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
            "life": [
                Entry(id: "life-errands", object: .house,
                      title: String(localized: "记着家里的事", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "帮我记着家里要办的事，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "life-weather", object: .umbrella,
                      title: String(localized: "出门前提醒我", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "每天出门前看看天气，要带伞就提醒我，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
            "work": [
                Entry(id: "work-interview", object: .briefcase,
                      title: String(localized: "下周有面试"),
                      opening: String(localized: "我下周有个面试，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "work-deadlines", object: .calendar,
                      title: String(localized: "盯着要交的活", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "帮我盯着这周工作上要交的东西，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
            "money": [
                Entry(id: "money-spend", object: .coins,
                      title: String(localized: "帮我管着花销", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "帮我记账，盯着这个月的花销，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "money-fund", object: .piggy,
                      title: String(localized: "留意我的基金", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "帮我留意一下我买的基金，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
            "health": [
                Entry(id: "health-sleep", object: .moon,
                      title: String(localized: "到点叫我睡觉", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "我想早点睡，到点提醒我，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "health-workout", object: .dumbbell,
                      title: String(localized: "陪我练起来", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "我想把身体练起来，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
            "interest": [
                Entry(id: "interest-match", object: .football,
                      title: String(localized: "有比赛告诉我", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "我关注的球队有比赛就告诉我，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
                Entry(id: "interest-shows", object: .clapper,
                      title: String(localized: "帮我找好看的剧", comment: "冷启动的牌上的名字：交给 Sofy 盯着的一件事，越短越好"),
                      opening: String(localized: "帮我留意有什么好看的电影和剧，", comment: "点了冷启动的牌，写进输入框的开头，他接着往下写")),
            ],
        ]
    }
}
