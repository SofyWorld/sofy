import SwiftUI

/// 用 Canvas 把 Sofy 画出来。眼睛是真正镂空的（destinationOut），所以放在玻璃上时能透出后面的内容。
struct SofyView: View {
    struct Style {
        /// 取景框，单位与 SofyRig 的坐标一致。
        var viewBox: CGRect
        var tailWidth: CGFloat
        var showsShadow: Bool
        /// 装扮的道具画不画。小尺寸只画头饰。
        var showsProp = true

        /// 胶囊里的小尺寸：线条加粗，缩小后依然清楚。
        /// 取景框收紧到身体（身体占宽度约 86%），顶上只留开心时蹦起来的高度；伸出来的线偶尔被切掉一点，可以接受。
        static let badge = Style(viewBox: CGRect(x: -84, y: -76, width: 168, height: 138), tailWidth: 13, showsShadow: false, showsProp: false)
        /// 戴帽子的角色在胶囊里：头顶要给帽子让地方，用原来宽松的框。
        static let badgeWithHat = Style(viewBox: CGRect(x: -96, y: -90, width: 192, height: 162), tailWidth: 13, showsShadow: false, showsProp: false)
        /// App 图标：正方形取景框收紧到身体，让它撑满图标（身体约占宽度 79%）；中心略往下，因为身体下宽上窄，视觉重心偏低，底下还要放接触阴影。
        static let icon = Style(viewBox: CGRect(x: -91, y: -86, width: 182, height: 182), tailWidth: 8, showsShadow: false)
        static let portrait = Style(viewBox: CGRect(x: -115, y: -105, width: 230, height: 180), tailWidth: 8, showsShadow: true)

        /// 朋友们戴着帽子，收紧的胶囊框会切掉帽顶，换回宽松的。
        func fitting(_ costume: SofyCostume?) -> Style {
            guard costume != nil, viewBox == Self.badge.viewBox else { return self }
            return .badgeWithHat
        }

        /// 换了装的 Sofy：头顶和两侧都要让出地方。比设计稿「Sofy 装扮」的框左右各宽 10，兔子灯和剑穗不被切掉。
        func dressed(_ outfit: SofyOutfit?) -> Style {
            guard let outfit else { return self }
            guard outfit.needsTallFrame else { return viewBox == Self.badge.viewBox ? .badgeWithHat : self }
            var style = self
            style.viewBox = CGRect(x: -140, y: -170, width: 280, height: 232)
            return style
        }
    }

    var mood: SofyMood
    var style: Style = .portrait
    /// 身体的颜色。Sofy 用界面的墨色；世界的主持人用那个世界的颜色。
    var ink: Color = .ink
    /// 朋友们的帽子、胡子、道具。Sofy 自己没有。
    var costume: SofyCostume?
    /// 进了世界的 Sofy 的装扮。
    var outfit: SofyOutfit?
    /// 身后的底色：装扮和身体之间的缝用它。
    var backdrop: Color = .card
    /// 变一次就马上眨一下眼。
    private var blinkTick = 0

    @State private var rig: SofyRig

    init(mood: SofyMood, style: Style = .portrait, shape: SofyShape = .current, ink: Color = .ink, costume: SofyCostume? = nil) {
        self.mood = mood
        self.style = style.fitting(costume)
        self.ink = ink
        self.costume = costume
        _rig = State(initialValue: SofyRig(shape: shape, mood: mood))
    }

    /// 换了装的 Sofy：原版身体和墨色，只加装扮。
    init(mood: SofyMood, style: Style = .portrait, outfit: SofyOutfit, backdrop: Color = .card) {
        self.mood = mood
        self.style = style.dressed(outfit)
        self.outfit = outfit
        self.backdrop = backdrop
        _rig = State(initialValue: SofyRig(shape: .current, mood: mood))
    }
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// 被抽屉、设置整页盖住时停在当前这一帧：每帧重画的身形在主线程上画（RenderBox），和抽屉的弹出动画抢帧（抽屉开关卡顿）。
    @Environment(\.sofyAnimationPaused) private var paused

    /// tick 每变一次，Sofy 就眨一下眼。
    func blinking(on tick: Int) -> SofyView {
        var copy = self
        copy.blinkTick = tick
        return copy
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: nil, paused: paused)) { timeline in
            let frame = advance(to: timeline.date.timeIntervalSinceReferenceDate)
            SofyClayFrame(frame: frame, style: style, ink: ink, costume: costume, outfit: outfit, backdrop: backdrop)
        }
        .onChange(of: blinkTick) { rig.blinkNow() }
        .accessibilityElement()
        .accessibilityLabel(Text(verbatim: "Sofy"))
        .accessibilityValue(Text(mood.accessibilityDescription))
    }

    private func advance(to now: TimeInterval) -> SofyFrame {
        if rig.mood != mood { rig.setMood(mood) }
        return rig.advance(to: now, reduceMotion: reduceMotion)
    }

    /// 画一帧。App 图标也走这里，保证图标和界面里的 Sofy 出自同一份几何。
    /// parts：画哪几样。平时三样都画；光影那一遍把影子、身形、眼睛分开画。
    static func draw(_ frame: SofyFrame, style: Style, ink: Color = .ink, costume: SofyCostume? = nil,
                     outfit: SofyOutfit? = nil, backdrop: Color = .card,
                     in context: inout GraphicsContext, size: CGSize, parts: Parts = .flat) {
        let box = style.viewBox
        let scale = min(size.width / box.width, size.height / box.height)
        context.translateBy(x: (size.width - box.width * scale) / 2, y: (size.height - box.height * scale) / 2)
        context.scaleBy(x: scale, y: scale)
        context.translateBy(x: -box.minX, y: -box.minY)

        let ground = SofyGeometry.ground
        if style.showsShadow, parts.contains(.shadow) {
            let rx = 62 * (1 + frame.hop / 110)
            context.fill(
                Path(ellipseIn: CGRect(x: -rx, y: ground + 3 - 5, width: rx * 2, height: 10)),
                with: .color(ink.opacity(0.1))
            )
        }

        context.translateBy(x: 0, y: frame.hop + ground)
        context.rotate(by: .degrees(frame.tilt))
        context.scaleBy(x: frame.scaleX, y: frame.scaleY)
        context.translateBy(x: 0, y: -ground)

        let tailWidth = style.tailWidth
        guard !parts.isDisjoint(with: [.figure, .eyes]) else { return }
        context.drawLayer { layer in
            if parts.contains(.figure) {
                if !frame.tail.isEmpty {
                    var tail = Path()
                    tail.addLines(frame.tail)
                    layer.stroke(tail, with: .color(ink), style: StrokeStyle(lineWidth: tailWidth, lineCap: .round, lineJoin: .round))
                    if let tip = frame.tail.last {
                        let r = tailWidth * 0.95
                        layer.fill(Path(ellipseIn: CGRect(x: tip.x - r, y: tip.y - r, width: r * 2, height: r * 2)), with: .color(ink))
                    }
                }
                let bodyPath = Self.smoothClosedPath(frame.body)
                let bounds = bodyPath.boundingRect
                let showsProp = style.showsProp
                costume?.drawBehind(in: &layer, body: bounds, time: frame.time)
                outfit?.drawBehind(in: &layer, body: bounds, ink: ink, showsProp: showsProp)
                if let outfit, outfit.outlinesBody, showsProp {
                    layer.stroke(bodyPath, with: .color(backdrop), lineWidth: bounds.width / 144 * 5)
                }
                layer.fill(bodyPath, with: .color(ink))
                costume?.drawFront(in: &layer, bodyPath: bodyPath, body: bounds, eyes: frame.eyes, ground: ground)
                outfit?.drawFront(in: &layer, body: bounds, ink: ink, backdrop: backdrop, showsProp: showsProp)
            }

            // 眼睛：平时在身上挖空；光影那一遍单独画实心的，当成眼睛的位置图。
            guard parts.contains(.eyes) else { return }
            if parts.contains(.figure) { layer.blendMode = .destinationOut }
            let eyes = frame.eyes
            for side in [-1.0, 1.0] {
                let cx = side * eyes.separation + eyes.lookX
                let cy = eyes.y + eyes.lookY
                let open = 1 - eyes.smile
                if open > 0.01 {
                    let ry = max(1.4, eyes.ry * frame.blink * (costume?.eyeOpen ?? 1))
                    layer.opacity = open
                    layer.fill(Path(ellipseIn: CGRect(x: cx - eyes.rx, y: cy - ry, width: eyes.rx * 2, height: ry * 2)), with: .color(.white))
                }
                if eyes.smile > 0.01 {
                    let w = eyes.rx + 2
                    var arc = Path()
                    arc.move(to: CGPoint(x: cx - w, y: cy + 3))
                    arc.addQuadCurve(to: CGPoint(x: cx + w, y: cy + 3), control: CGPoint(x: cx, y: cy - 10))
                    layer.opacity = eyes.smile
                    layer.stroke(arc, with: .color(.white), style: StrokeStyle(lineWidth: 6, lineCap: .round))
                }
            }
        }
    }
}

extension SofyView {
    /// 一帧里分开画的几样：地上的影子、身形（身体、尾巴、装扮）、眼睛。身形和眼睛一起画时眼睛是挖空的。
    struct Parts: OptionSet, Sendable {
        let rawValue: Int
        static let shadow = Parts(rawValue: 1 << 0)
        static let figure = Parts(rawValue: 1 << 1)
        static let eyes = Parts(rawValue: 1 << 2)
        static let flat: Parts = [.shadow, .figure, .eyes]
    }

    /// 采样点之间用二次曲线过渡（以相邻两点的中点为端点、采样点为控制点），放大到图标尺寸也看不到折线。
    static func smoothClosedPath(_ points: [CGPoint]) -> Path {
        var path = Path()
        guard points.count > 2 else { return path }
        func mid(_ a: CGPoint, _ b: CGPoint) -> CGPoint { CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2) }
        path.move(to: mid(points[points.count - 1], points[0]))
        for i in points.indices {
            path.addQuadCurve(to: mid(points[i], points[(i + 1) % points.count]), control: points[i])
        }
        path.closeSubpath()
        return path
    }
}

private extension SofyMood {
    var accessibilityDescription: String {
        switch self {
        case .idle: String(localized: "在旁边待着", comment: "读屏：Sofy 角色待机")
        case .listen: String(localized: "在听", comment: "读屏：Sofy 角色在听他说话")
        case .think: String(localized: "在想", comment: "读屏：Sofy 角色在思考")
        case .speak: String(localized: "在说", comment: "读屏：Sofy 角色在说话")
        case .happy: String(localized: "很开心", comment: "读屏：Sofy 角色开心")
        }
    }
}

#Preview("五种状态") {
    VStack(spacing: 24) {
        ForEach(SofyMood.allCases, id: \.self) { mood in
            SofyView(mood: mood).frame(height: 110)
        }
    }
    .padding()
}

extension EnvironmentValues {
    /// Sofy 的形象停在当前这一帧（被整页盖住、看不见的时候）。
    @Entry var sofyAnimationPaused = false
}
