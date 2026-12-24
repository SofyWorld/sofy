import SwiftUI
import SofyCore

/// 一个话题的夹子。
/// 三层，从后往前：
/// - 后片：耳朵和身子是一个连续的轮廓（FolderSilhouette），话题色的低饱和渐变（上亮下暗），上沿一道反光；
/// - 里面的卡：这个话题下最多三张真卡的缩小版，大小不一、错落、微微倾斜，各带软阴影，整张都在夹子里，不被顶边切；
/// - 前片：系统 Liquid Glass（和 App 里的玻璃控件同一套），上沿一道平滑的弧，一道细高光边；后面的卡透过它是模糊的。
/// 话题名和件数缩一号放在左下。整体一层软阴影。按住拿起来轻轻一倾、震一下；点一下由外面推进这个话题的一页。
struct ShelfFolder: View {
    let title: String
    let count: Int
    let tone: TaskTone
    let peek: [ThingCard]

    @State private var lifted = false

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            let backTop = size.height * ShelfMetrics.backTop
            let silhouette = FolderSilhouette(ear: ShelfMetrics.ear(size.width), radius: Radius.paper)
            ZStack(alignment: .bottom) {
                silhouette
                    .fill(LinearGradient(colors: [tone.folderTop, tone.folderBottom], startPoint: .top, endPoint: .bottom))
                    .overlay(silhouette.stroke(LinearGradient(colors: [.white.opacity(Fill.soft), .white.opacity(0)], startPoint: .top, endPoint: .center), lineWidth: 1))
                    .padding(.top, backTop)
                cards(in: size, backTop: backTop)
                FolderFront(title: title, count: count)
                    .frame(height: size.height * ShelfMetrics.frontShare)
            }
            .shadow(color: tone.folderBottom.opacity(Fill.strong), radius: Space.row, y: Space.inline)
        }
        .aspectRatio(ShelfMetrics.aspect, contentMode: .fit)
        .rotation3DEffect(.degrees(lifted ? ShelfMetrics.folderTilt : 0), axis: (x: 1, y: -0.4, z: 0), perspective: 0.6)
        .scaleEffect(lifted ? Depth.liftedScale : 1)
        .animation(Motion.settle, value: lifted)
        .onLongPressGesture(minimumDuration: 0.25, maximumDistance: 24) {} onPressingChanged: { lifted = $0 }
        .haptic(.lift, trigger: lifted) { _, now in now }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title)，\(LongView.count(count))")
    }

    /// 插着的卡：最多三张，后面的大、前面的小，左右错开、各歪一点；第一张在最后面，最后一张在最前。
    private func cards(in size: CGSize, backTop: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            ForEach(Array(peek.prefix(ShelfMetrics.slots.count).enumerated()), id: \.element.id) { index, card in
                let slot = ShelfMetrics.slots[index]
                PeekCard(card: card, width: size.width * slot.width)
                    .shadow(color: Depth.neutralShadow.opacity(Fill.regular + Fill.subtle), radius: Space.inline, y: Space.pair)
                    .rotationEffect(.degrees(slot.tilt), anchor: .bottom)
                    .offset(x: size.width * slot.x, y: backTop + size.height * slot.y)
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .allowsHitTesting(false)
    }
}

enum ShelfMetrics {
    /// 夹子宽高比：照系统文件夹图标约 4:3，两列里一排两个。
    static let aspect: CGFloat = 4 / 3
    /// 后片上沿（耳朵顶）离夹子顶多远（夹子高度的几成）：上面留给探出来的卡。
    static let backTop: CGFloat = 0.06
    /// 前片占夹子高度的几成。
    static let frontShare: CGFloat = 0.5
    /// 耳朵：宽是夹子宽的几成，高定死。
    static func ear(_ width: CGFloat) -> CGSize { CGSize(width: width * 0.38, height: 14) }
    /// 前片上沿那道弧的拱高。
    static let arc: CGFloat = 10
    /// 三张卡的位置：宽（夹子宽的几成）、左边（几成）、顶（后片上沿往下再加夹子高的几成，负的探出后片）、歪多少度。
    struct Slot { let width: CGFloat; let x: CGFloat; let y: CGFloat; let tilt: Double }
    static let slots: [Slot] = [
        Slot(width: 0.46, x: 0.12, y: 0.07, tilt: -6),
        Slot(width: 0.42, x: 0.5, y: 0.0, tilt: 5),
        // 最前面那张往下、往右挪：只盖住后两张被前片挡住的下半截，后面两张的标题和大数露全（小卡右边被切掉）。
        Slot(width: 0.34, x: 0.40, y: 0.24, tilt: -1.5),
    ]
    /// 按住拿起来时往哪儿倾（线上 ShelfFolder）。
    static let folderTilt: Double = 8
}

/// 长期夹子里插着的一张真卡：按双列卡的大小画好再整体缩，标题、样子都在，露出来的上半截一眼看得出是哪件事。
struct PeekCard: View {
    let card: ThingCard
    let width: CGFloat

    var body: some View {
        let factor = width / ThingCardMetrics.width
        ThingCardView(card: card)
            .frame(width: ThingCardMetrics.width, height: ThingCardMetrics.width)
            .scaleEffect(factor, anchor: .topLeading)
            .frame(width: width, height: width, alignment: .topLeading)
            .clipShape(RoundedRectangle(cornerRadius: ThingCardMetrics.radius * factor, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// 首页右上角夹子里插着的一张卡：只画这张卡的底色，不画标题和内容。
/// 有底色的用那个色；铺照片、白纸上放图的，用这个话题默认的底色。白卡带一道细边，免得化在浅色的夹子里。
struct MiniCard: View {
    let card: ThingCard
    let width: CGFloat

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: ThingCardMetrics.radius * width / ThingCardMetrics.width, style: .continuous)
        let ground = Self.ground(of: card)
        shape
            .fill(ground.fill)
            .overlay { if ground == .paper { shape.strokeBorder(Color.divider, lineWidth: 0.5) } }
            .frame(width: width, height: width)
            .accessibilityHidden(true)
    }

    static func ground(of card: ThingCard) -> ThingGround {
        if case .color(let ground)? = card.face?.ground { return ground }
        return ThingGround(topic: card.topic)
    }
}

/// 前片：系统玻璃，上沿一道弧和细高光边，话题名和件数在左下。
private struct FolderFront: View {
    let title: String
    let count: Int

    var body: some View {
        let shape = FolderFrontShape(arc: ShelfMetrics.arc)
        VStack(alignment: .leading, spacing: 2) {
            Spacer(minLength: 0)
            Text(title).sofyText(.faceTitleSmall).lineLimit(1)
            Text(LongView.count(count)).sofyText(.caption)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.row + 2)
        .padding(.bottom, Space.row)
        .glassSurface(in: shape, interactive: false)
        .overlay(shape.stroke(LinearGradient(colors: [.white.opacity(Fill.soft + Fill.regular), .white.opacity(Fill.subtle)], startPoint: .top, endPoint: .bottom), lineWidth: 0.75))
    }
}

/// 前片的形：圆角身子，上沿是一道往上拱的平滑弧（两角低、中间高），没有缺口和台阶。
struct FolderFrontShape: InsettableShape {
    var arc: CGFloat
    var radius: CGFloat = Radius.paper
    var inset: CGFloat = 0

    func path(in rect: CGRect) -> Path {
        let rect = rect.insetBy(dx: inset, dy: inset)
        let top = rect.minY + arc
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: top + radius))
        path.addQuadCurve(to: CGPoint(x: rect.minX + radius, y: top), control: CGPoint(x: rect.minX, y: top))
        path.addCurve(to: CGPoint(x: rect.maxX - radius, y: top),
                      control1: CGPoint(x: rect.minX + rect.width * 0.3, y: rect.minY - arc * 0.2),
                      control2: CGPoint(x: rect.maxX - rect.width * 0.3, y: rect.minY - arc * 0.2))
        path.addQuadCurve(to: CGPoint(x: rect.maxX, y: top + radius), control: CGPoint(x: rect.maxX, y: top))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - radius, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - radius), control: CGPoint(x: rect.minX, y: rect.maxY))
        path.closeSubpath()
        return path
    }

    func inset(by amount: CGFloat) -> FolderFrontShape {
        var shape = self
        shape.inset += amount
        return shape
    }
}

/// 夹子的后片轮廓：圆角身子和左上的耳朵是一条连续的边，耳朵右边一道平滑的斜坡收进身子，中间没有缝。
struct FolderSilhouette: Shape {
    let ear: CGSize
    let radius: CGFloat

    func path(in rect: CGRect) -> Path {
        let bodyTop = rect.minY + ear.height
        let earRadius = min(radius, ear.height + radius / 2)
        let slope = ear.height * 1.6
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.maxY - radius))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + earRadius))
        path.addQuadCurve(to: CGPoint(x: rect.minX + earRadius, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.minX + ear.width - slope, y: rect.minY))
        path.addCurve(to: CGPoint(x: rect.minX + ear.width + slope * 0.4, y: bodyTop),
                      control1: CGPoint(x: rect.minX + ear.width - slope * 0.2, y: rect.minY),
                      control2: CGPoint(x: rect.minX + ear.width - slope * 0.1, y: bodyTop))
        path.addLine(to: CGPoint(x: rect.maxX - radius, y: bodyTop))
        path.addQuadCurve(to: CGPoint(x: rect.maxX, y: bodyTop + radius), control: CGPoint(x: rect.maxX, y: bodyTop))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - radius, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - radius), control: CGPoint(x: rect.minX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

/// 首页右上角的今天文件夹：中控台的入口，点了拉起今天、长期、回顾的抽屉。
/// 和长期的夹子同一套轮廓和材质（v8）：连续轮廓的后片（中性的低饱和渐变）、插着今天最前面三张卡的底色块、系统玻璃前片带弧形上沿和高光边。
/// 件数只给读屏。今天没卡就是空夹子。
struct TodayFolderGlyph: View {
    let cards: [ThingCard]

    /// 第几张往哪儿歪：最前那张在左边，往右依次摆开，左右对称。
    private static let tilts: [Double] = [-7, 0, 7]

    var body: some View {
        let silhouette = FolderSilhouette(ear: FolderGlyph.ear, radius: FolderGlyph.radius)
        let front = FolderFrontShape(arc: FolderGlyph.arc, radius: FolderGlyph.radius)
        ZStack(alignment: .bottom) {
            silhouette
                .fill(LinearGradient(colors: [Color.folderNeutralTop, Color.folderNeutralBottom], startPoint: .top, endPoint: .bottom))
                .overlay(silhouette.stroke(Color.white.opacity(Fill.faded), lineWidth: FolderGlyph.line))
            thumbs
            Color.clear
                .frame(height: FolderGlyph.frontHeight)
                .glassSurface(in: front, interactive: false)
                .overlay(front.stroke(Color.white.opacity(Fill.soft), lineWidth: FolderGlyph.line))
        }
        .frame(width: FolderGlyph.folder.width, height: FolderGlyph.folder.height)
        // 和放着的卡同一档的贴地影子。
        .shadow(color: Depth.neutralShadow.opacity(Fill.subtle), radius: 1, y: 1)
        .frame(width: FolderGlyph.hit, height: FolderGlyph.hit)
        .contentShape(.rect)
        .animation(Motion.settle, value: cards.prefix(Self.tilts.count).map(\.id))
    }

    /// 三张卡等距排开，顶边齐平，底下插在前片后面。最前那张画在最上面。
    private var thumbs: some View {
        let shown = Array(cards.prefix(Self.tilts.count))
        let thumb = FolderGlyph.thumb
        let step = (FolderGlyph.folder.width - FolderGlyph.thumbInset * 2 - thumb.width) / CGFloat(Self.tilts.count - 1)
        return ZStack(alignment: .topLeading) {
            ForEach(Array(shown.enumerated().reversed()), id: \.element.id) { index, card in
                MiniCard(card: card, width: thumb.width)
                    .rotationEffect(.degrees(Self.tilts[index]), anchor: .bottom)
                    .offset(x: FolderGlyph.thumbInset + step * CGFloat(index), y: FolderGlyph.ear.height + FolderGlyph.thumbTop)
                    .transition(.opacity.combined(with: .offset(y: 4)))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
