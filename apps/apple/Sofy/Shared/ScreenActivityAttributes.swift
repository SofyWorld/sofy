#if os(iOS)
import ActivityKit
import AppIntents
#endif
import Foundation
import SofyWire

/// 灵动岛上「交给 Sofy」的那个实时活动：按下操作按钮时开始（Sofy 在看），后端回完话推送更新（办完的结果），几分钟后后端再推一次收掉。
/// ContentState 是协议里的 ScreenActivityState（packages/protocol 的 schema 生成，SofyWire 里）：后端推的 content-state 和 App 解的
/// 是同一份定义，样本在 packages/protocol/samples/activity，TypeScript 和 SofyWire 的测试各解一遍（以前两边手动对齐）。
struct ScreenActivityAttributes: Codable, Hashable {
    typealias ContentState = ScreenActivityState
}

/// 交过来的一屏是哪种场景：岛上画哪个图标、是哪种底色的卡。
enum ScreenScene: String, CaseIterable {
    case bill, translate, pickup, event, travel, shopping, article, chat, code, other

    init(_ raw: String?) { self = raw.flatMap(ScreenScene.init(rawValue:)) ?? .other }

    var symbol: String {
        switch self {
        case .bill: "creditcard.fill"
        case .translate: "character.bubble.fill"
        case .pickup: "takeoutbag.and.cup.and.straw.fill"
        case .event: "calendar.badge.checkmark"
        case .travel: "airplane.departure"
        case .shopping: "bag.fill"
        case .article: "text.page.fill"
        case .chat: "bubble.left.and.text.bubble.right.fill"
        case .code: "wrench.and.screwdriver.fill"
        case .other: "sparkles"
        }
    }

    /// 这一屏办完的结果按一张卡的底色来：
    /// 要马上用的码（取餐码、取件码）是红卡，有钟点、有地方的（日程、行程）是蓝卡，钱（账单、价格）是黑卡，读的东西是白卡。
    var ground: CardGroundColor {
        switch self {
        case .pickup: .cadmium
        case .event, .travel: .klein
        case .bill, .shopping: .ink
        case .translate, .article, .chat, .code, .other: .paper
        }
    }
}

#if os(iOS)
extension ScreenActivityAttributes: ActivityAttributes {}

/// 灵动岛展开后的「好」：看完了就收起，不用等它自己过几分钟消失。在 App 的进程里跑，不打开 App。
struct EndScreenActivityIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "收起"
    static let isDiscoverable = false

    init() {}

    func perform() async throws -> some IntentResult {
        for activity in Activity<ScreenActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        return .result()
    }
}
#endif
