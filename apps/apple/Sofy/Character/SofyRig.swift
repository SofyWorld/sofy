import CoreGraphics
import Foundation
import Synchronization

/// Sofy 的五种基础状态。参数 移植，坐标单位和原型一致：
/// 原点在身体中心附近，y 向下，地面在 y = 60。
enum SofyMood: String, CaseIterable, Sendable {
    case idle, listen, think, speak, happy
}

struct EyeParams: Sendable {
    var separation: Double
    var y: Double
    var rx: Double
    var ry: Double
    var smile: Double
    var lookX: Double = 0
    var lookY: Double = 0
}

/// 一个状态的静态描述：身体轮廓、整体倾斜、眼睛、线的走向，以及会不会说话、蹦跳。
struct SofyPoseSpec: Sendable {
    let body: Pebble
    let tilt: Double
    let eyes: EyeParams
    let talks: Bool
    let hops: Bool
    let tail: @Sendable (_ u: Double, _ t: Double) -> CGPoint
    /// 线伸出身体的比例。基础状态都收着（0），开门、拿道具这类时刻再沿走向长出来。
    var tailReveal: Double = 0
}

/// 软团子的轮廓：上下两半各用一个超椭圆指数（顶部圆、底部平，像坐在地上），整体上窄下宽。
struct Pebble: Sendable {
    let a: Double, b: Double, centerY: Double
    var topExponent: Double
    var bottomExponent: Double
    var taper: Double = 0.12

    func contains(_ x: Double, _ y: Double) -> Bool {
        let yy = y - centerY
        let aa = a * (1 + taper * yy / b)
        guard aa > 0 else { return false }
        // 上下两个指数在腰部平滑过渡，硬切会在两侧留下折角。
        let blend = Self.smoothstep(-0.4, 0.4, yy / b)
        let n = topExponent + (bottomExponent - topExponent) * blend
        return pow(abs(x / aa), n) + pow(abs(yy / b), n) <= 1
    }

    private static func smoothstep(_ lo: Double, _ hi: Double, _ x: Double) -> Double {
        let t = min(max((x - lo) / (hi - lo), 0), 1)
        return t * t * (3 - 2 * t)
    }

    /// 从中心向外等角发射射线，二分找到每个方向的边界点。
    func outline(samples: Int) -> [CGPoint] {
        (0..<samples).map { i in
            let angle = -Double.pi / 2 + Double(i) / Double(samples) * 2 * .pi
            let dx = cos(angle), dy = sin(angle)
            var lo = 0.0, hi = 300.0
            for _ in 0..<20 {
                let mid = (lo + hi) / 2
                if contains(dx * mid, dy * mid) { lo = mid } else { hi = mid }
            }
            return CGPoint(x: dx * lo, y: dy * lo)
        }
    }
}

/// 图标里的眼神：看向哪里、身体歪多少、眼睛高低和间距。界面里的 Sofy 眼睛会动，图标是静止的一帧，所以单独定。
struct SofyIconPose: Sendable, Identifiable {
    let id: String
    let name: String
    var look = CGPoint.zero
    var tilt = 0.0
    var eyeDrop = 0.0
    var separation = 1.0

    static let straight = SofyIconPose(id: "1", name: "正视")
    static let upRight = SofyIconPose(id: "2", name: "瞟右上", look: CGPoint(x: 12, y: -9))
    static let side = SofyIconPose(id: "3", name: "看向右侧", look: CGPoint(x: 12, y: 2), separation: 0.92)
    static let tilted = SofyIconPose(id: "4", name: "歪头", look: CGPoint(x: 6, y: -4), tilt: -7)
    static let low = SofyIconPose(id: "5", name: "眼睛偏下", look: CGPoint(x: 7, y: 0), eyeDrop: 12, separation: 0.86)

    static let candidates = [straight, upRight, side, tilted, low]
    /// 定稿：瞟向右上，像被什么吸引了。
    static let current = upRight
}

/// 身体的基础形状（待机时的轮廓和眼睛位置）。五种状态都在它的基础上做相对变化，
/// 所以换一个形状，整套动作跟着走。
struct SofyShape: Sendable, Identifiable, Hashable {
    let id: String
    let name: String
    var a: Double
    var b: Double
    var topExponent: Double
    var bottomExponent: Double
    var taper: Double
    /// 待机时眼睛中心的 y。
    var eyeY: Double
    var eyeScale: Double = 1

    static let pebble = SofyShape(id: "A", name: "现状", a: 74, b: 58, topExponent: 2.6, bottomExponent: 2.6, taper: 0.12, eyeY: -4)
    static let dome = SofyShape(id: "B", name: "圆顶坐垫", a: 72, b: 58, topExponent: 2.1, bottomExponent: 3.8, taper: 0.14, eyeY: -4)
    static let mochi = SofyShape(id: "C", name: "麻薯", a: 84, b: 48, topExponent: 2.3, bottomExponent: 4.2, taper: 0.2, eyeY: 4)
    static let bean = SofyShape(id: "D", name: "高豆", a: 60, b: 68, topExponent: 2.0, bottomExponent: 3.0, taper: 0.22, eyeY: -18, eyeScale: 0.95)
    static let pear = SofyShape(id: "E", name: "梨", a: 62, b: 62, topExponent: 2.0, bottomExponent: 2.6, taper: 0.42, eyeY: -14, eyeScale: 0.9)
    static let onigiri = SofyShape(id: "F", name: "饭团", a: 76, b: 60, topExponent: 1.8, bottomExponent: 3.4, taper: 0.26, eyeY: -2)

    static let current = dome
    /// 图标会缩到 29pt，眼睛按界面里的比例会糊掉，所以放大并略往下挪。
    var forIcon: SofyShape {
        var shape = self
        shape.eyeScale *= 1.4
        shape.eyeY += 4
        return shape
    }
    static let candidates = [pebble, dome, mochi, bean, pear, onigiri]
}

enum SofyGeometry {
    static let bodySamples = 180
    static let tailSamples = 80
    static let ground = 60.0
    static let tailAnchor = CGPoint(x: 50, y: 36)

    /// 某个形状在某个状态下的身体：宽高按比例伸缩，底边始终贴着地面。
    private static func body(_ shape: SofyShape, width: Double, height: Double, roundness: Double = 1) -> Pebble {
        let b = shape.b * height
        return Pebble(a: shape.a * width, b: b, centerY: ground - b,
                      topExponent: shape.topExponent * roundness,
                      bottomExponent: shape.bottomExponent * roundness,
                      taper: shape.taper)
    }

    private static func eyes(_ shape: SofyShape, dy: Double, rx: Double, ry: Double, separation: Double,
                             smile: Double = 0, lookX: Double = 0, lookY: Double = 0) -> EyeParams {
        let k = shape.eyeScale
        return EyeParams(separation: separation * shape.a / 74, y: shape.eyeY + dy, rx: rx * k, ry: ry * k,
                         smile: smile, lookX: lookX, lookY: lookY)
    }

    static func spec(for mood: SofyMood, shape: SofyShape = .current) -> SofyPoseSpec {
        let ax = tailAnchor.x, ay = tailAnchor.y
        switch mood {
        case .idle:
            return SofyPoseSpec(
                body: body(shape, width: 1, height: 1), tilt: 0,
                eyes: eyes(shape, dy: 0, rx: 9, ry: 13, separation: 25),
                talks: false, hops: false,
                tail: { u, t in CGPoint(x: ax + 58 * u, y: ay - 40 * u * u + 5 * u * sin(t * 1.8 + u * 4)) }
            )
        case .listen:
            return SofyPoseSpec(
                body: body(shape, width: 0.95, height: 1.07, roundness: 0.96), tilt: -4,
                eyes: eyes(shape, dy: -4, rx: 11, ry: 16, separation: 24),
                talks: false, hops: false,
                tail: { u, t in CGPoint(x: ax + 46 * u, y: ay - 62 * u * u + 3 * u * sin(t * 3 + u * 5)) }
            )
        case .think:
            return SofyPoseSpec(
                body: body(shape, width: 0.9, height: 1.1, roundness: 0.85), tilt: -9,
                eyes: eyes(shape, dy: -8, rx: 8, ry: 10, separation: 21, lookX: -7, lookY: -8),
                talks: false, hops: false,
                tail: { u, t in
                    let r = 36 * (1 - u) + 4
                    let phase = u * 3.6 * .pi + 0.3 * sin(t * 1.2)
                    return CGPoint(x: ax + 36 - r * cos(phase), y: ay - 12 - r * sin(phase) * 0.9)
                }
            )
        case .speak:
            return SofyPoseSpec(
                body: body(shape, width: 1, height: 1), tilt: 0,
                eyes: eyes(shape, dy: -1, rx: 9, ry: 12, separation: 25),
                talks: true, hops: false,
                tail: { u, t in CGPoint(x: ax + 56 * u, y: ay - 36 * u * u + 7 * u * sin(t * 4 + u * 4)) }
            )
        case .happy:
            return SofyPoseSpec(
                body: body(shape, width: 0.97, height: 1.03, roundness: 0.96), tilt: 0,
                eyes: eyes(shape, dy: -2, rx: 10, ry: 10, separation: 24, smile: 1),
                talks: false, hops: true,
                tail: { u, t in
                    let swing = 0.5 * sin(t * 9)
                    let x = 56 * u, y = -44 * u * u
                    let c = cos(swing * u), s = sin(swing * u)
                    return CGPoint(x: ax + x * c - y * s, y: ay + x * s + y * c)
                }
            )
        }
    }

    /// 每种形状五个状态的轮廓只算一次：SofyView 每次被重新构造都会新建 SofyRig（@State 的初值表达式每次都求值），
    /// 首页顶栏一刷新就把 5 × 180 个点重算一遍（中控台点开那一下的主线程采样里看到的）。
    private static let outlineCache = Mutex<[SofyShape: [SofyMood: [CGPoint]]]>([:])

    static func outlines(for shape: SofyShape) -> [SofyMood: [CGPoint]] {
        if let cached = outlineCache.withLock({ $0[shape] }) { return cached }
        let computed = Dictionary(uniqueKeysWithValues: SofyMood.allCases.map {
            ($0, spec(for: $0, shape: shape).body.outline(samples: bodySamples))
        })
        outlineCache.withLock { $0[shape] = computed }
        return computed
    }
}

/// 某一帧要画的全部几何，Canvas 只负责把它画出来。
struct SofyFrame: Sendable {
    var body: [CGPoint]
    /// 只含已经伸出来的那一段；收起时为空。
    var tail: [CGPoint]
    var eyes: EyeParams
    var blink: Double
    var tilt: Double
    var scaleX: Double
    var scaleY: Double
    var hop: Double
    /// 动画时间，给帽子软脚这类附属部件用；减弱动态时为 0。
    var time: Double = 0
}

/// 逐帧把当前形态往目标状态插值，并叠加呼吸、眨眼、东张西望这些"活着"的细节。
/// 插值系数按帧时长换算，所以 60 Hz 和 120 Hz 屏幕上速度一样。
@MainActor
final class SofyRig {
    let shape: SofyShape
    private let outlines: [SofyMood: [CGPoint]]
    private(set) var mood: SofyMood = .idle
    private var body: [CGPoint]
    private var tail: [CGPoint]
    private var eyes: EyeParams
    private var tilt = 0.0
    private var tailReveal: Double
    private var hop = 0.0
    private var lastTime: TimeInterval?
    private var blinkAt: TimeInterval?
    private var blinkStart: TimeInterval?
    private var glanceAt: TimeInterval?
    private var glance = CGPoint.zero

    init(shape: SofyShape = .current, mood: SofyMood = .idle) {
        self.shape = shape
        self.mood = mood
        outlines = SofyGeometry.outlines(for: shape)
        let spec = SofyGeometry.spec(for: mood, shape: shape)
        body = outlines[mood] ?? []
        tail = (0..<SofyGeometry.tailSamples).map { spec.tail(Double($0) / Double(SofyGeometry.tailSamples - 1), 0) }
        eyes = spec.eyes
        tilt = spec.tilt
        tailReveal = spec.tailReveal
    }

    func setMood(_ newMood: SofyMood) { mood = newMood }

    /// 马上眨一下眼（开屏落地时用），之后照常隔几秒眨一次。
    func blinkNow() {
        blinkStart = nil
        blinkAt = 0
    }

    func advance(to now: TimeInterval, reduceMotion: Bool) -> SofyFrame {
        let dt = min(max(now - (lastTime ?? now), 0), 0.1)
        lastTime = now
        let spec = SofyGeometry.spec(for: mood, shape: shape)
        let t = reduceMotion ? 0 : now
        let k = reduceMotion ? 1 : Self.ease(0.12, dt)
        let eyeK = reduceMotion ? 1 : Self.ease(0.16, dt)

        let target = outlines[mood] ?? body
        for i in body.indices {
            body[i].x += (target[i].x - body[i].x) * k
            body[i].y += (target[i].y - body[i].y) * k
        }
        let last = Double(SofyGeometry.tailSamples - 1)
        for i in tail.indices {
            let p = spec.tail(Double(i) / last, t)
            tail[i].x += (p.x - tail[i].x) * k
            tail[i].y += (p.y - tail[i].y) * k
        }
        tilt += (spec.tilt - tilt) * k
        tailReveal += (spec.tailReveal - tailReveal) * k

        var sx = 1.0, sy = 1.0, hopTarget = 0.0
        if !reduceMotion {
            let breath = sin(t * 1.7) * 0.018
            sy = 1 + breath
            sx = 1 - breath * 0.6
            if spec.talks {
                let q = abs(sin(t * 7.5)) * (0.6 + 0.4 * sin(t * 2.3))
                sy *= 1 - 0.05 * q
                sx *= 1 + 0.035 * q
            }
            if spec.hops {
                let phase = (t * 1.6).truncatingRemainder(dividingBy: 1)
                if phase < 0.62 {
                    hopTarget = -sin(phase / 0.62 * .pi) * 20
                } else {
                    let squash = sin((phase - 0.62) / 0.38 * .pi)
                    sy *= 1 - 0.1 * squash
                    sx *= 1 + 0.07 * squash
                }
            }
        }
        hop += (hopTarget - hop) * (reduceMotion ? 1 : Self.ease(0.5, dt))

        if !reduceMotion && mood == .idle {
            if glanceAt == nil { glanceAt = now + 3 }
            if let at = glanceAt, now > at {
                glance = Double.random(in: 0..<1) < 0.45
                    ? .zero
                    : CGPoint(x: Double.random(in: -8...8), y: Double.random(in: -4...4))
                glanceAt = now + 1.8 + Double.random(in: 0..<2.6)
            }
        }
        let look = mood == .idle ? glance : .zero
        let goal = spec.eyes
        eyes.separation += (goal.separation - eyes.separation) * eyeK
        eyes.y += (goal.y - eyes.y) * eyeK
        eyes.rx += (goal.rx - eyes.rx) * eyeK
        eyes.ry += (goal.ry - eyes.ry) * eyeK
        eyes.smile += (goal.smile - eyes.smile) * eyeK
        eyes.lookX += (goal.lookX + look.x - eyes.lookX) * eyeK
        eyes.lookY += (goal.lookY + look.y - eyes.lookY) * eyeK

        var blink = 1.0
        if !reduceMotion {
            if blinkAt == nil { blinkAt = now + 1.8 }
            if blinkStart == nil, let at = blinkAt, now > at { blinkStart = now }
            if let start = blinkStart {
                let p = (now - start) / 0.17
                if p < 1 {
                    blink = max(0.06, abs(1 - 2 * p))
                } else {
                    blinkStart = nil
                    blinkAt = now + 2.3 + Double.random(in: 0..<3)
                }
            }
        }

        let revealed = Int((tailReveal * Double(tail.count)).rounded())
        return SofyFrame(body: body, tail: Array(tail.prefix(revealed > 1 ? revealed : 0)), eyes: eyes, blink: blink,
                         tilt: tilt, scaleX: sx, scaleY: sy, hop: hop, time: t)
    }

    /// 原型里每帧固定走 k 的比例（按 60 fps）；换算成与帧率无关的形式。
    private static func ease(_ perFrame: Double, _ dt: TimeInterval) -> Double {
        1 - pow(1 - perFrame, dt * 60)
    }
}
