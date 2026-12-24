import Foundation

/// 小组件自己的字。文案写中文（String(localized:)），其余语言由 packages/i18n 翻。卡上的字是 App 画卡时就画进去的，这里只管
/// 小组件自己的说明和空着时那句话。
enum WidgetCopy {
    /// 全天的事在几号后面跟的那个字（「28 日」「28일」）；英文、西语只写数字。App 的事卡也用它。
    static var allDayUnit: String {
        switch Locale.current.language.languageCode {
        case .chinese?, .japanese?: "日"
        case .korean?: "일"
        default: ""
        }
    }

    // MARK: 说明和空着的时候

    static var nowName: String { "Sofy" }
    static var nowDescription: String {
        String(localized: "widget.description.cards", defaultValue: "今天页最前面的卡，和 App 里一模一样：小号一张，中号两张，大号四张，隔一会儿换下一批。",
               comment: "小组件库里 Sofy 小组件的说明")
    }

    /// 今天空着：还没说过话的新用户先知道这里会放什么。
    static func emptyNowTitle(hasTalked: Bool) -> String {
        hasTalked ? String(localized: "眼下没什么要操心的")
                  : String(localized: "有事我会放在这里")
    }

    static func emptyNowDetail(hasTalked: Bool) -> String {
        hasTalked ? String(localized: "想到什么，跟我说一声")
                  : String(localized: "跟我说说最近在忙什么")
    }

    static var talk: String { String(localized: "跟 Sofy 说") }
}
