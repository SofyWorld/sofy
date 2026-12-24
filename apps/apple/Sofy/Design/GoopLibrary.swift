import SwiftUI
import os
import SofyCore
import SofyLog

private let goopLog = Logger.sofy("goop")

/// 物件库，用代码黏土写。名字和 CardAssets/obj 的图一一对应，后端照旧按名字挑；
/// 颜色跟原图走，同一件东西换了画法还是同一个颜色。能套模板的都套模板。
extension ClayObject {
    var goopSpec: String {
        switch self {
        case .book: "@slab kind=book color=purple"
        case .camera: "@device kind=camera color=cream trim=blue face=blue"
        // 认得出靠：错开叠着的三张卡，最上面一张有一行粗字和一行细字
        case .cards: """
            pose 42 0 0
            box 1.5 0.12 1.0 round 0.08 blue at 0.14 -0.18 -0.06 turn 0 16 0
            box 1.5 0.12 1.0 round 0.08 yellow at 0.06 -0.06 0 turn 0 6 0 melt 0.01
            box 1.5 0.12 1.0 round 0.08 white at -0.06 0.06 0.04 turn 0 -6 0 melt 0.01
            box 0.8 0.08 0.2 round 0.06 ink at -0.12 0.13 -0.06 turn 0 -6 0 melt 0.01
            box 0.56 0.08 0.12 round 0.05 blue at -0.24 0.13 0.22 turn 0 -6 0 melt 0.01
            """
        // 认得出靠：圆表盘、指着十点十分的一短一长两根针、四个刻度点、顶上两个铃
        case .clock: """
            cylinder 1.5 0.5 round 0.22 green turn 90 0 0
            cylinder 1.15 0.1 round 0.04 cream at 0 0 0.24 turn 90 0 0 melt 0.01
            blob 0.5 0.42 0.42 green at -0.5 0.74 0 melt 0.08
            blob 0.5 0.42 0.42 green at 0.5 0.74 0 melt 0.08
            capsule 0.22 0.32 green at -0.44 -0.74 0 turn 0 0 -25 melt 0.06
            capsule 0.22 0.32 green at 0.44 -0.74 0 turn 0 0 25 melt 0.06
            capsule 0.14 0.36 ink at -0.13 0.075 0.31 turn 0 0 60 melt 0.01
            capsule 0.11 0.5 ink at 0.19 0.11 0.31 turn 0 0 -60 melt 0.01
            blob 0.13 0.13 0.08 ink at 0 0.44 0.29 melt 0.01
            blob 0.13 0.13 0.08 ink at 0.44 0 0.29 melt 0.01
            blob 0.13 0.13 0.08 ink at 0 -0.44 0.29 melt 0.01
            blob 0.13 0.13 0.08 ink at -0.44 0 0.29 melt 0.01
            """
        case .cup: GoopModels.cup
        case .dumbbell: """
            view 20 -24
            capsule 0.28 1.6 green turn 0 0 90
            cylinder 0.66 0.4 round 0.14 green at -0.62 0 0 turn 0 0 90 melt 0.05
            cylinder 0.66 0.4 round 0.14 green at 0.62 0 0 turn 0 0 90 melt 0.05
            """
        case .gift: GoopModels.gift
        case .headphones: """
            arc 1.3 0.22 200 purple at 0 0.12 0
            cylinder 0.66 0.38 round 0.15 purple at -0.66 -0.12 0 turn 0 0 90 melt 0.06
            cylinder 0.66 0.38 round 0.15 purple at 0.66 -0.12 0 turn 0 0 90 melt 0.06
            """
        case .moon: """
            view 12 -8
            blob 1.5 1.5 0.8 purple
            blob 1.3 1.3 1.2 purple at 0.46 0.32 0 carve 0.06
            """
        case .pencil: """
            cylinder 0.36 1.5 round 0.06 yellow turn 0 0 -45
            cone 0.12 0.36 0.4 round 0.04 cream at -0.67 -0.67 0 turn 0 0 -45 melt 0.03
            cylinder 0.37 0.18 round 0.03 cream at 0.59 0.59 0 turn 0 0 -45 melt 0.01
            cylinder 0.36 0.26 round 0.1 red at 0.75 0.75 0 turn 0 0 -45 melt 0.02
            """
        case .plane: """
            view 35 -28
            capsule 0.5 2.0 white turn 0 0 90
            box 0.5 0.12 1.9 round 0.05 blue at 0.05 -0.05 0 melt 0.04
            box 0.3 0.1 0.8 round 0.04 blue at -0.82 0.05 0 melt 0.04
            box 0.3 0.45 0.1 round 0.04 red at -0.85 0.3 0 melt 0.04
            """
        case .plant: "@plant kind=leafy pot=red"
        // 认得出靠：红色票面、两头半圆缺口、右边一列打孔撕口、左边一颗黄星（从黄板改成电影票）
        case .ticket: """
            pose 30 0 0
            box 2.1 0.2 1.15 round 0.08 red
            cylinder 0.44 0.5 red at -1.05 0 0 carve 0.03
            cylinder 0.44 0.5 red at 1.05 0 0 carve 0.03
            cylinder 0.11 0.5 red at 0.5 0 -0.42 carve 0.01
            cylinder 0.11 0.5 red at 0.5 0 -0.21 carve 0.01
            cylinder 0.11 0.5 red at 0.5 0 0.0 carve 0.01
            cylinder 0.11 0.5 red at 0.5 0 0.21 carve 0.01
            cylinder 0.11 0.5 red at 0.5 0 0.42 carve 0.01
            cone 0.2 0.02 0.3 round 0.015 yellow at -0.320 0.11 -0.200 turn 90 180.0 0 melt 0.03
            cone 0.2 0.02 0.3 round 0.015 yellow at -0.130 0.11 -0.062 turn 90 108.0 0 melt 0.03
            cone 0.2 0.02 0.3 round 0.015 yellow at -0.202 0.11 0.162 turn 90 36.0 0 melt 0.03
            cone 0.2 0.02 0.3 round 0.015 yellow at -0.438 0.11 0.162 turn 90 -36.0 0 melt 0.03
            cone 0.2 0.02 0.3 round 0.015 yellow at -0.510 0.11 -0.062 turn 90 -108.0 0 melt 0.03
            blob 0.4 0.16 0.4 yellow at -0.32 0.13 0.0 melt 0.03
            """
        case .umbrella: "@stick top=canopy color=blue stick=cream hook=yes"
        case .bulb: """
            blob 1.2 1.25 1.2 yellow at 0 0.3 0
            cylinder 0.56 0.36 round 0.1 yellow at 0 -0.38 0 melt 0.12
            cylinder 0.58 0.42 round 0.12 ink at 0 -0.72 0 melt 0.02
            ring 0.6 0.1 ink at 0 -0.62 0 melt 0.01
            """
        case .calendar: """
            view 18 -12
            box 1.5 1.5 0.3 round 0.14 cream
            box 1.52 0.46 0.32 round 0.14 red at 0 0.52 0 melt 0.02
            capsule 0.18 0.42 ink at -0.38 0.78 0 melt 0.02
            capsule 0.18 0.42 ink at 0.38 0.78 0 melt 0.02
            box 0.46 0.46 0.08 round 0.1 red at 0 -0.2 0.15 melt 0.01
            """
        case .checklist: """
            view 18 -12
            box 1.3 1.65 0.2 round 0.14 yellow
            box 1.08 1.36 0.06 round 0.06 cream at 0 -0.06 0.11 melt 0
            box 0.5 0.24 0.14 round 0.08 ink at 0 0.8 0.06 melt 0.02
            box 0.56 0.1 0.04 ink at 0.12 0.2 0.15 melt 0
            box 0.56 0.1 0.04 ink at 0.12 -0.2 0.15 melt 0
            blob 0.22 0.22 0.1 green at -0.32 0.2 0.15 melt 0.01
            blob 0.22 0.22 0.1 green at -0.32 -0.2 0.15 melt 0.01
            """
        case .coins: """
            cylinder 1.1 0.24 round 0.1 yellow at -0.2 -0.5 0
            cylinder 1.1 0.24 round 0.1 yellow at -0.16 -0.25 0.02 melt 0.02
            cylinder 1.1 0.24 round 0.1 yellow at -0.22 0 -0.02 melt 0.02
            cylinder 1.1 0.24 round 0.1 yellow at 0.55 -0.12 0.15 turn 70 0 -10 melt 0.04
            """
        // 认得出靠：一张竖的纸、右上角折过来的角、几行字、左上角的回形针
        case .document: """
            view 16 -12
            box 0.36 0.86 0.1 round 0.17 blue at -0.36 0.82 0.12
            box 0.14 0.6 0.4 round 0.07 blue at -0.36 0.8 0.12 carve 0.01
            box 1.4 1.8 0.12 round 0.06 white melt 0.01
            box 0.48 0.48 0.1 round 0.03 cream at 0.46 0.66 0.08 melt 0.01
            box 1.4 2.4 2.0 white at 0.947 1.147 0 turn 0 0 45 carve 0.01
            box 0.62 0.14 0.08 round 0.06 blue at -0.18 0.28 0.08 melt 0.01
            box 0.96 0.12 0.08 round 0.06 ink at 0 -0.04 0.08 melt 0.01
            box 0.96 0.12 0.08 round 0.06 ink at 0 -0.32 0.08 melt 0.01
            box 0.66 0.12 0.08 round 0.06 ink at -0.15 -0.6 0.08 melt 0.01
            """
        case .envelope: """
            view 18 -14
            box 1.7 1.15 0.3 round 0.14 blue
            box 1.0 0.06 0.4 blue at -0.4 0.12 0.12 turn 0 0 -33 carve 0.02
            box 1.0 0.06 0.4 blue at 0.4 0.12 0.12 turn 0 0 33 carve 0.02
            blob 0.4 0.4 0.16 red at 0 -0.1 0.15 melt 0.02
            """
        case .globe: """
            blob 1.3 1.3 1.3 blue at 0 0.25 0
            blob 0.6 0.5 0.3 green at -0.2 0.45 0.5 turn 0 0 20 melt 0.04
            blob 0.5 0.42 0.3 green at 0.35 0.0 0.48 melt 0.04
            arc 1.6 0.12 220 cream at 0 0.25 0 turn 0 0 -20 melt 0.02
            capsule 0.22 0.4 cream at 0 -0.62 0 melt 0.04
            cylinder 0.9 0.16 round 0.06 cream at 0 -0.82 0 melt 0.06
            """
        case .pin: """
            blob 1.1 1.1 1.1 red at 0 0.35 0
            cone 0.06 0.62 0.7 round 0.04 red at 0 -0.28 0 melt 0.12
            blob 0.38 0.38 0.2 cream at 0 0.38 0.46 melt 0.02
            cylinder 1.1 0.08 round 0.04 cream at 0 -0.66 0 melt 0.04
            """
        case .folder: """
            view 18 -12
            box 1.7 1.2 0.18 round 0.12 yellow at 0 0 -0.12
            box 0.7 0.24 0.18 round 0.1 yellow at -0.45 0.66 -0.12 melt 0.04
            box 1.4 0.9 0.06 round 0.06 cream at 0 0.14 0 melt 0
            box 1.76 0.9 0.2 round 0.12 yellow at 0 -0.18 0.1 melt 0.02
            """
        case .photos: """
            view 14 -10
            box 1.5 1.2 0.12 round 0.08 cream at 0.2 0.15 -0.12 turn 0 0 8
            box 1.5 1.2 0.14 round 0.08 cream at -0.1 -0.08 0.04 turn 0 0 -4 melt 0.02
            box 1.2 0.82 0.06 round 0.04 blue at -0.1 -0.02 0.1 turn 0 0 -4 melt 0
            blob 0.9 0.4 0.08 green at -0.2 -0.32 0.12 melt 0.01
            blob 0.24 0.24 0.06 yellow at 0.22 0.2 0.12 melt 0.01
            """
        case .phone: GoopModels.phone
        case .heart: """
            view 10 -8
            blob 0.95 0.95 0.66 red at -0.32 0.16 0
            blob 0.95 0.95 0.66 red at 0.32 0.16 0 melt 0.1
            box 0.95 0.95 0.6 round 0.24 red at 0 -0.18 0 turn 0 0 45 melt 0.14
            """
        case .battery: """
            view 12 -12
            box 1.66 0.96 0.6 round 0.22 cream
            box 0.2 0.42 0.4 round 0.07 cream at 0.92 0 0 melt 0.04
            box 1.3 0.62 0.1 round 0.13 green at -0.06 0 0.27 melt 0.01
            """
        case .bell: """
            view 12 -10
            cone 1.5 0.62 1.15 round 0.24 yellow at 0 0 0
            blob 0.66 0.5 0.66 yellow at 0 0.58 0 melt 0.12
            cylinder 1.72 0.2 round 0.1 yellow at 0 -0.56 0 melt 0.08
            blob 0.38 0.38 0.38 brown at 0 -0.78 0 melt 0.03
            ring 0.32 0.1 brown at 0 0.92 0 turn 90 0 0 melt 0.04
            """
        case .laptop: "@device kind=laptop color=cream face=blue"
        // 重画的两件（跑鞋、拉面）和按六类补的十七件，62pt 卡角上一眼认得出。
        // 认得出靠：流线鞋身、往上翘的鞋头、高一点的后跟、厚白中底、侧面一道斜弧、鞋带区
        case .shoe: """
            view 18 -20
            box 2.25 0.4 0.88 round 0.19 white at 0 -0.5 0
            blob 0.7 0.4 0.86 white at 0.95 -0.4 0 turn 0 0 18 melt 0.12
            blob 2.0 0.62 0.8 red at 0.15 -0.2 0 melt 0.1
            box 0.8 0.86 0.8 round 0.34 red at -0.68 0.0 0 melt 0.14
            blob 0.48 0.24 0.5 red at -0.66 0.42 0 carve 0.05
            box 0.3 0.44 0.46 round 0.13 red at -0.34 0.3 0 turn 0 0 34 melt 0.05
            box 0.16 0.13 0.7 round 0.06 white at -0.12 0.20 0 turn 0 0 -26 melt 0.02
            box 0.16 0.13 0.7 round 0.06 white at 0.12 0.10 0 turn 0 0 -26 melt 0.02
            box 0.16 0.13 0.7 round 0.06 white at 0.36 0.00 0 turn 0 0 -26 melt 0.02
            capsule 0.17 0.87 white at 0.40 -0.26 0.4 turn 0 0 97 melt 0.02
            capsule 0.17 0.91 white at -0.28 -0.14 0.4 turn 0 0 64 melt 0.02
            """
        // 认得出靠：正面露出来的一碗汤、三道粗面条、半个蛋、一片海苔、碗沿上一双筷子
        case .ramen: """
            view 20 -42
            blob 2.0 1.2 2.0 red
            blob 1.76 1.06 1.76 at 0 0.14 0 red carve 0.04
            box 2.6 1.0 2.6 at 0 0.72 0 red carve 0.03
            ring 1.94 0.12 at 0 0.22 0 white melt 0
            cylinder 0.9 0.2 round 0.06 red at 0 -0.58 0 melt 0.08
            cylinder 1.74 0.06 brown at 0 0.14 0 melt 0.02
            arc 0.6 0.2 180 yellow at 0.22 0.13 -0.3 melt 0.02
            arc 0.6 0.2 180 yellow at 0.32 0.13 0.1 melt 0.02
            arc 0.6 0.2 180 yellow at 0.12 0.13 0.48 melt 0.02
            blob 0.62 0.3 0.52 white at -0.44 0.2 0.2 melt 0.02
            blob 0.32 0.16 0.28 yellow at -0.44 0.3 0.22 melt 0.01
            box 0.56 0.66 0.1 round 0.04 green at -0.38 0.42 -0.56 turn -12 0 0 melt 0.02
            capsule 0.2 1.7 cream at 0.4 0.42 -0.05 turn 90 25 0 melt 0.01
            capsule 0.2 1.7 cream at 0.68 0.42 -0.1 turn 90 32 0 melt 0.01
            """
        // 认得出靠：平的方顶板、底下一圈帽身、从角上垂下来的流苏
        case .gradcap: """
            view 22 -26
            cylinder 1.25 0.62 round 0.2 blue at 0 -0.32 0
            box 1.85 0.16 1.85 round 0.06 blue at 0 0.06 0 turn 0 45 0 melt 0.06
            blob 0.26 0.18 0.26 yellow at 0 0.18 0 melt 0.02
            capsule 0.14 1.2 yellow at 0 0.17 0.62 turn 90 0 0 melt 0.02
            capsule 0.18 0.7 yellow at 0 -0.2 1.26 melt 0.03
            blob 0.3 0.3 0.3 yellow at 0 -0.58 1.26 melt 0.06
            """
        // 认得出靠：两头往下鼓的手柄、左边十字键、右边几颗圆按钮
        case .gamepad: """
            pose 30 0 0
            blob 2.0 0.95 0.5 purple
            blob 0.72 1.0 0.55 purple at -0.72 -0.3 0 melt 0.14
            blob 0.72 1.0 0.55 purple at 0.72 -0.3 0 melt 0.14
            box 0.5 0.16 0.12 round 0.05 ink at -0.56 0.04 0.26 melt 0.01
            box 0.16 0.5 0.12 round 0.05 ink at -0.56 0.04 0.26 melt 0.01
            blob 0.24 0.24 0.12 yellow at 0.42 0.18 0.25 melt 0.01
            blob 0.24 0.24 0.12 red at 0.68 0.02 0.25 melt 0.01
            blob 0.24 0.24 0.12 green at 0.42 -0.14 0.25 melt 0.01
            """
        // 认得出靠：白球正中一块正五边形，周围五块只露一部分，黑块不到三分之一（一块正五边形由五个矩形拼成，周围五块按截角二十面体的位置贴在球面上）
        case .football: """
            view 10 -14
            blob 1.7 1.7 1.7 white
            box 0.317 0.278 0.12 round 0.02 ink at -0.047 0.064 0.814 turn 0.0 0.0 36.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.075 -0.024 0.814 turn 0.0 0.0 108.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.000 -0.079 0.814 turn 0.0 0.0 180.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.075 -0.024 0.814 turn 0.0 0.0 -108.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.047 0.064 0.814 turn 0.0 0.0 -36.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.433 0.545 0.430 turn 61.6 19.9 -154.4 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.366 0.606 0.410 turn 52.3 -42.9 -116.3 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.384 0.644 0.327 turn -46.4 -49.6 0.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.463 0.606 0.295 turn -62.8 12.2 42.2 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.493 0.545 0.359 turn -8.7 63.1 116.3 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.655 -0.287 0.397 turn 42.9 52.3 -112.4 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.663 -0.201 0.434 turn 63.1 -8.7 -67.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.712 -0.149 0.374 turn 16.0 -62.3 0.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.733 -0.201 0.300 turn -60.9 -23.3 95.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.698 -0.287 0.315 turn -54.4 39.8 132.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.047 -0.757 0.307 turn -58.3 31.7 -162.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.075 -0.717 0.386 turn 31.7 58.3 -54.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.000 -0.693 0.435 turn 63.4 0.0 -0.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.075 -0.717 0.386 turn 31.7 -58.3 54.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at -0.047 -0.757 0.307 turn -58.3 -31.7 162.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.698 -0.287 0.315 turn -54.4 -39.8 -132.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.733 -0.201 0.300 turn -60.9 23.3 -95.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.712 -0.149 0.374 turn 16.0 62.3 0.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.663 -0.201 0.434 turn 63.1 8.7 67.6 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.655 -0.287 0.397 turn 42.9 -52.3 112.4 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.493 0.545 0.359 turn -8.7 -63.1 -116.3 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.463 0.606 0.295 turn -62.8 -12.2 -42.2 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.384 0.644 0.327 turn -46.4 49.6 0.0 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.366 0.606 0.410 turn 52.3 42.9 116.3 melt 0.005
            box 0.317 0.278 0.12 round 0.02 ink at 0.433 0.545 0.430 turn 61.6 -19.9 154.4 melt 0.005
            """
        // 认得出靠：上小下大的葫芦琴身、中间的音孔、长琴颈、琴头
        case .guitar: """
            pose 0 0 -30
            blob 1.35 1.25 0.5 yellow at 0 -0.55 0
            blob 1.0 0.95 0.5 yellow at 0 0.25 0 melt 0.12
            cylinder 0.42 0.1 ink at 0 -0.12 0.24 turn 90 0 0 melt 0.01
            capsule 0.26 1.3 brown at 0 1.1 0.04 melt 0.04
            box 0.4 0.5 0.2 round 0.08 brown at 0 1.85 0 melt 0.04
            box 0.5 0.14 0.1 round 0.04 brown at 0 -0.72 0.25 melt 0.01
            """
        // 认得出靠：黑板子、顶上斜着张开的一条拍板、拍板上的白斜条
        case .clapper: """
            view 16 -12
            box 1.7 1.2 0.22 round 0.1 ink at 0 -0.2 0
            box 1.4 0.12 0.06 round 0.05 white at 0 -0.16 0.12 melt 0.01
            box 1.4 0.12 0.06 round 0.05 white at 0 -0.5 0.12 melt 0.01
            box 1.72 0.34 0.22 round 0.08 ink at 0.02 0.62 0 turn 0 0 14 melt 0.02
            box 0.2 0.4 0.08 white at -0.5 0.5 0.11 turn 0 0 -20 melt 0.01
            box 0.2 0.4 0.08 white at -0.05 0.6 0.11 turn 0 0 -20 melt 0.01
            box 0.2 0.4 0.08 white at 0.4 0.72 0.11 turn 0 0 -20 melt 0.01
            """
        // 认得出靠：往上张开的杯子、两边的耳朵把手、细腰和方底座
        case .trophy: """
            view 12 -14
            cone 0.6 1.4 1.0 round 0.15 yellow at 0 0.38 0
            cylinder 1.15 0.4 yellow at 0 0.95 0 carve 0.04
            ring 0.62 0.17 yellow at -0.72 0.48 0 turn 90 0 0 melt 0.05
            ring 0.62 0.17 yellow at 0.72 0.48 0 turn 90 0 0 melt 0.05
            capsule 0.3 0.6 yellow at 0 -0.3 0 melt 0.08
            box 1.0 0.38 0.8 round 0.12 blue at 0 -0.72 0 melt 0.04
            """
        // 认得出靠：方房子、两片斜屋顶、门和一扇窗
        case .house: """
            view 25 -16
            box 1.4 1.1 1.2 round 0.16 cream at 0 -0.35 0
            box 0.9 0.9 1.15 round 0.1 cream at 0 0.2 0 turn 0 0 45 melt 0.04
            box 1.12 0.26 1.4 round 0.1 red at -0.4 0.5 0 turn 0 0 40 melt 0.06
            box 1.12 0.26 1.4 round 0.1 red at 0.4 0.5 0 turn 0 0 -40 melt 0.06
            box 0.42 0.62 0.1 round 0.1 blue at -0.22 -0.6 0.6 melt 0.02
            box 0.36 0.36 0.1 round 0.08 yellow at 0.36 -0.28 0.6 melt 0.01
            """
        // 认得出靠：高高的瓶身、中间一道握把带、顶上带吸嘴和提环的盖子
        case .bottle: """
            view 14 -12
            cylinder 0.95 1.7 round 0.32 blue at 0 -0.25 0
            cylinder 0.98 0.34 round 0.12 white at 0 -0.25 0 melt 0.02
            cylinder 0.72 0.36 round 0.12 white at 0 0.72 0 melt 0.08
            capsule 0.24 0.46 white at -0.12 1.0 0 melt 0.04
            ring 0.5 0.14 white at 0.22 0.98 0 turn 90 0 0 melt 0.04
            """
        // 认得出靠：圆鼓鼓的红果子、顶上凹窝、一截梗、一片叶子
        case .apple: """
            view 10 -14
            blob 1.5 1.35 1.45 red
            blob 0.42 0.3 0.42 red at 0 0.66 0 carve 0.08
            capsule 0.18 0.46 brown at 0.04 0.78 0 turn 0 0 -12 melt 0.04
            blob 0.58 0.26 0.14 green at 0.36 0.86 0.05 turn 0 0 28 melt 0.03
            """
        // 认得出靠：卷成筒的垫子、筒端一圈圈卷痕、一根绑带、前面摊开的一截
        case .yogamat: """
            view 30 -22
            cylinder 0.95 1.9 round 0.2 purple at 0 0.1 0 turn 0 0 90
            cylinder 0.34 2.2 purple at 0 0.1 0 turn 0 0 90 carve 0.03
            ring 0.66 0.1 cream at 0.96 0.1 0 turn 0 0 90 melt 0.01
            cylinder 1.0 0.2 round 0.06 white at -0.45 0.1 0 turn 0 0 90 melt 0.02
            box 1.9 0.12 1.1 round 0.05 purple at 0 -0.33 0.55 melt 0.08
            """
        // 认得出靠：粉色圆身侧四分之三、两个鼻孔的猪鼻子、两只三角耳、四条短腿、背上投币缝和正投进去的硬币
        case .piggy: """
            view 38 -16
            blob 1.9 1.5 1.42 pink
            cylinder 0.62 0.34 round 0.12 pink at 0.98 0.0 0 turn 0 0 90 melt 0.05
            blob 0.13 0.18 0.1 ink at 1.15 0.02 0.12 melt 0.01
            blob 0.13 0.18 0.1 ink at 1.15 0.02 -0.12 melt 0.01
            blob 0.13 0.13 0.13 ink at 0.78 0.34 0.34 melt 0.01
            blob 0.13 0.13 0.13 ink at 0.78 0.34 -0.34 melt 0.01
            cone 0.42 0.08 0.3 round 0.06 pink at 0.46 0.7 0.36 turn 25 0 -50 melt 0.06
            cone 0.42 0.08 0.3 round 0.06 pink at 0.46 0.7 -0.36 turn -25 0 -50 melt 0.06
            cylinder 0.36 0.42 round 0.1 pink at 0.48 -0.68 0.36 melt 0.06
            cylinder 0.36 0.42 round 0.1 pink at -0.48 -0.68 0.36 melt 0.06
            cylinder 0.36 0.42 round 0.1 pink at 0.48 -0.68 -0.36 melt 0.06
            cylinder 0.36 0.42 round 0.1 pink at -0.48 -0.68 -0.36 melt 0.06
            box 0.56 0.12 0.14 round 0.05 ink at -0.2 0.73 0 melt 0.01
            cylinder 0.54 0.12 round 0.04 yellow at -0.2 1.0 0 turn 90 0 0 melt 0.01
            arc 0.26 0.1 270 pink at -1.0 0.2 0 turn 0 90 0 melt 0.04
            """
        // 认得出靠：对折的钱夹、露出一截的卡、右边一条带扣的搭扣
        case .wallet: """
            view 18 -10
            box 1.8 1.25 0.42 round 0.18 green
            box 1.2 0.6 0.1 round 0.06 yellow at -0.2 0.6 0.02 melt 0.02
            box 1.0 0.5 0.1 round 0.06 red at 0.15 0.66 -0.08 melt 0.02
            box 0.7 0.52 0.12 round 0.14 green at 0.62 0.02 0.22 melt 0.03
            blob 0.24 0.24 0.12 yellow at 0.72 0.02 0.3 melt 0.01
            """
        // 认得出靠：竖的方机身、顶上一条屏幕、下面一格格大按键
        case .calculator: """
            view 12 -12
            box 1.3 1.8 0.3 round 0.18 blue
            box 1.02 0.42 0.08 round 0.06 cream at 0 0.56 0.15 melt 0
            box 0.27 0.25 0.1 round 0.08 white at -0.35 0.10 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at 0.00 0.10 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at 0.35 0.10 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at -0.35 -0.24 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at 0.00 -0.24 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at 0.35 -0.24 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at -0.35 -0.58 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 white at 0.00 -0.58 0.16 melt 0.01
            box 0.27 0.25 0.1 round 0.08 yellow at 0.35 -0.58 0.16 melt 0.01
            """
        // 认得出靠：从左到右一根比一根高的三根柱子、底下一条底座
        case .barchart: """
            view 20 -14
            box 0.5 0.7 0.5 round 0.12 blue at -0.62 -0.38 0
            box 0.5 1.15 0.5 round 0.12 yellow at 0 -0.15 0 melt 0.02
            box 0.5 1.65 0.5 round 0.12 green at 0.62 0.1 0 melt 0.02
            box 2.0 0.18 0.8 round 0.08 cream at 0 -0.78 0 melt 0.04
            """
        // 认得出靠：厚实的方箱子、门上一个大转盘、旁边一根把手、底下四只脚
        case .safe: """
            view 22 -14
            box 1.6 1.6 1.4 round 0.22 blue
            box 1.3 1.3 0.1 round 0.14 cream at 0 0 0.7 melt 0.01
            cylinder 0.64 0.16 round 0.06 ink at -0.12 0.05 0.78 turn 90 0 0 melt 0.01
            blob 0.2 0.2 0.1 cream at -0.12 0.05 0.86 melt 0.01
            capsule 0.18 0.5 ink at 0.42 0.05 0.78 melt 0.01
            box 0.32 0.16 0.32 round 0.06 ink at -0.52 -0.86 0.4 melt 0.03
            box 0.32 0.16 0.32 round 0.06 ink at 0.52 -0.86 0.4 melt 0.03
            """
        // 认得出靠：扁方的箱身、顶上一个提手、两个金扣
        case .briefcase: """
            view 22 -14
            box 1.9 1.3 0.6 round 0.2 brown
            arc 0.72 0.2 180 brown at 0 0.66 0 melt 0.06
            box 1.94 0.14 0.64 round 0.06 ink at 0 0.3 0 melt 0.01
            box 0.26 0.32 0.12 round 0.06 yellow at -0.48 0.3 0.31 melt 0.01
            box 0.26 0.32 0.12 round 0.06 yellow at 0.48 0.3 0.31 melt 0.01
            """
        // 认得出靠：三条腿的画架、架上一块白板、板上一条往上走的折线
        case .easel: """
            view 14 -10
            box 1.7 1.3 0.12 round 0.08 white at 0 0.35 0.16
            capsule 0.22 2.3 brown at -0.55 -0.15 0 turn 0 0 -12 melt 0.04
            capsule 0.22 2.3 brown at 0.55 -0.15 0 turn 0 0 12 melt 0.04
            capsule 0.22 2.0 brown at 0 -0.3 -0.45 turn -22 0 0 melt 0.04
            box 1.6 0.16 0.34 round 0.06 brown at 0 -0.36 0.2 melt 0.03
            capsule 0.14 0.68 red at -0.38 0.18 0.24 turn 0 0 -48 melt 0.02
            capsule 0.14 0.48 red at -0.03 0.28 0.24 turn 0 0 -118 melt 0.02
            capsule 0.14 0.80 red at 0.34 0.45 0.24 turn 0 0 -41 melt 0.02
            """
        }
    }
}

/// 库里没有的物件：去后端的物件表取（没人写过就让 DeepSeek 按模板写一件，见 apps/api/src/clay-objects.ts），
/// 取到的描述存在本机，下次直接用。描述就几行字，存多少件都不占地方。
@MainActor
final class ObjectSpecStore {
    static let shared = ObjectSpecStore()

    private static let defaultsKey = "clayObjectSpecs"
    private var specs: [String: String]
    private var running: [String: Task<String?, Never>] = [:]

    private init() {
        specs = UserDefaults.standard.dictionary(forKey: Self.defaultsKey) as? [String: String] ?? [:]
    }

    func cached(_ name: String) -> String? { specs[name] }

    /// 取一件。离线、没登录、后端写不出来都返回 nil，那就不放物件。
    func spec(_ name: String, hint: String?) async -> String? {
        if let cached = specs[name] { return cached }
        if let task = running[name] { return await task.value }
        guard let baseURL = AccountGate.shared.baseURL, let token = SofyAccount.currentToken,
              var components = URLComponents(url: baseURL.appending(path: "objects/\(name)"), resolvingAgainstBaseURL: false) else { return nil }
        if let hint, !hint.isEmpty { components.queryItems = [URLQueryItem(name: "hint", value: String(hint.prefix(16)))] }
        guard let url = components.url else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let task = Task<String?, Never> {
            struct Reply: Decodable { let spec: String }
            guard let (data, response) = await goopLog.attempt("fetch clay object", { try await URLSession.shared.data(for: request) }),
                  (response as? HTTPURLResponse)?.statusCode == 200,
                  let reply = goopLog.attempt("decode clay object", { try JSONDecoder().decode(Reply.self, from: data) }) else { return nil }
            return reply.spec
        }
        running[name] = task
        let spec = await task.value
        running[name] = nil
        if let spec {
            specs[name] = spec
            UserDefaults.standard.set(specs, forKey: Self.defaultsKey)
        }
        return spec
    }
}

/// 按名字放一件黏土物件：物件库里有的直接画，没有的去后端取描述再画。
struct NamedClayObjectView: View {
    let name: String
    /// 这件东西的中文说法（读书、存钱），帮后端的模型认。
    var hint: String?
    var size: CGFloat
    /// 不加白边和投影（事卡上）。
    var bare = false
    @State private var spec: String?

    init(name: String, hint: String? = nil, size: CGFloat, bare: Bool = false) {
        self.name = name
        self.hint = hint
        self.size = size
        self.bare = bare
        _spec = State(initialValue: ObjectSpecStore.shared.cached(name))
    }

    var body: some View {
        if let object = ClayObject(rawValue: name) {
            ClayObjectView(object: object, size: size, bare: bare)
        } else {
            Group {
                if let spec {
                    GoopObject(spec: spec, size: (size * 1.3).rounded(), bare: bare)
                } else {
                    Color.clear
                }
            }
            .frame(width: size, height: size)
            .task(id: name) {
                guard spec == nil else { return }
                spec = await ObjectSpecStore.shared.spec(name, hint: hint)
            }
        }
    }
}
