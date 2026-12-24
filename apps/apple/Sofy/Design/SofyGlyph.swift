import SwiftUI

/// 界面骨架上的图标（导航、关闭、新建……），设置齿轮粗糙、故事的门看不懂，图标要和整个 App 一个气质。
/// 不再用 SF Symbols，照 Sofy 自己的长相画，四条规则：
/// 1. 图标在玻璃层上，一屏的主角是 Sofy 或内容，所以只用一种墨色（跟着 foregroundStyle 走），不上颜色、不做立体。
/// 2. 和 Sofy 同一种料：实心墨块，细节靠挖空（像 Sofy 的眼睛），不画细线框。
/// 3. 同一套几何：24 格里画，线宽全套只有 2.9，圆头圆角；挖空留缝和圆钮一个尺度。
/// 4. 一眼看懂，不靠比喻：故事是线条画的翻开的书，和主控台的两条线一样轻（实心的书太抢眼）；设置是两根滑杆，不用在小尺寸里挤成一团的齿轮。
/// 新图标照这四条画，加一个 case 就行。
enum SofyGlyph: String, CaseIterable {
    case hub, stories, settings, close, plus, back, more, send, you, copy, share, listen, report

    /// 页面上还在用的 SF Symbols 名字对到这一套，顶栏圆按钮传名字就能换上。
    init?(symbol: String) {
        switch symbol {
        case "line.2.horizontal": self = .hub
        case "door.left.hand.open", "book.pages": self = .stories
        case "gearshape", "slider.horizontal.3": self = .settings
        case "xmark": self = .close
        case "plus": self = .plus
        case "chevron.left": self = .back
        case "ellipsis": self = .more
        case "arrow.up": self = .send
        case "person.text.rectangle": self = .you
        case "doc.on.doc": self = .copy
        case "square.and.arrow.up": self = .share
        case "speaker.wave.2": self = .listen
        case "flag": self = .report
        default: return nil
        }
    }

    /// 实心部分和挖空部分，按顺序画：挖空只挖掉它之前画过的东西。
    fileprivate enum Layer {
        case ink(Path)
        case cut(Path)
    }

    fileprivate static let weight: CGFloat = 2.9

    fileprivate var layers: [Layer] {
        switch self {
        case .hub:
            return [.ink(Self.capsule(3.5, 7.1, 17, 3.2)), .ink(Self.capsule(3.5, 13.7, 10.5, 3.2))]
        case .stories:
            return [.ink(Self.storybook())]
        case .settings:
            return Self.slider(y: 8, knob: 16.4) + Self.slider(y: 16, knob: 7.6)
        case .close:
            return [.ink(Self.line([(6.8, 6.8), (17.2, 17.2)])), .ink(Self.line([(17.2, 6.8), (6.8, 17.2)]))]
        case .plus:
            return [.ink(Self.line([(12, 5.8), (12, 18.2)])), .ink(Self.line([(5.8, 12), (18.2, 12)]))]
        case .back:
            return [.ink(Self.line([(14.4, 5.8), (8.2, 12), (14.4, 18.2)]))]
        case .more:
            return [5.6, 12, 18.4].map { .ink(Self.circle($0, 12, 1.95)) }
        case .send:
            return [.ink(Self.line([(12, 18.6), (12, 6)])), .ink(Self.line([(6.6, 11), (12, 5.6), (17.4, 11)]))]
        case .you:
            var body = Path()
            body.move(to: CGPoint(x: 4.4, y: 19.2))
            body.addCurve(to: CGPoint(x: 12, y: 13.4), control1: CGPoint(x: 4.4, y: 15.5), control2: CGPoint(x: 7.8, y: 13.4))
            body.addCurve(to: CGPoint(x: 19.6, y: 19.2), control1: CGPoint(x: 16.2, y: 13.4), control2: CGPoint(x: 19.6, y: 15.5))
            body.addCurve(to: CGPoint(x: 18.4, y: 20.4), control1: CGPoint(x: 19.6, y: 19.9), control2: CGPoint(x: 19.1, y: 20.4))
            body.addLine(to: CGPoint(x: 5.6, y: 20.4))
            body.addCurve(to: CGPoint(x: 4.4, y: 19.2), control1: CGPoint(x: 4.9, y: 20.4), control2: CGPoint(x: 4.4, y: 19.9))
            body.closeSubpath()
            return [.ink(Self.circle(12, 8.3, 3.9)), .ink(body)]
        case .copy:
            // 两张叠着的纸：后面一张实心，前面一张四周挖出一圈缝压在上面。
            let back = Path(roundedRect: CGRect(x: 8.6, y: 3.4, width: 12, height: 12), cornerRadius: Self.sheetCorner)
            let front = CGRect(x: 3.4, y: 8.6, width: 12, height: 12)
            return [.ink(back), .cut(Path(roundedRect: front.insetBy(dx: -1.7, dy: -1.7), cornerRadius: Self.sheetGapCorner)), .ink(Path(roundedRect: front, cornerRadius: Self.sheetCorner))]
        case .share:
            return [
                .ink(Self.line([(12, 14.2), (12, 3.8)])),
                .ink(Self.line([(8, 7.6), (12, 3.6), (16, 7.6)])),
                .ink(Self.line([(8.4, 10.6), (6.4, 10.6), (5.4, 11.6), (5.4, 19.4), (6.4, 20.4), (17.6, 20.4), (18.6, 19.4), (18.6, 11.6), (17.6, 10.6), (15.6, 10.6)])),
            ]
        case .listen:
            // 实心的喇叭，前面两道声波。
            var cone = Path()
            cone.addLines([CGPoint(x: 3.6, y: 9.4), CGPoint(x: 7.4, y: 9.4), CGPoint(x: 12, y: 5.4), CGPoint(x: 12, y: 18.6), CGPoint(x: 7.4, y: 14.6), CGPoint(x: 3.6, y: 14.6)])
            cone.closeSubpath()
            let rounded = cone.strokedPath(StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
            return [.ink(cone), .ink(rounded), .ink(Self.arc(radius: 3.6, spread: 42)), .ink(Self.arc(radius: 7.4, spread: 46))]
        case .report:
            // 一面小旗：竖杆，杆顶一面燕尾实心旗。
            var flag = Path()
            flag.addLines([CGPoint(x: 6.4, y: 4.2), CGPoint(x: 18.6, y: 4.2), CGPoint(x: 15.4, y: 8.6), CGPoint(x: 18.6, y: 13), CGPoint(x: 6.4, y: 13)])
            flag.closeSubpath()
            let rounded = flag.strokedPath(StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
            return [.ink(Self.line([(6.4, 3.6), (6.4, 20.4)])), .ink(flag), .ink(rounded)]
        }
    }

    /// 喇叭前的一道声波：以喇叭口为圆心的一段圆弧。
    private static func arc(radius: CGFloat, spread: Double) -> Path {
        var p = Path()
        p.addArc(center: CGPoint(x: 13, y: 12), radius: radius, startAngle: .degrees(-spread), endAngle: .degrees(spread), clockwise: false)
        return p.strokedPath(StrokeStyle(lineWidth: weight, lineCap: .round))
    }

    /// 「复制」里两张纸的圆角，和前面那张四周挖出的缝的圆角（24 格里的画法）。
    private static let sheetCorner: CGFloat = 3.2
    private static let sheetGapCorner: CGFloat = 4.6

    private static func circle(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path {
        Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2))
    }

    private static func capsule(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> Path {
        Path(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerRadius: h / 2)
    }

    /// 一笔圆头圆角的线，填成实心。
    private static func line(_ points: [(CGFloat, CGFloat)]) -> Path {
        var p = Path()
        p.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
        return p.strokedPath(StrokeStyle(lineWidth: weight, lineCap: .round, lineJoin: .round))
    }

    /// 滑杆：一根横杆，圆钮四周挖出一圈缝，圆钮中间再挖一个小孔。
    private static func slider(y: CGFloat, knob x: CGFloat) -> [Layer] {
        [.ink(capsule(3.3, y - 1.4, 17.4, 2.8)), .cut(circle(x, y, 4.6)), .ink(circle(x, y, 3.6)), .cut(circle(x, y, 1.25))]
    }

    /// 故事：线条画的翻开的书，和左上角两条线一样轻。
    private static func storybook() -> Path {
        var p = Path()
        p.move(to: CGPoint(x: 12, y: 7.2))
        p.addCurve(to: CGPoint(x: 3.9, y: 5.7), control1: CGPoint(x: 9.8, y: 5.6), control2: CGPoint(x: 6.6, y: 5.1))
        p.addLine(to: CGPoint(x: 3.9, y: 18.2))
        p.addCurve(to: CGPoint(x: 12, y: 19.7), control1: CGPoint(x: 6.6, y: 17.6), control2: CGPoint(x: 9.8, y: 18.1))
        p.addCurve(to: CGPoint(x: 20.1, y: 18.2), control1: CGPoint(x: 14.2, y: 18.1), control2: CGPoint(x: 17.4, y: 17.6))
        p.addLine(to: CGPoint(x: 20.1, y: 5.7))
        p.addCurve(to: CGPoint(x: 12, y: 7.2), control1: CGPoint(x: 17.4, y: 5.1), control2: CGPoint(x: 14.2, y: 5.6))
        p.closeSubpath()
        p.move(to: CGPoint(x: 12, y: 7.4))
        p.addLine(to: CGPoint(x: 12, y: 19.4))
        return p.strokedPath(StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
    }
}

/// 画一枚图标，颜色跟着 foregroundStyle。默认 20 点，放在 44 点的玻璃圆按钮里。
struct SofyGlyphView: View {
    let glyph: SofyGlyph
    var size: CGFloat = 20

    init(_ glyph: SofyGlyph, size: CGFloat = 20) {
        self.glyph = glyph
        self.size = size
    }

    var body: some View {
        Canvas { context, canvas in
            let scale = canvas.width / 24
            let transform = CGAffineTransform(scaleX: scale, y: scale)
            for layer in glyph.layers {
                switch layer {
                case .ink(let path):
                    context.blendMode = .normal
                    context.fill(path.applying(transform), with: .foreground)
                case .cut(let path):
                    context.blendMode = .destinationOut
                    context.fill(path.applying(transform), with: .color(.black))
                }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// 工具栏按钮的图标：系统 toolbar 里也用这一套，不用 systemImage。
/// 系统 toolbar 只认图片当图标，给它一个自定义视图就退回只显示文字。
/// 所以先把这枚图标画成模板图片，颜色仍然跟着工具栏走。
struct GlyphLabel: View {
    let title: String
    let glyph: SofyGlyph

    var body: some View {
        Label {
            Text(title)
        } icon: {
            Image(uiImage: glyph.templateImage())
        }
        .labelStyle(.iconOnly)
    }
}

extension Label where Title == Text, Icon == Image {
    /// 菜单里的一项：系统菜单也只认图片，用这一套的模板图。
    @MainActor init(_ title: LocalizedStringKey, glyph: SofyGlyph) {
        self.init { Text(title) } icon: { Image(uiImage: glyph.templateImage()) }
    }
}

extension SofyGlyph {
    @MainActor private static var images: [String: UIImage] = [:]

    /// 画成 20 点的模板图（按 3 倍画），同一枚只画一次。
    @MainActor func templateImage(size: CGFloat = 20) -> UIImage {
        let key = "\(rawValue)-\(size)"
        if let image = Self.images[key] { return image }
        let renderer = ImageRenderer(content: SofyGlyphView(self, size: size).foregroundStyle(Color.black))
        renderer.scale = 3
        let image = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysTemplate)
        Self.images[key] = image
        return image
    }
}

#Preview("全家福") {
    VStack(spacing: 24) {
        ForEach([false, true], id: \.self) { dark in
            HStack(spacing: 12) {
                ForEach(SofyGlyph.allCases, id: \.self) { glyph in
                    SofyGlyphView(glyph)
                        .foregroundStyle(dark ? Color(red: 0.945, green: 0.93, blue: 0.9) : Color(red: 0.11, green: 0.10, blue: 0.094))
                        .frame(width: 44, height: 44)
                        .background(dark ? Color.black.opacity(0.85) : Color.white, in: .circle)
                }
            }
        }
    }
    .padding()
    .background(Color.gray.opacity(0.2))
}
