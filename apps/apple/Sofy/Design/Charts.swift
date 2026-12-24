import SwiftUI
import SofyWire

/// 图卡的画布和几种图。所有的图只有一个做法——「一张卡，一个主角」：
/// - 色场：画布铺一层极淡的强调色渐变（8% → 3%），不画点阵、不画灰框、不描边。
/// - 主角：一张卡只强调一个东西：强调色、最大的字、带颜色的投影。
/// - 配角：白色的小物件，柔和的中性投影，墨色字。不用胶囊、贴纸、描边框，也不按类别上彩虹色。
/// - 关系：不画交叉的带字直线。关系写在名字下面（「设计 · 交设计稿」），线上不写字。
/// 新的图先回答"谁是主角、其余的怎么排"；答不出来就写成字。
enum ChartModel: Equatable {
    /// 步骤：一串编号圆，主角是现在要做的那一步。
    case flow(steps: [ChartNode], focus: Int?)
    /// 柱子：主角是要比的那一根。
    case bars([ChartBar], focus: Int)
    /// 关系：主角在中间，其余的排在一圈轨道上。
    case network(lead: ChartNode, others: [ChartNode], ties: [ChartTie])
    /// 结构：根、枝、叶，主角是一片叶。
    case tree(root: String, branches: [ChartBranch], focus: ChartLeaf?)
    /// 分布：两条细线分出四块，主角是一个点。
    case quadrant(ChartQuadrant)
    /// 进度：一条轨道，主角是"现在"走到的地方。
    case track(progress: Double, lead: String, start: String?, end: String?)

    /// 眉上写的形状名。
    var shapeName: String {
        switch self {
        case .flow: String(localized: "chart.shape.flow", defaultValue: "步骤", comment: "图卡眉上的形状名：一步步的流程")
        case .bars: String(localized: "chart.shape.bars", defaultValue: "对比", comment: "图卡眉上的形状名：几根柱子比大小")
        case .network: String(localized: "chart.shape.network", defaultValue: "关系", comment: "图卡眉上的形状名：人和人的关系")
        case .tree: String(localized: "chart.shape.tree", defaultValue: "结构", comment: "图卡眉上的形状名：根、枝、叶")
        case .quadrant: String(localized: "chart.shape.quadrant", defaultValue: "分布", comment: "图卡眉上的形状名：四象限")
        case .track: String(localized: "chart.shape.track", defaultValue: "进度", comment: "图卡眉上的形状名：一条进度轨道")
        }
    }
}

struct ChartNode: Equatable {
    var name: String
    var note: String? = nil
    var done = false
}

struct ChartBar: Equatable {
    var label: String
    var value: Double
    /// 柱子上写的数，比如"6.8k""42 分"。
    var display: String
}

/// 两个配角之间的一条关系：沿着轨道画一段弧。
struct ChartTie: Equatable {
    var from: Int
    var to: Int
}

struct ChartBranch: Equatable {
    var name: String
    var leaves: [ChartNode]
}

struct ChartLeaf: Equatable {
    var branch: Int
    var leaf: Int
}

struct ChartQuadrant: Equatable {
    struct Point: Equatable {
        var name: String
        /// 0…1，左到右。
        var x: Double
        /// 0…1，下到上。
        var y: Double
    }
    var xLow: String
    var xHigh: String
    var yLow: String
    var yHigh: String
    var points: [Point]
    var focus: Int
}

// MARK: 尺寸

/// 图里的尺寸只从这里取。
enum ChartMetrics {
    static let supportDisc: CGFloat = 44
    static let leadDisc: CGFloat = 60
    static let step: CGFloat = 32
    static let leadStep: CGFloat = 36
    /// 普通的线：树、流程。
    static let line: CGFloat = 1.5
    /// 碰到主角的线。
    static let leadLine: CGFloat = 2
    /// 详情正文、走势页里柱子最高能长多高。
    static let detailBars: CGFloat = 120
    /// 详情里一根柱子最宽多宽：两三天的数也是细柱子，不横着铺满一整行。
    static let barWidth: CGFloat = 28
    /// 柱顶那行数留的高度。
    static let barValue: CGFloat = 16
    /// 一条 100% 横条的粗细。
    static let shareBar: CGFloat = 14
    /// 横条下面每一块前面的小色块。
    static let swatch: CGFloat = 10
}

// MARK: 画布和投影

extension Color {
    /// 树和流程里的线、象限的十字。
    static var chartLine: Color { .ink.opacity(Fill.regular) }
    /// 碰到主角的线。
    static var chartLeadLine: Color { .accent.opacity(0.55) }
    /// 配角的底：平的浅墨，不靠投影浮起来（卡里的东西都不投影）。
    static let chartSupport = Color.ink.opacity(Fill.hairline)
}

extension View {
    /// 图卡的画布：卡片色上铺一层极淡的强调色渐变，圆角 20（卡片 32 − 内边距 12）。
    func chartField() -> some View {
        background {
            let shape = RoundedRectangle(cornerRadius: Radius.canvas, style: .continuous)
            shape.fill(Color.card)
                .overlay(shape.fill(LinearGradient(colors: [Color.accent.opacity(0.08), Color.accent.opacity(0.03)],
                                                   startPoint: .topLeading, endPoint: .bottomTrailing)))
        }
    }
}

// MARK: 缩略图

/// 近期一行里 56 的缩略图：图卡是淡强调色画布上的剪影，事卡是任务色方块加水印字。
struct CardThumbnail: View {
    let card: WireCard
    var size: CGFloat = 56

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
        Group {
            if let event = EventFace(card: card) {
                // 认得出是什么事就立一件黏土物件（快递是礼盒），认不出才用类型名的水印字。
                if let object = ClayObject.guess(card.title, card.detail) {
                    shape.fill(event.tone.field)
                        .overlay { ClayObjectView(object: object, size: size * 0.86).rotationEffect(.degrees(-6)) }
                } else {
                    shape.fill(event.tone.field)
                        .overlay(alignment: .bottomTrailing) {
                            Text(event.tone.name.prefix(1))
                                .font(.sofySerif(size * 0.72))
                                .foregroundStyle(event.tone.onField.opacity(0.32))
                                .offset(x: size * 0.1, y: size * 0.16)
                        }
                        .clipShape(shape)
                }
            } else {
                shape.fill(Color.card)
                    .overlay(shape.fill(LinearGradient(colors: [Color.accent.opacity(0.12), Color.accent.opacity(0.04)],
                                                       startPoint: .topLeading, endPoint: .bottomTrailing)))
                    .overlay { ChartSilhouette(anatomy: CardAnatomy(card: card)).padding(size * 0.2) }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// 剪影：只画形状，一个强调色的主角加几个淡的配角。
private struct ChartSilhouette: View {
    let anatomy: CardAnatomy

    var body: some View {
        Canvas { context, size in
            let w = size.width, h = size.height
            let faint = GraphicsContext.Shading.color(.ink.opacity(Fill.regular))
            let lead = GraphicsContext.Shading.color(.accent)
            switch anatomy.chart {
            case .flow?:
                var line = Path()
                line.move(to: CGPoint(x: w * 0.2, y: h * 0.1))
                line.addLine(to: CGPoint(x: w * 0.2, y: h * 0.9))
                context.stroke(line, with: faint, lineWidth: 1.5)
                for (index, y) in [0.15, 0.5, 0.85].enumerated() {
                    let r: CGFloat = index == 1 ? 5 : 3.5
                    context.fill(Path(ellipseIn: CGRect(x: w * 0.2 - r, y: h * y - r, width: r * 2, height: r * 2)), with: index == 1 ? lead : faint)
                    context.fill(pill(CGRect(x: w * 0.42, y: h * y - 1.5, width: w * (index == 1 ? 0.55 : 0.4), height: 3)), with: index == 1 ? lead : faint)
                }
            case .bars?:
                for (index, value) in [0.5, 0.95, 0.65].enumerated() {
                    let bw = w / 4.2
                    let rect = CGRect(x: CGFloat(index) * (bw + w * 0.12) + w * 0.04, y: h * (1 - value), width: bw, height: h * value)
                    context.fill(Path(roundedRect: rect, cornerRadius: Radius.thumbBar), with: index == 1 ? lead : faint)
                }
            case .track?:
                context.fill(pill(CGRect(x: 0, y: h / 2 - 1, width: w, height: 2)), with: faint)
                context.fill(pill(CGRect(x: 0, y: h / 2 - 1, width: w * 0.6, height: 2)), with: lead)
                context.fill(Path(ellipseIn: CGRect(x: w * 0.6 - 5, y: h / 2 - 5, width: 10, height: 10)), with: lead)
            case .network?, .quadrant?, .tree?:
                context.stroke(Path(ellipseIn: CGRect(x: w * 0.1, y: h * 0.1, width: w * 0.8, height: h * 0.8)), with: faint, lineWidth: 1.5)
                context.fill(Path(ellipseIn: CGRect(x: w / 2 - 5, y: h / 2 - 5, width: 10, height: 10)), with: lead)
            case nil:
                if anatomy.key != nil {
                    context.fill(Path(roundedRect: CGRect(x: 0, y: h * 0.25, width: w * 0.7, height: h * 0.32), cornerRadius: Radius.bar), with: lead)
                    context.fill(pill(CGRect(x: 0, y: h * 0.7, width: w * 0.9, height: 3)), with: faint)
                } else {
                    for (index, width) in [0.9, 0.75, 0.55].enumerated() {
                        context.fill(pill(CGRect(x: 0, y: h * (0.18 + Double(index) * 0.3), width: w * width, height: 3)),
                                     with: index == 0 ? lead : faint)
                    }
                }
            }
        }
    }

    /// 两头圆的细条：圆角是高的一半。
    private func pill(_ rect: CGRect) -> Path {
        Path(roundedRect: rect, cornerRadius: rect.height / 2)
    }
}
