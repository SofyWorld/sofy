import SwiftUI

/// 一帧 Sofy：扁平的画加一层黏土光影（SofyClay.metal）。动画、形状、装扮都还是 SofyView.draw 画的，
/// 光影只看画出来的样子，所以换了装、换了角色也自动有。
///
/// 画布有自己的三倍高，只露出最上面一截：第一截是扁平的画；第二截是给光影用的位置图，
/// 红色是整个身形糊开（宽，约身体宽度的八分之一），绿色是眼睛糊一点点，蓝色是眼睛本身；
/// 第三截的红色是身形糊得更开（约身体宽度的三分之一），让身体中间也有一个大的隆起，不只边上有起伏。
struct SofyClayFrame: View {
    var frame: SofyFrame
    var style: SofyView.Style
    var ink: Color = .ink
    var costume: SofyCostume?
    var outfit: SofyOutfit?
    var backdrop: Color = .card

    @Environment(\.self) private var environment
    @Environment(\.colorScheme) private var colorScheme

    /// 糊开的半径，单位和 SofyRig 一致（身体宽约 144）。
    private static let bodyBlur: CGFloat = 9
    private static let eyeBlur: CGFloat = 2
    private static let domeBlur: CGFloat = 26

    var body: some View {
        let box = style.viewBox
        // 身体是浅色（深色模式的墨色）时，白眼睛会看不见，改成墨色的珠子。
        let darkEyes: Float = ink.resolve(in: environment).luminance > 0.5 ? 1 : 0
        ZStack {
            if style.showsShadow {
                Canvas { context, size in contactShadow(in: &context, size: size) }
            }
            Bands {
                Canvas { context, canvasSize in
                    let size = CGSize(width: canvasSize.width, height: (canvasSize.height - Bands.gap * 2) / 3)
                    var top = context
                    draw([.figure, .eyes], in: &top, size: size)

                    let unit = min(size.width / box.width, size.height / box.height)
                    let bands: [[(SofyView.Parts, Channel, CGFloat)]] = [
                        [(.figure, .red, Self.bodyBlur), (.eyes, .green, Self.eyeBlur), (.eyes, .blue, 0)],
                        [(.figure, .red, Self.domeBlur)],
                    ]
                    for (index, maps) in bands.enumerated() {
                        var band = context
                        band.translateBy(x: 0, y: CGFloat(index + 1) * (size.height + Bands.gap))
                        band.clip(to: Path(CGRect(origin: .zero, size: size)))
                        band.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.black))
                        band.blendMode = .plusLighter
                        for (parts, channel, blur) in maps {
                            band.drawLayer { layer in
                                layer.addFilter(.colorMatrix(channel.matrix))
                                if blur > 0 { layer.addFilter(.blur(radius: blur * unit)) }
                                draw(parts, in: &layer, size: size)
                            }
                        }
                    }
                }
                .visualEffect { content, proxy in
                    content.layerEffect(
                        ShaderLibrary.sofyClay(.float2(proxy.size), .float2(box.width, box.height), .float(darkEyes),
                                               .float(Bands.gap)),
                        maxSampleOffset: CGSize(width: 0, height: proxy.size.height)
                    )
                }
            }
        }
        .aspectRatio(box.width / box.height, contentMode: .fit)
    }

    /// 坐在地上的那团软影：比扁平版的影子更糊、更暖，蹦起来时变小变淡。
    private func contactShadow(in context: inout GraphicsContext, size: CGSize) {
        let box = style.viewBox
        let unit = min(size.width / box.width, size.height / box.height)
        context.addFilter(.blur(radius: 4 * unit))
        context.translateBy(x: (size.width - box.width * unit) / 2, y: (size.height - box.height * unit) / 2)
        context.scaleBy(x: unit, y: unit)
        context.translateBy(x: -box.minX, y: -box.minY)
        let lift = 1 + frame.hop / 110
        let rx = 60 * lift
        let tone = colorScheme == .dark ? Color.black.opacity(0.55) : Color(red: 0.24, green: 0.2, blue: 0.16).opacity(0.24)
        context.opacity = max(0.3, lift)
        context.fill(Path(ellipseIn: CGRect(x: -rx, y: SofyGeometry.ground - 3, width: rx * 2, height: 9)), with: .color(tone))
    }

    private func draw(_ parts: SofyView.Parts, in context: inout GraphicsContext, size: CGSize) {
        SofyView.draw(frame, style: style, ink: ink, costume: costume, outfit: outfit, backdrop: backdrop,
                      in: &context, size: size, parts: parts)
    }

    /// 位置图的一个颜色通道：画出来的东西不论原本什么颜色，都变成这个通道的纯色，透明度不变。
    private enum Channel {
        case red, green, blue

        var matrix: ColorMatrix {
            var matrix = ColorMatrix()
            matrix.r1 = 0; matrix.g2 = 0; matrix.b3 = 0
            switch self {
            case .red: matrix.r5 = 1
            case .green: matrix.g5 = 1
            case .blue: matrix.b5 = 1
            }
            return matrix
        }
    }
}

/// 让唯一的子视图有自己的三倍高（每截之间隔一道缝），从顶上对齐。多出来的部分不占布局，由 shader 擦成透明。
/// 那道缝让第一截的最后一行像素不会混进下面的黑底，不然身体底下会多出一条灰线。
private struct Bands: Layout {
    static let gap: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading,
                              proposal: ProposedViewSize(width: bounds.width, height: bounds.height * 3 + Self.gap * 2))
    }
}

private extension Color.Resolved {
    var luminance: Float { 0.2126 * linearRed + 0.7152 * linearGreen + 0.0722 * linearBlue }
}
