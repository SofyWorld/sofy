import SwiftUI

/// 默认头像（和物件、Sofy、App 图标同一种黏土）：8 个没有五官的人物，8 个小动物。
/// 每个是一段 Goop 描述，Goop.metal 渲染一次、按尺寸缓存，放在一块淡彩的圆底上。
/// 顺序和编号沿用原来那套图片头像，已经选过的人打开还是同一个角色。
///
/// 于是改成证件照的规矩：
/// 16 个用同一个机位、同一个长焦取景，头的中心落在圆里同一个高度，头宽占圆的同一个比例，肩膀只露一点；
/// 不要贴纸的白边和投影；形状少而顺，接缝都融开。
extension AvatarPreset {
    var portrait: ClayPortrait {
        switch kind {
        case .person: Self.people[number - 1]
        case .animal: Self.animals[number - 1]
        }
    }

    /// 圆底的颜色：每个头像一种很淡的彩色，衬出泥的颜色又不抢。
    var tint: Color {
        let tints: [UInt32] = switch kind {
        case .person: [0xDCE7FB, 0xFBE1E6, 0xFDEBC8, 0xE7E1FA, 0xD6F0EC, 0xEDE3FB, 0xDCE9F8, 0xFBE3DC]
        case .animal: [0xFDEFC6, 0xFBE0E8, 0xDDEFFB, 0xFDE5D2, 0xE4E2FA, 0xDDF2E4, 0xD9E8FA, 0xFBE2DE]
        }
        return Color(rgb: tints[number - 1])
    }

    /// 人物共用的身体：肩膀、脖子、头、耳朵，头的中心在 (0, 0.45)。头发和衣服在每个人自己那段里。
    private static func person(_ clothes: String, _ details: String) -> ClayPortrait {
        let body = """
        view \(ClayPortrait.view)
        blob 2.5 1.4 1.5 at 0 -1.08 0 \(clothes)
        cylinder 0.5 0.7 skin at 0 -0.2 0 melt 0.16
        blob 0.98 1.14 1.02 at 0 0.45 0 skin melt 0.16
        blob 0.2 0.3 0.18 at -0.48 0.4 0 skin melt 0.12
        blob 0.2 0.3 0.18 at 0.48 0.4 0 skin melt 0.12
        """
        return ClayPortrait(spec: body + "\n" + details, headY: 0.6, headWidth: 1.16)
    }

    private static let people: [ClayPortrait] = [
        // 1 卷发、蓝色连帽衫
        person("blue", """
        blob 1.12 0.78 1.08 at 0 0.82 -0.06 ink melt 0.16
        blob 0.62 0.5 0.6 at -0.3 1.1 0.14 ink melt 0.2
        blob 0.62 0.5 0.6 at 0.26 1.12 0.1 ink melt 0.2
        blob 0.56 0.6 0.6 at -0.5 0.78 -0.04 ink melt 0.2
        blob 0.56 0.6 0.6 at 0.5 0.8 -0.04 ink melt 0.2
        capsule 0.5 1.5 at 0 -0.44 -0.42 turn 0 0 90 blue melt 0.16
        """),
        // 2 盘发、发箍、白上衣
        person("white", """
        blob 1.08 0.82 1.06 at 0 0.78 -0.08 brown melt 0.14
        blob 0.64 0.62 0.62 at 0 1.32 -0.2 brown melt 0.14
        ring 1.04 0.12 at 0 0.96 0 turn 16 0 0 white melt 0.03
        """),
        // 3 背头、络腮胡、紫色毛衣
        person("purple", """
        blob 1.06 0.6 1.0 at 0 0.88 -0.08 brown melt 0.14
        blob 0.7 0.44 0.7 at 0.08 1.1 0.16 brown melt 0.18
        blob 0.94 0.66 0.76 at 0 0.12 0.2 brown melt 0.14
        """),
        // 4 长发、白大褂、听诊器
        person("white", """
        blob 1.08 0.78 1.04 at 0 0.78 -0.06 brown melt 0.14
        blob 1.2 1.5 0.9 at 0 0.3 -0.32 brown melt 0.12
        blob 0.62 0.44 0.4 at 0 -0.5 0.4 pink melt 0.06
        arc 0.9 0.13 200 at 0 -0.62 0.56 turn 0 0 180 blue melt 0.03
        """),
        // 5 棒球帽、橙色连帽衫
        person("orange", """
        blob 1.04 0.5 1.0 at 0 0.7 -0.1 ink melt 0.12
        blob 1.08 0.66 1.08 at 0 0.92 0 white melt 0.06
        box 0.76 0.12 0.66 round 0.06 white at 0.08 0.74 0.62 turn 10 0 0 melt 0.04
        capsule 0.5 1.5 at 0 -0.44 -0.42 turn 0 0 90 orange melt 0.16
        """),
        // 6 长卷发、紫色上衣、耳环
        person("purple", """
        blob 1.1 0.8 1.06 at 0 0.8 -0.06 brown melt 0.14
        blob 0.6 1.4 0.66 at -0.56 0.06 -0.14 brown melt 0.18
        blob 0.6 1.4 0.66 at 0.56 0.06 -0.14 brown melt 0.18
        blob 0.26 0.26 0.26 at 0.5 0.1 0.08 white melt 0.02
        """),
        // 7 白发、白胡子、眼镜、黑色高领
        person("ink", """
        cylinder 0.66 0.44 round 0.18 ink at 0 -0.34 0 melt 0.1
        blob 1.02 0.52 0.98 at 0 0.9 -0.12 gray melt 0.14
        blob 0.4 0.56 0.64 at -0.48 0.64 -0.08 gray melt 0.16
        blob 0.4 0.56 0.64 at 0.48 0.64 -0.08 gray melt 0.16
        blob 0.9 0.6 0.72 at 0 0.12 0.2 gray melt 0.14
        ring 0.38 0.09 at -0.2 0.5 0.48 turn 90 0 0 ink melt 0
        ring 0.38 0.09 at 0.2 0.5 0.48 turn 90 0 0 ink melt 0
        """),
        // 8 白发盘髻、黑外套
        person("ink", """
        blob 0.66 0.4 0.4 at 0 -0.48 0.42 white melt 0.06
        blob 1.08 0.8 1.06 at 0 0.78 -0.08 gray melt 0.14
        blob 0.64 0.58 0.62 at 0 1.28 -0.16 gray melt 0.14
        blob 0.26 0.26 0.26 at 0.5 0.12 0.06 purple melt 0.02
        """),
    ]

    /// 动物的头都在 (0, 0.12)，眼睛在同一个高度、同样大小。
    private static func animal(_ details: String, headWidth: Float = 1.56, eyes: Float = 0.22) -> ClayPortrait {
        let spec = """
        view \(ClayPortrait.view)
        \(details)
        blob 0.17 0.22 0.12 at -0.31 \(eyes) 0.62 ink melt 0.01
        blob 0.17 0.22 0.12 at 0.31 \(eyes) 0.62 ink melt 0.01
        """
        return ClayPortrait(spec: spec, headY: 0.12, headWidth: headWidth)
    }

    private static let animals: [ClayPortrait] = [
        // 1 柴犬
        animal("""
        blob 1.6 1.2 1.2 at 0 -1.1 0 orange
        blob 1.2 0.8 0.6 at 0 -0.92 0.46 cream melt 0.12
        blob 1.6 1.34 1.3 at 0 0.12 0 orange melt 0.16
        blob 1.04 0.64 0.64 at 0 -0.16 0.46 cream melt 0.14
        cone 0.52 0.18 0.5 round 0.12 orange at -0.5 0.86 -0.05 turn 0 0 20 melt 0.12
        cone 0.52 0.18 0.5 round 0.12 orange at 0.5 0.86 -0.05 turn 0 0 -20 melt 0.12
        blob 0.24 0.16 0.14 at 0 -0.04 0.8 ink melt 0.01
        """, headWidth: 1.6),
        // 2 兔子
        animal("""
        blob 1.5 1.2 1.2 at 0 -1.1 0 white
        blob 1.48 1.3 1.26 at 0 0.12 0 white melt 0.16
        capsule 0.42 1.3 at -0.3 1.2 -0.05 turn 0 0 10 white melt 0.12
        capsule 0.42 1.3 at 0.3 1.2 -0.05 turn 0 0 -10 white melt 0.12
        capsule 0.22 0.9 at -0.32 1.24 0.14 turn 0 0 10 pink melt 0.03
        capsule 0.22 0.9 at 0.32 1.24 0.14 turn 0 0 -10 pink melt 0.03
        blob 0.2 0.14 0.12 at 0 -0.04 0.66 pink melt 0.01
        """, headWidth: 1.48),
        // 3 小恐龙
        animal("""
        blob 1.6 1.2 1.2 at 0 -1.1 0 green
        blob 1.0 0.8 0.5 at 0 -1.0 0.46 cream melt 0.12
        blob 1.64 1.32 1.3 at 0 0.12 0 green melt 0.16
        blob 1.04 0.56 0.6 at 0 -0.14 0.46 green melt 0.14
        cone 0.34 0.1 0.4 round 0.06 yellow at -0.34 0.82 0 turn 0 0 24 melt 0.06
        cone 0.4 0.1 0.46 round 0.06 yellow at 0 0.92 0 melt 0.06
        cone 0.34 0.1 0.4 round 0.06 yellow at 0.34 0.82 0 turn 0 0 -24 melt 0.06
        """, headWidth: 1.64),
        // 4 花猫
        animal("""
        blob 1.5 1.2 1.2 at 0 -1.1 0 cream
        blob 1.56 1.3 1.26 at 0 0.12 0 cream melt 0.16
        blob 0.66 0.56 0.5 at 0.38 0.52 0.32 brown melt 0.1
        cone 0.52 0.14 0.54 round 0.1 cream at -0.52 0.84 -0.05 turn 0 0 24 melt 0.12
        cone 0.52 0.14 0.54 round 0.1 brown at 0.52 0.84 -0.05 turn 0 0 -24 melt 0.12
        blob 0.2 0.14 0.12 at 0 -0.04 0.68 pink melt 0.01
        """),
        // 5 企鹅
        animal("""
        blob 1.7 2.4 1.4 at 0 -0.5 0 ink
        blob 1.22 1.7 0.7 at 0 -0.46 0.42 white melt 0.1
        blob 0.42 0.9 0.42 at -0.88 -0.86 0 turn 0 0 -18 ink melt 0.12
        blob 0.42 0.9 0.42 at 0.88 -0.86 0 turn 0 0 18 ink melt 0.12
        blob 0.38 0.2 0.3 at 0 0.0 0.76 orange melt 0.03
        """, headWidth: 1.7),
        // 6 抱着爱心的熊
        animal("""
        blob 1.6 1.2 1.2 at 0 -1.1 0 brown
        blob 1.54 1.32 1.28 at 0 0.12 0 brown melt 0.16
        blob 0.54 0.54 0.42 at -0.62 0.78 -0.05 brown melt 0.14
        blob 0.54 0.54 0.42 at 0.62 0.78 -0.05 brown melt 0.14
        blob 0.74 0.52 0.46 at 0 -0.16 0.5 cream melt 0.12
        blob 0.26 0.18 0.14 at 0 -0.04 0.74 ink melt 0.01
        blob 0.62 0.58 0.42 at -0.2 -0.98 0.62 red melt 0.03
        blob 0.62 0.58 0.42 at 0.2 -0.98 0.62 red melt 0.16
        box 0.52 0.52 0.38 round 0.14 red at 0 -1.2 0.62 turn 0 0 45 melt 0.16
        """, headWidth: 1.54),
        // 7 小羊驼
        animal("""
        blob 1.6 1.2 1.2 at 0 -1.1 0 white
        blob 1.36 1.34 1.22 at 0 0.12 0 white melt 0.16
        blob 0.66 0.56 0.6 at -0.3 0.8 0.05 white melt 0.2
        blob 0.66 0.56 0.6 at 0.3 0.82 0.0 white melt 0.2
        blob 0.84 0.62 0.5 at 0 -0.1 0.44 cream melt 0.14
        blob 0.52 0.28 0.3 at -0.74 0.5 -0.05 turn 0 0 25 white melt 0.12
        blob 0.52 0.28 0.3 at 0.74 0.5 -0.05 turn 0 0 -25 white melt 0.12
        blob 0.2 0.13 0.12 at 0 -0.06 0.7 pink melt 0.01
        """, headWidth: 1.5),
        // 8 小鸡
        animal("""
        blob 1.84 2.2 1.5 at 0 -0.5 0 yellow
        blob 0.32 0.44 0.32 at -0.08 0.62 0 turn 0 0 18 yellow melt 0.12
        blob 0.32 0.44 0.32 at 0.12 0.64 0 turn 0 0 -18 yellow melt 0.12
        blob 0.5 0.9 0.42 at -0.94 -0.8 0 turn 0 0 -24 yellow melt 0.12
        blob 0.5 0.9 0.42 at 0.94 -0.8 0 turn 0 0 24 yellow melt 0.12
        blob 0.44 0.22 0.32 at 0 0.0 0.8 orange melt 0.03
        """, headWidth: 1.8),
    ]

    /// 还没挑头像时的样子：一个没上色的灰泥人，不抢眼。
    static let blank = ClayPortrait(spec: """
    view \(ClayPortrait.view)
    blob 2.5 1.4 1.5 at 0 -1.08 0 gray
    cylinder 0.5 0.7 gray at 0 -0.2 0 melt 0.16
    blob 0.98 1.14 1.02 at 0 0.45 0 gray melt 0.16
    """, headY: 0.6, headWidth: 1.16)
}

/// 一个头像的模型和它的取景：头的中心高度和头宽（连头发、耳朵），取景按这两个数统一算。
struct ClayPortrait: Sendable {
    let spec: String
    let headY: Float
    let headWidth: Float

    /// 16 个同一个机位：略微偏右、略微俯视。
    static let view = "12 -4"
    /// 头宽占圆直径的比例。
    static let headShare: Float = 0.5
    /// 头的中心比圆心高多少（圆直径的比例）。
    static let headLift: Float = 0.05

    /// 看向哪一点、取景半径。着色器里画面半高 ≈ 半径 × 1.12。
    var framing: (center: SIMD3<Float>, radius: Float) {
        let halfView = headWidth / Self.headShare / 2
        let center = SIMD3<Float>(0, headY - Self.headLift * 2 * halfView, 0)
        return (center, halfView / 1.12)
    }
}

/// 一个默认头像：淡彩圆底，上面一个黏土头像。图在后台渲染一次，按尺寸缓存。
struct ClayAvatar: View {
    let portrait: ClayPortrait
    var tint: Color
    var size: CGFloat
    @State private var image: UIImage?

    init(portrait: ClayPortrait, tint: Color, size: CGFloat) {
        self.portrait = portrait
        self.tint = tint
        self.size = size
        _image = State(initialValue: GoopCache.cached(Self.cacheKey(portrait), size: size))
    }

    var body: some View {
        ZStack {
            tint
            if let image {
                Image(uiImage: image).resizable().transition(.opacity)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .task(id: "\(Int(size))|\(portrait.spec)") {
            let key = Self.cacheKey(portrait)
            if let cached = GoopCache.cached(key, size: size) { image = cached; return }
            let portrait = portrait, size = size
            let framing = portrait.framing
            guard let rendered = await Task.detached(priority: .userInitiated, operation: {
                GoopRenderer.portrait(portrait.spec, size: size, center: framing.center, radius: framing.radius, scale: 4)
            }).value else { return }
            GoopCache.store(rendered, spec: key, size: size)
            withAnimation(Motion.rise) { image = rendered }
        }
    }

    /// 和物件贴纸分开存：同一段描述，头像的取景不一样。
    private static func cacheKey(_ portrait: ClayPortrait) -> String { "portrait\n" + portrait.spec }
}

#if DEBUG
/// 头像调试页：`-avatarLab` 启动。大的看细节，小的按主控台左上角那么大看还认不认得出来。
struct ClayAvatarLab: View {
    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 14) {
                    ForEach(AvatarPreset.all) { preset in AvatarPresetView(preset: preset, size: 80) }
                }
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(32), spacing: 8), count: 8), spacing: 8) {
                    ForEach(AvatarPreset.all) { preset in AvatarPresetView(preset: preset, size: 32) }
                }
                HStack(spacing: 12) {
                    ForEach([AvatarPreset(kind: .person, number: 3), AvatarPreset(kind: .animal, number: 1)]) { preset in
                        AvatarPresetView(preset: preset, size: 42)
                            .padding(4)
                            .glassSurface(in: .circle)
                    }
                    ClayAvatar(portrait: AvatarPreset.blank, tint: .card, size: 42)
                        .padding(4)
                        .glassSurface(in: .circle)
                }
            }
            .padding(16)
        }
        .background(Color.canvas)
    }
}
#endif
