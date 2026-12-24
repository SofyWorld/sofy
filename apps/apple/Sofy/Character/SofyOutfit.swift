import SwiftUI

/// Sofy 进门换装：原版黑色身体不动，加一件头饰、一件道具，颜色只用这个世界的。
/// 设计稿是「Sofy 界面设计」画布的「Sofy 装扮」：上元夜、江湖夜雨、深海、霓虹城。
/// 件数是有限的一套，后端从里面挑（`WireOutfit`），客户端不认识的件当没有。小组件也编译这个文件，所以这里只有画法。
/// 画法守则：平面色块，粗细统一；压在身体上的件和身体之间留一道底色的缝，靠缝分层，不描黑边。
/// 小尺寸（顶部胶囊、小头像）只画头饰，道具只在大图里出现。
struct SofyOutfit: Equatable, Sendable {
    enum Hat: String, Sendable {
        /// 唐代幞头：一顶圆顶黑巾扣在头上，顶上一个发髻，两根软脚往两边垂。
        case futou
        /// 斗笠：一顶宽檐的尖斗笠，压得很低。
        case douli
        /// 法师帽：宽檐，尖顶往后折。
        case wizard
        /// 深海鮟鱇的小灯笼：头顶伸出一根细杆，挑着一颗发光的球。
        case lure
    }

    enum Prop: String, Sendable {
        /// 兔子灯：一盏圆滚滚的兔子灯笼提在身侧。
        case lantern
        /// 剑：斜背在身后，剑柄从肩头露出，挂一绺剑穗。
        case sword
        /// 一把透明伞：伞杆在身后，伞面罩在头顶，斜着。
        case umbrella
        /// 法杖：立在身侧，顶上一颗发光的球。
        case staff
    }

    var hat: Hat?
    var prop: Prop?
    /// 世界的颜色：只用在道具和光上。
    var color: Color
}

extension SofyOutfit {
    /// 头顶有东西时取景框要往上让，道具在两侧，左右也要让。和设计稿用的是同一个框。
    var needsTallFrame: Bool { hat != nil || prop != nil }

    /// 道具压在身体后面时，身体要描一道底色的边，和道具分开。
    var outlinesBody: Bool { prop == .sword || prop == .umbrella }
}

// MARK: 绘制

/// 设计稿里的坐标：身体中心在原点，宽 144、高 116（头顶 y = -58，脚底 y = 58）。画的时候按身体实际的外框缩放平移，
/// 所以呼吸、蹦跳时件跟着动。实际的身体比设计稿扁，所以头上的东西贴着头顶量，脚边的东西贴着脚底量，不从中心量。
private struct OutfitPen {
    enum Anchor { case head, feet }

    let origin: CGPoint
    let unit: CGFloat

    init(body: CGRect, anchor: Anchor) {
        unit = body.width / 144
        switch anchor {
        case .head: origin = CGPoint(x: body.midX, y: body.minY + 58 * unit)
        case .feet: origin = CGPoint(x: body.midX, y: body.maxY - 58 * unit)
        }
    }

    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: origin.x + x * unit, y: origin.y + y * unit) }
    func w(_ value: CGFloat) -> CGFloat { value * unit }

    func ellipse(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat, rotation: Double = 0) -> Path {
        let rect = CGRect(x: -rx * unit, y: -ry * unit, width: rx * 2 * unit, height: ry * 2 * unit)
        let center = p(x, y)
        return Path(ellipseIn: rect).applying(CGAffineTransform(rotationAngle: rotation * .pi / 180).concatenating(CGAffineTransform(translationX: center.x, y: center.y)))
    }
}

extension SofyOutfit {
    /// 画在身体后面的：背后的剑、伞杆。
    func drawBehind(in context: inout GraphicsContext, body: CGRect, ink: Color, showsProp: Bool) {
        guard showsProp else { return }
        // 剑柄从肩头露出、伞面罩着头，都跟着头顶走。
        let pen = OutfitPen(body: body, anchor: .head)
        switch prop {
        case .sword:
            var blade = Path()
            blade.move(to: pen.p(-40, 18))
            blade.addLine(to: pen.p(-100, -60))
            context.stroke(blade, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(7), lineCap: .round))
            var guardBar = Path()
            guardBar.move(to: pen.p(-84, -58))
            guardBar.addLine(to: pen.p(-102, -44))
            context.stroke(guardBar, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(7), lineCap: .round))
            var tassel = Path()
            tassel.move(to: pen.p(-108, -72))
            tassel.addCurve(to: pen.p(-110, -36), control1: pen.p(-117, -60), control2: pen.p(-119, -46))
            tassel.addCurve(to: pen.p(-108, -72), control1: pen.p(-103, -46), control2: pen.p(-102, -60))
            context.fill(tassel, with: .color(color))
        case .umbrella:
            context.drawLayer { layer in
                tiltUmbrella(&layer, pen)
                var shaft = Path()
                shaft.move(to: pen.p(0, -111))
                shaft.addLine(to: pen.p(0, 54))
                shaft.addCurve(to: pen.p(15, 56), control1: pen.p(0, 67), control2: pen.p(15, 67))
                layer.stroke(shaft, with: .color(color), style: StrokeStyle(lineWidth: pen.w(4.5), lineCap: .round))
            }
        case .lantern, .staff, nil:
            break
        }
    }

    /// 画在身体上面的：头饰和身侧的道具。backdrop 是身后的底色，用来在件和身体之间留缝。
    func drawFront(in context: inout GraphicsContext, body: CGRect, ink: Color, backdrop: Color, showsProp: Bool) {
        var pen = OutfitPen(body: body, anchor: .head)

        /// 先用底色描一圈再填色：压在身体上的件和身体之间就有一道缝。
        func outlined(_ path: Path, _ fill: Color, gap: CGFloat = 6) {
            context.stroke(path, with: .color(backdrop), style: StrokeStyle(lineWidth: pen.w(gap), lineJoin: .round))
            context.fill(path, with: .color(fill))
        }

        switch hat {
        case .futou:
            for side in [-1.0, 1.0] {
                var ribbon = Path()
                ribbon.move(to: pen.p(-36 * side, -70))
                ribbon.addCurve(to: pen.p(-96 * side, -38), control1: pen.p(-62 * side, -76), control2: pen.p(-84 * side, -62))
                context.stroke(ribbon, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(8), lineCap: .round))
            }
            outlined(pen.ellipse(0, -90, 21, 15), ink)
            var cap = Path()
            cap.move(to: pen.p(-50, -40))
            cap.addCurve(to: pen.p(0, -86), control1: pen.p(-53, -70), control2: pen.p(-30, -86))
            cap.addCurve(to: pen.p(50, -40), control1: pen.p(30, -86), control2: pen.p(53, -70))
            cap.addCurve(to: pen.p(-50, -40), control1: pen.p(28, -34), control2: pen.p(-28, -34))
            outlined(cap, ink)
        case .douli:
            var hat = Path()
            hat.move(to: pen.p(-108, -36))
            hat.addQuadCurve(to: pen.p(0, -96), control: pen.p(-46, -62))
            hat.addQuadCurve(to: pen.p(108, -36), control: pen.p(46, -62))
            hat.addQuadCurve(to: pen.p(-108, -36), control: pen.p(0, -24))
            outlined(hat, ink)
        case .wizard:
            outlined(pen.ellipse(0, -56, 66, 11), ink)
            var cone = Path()
            cone.move(to: pen.p(-38, -60))
            cone.addCurve(to: pen.p(34, -150), control1: pen.p(-30, -104), control2: pen.p(-4, -136))
            cone.addCurve(to: pen.p(38, -60), control1: pen.p(20, -120), control2: pen.p(30, -92))
            cone.closeSubpath()
            outlined(cone, ink)
        case .lure:
            context.fill(pen.ellipse(76, -102, 30, 30), with: .color(color.opacity(0.16)))
            var stalk = Path()
            stalk.move(to: pen.p(4, -57))
            stalk.addCurve(to: pen.p(68, -108), control1: pen.p(8, -98), control2: pen.p(44, -122))
            context.stroke(stalk, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(7), lineCap: .round))
            context.fill(pen.ellipse(76, -102, 13, 13), with: .color(color))
        case nil:
            break
        }

        guard showsProp else { return }
        // 兔子灯、法杖提在身侧，跟着脚底走；伞还是跟着头。
        if prop != .umbrella { pen = OutfitPen(body: body, anchor: .feet) }
        switch prop {
        case .lantern:
            context.fill(pen.ellipse(100, 40, 32, 32), with: .color(color.opacity(0.16)))
            var handle = Path()
            handle.move(to: pen.p(66, 20))
            handle.addCurve(to: pen.p(98, 26), control1: pen.p(80, 12), control2: pen.p(92, 14))
            context.stroke(handle, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(5), lineCap: .round))
            context.fill(pen.ellipse(91, 24, 5.5, 12, rotation: -16), with: .color(color))
            context.fill(pen.ellipse(107, 23, 5.5, 12, rotation: 14), with: .color(color))
            context.fill(pen.ellipse(99, 42, 23, 17), with: .color(color))
        case .umbrella:
            context.drawLayer { layer in
                tiltUmbrella(&layer, pen)
                var canopy = Path()
                canopy.move(to: pen.p(-94, -62))
                canopy.addQuadCurve(to: pen.p(94, -62), control: pen.p(0, -160))
                canopy.closeSubpath()
                layer.fill(canopy, with: .color(color.opacity(0.18)))
                layer.stroke(canopy, with: .color(color), style: StrokeStyle(lineWidth: pen.w(3), lineJoin: .round))
            }
        case .staff:
            context.fill(pen.ellipse(113, -76, 26, 26), with: .color(color.opacity(0.16)))
            var pole = Path()
            pole.move(to: pen.p(100, 58))
            pole.addLine(to: pen.p(112, -64))
            context.stroke(pole, with: .color(ink), style: StrokeStyle(lineWidth: pen.w(6), lineCap: .round))
            context.fill(pen.ellipse(113, -76, 11, 11), with: .color(color))
        case .sword, nil:
            break
        }
    }

    /// 伞绕着脚下往左歪 14 度，再整把往右挪 50，伞杆和伞面用同一个变换。
    private func tiltUmbrella(_ layer: inout GraphicsContext, _ pen: OutfitPen) {
        let pivot = pen.p(0, 60)
        layer.translateBy(x: pen.w(50) + pivot.x, y: pivot.y)
        layer.rotate(by: .degrees(-14))
        layer.translateBy(x: -pivot.x, y: -pivot.y)
    }
}

#Preview("Sofy 装扮") {
    let looks: [(String, SofyOutfit)] = [
        ("上元夜", SofyOutfit(hat: .futou, prop: .lantern, color: Color(light: 0xDD5B32, dark: 0xE27A58))),
        ("江湖夜雨", SofyOutfit(hat: .douli, prop: .sword, color: Color(light: 0xB5562F, dark: 0xC27554))),
        ("深海", SofyOutfit(hat: .lure, color: Color(light: 0x2AA7B8, dark: 0x4DB5C3))),
        ("霓虹城", SofyOutfit(prop: .umbrella, color: Color(light: 0xE2367C, dark: 0xE65792))),
        ("奇幻", SofyOutfit(hat: .wizard, prop: .staff, color: Color(light: 0x4B3F8F, dark: 0x6A5FA0))),
    ]
    ScrollView {
        VStack(spacing: 28) {
            ForEach(looks, id: \.0) { name, outfit in
                HStack(spacing: 24) {
                    SofyView(mood: .idle, outfit: outfit, backdrop: .canvas).frame(width: 184, height: 164)
                    SofyView(mood: .idle, style: .badge, outfit: outfit, backdrop: .canvas).frame(width: 46, height: 41)
                    Text(name).font(.sofySerif(19))
                }
            }
        }
        .padding()
    }
    .background(Color.canvas)
}
