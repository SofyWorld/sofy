import SwiftUI
import SofyCore

// 放在 app 里而不是 Palette.swift：Palette 也编进小组件，小组件不依赖 SofyCore。

/// 事卡的四种底：黑 #111114、白、蓝 #002FA7、红 #D63A16。
/// 黑、蓝、红是实物的颜色，深浅模式下不变；白跟着深色模式变成深色的卡（白卡在深色页面上一片亮太刺眼）。
extension ThingGround {
    var fill: Color {
        switch self {
        case .ink: Color.inkOnWhite
        case .paper: Color.card
        case .klein: TaskTone.study.color
        case .cadmium: TaskTone.sport.color
        }
    }

    /// 底上的字：白卡上是墨色，别的是白字。
    var onFill: Color { self == .paper ? Color.ink : .white }

    /// 底本身是不是红：一张卡最多一处红，红底上别的地方就不再用红。
    var isRed: Bool { self == .cadmium }

    /// 卡角的黏土物件要不要带白边：红、蓝底上黏土的颜色常和底撞，
    /// 带上贴纸那圈白边和软影就和底分开了；白、黑底上物件本来就分得开，照旧不带。
    var objectNeedsEdge: Bool { self == .cadmium || self == .klein }

    /// 照片做底时按哪种底配色：黑卡（#111114 打底、白字、白按钮墨字）。照片没拿到时露出来的也是它。
    static let photoPalette: ThingGround = .ink
}
