import SwiftUI
import SofyWire

/// 卡面摆在哪。
/// 同一张卡面在哪儿都是同一个组件、同一个大小（点开放大时不跳），只是装饰的预算不同。
enum CardPlacement {
    /// 对话里单张出现：一问一答里的附件，白纸、不贴票根印章圆章胶带、不划马克笔，物件不探出卡边。
    case chat
    /// 近期、长期的陈列：杂志拼贴，纸的颜色、模切白边、票根、印章、胶带、探出来的物件都可以。
    case spread
    /// 一摞里横着翻：和陈列一样，只是不再歪（一摞自己会错开）。
    case stack
    /// 详情页顶上：卡的身份（纸、颜色）留着，噪音去掉。
    case detail

    struct Budget {
        var dieCut: Bool
        var fieldPaper: Bool
        var inkPaper: Bool
        var ticket: Bool
        var stamp: Bool
        var badge: Bool
        var tape: Bool
        var marker: Bool
        var clayBreakout: Bool
    }

    var budget: Budget {
        switch self {
        case .chat: Budget(dieCut: false, fieldPaper: false, inkPaper: false, ticket: false, stamp: false, badge: false, tape: false, marker: false, clayBreakout: false)
        case .spread, .stack: Budget(dieCut: true, fieldPaper: true, inkPaper: true, ticket: true, stamp: true, badge: true, tape: true, marker: true, clayBreakout: true)
        case .detail: Budget(dieCut: false, fieldPaper: true, inkPaper: true, ticket: true, stamp: false, badge: true, tape: false, marker: false, clayBreakout: false)
        }
    }
}
