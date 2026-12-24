#if DEBUG
import SwiftUI

/// 形状对比页，只在调试构建里有。用启动参数打开，不用点击就能截图：
/// `-shapeLab` 看每种形状的五种状态和胶囊里的样子，`-shapeLab big` 看大尺寸，`-shapeLab icon` 看做成 App 图标的样子。
struct SofyShapeLab: View {
    enum Mode: String { case rows, big, icon, eyes, compare, cast }
    var mode: Mode = .rows

    var body: some View {
        ZStack {
            Color.canvas.ignoresSafeArea()
            switch mode {
            case .rows: rows
            case .big: bigGrid
            case .icon: icons
            case .eyes: eyeChoices
            case .compare: compare(.dome, .onigiri)
            case .cast: cast
            }
        }
    }

    /// 定稿的图标：大图看细节，再按主屏幕 60pt、Spotlight 40pt、设置 29pt 看缩小后还认不认得出来。
    private var icons: some View {
        VStack(spacing: 28) {
            SofyIcon(size: 180)
            HStack(alignment: .bottom, spacing: 18) {
                ForEach([60.0, 40, 29], id: \.self) { SofyIcon(size: $0) }
            }
        }
        .frame(maxHeight: .infinity)
    }

    /// 角色表：Sofy 和朋友们的大尺寸、胶囊里的样子，以及五种状态。
    private var cast: some View {
        let members: [(String, SofyShape, Color, SofyCostume?)] = [
            ("Sofy", .current, .ink, nil),
            (HostCharacter.liBai.name, HostCharacter.liBai.shape, HostCharacter.liBai.ink, HostCharacter.liBai.costume),
            (HostCharacter.yanZi.name, HostCharacter.yanZi.shape, HostCharacter.yanZi.ink, HostCharacter.yanZi.costume),
        ]
        return VStack(alignment: .leading, spacing: 22) {
            ForEach(members, id: \.0) { member in
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 14) {
                        SofyView(mood: .idle, style: .portrait, shape: member.1, ink: member.2, costume: member.3)
                            .frame(width: 130, height: 104)
                        HStack(spacing: 8) {
                            SofyView(mood: .idle, style: .badge, shape: member.1, ink: member.2, costume: member.3)
                                .frame(width: 38, height: 32)
                            Text(member.0).font(.body.weight(.medium)).foregroundStyle(Color.ink)
                        }
                        .padding(.leading, 8)
                        .padding(.trailing, 18)
                        .frame(height: 48)
                        .glassSurface(in: .capsule, interactive: false)
                    }
                    HStack(spacing: 4) {
                        ForEach(SofyMood.allCases, id: \.self) { mood in
                            SofyView(mood: mood, style: .portrait, shape: member.1, ink: member.2, costume: member.3)
                                .frame(height: 52)
                                .frame(maxWidth: .infinity)
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 18)
        .frame(maxHeight: .infinity)
    }

    /// 两种轮廓并排：图标、胶囊、大尺寸待机和五种状态，处理方式完全一致。
    private func compare(_ left: SofyShape, _ right: SofyShape) -> some View {
        HStack(alignment: .top, spacing: 16) {
            ForEach([left, right]) { shape in
                VStack(spacing: 18) {
                    label(shape)
                    SofyIcon(size: 120, shape: shape)
                    HStack(alignment: .bottom, spacing: 10) {
                        SofyIcon(size: 60, shape: shape)
                        SofyIcon(size: 29, shape: shape)
                    }
                    capsule(shape)
                    SofyView(mood: .idle, style: .portrait, shape: shape).frame(height: 96)
                    VStack(spacing: 8) {
                        ForEach(SofyMood.allCases.filter { $0 != .idle }, id: \.self) { mood in
                            SofyView(mood: mood, style: .portrait, shape: shape).frame(height: 44)
                        }
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(.horizontal, 16)
        .frame(maxHeight: .infinity)
    }

    /// 图标里几种眼神并排比较，大图看神态，小图看缩小后还剩什么。
    private var eyeChoices: some View {
        VStack(alignment: .leading, spacing: 22) {
            ForEach(SofyIconPose.candidates) { pose in
                HStack(alignment: .center, spacing: 16) {
                    HStack(spacing: 6) {
                        Text(pose.id).font(.body.weight(.semibold))
                        Text(pose.name).font(.subheadline).foregroundStyle(Color.mute)
                    }
                    .foregroundStyle(Color.ink)
                    .frame(width: 100, alignment: .leading)
                    SofyIcon(size: 104, pose: pose)
                    SofyIcon(size: 60, pose: pose)
                    SofyIcon(size: 29, pose: pose)
                }
            }
        }
        .padding(.horizontal, 20)
        .frame(maxHeight: .infinity)
    }

    private var rows: some View {
        VStack(alignment: .leading, spacing: 18) {
            ForEach(SofyShape.candidates) { shape in
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 12) {
                        label(shape).frame(width: 92, alignment: .leading)
                        capsule(shape)
                        Spacer(minLength: 0)
                    }
                    HStack(spacing: 6) {
                        ForEach(SofyMood.allCases, id: \.self) { mood in
                            SofyView(mood: mood, style: .portrait, shape: shape)
                                .frame(height: 50)
                                .frame(maxWidth: .infinity)
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 8)
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private var bigGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 28) {
            ForEach(SofyShape.candidates) { shape in
                VStack(spacing: 6) {
                    SofyView(mood: .idle, style: .portrait, shape: shape)
                        .frame(height: 130)
                    label(shape)
                }
            }
        }
        .padding(.horizontal, 20)
        .frame(maxHeight: .infinity)
    }

    private func label(_ shape: SofyShape) -> some View {
        HStack(spacing: 6) {
            Text(shape.id).font(.body.weight(.semibold))
            Text(shape.name).font(.subheadline).foregroundStyle(Color.mute)
        }
        .foregroundStyle(Color.ink)
    }

    /// 和顶部胶囊同样的尺寸和材质。
    private func capsule(_ shape: SofyShape) -> some View {
        HStack(spacing: 8) {
            SofyView(mood: .idle, style: .badge, shape: shape)
                .frame(width: 38, height: 32)
            Text("Sofy")
                .font(.body.weight(.medium))
                .foregroundStyle(Color.ink)
        }
        .padding(.leading, 8)
        .padding(.trailing, 18)
        .frame(height: 48)
        .glassSurface(in: .capsule, interactive: false)
    }
}

/// App 图标：白底，黑色的 Sofy，用界面浅色模式的底色和墨色。
/// 由黑底改成白底：黑底白团子太像 Grok Bot。
struct SofyIcon: View {
    var size: CGFloat
    var rounded = true
    var shape: SofyShape = .current
    var pose: SofyIconPose = .current

    /// 静止的待机姿态，再叠上图标自己的眼神。
    private var still: SofyFrame {
        var frame = SofyRig(shape: shape.forIcon).advance(to: 0, reduceMotion: true)
        frame.eyes.lookX += pose.look.x
        frame.eyes.lookY += pose.look.y
        frame.eyes.y += pose.eyeDrop
        frame.eyes.separation *= pose.separation
        frame.tilt += pose.tilt
        return frame
    }

    var body: some View {
        let frame = still
        ZStack {
            Canvas { context, canvasSize in
                context.fill(Path(CGRect(origin: .zero, size: canvasSize)), with: .color(Self.paper))
                // 身体底下一团软的接触阴影，和光影一起让它像放在桌上的一团泥。
                let box = SofyView.Style.icon.viewBox
                let unit = canvasSize.width / box.width
                let center = CGPoint(x: -box.minX * unit, y: (SofyGeometry.ground + 1 - box.minY) * unit)
                let radius = 64 * unit
                var shadow = context
                shadow.translateBy(x: center.x, y: center.y)
                shadow.scaleBy(x: 1, y: 0.16)
                shadow.fill(
                    Path(ellipseIn: CGRect(x: -radius, y: -radius, width: radius * 2, height: radius * 2)),
                    with: .radialGradient(Gradient(colors: [Self.shadowTone.opacity(0.2), Self.shadowTone.opacity(0)]),
                                          center: .zero, startRadius: 0, endRadius: radius)
                )
            }
            SofyClayFrame(frame: frame, style: .icon)
        }
        .environment(\.colorScheme, .light)
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: rounded ? size * 0.2237 : 0, style: .continuous))
    }

    /// 图标的底：纯白。影子用中性的灰，在白底上不发黄。
    private static let paper = Color.white
    private static let shadowTone = Color.black

    /// 导出 1024 的方形 PNG（不带透明通道），圆角由系统加。
    static func pngData() -> Data? {
        let renderer = ImageRenderer(content: SofyIcon(size: 1024, rounded: false))
        renderer.scale = 1
        renderer.isOpaque = true
        return renderer.uiImage?.pngData()
    }
}

#Preview { SofyShapeLab() }
#Preview("大尺寸") { SofyShapeLab(mode: .big) }
#Preview("图标") { SofyShapeLab(mode: .icon) }
#endif
