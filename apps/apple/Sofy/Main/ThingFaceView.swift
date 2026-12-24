import SwiftUI
import SofyCore
import SofyWire

/// 画一张卡的五层（ThingFace）：底铺满；标题、内容从上往下排；左下角的话和右下角的按钮或贴纸压在最下面一行。
/// 卡一律是正方形，尺寸、字号都从 ThingCardMetrics、ThingType 取。内容放不下先缩到 9.5、再按剩下的高度减条数（ThingFace.fitted），
/// 卡绝不跟着长高，也不截成省略号。
struct ThingFaceView: View {
    let face: ThingFace
    /// 卡的标题：内容里的物件按它猜是哪件，读屏也读它。
    let title: String
    var scale: ThingCardView.Scale = .tile
    var onAction: ((ThingAction) -> Bool)?
    /// 右下角的按钮点过了：变成办完的样子。
    @State private var done = false

    private var large: Bool { scale == .large }
    /// 券面（2.1.8）左右各咬掉一个半圆，像撕下来的票。
    private var isTicket: Bool { if case .coupon = face.form?.body { true } else { false } }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: ThingCardMetrics.radius, style: .continuous) }

    var body: some View {
        Group {
            if scale == .peek {
                Color.clear.overlay(alignment: .top) { peekObject.padding(.top, ThingCardMetrics.padding) }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                // 外面给多宽，卡就是多宽的正方形；里面的内容按这个边长裁。
                Color.clear
                    .aspectRatio(1, contentMode: .fit)
                    .overlay {
                        GeometryReader { proxy in
                            layers(face.fitted(in: room(side: proxy.size.width)))
                        }
                    }
            }
        }
        .background { ground }
        .clipShape(CardOutline(notched: isTicket), style: FillStyle(eoFill: true))
        .overlay {
            // 白底的卡在浅色页面上靠一道细边分开（墨、蓝、红、照片自己就分得开）。
            if isPaper { shape.strokeBorder(Color.divider, lineWidth: 0.5) }
        }
        .environment(\.thingInk, ink)
        .environment(\.thingOnDark, !isPaper)
        .environment(\.thingPaper, paper)
        .environment(\.thingAccent, accent)
        .environment(\.thingObjectBare, objectBare)
    }

    /// 卡角物件不带白边：只有红、蓝底上带（ThingGround.objectNeedsEdge）。
    private var objectBare: Bool {
        if case .color(let ground) = face.ground { !ground.objectNeedsEdge } else { true }
    }

    // MARK: 底

    /// 白纸：白底，和完整显示的图（图表、截图）的留白纸。
    private var isPaper: Bool {
        switch face.ground {
        case .color(let ground): ground == .paper
        case .picture: true
        case .photo: false
        }
    }

    /// 底上的字色：照片上一律白字（底下压一层暗渐变），色底按底色。
    private var ink: Color {
        switch face.ground {
        case .color(let ground): ground.onFill
        case .photo: ThingGround.photoPalette.onFill
        case .picture: Color.inkOnWhite
        }
    }

    /// 卡里那一处红：底已经是红的，里面要红的地方改用底上的字色（一张卡只许一处红）。
    private var accent: Color {
        if case .color(let ground) = face.ground, ground.isRed { ink } else { ThingGround.cadmium.fill }
    }

    /// 底本身的颜色：按钮反过来用它做字。照片按黑卡算。
    private var paper: Color {
        switch face.ground {
        case .color(let ground): ground.fill
        case .photo: ThingGround.photoPalette.fill
        case .picture: Color.white
        }
    }

    @ViewBuilder private var ground: some View {
        switch face.ground {
        case .color(let ground):
            ground.fill
        case .photo(let src):
            ZStack {
                ThingGround.photoPalette.fill
                // 视频的封面由样子自己画在标题下面（ClipForm），底只铺深色。
                if face.form?.id != "4.1.2", let url = WireCard.mediaURLs([src]).first {
                    // 照片不再虚：后端只给字压在上面的格子挑干净的照片（截图、表格、PNG 示意图不收，slots.ts SlotShape.clean），
                    // 虚一层反而让整张卡糊成一片灰、像没加载出来。
                    CollageImage(url: url)
                }
                scrim
            }
        case .picture:
            // 图表、截图、示意图、文档：白纸，图由样子完整显示在标题下面（PhotoForm）。
            // 纸深色模式也是白的：示意图多是透明底的黑线，铺在深色卡上看不见。
            Color.white
        }
    }

    /// 要完整显示的那张图（ground 是 picture），交给样子画在标题下面。
    private var picture: String? { if case .picture(let src) = face.ground { src } else { nil } }

    /// 照片上的那层暗：左上角的大标题压在照片上，照片本身常是带字的截图（新闻头图、早报封面），整片压到看不清它的字，
    /// 我们的标题才读得出。
    @ViewBuilder private var scrim: some View {
        if face.form?.id == "4.1.2" {
            // 视频的封面画在标题下面（ClipForm），底只是深色，不用压。
            Color.clear
        } else {
            ThingGround.photoPalette.fill.opacity(Fill.photoScrimBottom)
        }
    }

    // MARK: 从上往下

    private func room(side: CGFloat) -> ThingFace.Room {
        ThingFace.Room(side: side, padding: ThingCardMetrics.padding, gap: ThingCardMetrics.gap, line: ThingCardMetrics.line,
                       body: ThingType.body, floor: ThingType.floor,
                       words: large ? ThingType.words.large : ThingType.words.tile,
                       fact: ThingType.fact, tag: ThingType.tag, footer: max(ThingCardMetrics.button, ThingCardMetrics.sticker),
                       object: large ? ThingCardMetrics.object.large : ThingCardMetrics.object.tile, meter: ThingCardMetrics.meter,
                       item: FormMetrics.stepDot, quote: FormType.quote, quoteMax: large ? ThingType.figure.large : ThingType.figure.tile)
    }

    @ViewBuilder private func layers(_ fitted: ThingFace.Fitted) -> some View {
        if let form = fitted.face.form {
            // 有样子的卡：标题、内容、最下面一行都由样子排（Forms/），点按也在里面。
            FormCardView(form: form, context: FormContext(title: fitted.face.title, why: face.why?.text, corner: fitted.face.corner,
                                                          onAction: onAction, large: large, name: title, note: fitted.face.note))
                .environment(\.formQuoteSize, fitted.quoteSize.map { CGFloat($0) })
                .environment(\.thingPicture, picture)
                .padding(ThingCardMetrics.padding)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            plainLayers(fitted)
        }
    }

    private func plainLayers(_ fitted: ThingFace.Fitted) -> some View {
        VStack(alignment: .leading, spacing: ThingCardMetrics.gap) {
            ThingTitleView(title: fitted.face.title, large: large)
            ForEach(Array(fitted.face.content.enumerated()), id: \.offset) { _, block in
                ThingContentView(content: block, title: title, large: large)
            }
            Spacer(minLength: 0)
            footer(fitted.face)
        }
        .environment(\.thingBody, fitted.body)
        .padding(ThingCardMetrics.padding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// 最下面一行：左下角为什么今天给你看，右下角按钮或贴纸（只放一样）。两样都没有就不占这一行。
    @ViewBuilder private func footer(_ face: ThingFace) -> some View {
        if face.why != nil || face.corner != .none {
            HStack(alignment: .bottom, spacing: ThingCardMetrics.gap) {
                if let why = face.why {
                    Text(why.text)
                        .font(.thingText(ThingType.tag, weight: .medium))
                        .thingInk(.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: ThingType.tag))
                        .layoutPriority(1)
                }
                Spacer(minLength: 0)
                corner(face)
            }
        }
    }

    @ViewBuilder private func corner(_ face: ThingFace) -> some View {
        switch face.corner {
        case .action(let action):
            ThingCornerButton(title: done ? String(localized: "办好了", comment: "事卡右下角的按钮点过以后：事办完了") : action.title,
                              done: done, enabled: onAction != nil) {
                guard let onAction, !done else { return }
                if onAction(action) { withAnimation(Motion.quick) { done = true } }
            }
        case .sticker(let name):
            if let name = ClayObject.corner(name, title: title) {
                NamedClayObjectView(name: name, size: ThingCardMetrics.sticker, bare: objectBare)
                    .frame(width: ThingCardMetrics.sticker, height: ThingCardMetrics.sticker)
                    .accessibilityHidden(true)
            }
        case .none:
            EmptyView()
        }
    }

    /// 探出文件夹的那一张只摆物件：贴纸、内容里的物件，都没有按标题猜。
    @ViewBuilder private var peekObject: some View {
        let named: String? = switch face.corner {
        case .sticker(let name): name
        default: face.content.lazy.compactMap { if case .object(let name) = $0 { name } else { nil } }.first
        }
        if let name = ClayObject.corner(named, title: title) {
            NamedClayObjectView(name: name, size: ThingCardMetrics.object.tile, bare: objectBare)
                .frame(width: ThingCardMetrics.object.tile, height: ThingCardMetrics.object.tile)
        }
    }
}

/// 卡上的字色由底定，往下传给标题和内容。
extension EnvironmentValues {
    @Entry var thingInk: Color = .primary
    /// 底是深的（黑、蓝、红、照片）：第二级的字只降一档（Fill.secondaryOnDark）。
    @Entry var thingOnDark = false
    @Entry var thingPaper: Color = .clear
    /// 卡里唯一那处红用的颜色（红底的卡上换成字色）。
    @Entry var thingAccent: Color = ThingGround.cadmium.fill
    /// 卡角的黏土物件不带白边（红、蓝底上带，见 ThingGround.objectNeedsEdge）。
    @Entry var thingObjectBare = true
    /// 点这张卡做什么（opensThing 往下传）：卡里挂了按住手势的图拿它接单击，外面的按钮接不到（ChartScrub）。
    @Entry var thingOpen: (() -> Void)?
    /// 内容的字号：放不下时整张卡的内容缩到 9.5（ThingFace.fitted 定）。
    @Entry var thingBody: CGFloat = ThingType.body
    /// 引语铺满时的字号（ThingFace.fitted 按长度算）；nil 用样子自己的。
    @Entry var formQuoteSize: CGFloat?
    /// 要完整显示在标题下面的那张图（图表、截图、示意图）；nil 是没有。
    @Entry var thingPicture: String?
}

/// 卡上字的三档（主要、第二级、第三级）。白纸上照旧：墨色、墨色乘 Fill.soft、乘 Fill.faded；
/// 深底（黑、蓝、红、照片）上主要的字纯白，第二、三级都只降一档（Fill.secondaryOnDark），不半透明发灰。
/// `thingInk` 上字色；`thingFade` 只调透明度、颜色照外面给的（字跟着红、蓝强调色时用）。
extension View {
    func thingInk(_ level: InkLevel) -> some View { modifier(ThingInkLevel(level: level, fadeOnly: false)) }
    func thingFade(_ level: InkLevel) -> some View { modifier(ThingInkLevel(level: level, fadeOnly: true)) }
}

private struct ThingInkLevel: ViewModifier {
    let level: InkLevel
    let fadeOnly: Bool
    @Environment(\.thingInk) private var ink
    @Environment(\.thingOnDark) private var onDark

    func body(content: Content) -> some View {
        let alpha = level.thingAlpha(onDark: onDark)
        if fadeOnly { content.opacity(alpha) } else { content.foregroundStyle(ink.opacity(alpha)) }
    }
}

extension InkLevel {
    /// 事卡上这一档字的透明度（见 thingInk）。
    func thingAlpha(onDark: Bool) -> Double {
        switch self {
        case .primary: 1
        case .secondary: onDark ? Fill.secondaryOnDark : Fill.soft
        case .tertiary: onDark ? Fill.secondaryOnDark : Fill.faded
        }
    }
}

extension ThingFace.Why {
    /// 左下角那句话：替谁追的把人名并进去，不用点号拼。
    var text: String {
        switch self {
        case .said(let text): text
        case .person(let person, let reason):
            String(localized: "thing.why.person", defaultValue: "\(person)\(reason)",
                   comment: "事卡左下角：替谁追的事，人名和今天看到它的原因并成一句自然的话（「妈妈」+「明天出报告」→「妈妈明天出报告」）。要很短，旁边常有按钮")
        case .watching(let person):
            String(localized: "thing.why.watching", defaultValue: "替\(person)盯着",
                   comment: "事卡左下角：替谁追的事，原因放不下时只写替谁在盯着这件事。要很短")
        }
    }
}

// MARK: 标题

/// 左上角的大标题：每张卡都是这一种。
/// 一两行衬线大字；一个数、倒计时、钟点也照这个字号排两行：上一行是它说的事，下一行是数。
struct ThingTitleView: View {
    let title: ThingFace.Title
    let large: Bool
    /// 最多几行；放不下先缩字，不往下挤。
    var maxLines = 2
    @Environment(\.thingInk) private var ink

    private var size: CGFloat { large ? ThingType.words.large : ThingType.words.tile }

    var body: some View {
        switch title {
        case .figure(let eyebrow, let value, let unit):
            figure(eyebrow: eyebrow, value: [value, unit].compactMap(Self.shown).joined(separator: " "))
        case .countdown(let eyebrow, let days):
            figure(eyebrow: eyebrow, value: "\(days) " + String(localized: "天", comment: "事卡大字倒计时的单位：43 天"))
        case .time(let eyebrow, let at):
            figure(eyebrow: eyebrow, value: at.formatted(Date.FormatStyle().hour(.twoDigits(amPM: .omitted)).minute(.twoDigits)))
        case .words(let text):
            line(text, lines: maxLines)
        }
    }

    private func line(_ text: String, lines: Int) -> some View {
        Text(text)
            .font(.thingSerif(size))
            .foregroundStyle(ink)
            .lineLimit(lines)
            .minimumScaleFactor(ThingType.shrink(from: size))
            .fixedSize(horizontal: false, vertical: true)
            .contentTransition(.numericText())
    }

    /// 上一行说的事（「离考研」），下一行是数（「43 天」）：同一种大字，各一行。
    private func figure(eyebrow: String?, value: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let eyebrow = Self.shown(eyebrow) { line(eyebrow, lines: 1) }
            line(value, lines: 1)
        }
    }

    /// 去掉空白后有字才画。
    private static func shown(_ text: String?) -> String? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text
    }
}

// MARK: 右下角的按钮

/// 右下角的按钮：底上的字色做底、卡的底色做字（反过来一块），点了变成带勾的办完样子。
private struct ThingCornerButton: View {
    let title: String
    let done: Bool
    let enabled: Bool
    let action: () -> Void
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        Button(action: action) {
            HStack(spacing: Space.pair) {
                if done { Image(systemName: "checkmark").font(.glyph(.mini, weight: .bold)) }
                Text(title)
                    .font(.thingText(ThingType.button, weight: .semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(ThingType.shrink(from: ThingType.button))
            }
            .padding(.horizontal, Space.row)
            .frame(height: ThingCardMetrics.button)
            .foregroundStyle(done ? ink : paper)
            .background(Capsule().fill(done ? ink.opacity(Fill.regular) : ink))
        }
        .buttonStyle(PressableStyle())
        .allowsHitTesting(enabled)
        .fixedSize()
    }
}
