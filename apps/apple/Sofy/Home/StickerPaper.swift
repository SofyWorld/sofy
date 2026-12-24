import SwiftUI

/// 一张贴纸卡的纸（只有五种类型色和黑白）。三种纸都照同一盏灯的光：一盏灯在正上方，
/// 上沿亮一线，色场上三分之一亮、上浅下深，影子笔直往下、带着纸自己的颜色（色场是自己的颜色压暗，白纸和黑卡是带蓝的墨）。
/// 外面一圈 5 点的白边是模切的贴纸边。
struct StickerPaper: View {
    enum Kind {
        case field(TaskTone)
        case white
        case ink
    }

    let kind: Kind
    /// 外面那圈 5 点的模切白边：近期陈列的贴纸才有，对话里、详情里的卡是一张普通的纸。
    var dieCut = true
    static let radius: CGFloat = Radius.paper
    static let ink = Color(rgb: 0x141311)
    /// 深色模式下黑卡那圈细描边的亮度。
    static let darkEdge: Double = 0.16
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Self.radius, style: .continuous)
        Group {
            switch kind {
            case .field(let tone):
                ToneField(tone: tone, cornerRadius: Self.radius)
            case .white:
                // 白纸跟着系统：深色模式下是深色的卡，字跟着变浅（字用的是 Color.ink）。
                SurfaceBackground(cornerRadius: Self.radius, fill: .card)
            case .ink:
                ZStack {
                    shape.inset(by: 10)
                        .fill(Self.ink)
                        .shadow(color: Depth.neutralShadow.opacity(0.34), radius: 12, y: 10)
                    shape
                        .fill(Self.ink)
                        .overlay(shape.fill(LinearGradient(stops: [.init(color: .white.opacity(0.08), location: 0), .init(color: .white.opacity(0), location: 0.36)], startPoint: .top, endPoint: .bottom)))
                        .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.22), .white.opacity(0)], startPoint: .top, endPoint: .center), lineWidth: 1))
                        // 深色下黑卡和抽屉几乎一个颜色：整圈一道细描边，看得出卡的边。浅色下不画。
                        .overlay { if colorScheme == .dark { shape.strokeBorder(.white.opacity(Self.darkEdge), lineWidth: 0.5) } }
                }
                .compositingGroup()
            }
        }
        .overlay { if dieCut { shape.strokeBorder(Color.slip, lineWidth: CardMetrics.dieCut) } }
    }
}
