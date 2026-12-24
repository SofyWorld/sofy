import SwiftUI

/// 付费墙短片的场景，用软泥渲染器（Goop.metal）捏的。
/// 场景本身是一张渲染好的图，镜头推拉就是把整张图连同上面的东西一起放大、平移。
enum SofyRoom {
    /// 第一视角的书桌：你坐在桌前看出去，前景一大块桌面，
    /// 后面一面墙、一扇窗、一个小书架，桌上左边一盏台灯；右边的绿植单独摆，短片里会长高。Sofy 坐在桌面正中对着你。
    static let desk = """
    # 认得出靠：前景一大块木桌面一直伸到眼前、后墙上的窗、墙上的小书架、桌上的台灯
    view 0 -24
    box 3.2 2.2 0.14 round 0.05 white at 0 1.1 -1.2
    box 1.2 0.85 0.08 round 0.06 blue at -0.5 1.35 -1.1 melt 0.02
    box 0.86 0.1 0.3 round 0.04 red at 0.9 1.4 -1.05 melt 0.02
    box 0.86 0.1 0.3 round 0.04 red at 0.9 0.98 -1.05 melt 0.02
    box 3.2 0.16 2.6 round 0.06 brown at 0 0.0 0.1
    cylinder 0.38 0.08 round 0.04 ink at -1.2 0.12 -0.8 melt 0.02
    capsule 0.12 0.64 ink at -1.2 0.42 -0.8 melt 0.06
    cone 0.52 0.2 0.34 round 0.06 yellow at -1.1 0.78 -0.75 melt 0.06
    """

    /// 第一视角的床：你坐在床上看出去，前景是鼓起来的被子和两个膝盖，床尾那面墙正中一扇窗，左边床头柜上一盏台灯，右边墙上两层小书架。
    static let bed = """
    # 认得出靠：前景厚厚的被子和两个鼓起的膝盖、床尾的木床架、正对着的窗、床头柜和台灯、墙上的书架
    view 0 -22
    box 3.2 2.4 0.14 round 0.05 cream at 0 1.2 -1.3
    box 1.3 0.9 0.08 round 0.06 blue at 0 1.45 -1.2 melt 0.02
    box 0.62 0.6 0.5 round 0.06 brown at -1.15 0.3 -0.95 melt 0.02
    cylinder 0.3 0.06 round 0.03 ink at -1.15 0.63 -0.95 melt 0.02
    capsule 0.1 0.42 ink at -1.15 0.82 -0.95 melt 0.06
    cone 0.44 0.18 0.28 round 0.05 yellow at -1.1 1.08 -0.9 melt 0.06
    box 0.8 0.1 0.3 round 0.04 red at 1.05 1.35 -1.15 melt 0.02
    box 0.8 0.1 0.3 round 0.04 red at 1.05 0.98 -1.15 melt 0.02
    box 2.4 0.5 0.14 round 0.06 brown at 0 0.3 -0.45 melt 0.02
    box 2.6 0.55 2.2 round 0.26 gray at 0 0.3 0.7 melt 0.04
    blob 0.95 0.6 0.9 gray at -0.48 0.62 1.15 melt 0.24
    blob 0.95 0.6 0.9 gray at 0.48 0.62 1.15 melt 0.24
    """

    /// 外景：一条往远处去的街。中间是路，两边人行道，两侧一栋栋彩色的小楼往远处排，路边几棵树。天空不在图里，片子里另画。
    static let street = """
    # 认得出靠：往远处收的路和两边人行道、两侧一栋栋彩色小楼、路边的树
    view 0 -8
    box 1.6 0.06 7 round 0.02 gray at 0 0 -2.2
    box 0.8 0.16 7 round 0.05 cream at -1.2 0.05 -2.2
    box 0.8 0.16 7 round 0.05 cream at 1.2 0.05 -2.2
    box 0.9 1.8 1.4 round 0.1 red at -2.0 0.9 -0.6
    box 0.9 2.5 1.4 round 0.1 yellow at -2.0 1.25 -2.2
    box 0.9 1.6 1.4 round 0.1 blue at -2.0 0.8 -3.8
    box 0.9 2.2 1.4 round 0.1 purple at 2.0 1.1 -1.0
    box 0.9 1.7 1.4 round 0.1 green at 2.0 0.85 -2.6
    box 0.9 2.0 1.4 round 0.1 orange at 2.0 1.0 -4.2
    capsule 0.16 0.8 brown at -1.35 0.45 -1.4 melt 0.02
    blob 0.7 0.7 0.7 green at -1.35 1.05 -1.4 melt 0.1
    capsule 0.16 0.8 brown at 1.35 0.45 -0.2 melt 0.02
    blob 0.7 0.7 0.7 green at 1.35 1.05 -0.2 melt 0.1
    """
}

/// 场景图：不带贴纸的白边（GoopRenderer.scene），存在同一个缓存里（键前面加一行注释，和贴纸版分开）。
/// scale 是渲染的倍数：短片里镜头会推近两倍多，房间和物件要按 6 倍画才不发虚。
struct GoopScene: View {
    let spec: String
    var size: CGFloat
    var scale: CGFloat = 3
    @State private var image: UIImage?

    static func key(_ spec: String, scale: CGFloat) -> String { "# scene \(Int(scale))\n" + spec }

    init(spec: String, size: CGFloat, scale: CGFloat = 3) {
        self.spec = spec
        self.size = size
        self.scale = scale
        _image = State(initialValue: GoopCache.cached(Self.key(spec, scale: scale), size: size))
    }

    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable() } else { Color.clear }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
        .task(id: "\(Int(size))|\(Int(scale))|\(spec)") {
            let key = Self.key(spec, scale: scale)
            if let cached = GoopCache.cached(key, size: size) { image = cached; return }
            let spec = spec, size = size, scale = scale
            guard let rendered = await Task.detached(priority: .userInitiated, operation: { GoopRenderer.scene(spec, size: size, scale: scale) }).value else { return }
            GoopCache.store(rendered, spec: key, size: size)
            image = rendered
        }
    }
}

#if DEBUG
/// 调试用：-roomLab，第一视角的书桌：你坐在桌前看出去。
struct SofyRoomLab: View {
    var body: some View {
        ZStack {
            Color(rgb: 0xF5EFE6).ignoresSafeArea()
            VStack(spacing: 16) {
                GoopScene(spec: SofyRoom.street, size: 300, scale: 4)
                    .background(LinearGradient(colors: [Color(rgb: 0x9FD0FF), Color(rgb: 0xE2F1FF)], startPoint: .top, endPoint: .bottom))
                ZStack {
                    GoopScene(spec: SofyRoom.bed, size: 380, scale: 4)
                    Canvas { context, size in
                        for step in 1..<10 {
                            let x = size.width * Double(step) / 10, y = size.height * Double(step) / 10
                            context.stroke(Path { $0.move(to: CGPoint(x: x, y: 0)); $0.addLine(to: CGPoint(x: x, y: size.height)) }, with: .color(.red.opacity(0.35)), lineWidth: 0.5)
                            context.stroke(Path { $0.move(to: CGPoint(x: 0, y: y)); $0.addLine(to: CGPoint(x: size.width, y: y)) }, with: .color(.red.opacity(0.35)), lineWidth: 0.5)
                        }
                    }
                }
                .frame(width: 380, height: 380)
            }
        }
    }
}
#endif
