import SwiftUI

/// Sofy 的朋友们和它是同一种团子身体、同一套骨骼和动画，靠剪影加一两件标志物变成具体的人：
/// 李白是幞头、醉眼、胡子和酒葫芦，晏子是矮个子、高冠和一把白胡子。
/// 所有部件都跟着身体的轮廓走，所以呼吸、蹦跳、歪头时会一起动。
/// 画法守则：平面色块，不描边，不渐变，线条粗细统一，颜色只用这个世界的。
struct SofyCostume: Sendable {
    enum Hat: Sendable {
        /// 唐代软脚幞头：包住头顶的黑巾，顶上一个发髻，两根软脚垂在脑后、会晃。
        case futou
        /// 春秋的高冠：一圈头箍，顶上一个高高的冠，横插一根簪。
        case guan
    }

    enum Beard: Sendable {
        /// 两撇八字胡加一绺山羊须。
        case wisps
        /// 一大把垂到身前的长胡子。
        case long
    }

    enum Prop: Sendable {
        case gourd
    }

    var hat: Hat?
    var hatColor: Color = .hostHat
    var accent: Color = .clear
    var beard: Beard?
    var beardColor: Color = .hostHat
    var blush: Color?
    var brows: Color?
    var prop: Prop?
    var propColor: Color = .clear
    /// 眼睛睁开的程度。1 是 Sofy 的正常大小，小于 1 是半眯着。
    var eyeOpen = 1.0
}

extension SofyCostume {
    static let liBai = SofyCostume(
        hat: .futou,
        accent: Color(light: 0xC0392B, dark: 0xE0675A),
        beard: .wisps,
        blush: Color(light: 0xE0675A, dark: 0xE88A7F),
        prop: .gourd,
        propColor: Color(light: 0xC9963F, dark: 0xD9AA5A),
        eyeOpen: 0.62
    )

    static let yanZi = SofyCostume(
        hat: .guan,
        accent: Color(light: 0xC9A43A, dark: 0xD8B85A),
        beard: .long,
        beardColor: Color(light: 0xEDE8DD, dark: 0xE6E0D3),
        brows: Color(light: 0xEDE8DD, dark: 0xE6E0D3),
        eyeOpen: 0.85
    )
}

extension Color {
    /// 帽子、胡子这类深色部件。深色模式下提亮一点，不然会消失在黑底里。
    static let hostHat = Color(light: 0x1E1E21, dark: 0x45454A)
}

// MARK: 绘制

extension SofyCostume {
    /// 画在身体后面的部分（幞头的两根软脚）。
    func drawBehind(in context: inout GraphicsContext, body: CGRect, time: Double) {
        guard hat == .futou else { return }
        let w = body.width, h = body.height, top = body.minY
        // 软脚是两条细长的布，从脑后两侧垂下来，S 形往外飘，末端随风轻晃。
        // 粗了或者弧度太圆会像耳机，往上翘会像触角。
        for side in [-1.0, 1.0] {
            let sway = 3 * sin(time * 2.2 + side)
            var ribbon = Path()
            ribbon.move(to: CGPoint(x: side * w * 0.26, y: top + h * 0.1))
            ribbon.addCurve(
                to: CGPoint(x: side * (w * 0.64 + sway), y: top + h * 0.6),
                control1: CGPoint(x: side * w * 0.62, y: top + h * 0.02),
                control2: CGPoint(x: side * w * 0.42, y: top + h * 0.44)
            )
            context.stroke(ribbon, with: .color(hatColor), style: StrokeStyle(lineWidth: max(3.5, w * 0.04), lineCap: .round))
        }
    }

    /// 画在身体上面的部分。眼睛之后才镂空，所以这里画的东西不会挡住眼睛。
    func drawFront(in context: inout GraphicsContext, bodyPath: Path, body: CGRect, eyes: EyeParams, ground: Double) {
        let w = body.width, h = body.height, top = body.minY
        let line = max(3, w * 0.03)

        switch hat {
        case .futou:
            context.drawLayer { cap in
                cap.clip(to: bodyPath)
                cap.fill(Path(CGRect(x: body.minX - 4, y: top - 4, width: w + 8, height: h * 0.3 + 4)), with: .color(hatColor))
            }
            context.fill(Path(ellipseIn: CGRect(x: -w * 0.16, y: top - h * 0.13, width: w * 0.32, height: h * 0.24)), with: .color(hatColor))
        case .guan:
            context.drawLayer { band in
                band.clip(to: bodyPath)
                band.fill(Path(CGRect(x: body.minX - 4, y: top - 4, width: w + 8, height: h * 0.2 + 4)), with: .color(hatColor))
            }
            let crown = CGRect(x: -w * 0.11, y: top - h * 0.34, width: w * 0.22, height: h * 0.4)
            context.fill(Path(roundedRect: crown, cornerRadius: w * 0.05, style: .continuous), with: .color(hatColor))
            var pin = Path()
            pin.move(to: CGPoint(x: -w * 0.24, y: top - h * 0.18))
            pin.addLine(to: CGPoint(x: w * 0.24, y: top - h * 0.18))
            context.stroke(pin, with: .color(accent), style: StrokeStyle(lineWidth: line * 1.3, lineCap: .round))
        case nil:
            break
        }

        let eyeBottom = eyes.y + eyes.ry * eyeOpen
        if let blush {
            for side in [-1.0, 1.0] {
                let center = CGPoint(x: side * (eyes.separation + eyes.rx * 0.6), y: eyeBottom + h * 0.08)
                context.fill(Path(ellipseIn: CGRect(x: center.x - w * 0.08, y: center.y - h * 0.035, width: w * 0.16, height: h * 0.07)),
                             with: .color(blush.opacity(0.75)))
            }
        }

        if let brows {
            for side in [-1.0, 1.0] {
                var brow = Path()
                let x = side * eyes.separation + eyes.lookX
                let y = eyes.y - eyes.ry - h * 0.06
                brow.move(to: CGPoint(x: x - side * eyes.rx * 1.1, y: y + h * 0.02))
                brow.addLine(to: CGPoint(x: x + side * eyes.rx * 1.1, y: y - h * 0.02))
                context.stroke(brow, with: .color(brows), style: StrokeStyle(lineWidth: line * 1.2, lineCap: .round))
            }
        }

        switch beard {
        case .wisps:
            let y = eyeBottom + h * 0.1
            // 两撇胡子末端往上卷，像在笑；往下撇会读成撇嘴。
            for side in [-1.0, 1.0] {
                var mustache = Path()
                mustache.move(to: CGPoint(x: side * w * 0.02, y: y))
                mustache.addQuadCurve(to: CGPoint(x: side * w * 0.2, y: y - h * 0.02),
                                      control: CGPoint(x: side * w * 0.12, y: y + h * 0.07))
                context.stroke(mustache, with: .color(beardColor), style: StrokeStyle(lineWidth: line, lineCap: .round))
            }
            var goatee = Path()
            goatee.move(to: CGPoint(x: 0, y: y + h * 0.06))
            goatee.addQuadCurve(to: CGPoint(x: w * 0.03, y: y + h * 0.26), control: CGPoint(x: -w * 0.02, y: y + h * 0.17))
            context.stroke(goatee, with: .color(beardColor), style: StrokeStyle(lineWidth: line * 1.2, lineCap: .round))
        case .long:
            // 窄长的一把，从眼睛下方隔开一段才开始，垂过身体底边，末端略往一侧飘。
            // 太宽或者紧贴眼睛，会读成一张张开的嘴。
            let y = eyeBottom + h * 0.16
            var beardShape = Path()
            beardShape.move(to: CGPoint(x: -w * 0.12, y: y))
            beardShape.addQuadCurve(to: CGPoint(x: w * 0.12, y: y), control: CGPoint(x: 0, y: y - h * 0.05))
            beardShape.addQuadCurve(to: CGPoint(x: w * 0.05, y: ground + h * 0.06), control: CGPoint(x: w * 0.12, y: ground - h * 0.12))
            beardShape.addQuadCurve(to: CGPoint(x: -w * 0.12, y: y), control: CGPoint(x: -w * 0.1, y: ground - h * 0.18))
            beardShape.closeSubpath()
            context.fill(beardShape, with: .color(beardColor))
        case nil:
            break
        }

        if prop == .gourd {
            let x = body.maxX - w * 0.08, base = ground - h * 0.02
            let lower = w * 0.13, upper = w * 0.085
            context.fill(Path(ellipseIn: CGRect(x: x - lower, y: base - lower * 2, width: lower * 2, height: lower * 2)), with: .color(propColor))
            let upperCenter = CGPoint(x: x, y: base - lower * 2 - upper * 0.7)
            context.fill(Path(ellipseIn: CGRect(x: upperCenter.x - upper, y: upperCenter.y - upper, width: upper * 2, height: upper * 2)), with: .color(propColor))
            var string = Path()
            string.move(to: CGPoint(x: x - lower * 0.7, y: base - lower * 2 + upper * 0.1))
            string.addLine(to: CGPoint(x: x + lower * 0.7, y: base - lower * 2 + upper * 0.1))
            context.stroke(string, with: .color(accent), style: StrokeStyle(lineWidth: line, lineCap: .round))
        }
    }
}
