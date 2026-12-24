import SwiftUI

/// 物理层的光和高度。
/// 整个 App 只有一盏灯，在正上方：东西的上沿亮一线，影子笔直落在正下方（不往右下歪），影子带着东西自己的颜色。
/// 东西只有三种高度：凹进去（输入框、进度轨道、卡里的圆按钮）、贴着（白卡躺在页面上）、拿起来（正在看、正在拖的那一张）。
/// 光只落在东西的表面上，不落在字上：高光、影子都挂在背后那块形状上，字不带影子。
enum Height {
    /// 凹进去：比周围低一点，上沿有一道内阴影。
    case recessed
    /// 贴着：细边加一层又小又软的影子。
    case flush
    /// 拿起来：影子更大更软，离页面更远。同一时间一屏只有一张。
    case lifted
}

enum Depth {
    /// 有一张拿起来时，其余的退后：透明到 82%，缩一点点。
    static let steppedBackOpacity: Double = 0.82
    static let steppedBackScale: CGFloat = 0.98
    /// 拿起来时放大多少。
    static let liftedScale: CGFloat = 1.03
    /// 上三分之一亮多少（色场）。
    static let topLighten: Double = 0.17

    /// 同心圆角：里面的圆角 = 外面的圆角 − 两者之间的距离，弧线才平行。
    static func concentric(_ outer: CGFloat, inset: CGFloat) -> CGFloat { max(0, outer - inset) }

    /// 影子的颜色：中性的东西是带一点蓝的墨，色场是自己的颜色压暗一档。
    static let neutralShadow = Color(rgb: 0x141428)
    /// 卡边的细线：浅色模式几乎看不见，深色模式靠它把卡从页面上分出来。
    static let hairline = Color(light: 0x111114, dark: 0xFFFFFF)
}

// MARK: 白卡

/// 白卡的底：贴着或拿起来。影子挂在这块形状上（不挂在字上），两种影子都画着，切换时只动透明度，不重算模糊半径。
struct SurfaceBackground: View {
    var cornerRadius: CGFloat = Radius.card
    var height: Height = .flush
    var fill: Color = .card

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        ZStack {
            // 拿起来的那层大影子：缩进去 14 再投，四周不出黑边，只在正下方晕开。
            shape.inset(by: 14)
                .fill(fill)
                .shadow(color: Depth.neutralShadow.opacity(0.24), radius: 22, y: 20)
                .opacity(height == .lifted ? 1 : 0)
            // 贴着的那层软影子。
            shape.inset(by: 14)
                .fill(fill)
                .shadow(color: Depth.neutralShadow.opacity(0.16), radius: 14, y: 10)
                .opacity(height == .lifted ? 0 : 1)
            shape
                .fill(fill)
                // 贴地的那一圈接触影：1 点，正下方。
                .shadow(color: Depth.neutralShadow.opacity(0.06), radius: 1, y: 1)
                .overlay(shape.strokeBorder(Depth.hairline.opacity(0.05), lineWidth: 0.5))
                // 灯在正上方：上沿亮一线，到一半淡没。
                .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.10), .white.opacity(0)], startPoint: .top, endPoint: .center), lineWidth: 1))
        }
        // 压成一层：退后到 82% 时整块一起变淡，底下垫影子的那块不会透出来。底板不动，只栅格化一次。
        .compositingGroup()
    }
}

// MARK: 色场

/// 类型色的色场：底色上浅下深一点，上三分之一亮 17%，上沿一道 1 点的亮线，影子是自己的颜色、笔直往下。
/// 原来各处各画各的右上角白色径向高光（DeskEventTile、EventCard），统一换成这一块。
struct ToneField: View {
    let tone: TaskTone
    var cornerRadius: CGFloat = Radius.tile
    var height: Height = .flush

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        let shadow = tone.mixed(.black, 0.25)
        ZStack {
            shape.inset(by: 10)
                .fill(tone.color)
                .shadow(color: shadow.opacity(height == .lifted ? 0.42 : 0.30), radius: height == .lifted ? 20 : 12, y: height == .lifted ? 18 : 10)
            shape
                .fill(tone.field)
                .overlay(shape.fill(LinearGradient(stops: [.init(color: .white.opacity(Depth.topLighten), location: 0),
                                                           .init(color: .white.opacity(Depth.topLighten * 0.6), location: 0.22),
                                                           .init(color: .white.opacity(0), location: 0.36)],
                                                   startPoint: .top, endPoint: .bottom)))
                .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.38), .white.opacity(0)], startPoint: .top, endPoint: .center),
                                            lineWidth: 1))
        }
        .compositingGroup()
    }
}

// MARK: 凹进去

/// 凹进去的一块：比周围暗一点，上沿有一道内阴影（灯在上面，凹槽的上壁挡住了光）。输入框、进度轨道、卡里的圆按钮。
struct RecessedBackground<S: InsettableShape>: View {
    let shape: S
    var tint: Color = .ink

    var body: some View {
        shape.fill(tint.opacity(0.06).shadow(.inner(color: Depth.neutralShadow.opacity(0.14), radius: 1.5, y: 1.5)))
    }
}

// MARK: 退后

extension View {
    /// 有别的东西被拿起来时，这一件退后：透明到 82%、缩一点点。只动 opacity 和 scale。
    /// 先压成一层再变淡：不然底下垫影子的那几块会各自透出来。
    func steppedBack(_ active: Bool) -> some View {
        compositingGroup()
            .opacity(active ? Depth.steppedBackOpacity : 1)
            .scaleEffect(active ? Depth.steppedBackScale : 1)
    }
}

/// 贴在卡上的东西（照片、封面、App 图标、队标、票根贴纸）：和纸在同一个高度，不投影，只有一道很淡的细边把白底和纸分开。
/// 影子只属于卡片本身。
extension View {
    func pasted<S: InsettableShape>(_ shape: S) -> some View {
        overlay(shape.strokeBorder(Depth.hairline.opacity(0.1), lineWidth: 0.5))
    }
}
