import CoreText
import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// 字只从这里取，不在各处写 .system(size:)、sofySerif(数)。分三层：
/// 原始层是下面这几个具体的字（Font 的静态成员）；语义层是字的角色（TextRole），一次定好字、颜色和行距，界面里写 `.sofyText(.caption)`；
/// 组件层的尺寸（卡面大字、图里的标注）也在这里起名字。中文不用粗体（苹方的粗体发闷），最重到半粗。
/// 系统字都基于系统的文字样式，跟着"动态字体"一起放大缩小。最小 14，只有图里的标注是 11。
extension Font {
    // MARK: 宋体（思源宋体 Black 配 New York heavy，一个字重）

    /// 刊头：空态、欢迎页、订阅页那一句大字。
    static var display: Font { .sofySerif(34, relativeTo: .largeTitle) }
    /// 页面标题：整页标题、详情页、模块页。
    static var pageTitle: Font { .sofySerif(28, relativeTo: .title) }
    /// 卡片标题：卡片骨架、一期的开头一句。
    static var cardHeadline: Font { .sofySerif(20, relativeTo: .title3) }
    /// 方块里的名字。
    static var cardTile: Font { .sofySerif(18, relativeTo: .headline) }
    /// 卡面上的标题：横卡 17。
    static var faceTitle: Font { .sofySerif(17, relativeTo: .headline) }
    /// 卡面上的标题：方块卡 15。
    static var faceTitleSmall: Font { .sofySerif(15, relativeTo: .subheadline) }
    /// 关键数字：一张卡唯一的大数。
    static var keyNumber: Font { .sofySerif(44, relativeTo: .largeTitle) }
    /// 顶部胶囊里 Sofy 的名字，当字标用。
    static var sofyWordmark: Font { .sofySerif(18, relativeTo: .headline) }

    // MARK: 系统字

    /// 对话气泡：16，和 bubbleText() 的行距一起用。
    static let chat = Font.callout
    /// 通栏按钮：17 中粗。
    static let buttonLabel = Font.body.weight(.medium)
    /// 正文：15。
    static let body15 = Font.subheadline
    /// 行里的标题、胶囊、按钮上的字：15 中粗。
    static let label15 = Font.subheadline.weight(.medium)
    /// 名字：15 半粗（图里的节点名、行的标题）。
    static let nodeName = Font.subheadline.weight(.semibold)
    /// 全 App 最小的字：14，跟着"动态字体"从脚注那一级缩放（系统的脚注是 13，这里不收 14 以下的字）。
    /// 说明、时间地点、卡面上的条目都是它。
    static let small14 = Font(UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 14)))
    /// 眉：卡面顶上那行小灰字、分组名，14 半粗。
    static let eyebrow = small14.weight(.semibold)
    /// 图里的刻度和标注（柱子下的周几、线两头的日子）：11 半粗，只在图里用。
    static let chartLabel = Font(UIFontMetrics(forTextStyle: .caption2).scaledFont(for: .systemFont(ofSize: 11, weight: .semibold)))

    // MARK: 文章

    /// 文章正文：17，行距放到一倍七上下（TextRole.articleBody）。阅读器里的文件正文还是 16（readingText）。
    static let articleBody = Font.body
    /// 文章开头那一段（导语，先给答案）：19 中粗。
    static let articleLead = Font(UIFontMetrics(forTextStyle: .body).scaledFont(for: .systemFont(ofSize: 19, weight: .medium)))
    /// 文章里单列的那句判断（引语）：20 中粗。不用宋体，粗宋体两三行太压人。
    static let articleQuote = Font.title3.weight(.medium)
    /// 小节的序号「01」和编号列表的号：14 半粗、数字等宽。
    static let articleIndex = small14.weight(.semibold).monospacedDigit()

    /// 法律小字：登录页那句同意、订阅页的扣款说明。全 App 只有这里小于 14。
    static let legal = Font(UIFontMetrics(forTextStyle: .caption1).scaledFont(for: .systemFont(ofSize: 12)))
    /// 输入验证码、配对码：等宽、半粗、大。
    static let codeInput = Font.system(size: 34, weight: .semibold, design: .monospaced)
    /// 表情：长按菜单的那一排、贴在气泡角上的那一个。
    static let emoji = Font.system(size: 24)
    static let emojiBadge = Font.system(size: 15)

    /// 骨架和卡里的小记号（›、勾、播放、放大镜）：SF Symbols 跟着旁边的字定粗细，大小只有这几档。
    static func glyph(_ size: GlyphSize, weight: Font.Weight = .semibold) -> Font { .system(size: size.rawValue, weight: weight) }
}

// MARK: 组件层：卡面上的字

/// 卡面（ComposedCard）上的几种大字，横卡和方块卡各一档；一期里不是主角的卡再小一级（FaceType.quiet）。
enum FaceType {
    /// 主体的大数、钟点。
    static let display = (wide: CGFloat(44), square: CGFloat(34))
    /// 宋体的一句大字（不是数）。
    static let displaySerif = (wide: CGFloat(28), square: CGFloat(22))
    /// 要出示的号码（取件码、座位号）。
    static let code = (wide: CGFloat(40), square: CGFloat(28))
    /// 一句原话当主角。
    static let quote = (wide: CGFloat(20), square: CGFloat(18))
    /// 前后对比里划掉的原值。
    static let was = (wide: CGFloat(22), square: CGFloat(18))
    /// 对阵中间的钟点、比分板的分、几个关键数、两方各自的数。
    static let faceoff: CGFloat = 40
    static let score: CGFloat = 36
    static let figure: CGFloat = 24
    static let side: CGFloat = 24
    /// 票根上的日子、圆章里的大字。
    static let ticket: CGFloat = 15
    static let badge: CGFloat = 21
    /// 一期里不是主角的卡，大字小一级。
    static let quiet: CGFloat = 0.78
}

extension Font {
    /// 大字里夹的中文单位（小时、分、本、天）：比数小，至少 14。
    static func numeralUnit(for size: CGFloat) -> Font { .system(size: max(14, size * 0.34), weight: .semibold) }
    /// 要出示的号码：等宽、最粗。
    static func code(_ size: CGFloat) -> Font { .system(size: size, weight: .black, design: .monospaced) }
    /// 天气卡那块天空里的天气图标：跟着那块天空的高度走，占四成。
    static func skyGlyph(for height: CGFloat) -> Font { .system(size: height * 0.42, weight: .medium) }
}

/// 小记号的几档大小（Font.glyph）。
enum GlyphSize: CGFloat {
    /// 小圆圈里的勾、停止的方块。
    case mini = 9
    /// 卡上的 ›、勾、行尾的箭头。
    case small = 13
    /// 搜索框的放大镜、胶囊和行里的图标。
    case regular = 15
    /// 通栏按钮上的图标（苹果标志、返回）。
    case button = 17
    /// 视频封面上的播放、输入框里的按钮。
    case large = 20
    /// 主控台方块的字形、说话键。
    case xlarge = 22
}

// MARK: 字的角色（语义层）

/// 一段字是什么角色：字、默认颜色、行距一起定。界面里写 `.sofyText(.caption)`，
/// 不再分开写 .font、.foregroundStyle、.lineSpacing。颜色是墨色的第几档（InkLevel），落到哪种颜色由外面的纸定（inkPalette）：
/// 白纸上是墨、第二级、灰，色场上是色场的字色和它的几档透明度。
enum TextRole {
    case display, pageTitle, headline, faceTitle, faceTitleSmall, keyNumber
    case chat, button, body, label, name
    /// 说明：14 灰。
    case caption
    /// 卡面上的条目、事实：14 墨。
    case item
    /// 眉：14 半粗灰。
    case eyebrow
    /// 图里的标注：11 半粗灰。
    case chartLabel
    /// 文章（详情报告）：导语 19 中粗、正文 17、引语 20 中粗，行距都放开。
    case articleLead, articleBody, articleQuote

    var font: Font {
        switch self {
        case .display: .display
        case .pageTitle: .pageTitle
        case .headline: .cardHeadline
        case .faceTitle: .faceTitle
        case .faceTitleSmall: .faceTitleSmall
        case .keyNumber: .keyNumber
        case .chat: .chat
        case .button: .buttonLabel
        case .body: .body15
        case .label: .label15
        case .name: .nodeName
        case .caption, .item: .small14
        case .eyebrow: .eyebrow
        case .chartLabel: .chartLabel
        case .articleLead: .articleLead
        case .articleBody: .articleBody
        case .articleQuote: .articleQuote
        }
    }

    var ink: InkLevel {
        switch self {
        case .caption, .eyebrow, .chartLabel: .tertiary
        default: .primary
        }
    }

    /// 宋体大字行距收紧一点，正文和说明放开一点（气泡 5 是读长段的）。
    var lineSpacing: CGFloat {
        switch self {
        case .articleBody: 10
        case .articleLead: 9
        case .articleQuote: 7
        case .chat: 5
        case .headline, .faceTitle, .faceTitleSmall: 3
        case .body, .caption, .item: 2
        default: 0
        }
    }
}

/// 墨色的三档：字、第二级的字、灰字。
enum InkLevel { case primary, secondary, tertiary }

/// 一张纸上墨色三档各是什么颜色。白纸和页面是 Color.ink、ink2、mute；色场、黑卡由纸自己给（ComposedCard 设进环境）。
struct InkPalette {
    var primary: Color
    var secondary: Color
    var tertiary: Color

    static let page = InkPalette(primary: .ink, secondary: .ink2, tertiary: .mute)

    subscript(level: InkLevel) -> Color {
        switch level {
        case .primary: primary
        case .secondary: secondary
        case .tertiary: tertiary
        }
    }
}

extension EnvironmentValues {
    /// 这张纸上的墨色三档，sofyText 按它上色。
    @Entry var inkPalette: InkPalette = .page
}

private struct SofyText: ViewModifier {
    let role: TextRole
    @Environment(\.inkPalette) private var palette

    func body(content: Content) -> some View {
        content.font(role.font).foregroundStyle(palette[role.ink]).lineSpacing(role.lineSpacing)
    }
}

extension View {
    /// 按字的角色一次设好字、颜色、行距（TextRole）。
    func sofyText(_ role: TextRole) -> some View { modifier(SofyText(role: role)) }
}

// MARK: 衬线

/// 衬线字：英文和数字用苹果的 New York，中日韩文字用思源宋体。
/// 思源宋体自带的拉丁字母是给中文配的，单独看英文偏窄偏硬；New York 是苹果为屏幕做的衬线，和系统字一家。
///
/// 只有一个字重：思源宋体 Black 900 配 New York heavy。
/// 不按字号分粗细：先前 22 以上 Black、20 以下 Bold，同一张卡的标题在对话里（20）和点开后（28）粗细不一样，
/// 一个角色到哪都是同一个字重；小到宋体 Black 撑不住的字（14 以下的标签）就用系统字，不换轻一档的宋体。
///
/// 做法：主字体是思源宋体，但只让它管中日韩文字、假名和全角标点（characterSet 限定），其余的字（英文、数字）回退给 New York。
/// 主字体必须是思源宋体：一行有多高按主字体算。第一版反过来以 New York 为主，中文字比行高高，
/// 包里有简、繁、日、韩四个思源宋体文件，主字体跟着界面语言挑，其余排在后备里（见 SofySerifFace）。
#if os(iOS)
extension UIFont {
    static func sofySerif(_ size: CGFloat, relativeTo style: UIFont.TextStyle? = nil) -> UIFont {
        let newYork = UIFont.systemFont(ofSize: size, weight: .heavy).fontDescriptor.withDesign(.serif)
        let otherFaces = SofySerifFace.fallbacks.map { UIFontDescriptor(name: $0, size: size) }
        // 四个文件都没裁进去的日文汉字落到冬青明朝（系统自带，最粗只有 W6）。
        let mincho = UIFontDescriptor(name: "HiraMinProN-W6", size: size)
        let cascade = [newYork].compactMap { $0 } + otherFaces + [mincho]
        let serif = UIFontDescriptor(name: SofySerifFace.primary, size: size)
            .addingAttributes([.characterSet: SofySerifFace.characters, .cascadeList: cascade])
        let font = UIFont(descriptor: serif, size: size)
        guard let style else { return font }
        return UIFontMetrics(forTextStyle: style).scaledFont(for: font)
    }
}
#endif

/// 包里的四个思源宋体 Black 子集（Sofy/Fonts，SIL 开源字体协议，见 NotoSerifCJK-OFL.txt）：
/// SC 是 GB2312 常用字和假名；TC 是 Big5 常用字（台湾字形）；JP 是 JIS 第一水准全收、第二水准补 SC 没有的；KR 是 KS X 1001 的 2350 个音节和字母。
/// 主字体跟着界面语言（繁中 TC、日文 JP、韩文 KR，其余 SC），同一个字几个文件都有时用这个语言的字形；
/// 主字体没有的字按后备的顺序找，哪个文件有就用哪个。iPhone、小组件、Mac 和网页卡片（card-skill/base.css）是同一套。
enum SofySerifFace {
    static let simplified = "NotoSerifSC-Black"
    static let traditional = "NotoSerifTC-Black"
    static let japanese = "NotoSerifJP-Black"
    static let korean = "NotoSerifKR-Black"

    /// 界面现在用的语言（App 里实际选中的那份翻译），读一次就够：换语言系统会重启 App。
    private static let language: String = (Bundle.main.preferredLocalizations.first ?? Locale.preferredLanguages.first ?? "zh-Hans").lowercased()

    private static var isTraditionalChinese: Bool {
        language.hasPrefix("zh-hant") || ["zh-tw", "zh-hk", "zh-mo"].contains { language.hasPrefix($0) }
    }

    /// 主字体在前，后面是后备，按这个语言里最可能碰到的字排。
    static let order: [String] = {
        if isTraditionalChinese { return [traditional, simplified, japanese, korean] }
        if language.hasPrefix("ja") { return [japanese, simplified, traditional, korean] }
        if language.hasPrefix("ko") { return [korean, simplified, traditional, japanese] }
        return [simplified, traditional, japanese, korean]
    }()
    static var primary: String { order[0] }
    static var fallbacks: [String] { Array(order.dropFirst()) }

    /// 交给宋体的字：中日韩文字、假名、韩文、注音、全角标点和全角符号。
    /// 弯引号、省略号、破折号、间隔号只在中文、日文界面里用宋体的全角字形；英文、西语、韩文界面这几个跟着 New York，
    /// 不然 "What’s" 里的撇号有一个汉字那么宽。
    static let characters: CharacterSet = {
        var set = CharacterSet()
        for range in [0x1100...0x11FF, 0x2E80...0x2FDF, 0x3000...0x30FF, 0x3100...0x31FF, 0x3400...0x4DBF,
                      0x4E00...0x9FFF, 0xA960...0xA97F, 0xAC00...0xD7FF, 0xF900...0xFAFF, 0xFE30...0xFE4F,
                      0xFF00...0xFFEF, 0x20000...0x2FA1F] {
            if let lower = Unicode.Scalar(range.lowerBound), let upper = Unicode.Scalar(range.upperBound) {
                set.insert(charactersIn: lower...upper)
            }
        }
        if language.hasPrefix("zh") || language.hasPrefix("ja") {
            set.insert(charactersIn: "\u{2018}\u{2019}\u{201C}\u{201D}\u{2026}\u{2014}\u{00B7}")
        }
        // 只认主字体里真有的字：四个文件裁得不一样（JP 没有假名、KR 没有汉字），characterSet 里写了而文件里没有的字
        // 会画成方块，不会往后备里找（日文界面「メモリ」整个成了方块）。
        if let primaryFont = CTFontCreateWithName(primary as CFString, 12, nil) as CTFont?,
           CTFontCopyPostScriptName(primaryFont) as String == primary {
            set.formIntersection(CTFontCopyCharacterSet(primaryFont) as CharacterSet)
        }
        return set
    }()
}

extension Font {
    /// 主角的数（时间、步数、还剩几天）：New York 粗体。
    /// 只用在数字上；中文单位用 14 半粗的无衬线跟在后面。
    static func sofyNumeral(_ size: CGFloat) -> Font {
        let descriptor = UIFont.systemFont(ofSize: size, weight: .heavy).fontDescriptor.withDesign(.serif)
        return Font(descriptor.flatMap { UIFont(descriptor: $0, size: size) } ?? .systemFont(ofSize: size, weight: .heavy))
    }

    /// 卡面上的大字、钟点、比分、票根日子：同一套宋体（数字落到 New York heavy），字号按组件给（卡面大字 44 / 34、比分 36……）。
    /// 不跟着动态字体放大：卡面是排好的版，大字已经撑满格子。
    static func numeral(_ size: CGFloat) -> Font {
        #if os(iOS)
        Font(UIFont.sofySerif(size))
        #else
        Font(NSFont.sofySerif(size))
        #endif
    }

    /// 衬线字，见 UIFont.sofySerif。给了文字样式就跟着"动态字体"放大缩小（Mac 没有动态字体，字号就是给的）。
    static func sofySerif(_ size: CGFloat, relativeTo style: Font.TextStyle? = nil) -> Font {
        #if os(iOS)
        Font(UIFont.sofySerif(size, relativeTo: style.map(UIFont.TextStyle.init)))
        #else
        Font(NSFont.sofySerif(size))
        #endif
    }
}

private extension UIFont.TextStyle {
    init(_ style: Font.TextStyle) {
        switch style {
        case .largeTitle: self = .largeTitle
        case .title: self = .title1
        case .title2: self = .title2
        case .title3: self = .title3
        case .headline: self = .headline
        case .subheadline: self = .subheadline
        case .callout: self = .callout
        case .footnote: self = .footnote
        case .caption: self = .caption1
        case .caption2: self = .caption2
        default: self = .body
        }
    }
}

// MARK: 平衡折行

/// 标题按几行一样长折（像网页卡片的 text-wrap: balance，网页已经这么做）：先量给的宽度下要几行，
/// 再找行数不变的最窄宽度，最后一行不会只剩一个字（「RED 进四强，对手要等八强全打完才定」的「定」单独掉到第二行）。
/// 一行放得下的不动。居中的标题这块字居中摆，靠左的靠左摆。
struct BalancedLines: Layout {
    var alignment: HorizontalAlignment = .leading

    struct Cache {
        var width: CGFloat?
        var balanced: CGFloat = 0
    }

    func makeCache(subviews: Subviews) -> Cache { Cache() }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        guard let text = subviews.first else { return .zero }
        guard let width = proposal.width, width.isFinite, width > 0 else { return text.sizeThatFits(proposal) }
        let balanced = balancedWidth(text, width: width, cache: &cache)
        let size = text.sizeThatFits(ProposedViewSize(width: balanced, height: nil))
        // 宽度照外面给的报：居中、靠左都在这块地方里摆，外面的排版不跟着变窄。
        return CGSize(width: width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        guard let text = subviews.first else { return }
        let balanced = balancedWidth(text, width: bounds.width, cache: &cache)
        let x = alignment == .center ? bounds.midX - balanced / 2 : alignment == .trailing ? bounds.maxX - balanced : bounds.minX
        text.place(at: CGPoint(x: x, y: bounds.minY), anchor: .topLeading, proposal: ProposedViewSize(width: balanced, height: bounds.height))
    }

    private func balancedWidth(_ text: LayoutSubview, width: CGFloat, cache: inout Cache) -> CGFloat {
        if cache.width == width { return cache.balanced }
        let target = text.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
        let single = text.sizeThatFits(.unspecified)
        var result = width
        // 一行放得下，或者本来就只有一行高：不用平衡。
        if single.width > width, target > single.height * 1.5 {
            var low = width * 0.45, high = width
            for _ in 0..<9 {
                let mid = (low + high) / 2
                if text.sizeThatFits(ProposedViewSize(width: mid, height: nil)).height > target + 0.5 { low = mid } else { high = mid }
            }
            result = high
        }
        cache.width = width
        cache.balanced = result
        return result
    }
}

extension View {
    /// 几行一样长地折（BalancedLines）：给标题、大字用。
    func balancedLines(_ alignment: HorizontalAlignment = .leading) -> some View {
        BalancedLines(alignment: alignment) { self }
    }
}

// MARK: 组件层的字（从界面里收进来，数值照旧）
// 画在固定大小的格子里的字（卡、小组件、空态样例、水印）不跟动态字体缩放，用 sofySerif(N) / sofyNumeral(N)；新的界面先找上面的角色。
extension Font {
    // 订阅
    /// 换档那排胶囊里的价钱。
    static var planPrice: Font { .sofyNumeral(19) }
    /// 底下一行的价钱。
    static var planRowPrice: Font { .sofyNumeral(20) }
    /// 会员卡上那个大数。
    static var plusCardFigure: Font { .sofyNumeral(40) }

    // 卡面、主控台
    /// 对阵卡两方比分中间的冒号。
    static var scoreColon: Font { .numeral(30) }
    /// 主控台到点的事：色场大字旁边的单位。
    static var deskUnit: Font { .sofySerif(17) }
    /// 「还有几天」那句里的数。
    static var daysLeftNumber: Font { .sofyNumeral(36).monospacedDigit() }
    /// 事卡：色场大字旁边的单位、钟点的上下午。
    static var eventUnit: Font { .sofySerif(20) }
    /// 事卡：连着几天那个数。
    static var streakNumber: Font { .sofyNumeral(28) }
    /// 事卡：做完后右上角的「完成」章。
    static var doneStamp: Font { .sofySerif(17) }
    /// 事卡色场里类型名第一个字的水印。
    static var toneWatermark: Font { .sofySerif(210) }
    /// 主控台「添加一项」那块的标题。
    static var addTileTitle: Font { .sofySerif(16, relativeTo: .headline) }
    /// 行左边的首字方块。
    static var rowInitial: Font { .sofySerif(20) }
    /// 书影音的评分。
    static var ratingNumber: Font { .sofySerif(15) }
    /// 评分的星星，大小跟着那一行。
    static func starGlyph(_ size: CGFloat) -> Font { .system(size: size, weight: .semibold) }
    /// 画在没封面的书上的作者名（是画，不是要读的字）。
    static let coverAuthor = Font.system(size: 8, weight: .medium)
    /// 圆按钮里的 SF Symbol（顶栏）、文件图标里的记号：跟着那块的大小。
    static func roundButtonGlyph(for diameter: CGFloat) -> Font { .system(size: diameter * 0.38, weight: .medium) }
    static func fileGlyph(for size: CGFloat) -> Font { .system(size: size * 0.36, weight: .medium) }

    // 空态的样例（HubEmptyStates）
    static var sampleNumber: Font { .sofyNumeral(36) }
    static var sampleTitle: Font { .sofySerif(17) }
    static var sampleValue: Font { .sofyNumeral(26) }
    static var sampleName: Font { .sofySerif(20) }
    static var sampleWatermark: Font { .sofySerif(72) }

    // 别的页面
    /// 故事封面上世界名第一个字的水印。
    static var worldWatermark: Font { .sofySerif(320) }
    /// 选票根那页的大号码。
    static var ticketNumber: Font { .sofyNumeral(40) }
    /// 开屏短片里的钟点。
    static var filmClock: Font { .sofyNumeral(15) }
    /// 登录验证码的一格。
    static var codeDigit: Font { .numeral(28) }
    /// 开屏的字标。
    static var splashWordmark: Font { .sofySerif(40, relativeTo: .title) }

    // 拍照翻译（Scan）：自成一套的深色页面
    static let scanTitle = Font.system(size: 20, weight: .bold)
    static let dishName = Font.system(size: 23, weight: .bold)
    static let dishOriginal = Font.system(size: 13.5, design: .serif)
    static let dishPrice = Font.system(size: 21, weight: .semibold)
    static let scanCloseGlyph = Font.system(size: 13, weight: .bold)
    /// 给服务员看的那张：只有一句时 36，下面还列着几样时 26。
    static func waiterHeading(alone: Bool) -> Font { .system(size: alone ? 36 : 26, weight: .semibold) }
    static let waiterItem = Font.system(size: 30, weight: .semibold)
    static let waiterCloseGlyph = Font.system(size: 14, weight: .bold)

    // 小组件（系统给的格子很小，字号照系统小组件的习惯）。卡面是 App 画好的图，这里只剩锁屏和空着时的字。
    /// 锁屏长条顶行那句。
    static let widgetLabel = Font.system(size: 13, weight: .semibold)
    /// 锁屏上那张卡的标题。
    static let widgetLead = Font.system(size: 15, weight: .semibold)
    /// 空着时宋体一句：中号、大号 19，小号 15。
    static var widgetTitle: Font { .sofySerif(19) }
    static var widgetTitleSmall: Font { .sofySerif(15) }
}

extension SofySerifFace {
    /// 宋体第一次用到时要解析字体回退链：开屏时在后台先按首页最先用到的两档（顶栏名字 18、整页标题 28）各解析一次，首页第一帧不卡。
    static func warmUp() {
        _ = UIFont.sofySerif(18, relativeTo: .headline)
        _ = UIFont.sofySerif(28, relativeTo: .title1)
    }
}

#if os(macOS)
/// 设计系统的字号是按 iPhone 的文字样式定的（正文 17、次要 15、最小 14）。Mac 上同名样式小一圈（正文 13、subheadline 11），
/// 照搬过来标题反而比底下的说明还小（工具页「到点提醒一件事」11 号、说明 14 号）。
/// 这里在 Mac 上把这些样式接回 iPhone 的字号，共用代码里的 .body、.subheadline 不用改。（从 SofyMac/MacFonts.swift 挪来）
extension Font {
    static let largeTitle = Font.system(size: 34)
    static let title = Font.system(size: 28)
    static let title2 = Font.system(size: 22)
    static let title3 = Font.system(size: 20)
    static let headline = Font.system(size: 17, weight: .semibold)
    static let body = Font.system(size: 17)
    static let callout = Font.system(size: 16)
    static let subheadline = Font.system(size: 15)
    static let footnote = Font.system(size: 14)
    static let caption = Font.system(size: 14)
    static let caption2 = Font.system(size: 14)
}
#endif

// MARK: 组件层：事卡（五层骨架）的字

/// 事卡上的字：按 174 宽的双列卡定，最小 9.5，放不下先缩、再换行，不溢出不截断。
/// 这套是规范给的卡内字号，比全 App 的 14 下限小：只在 ThingCardView 里用。
enum ThingType {
    /// 字最小缩到这么大。
    static let floor: CGFloat = 9.5
    /// 大样式标题里的大数、钟点、倒计时：双列卡和一页一张的卡各一档。
    static let figure = (tile: CGFloat(44), large: CGFloat(60))
    /// 大样式标题的一两行话（衬线）。
    static let words = (tile: CGFloat(20), large: CGFloat(26))
    /// 大数上面那行小字、大数后面的单位。
    static let eyebrow: CGFloat = 12
    static let unit: CGFloat = 15
    /// 小样式标题。
    static let small: CGFloat = 13
    /// 内容里的字：一段话、清单、时间行、事实。
    static let body: CGFloat = 13
    /// 事实里的数。
    static let fact: CGFloat = 17
    /// 左下角那行和右下角按钮上的字。
    static let tag: CGFloat = 11
    static let button: CGFloat = 12

    /// 从 size 缩到最小字号要乘的数。
    static func shrink(from size: CGFloat) -> CGFloat { floor / size }
}

/// 卡片样子里的字（卡片代码规范 library.html 在 174 方卡上的字号）。只在 Sofy/Main/Forms 里用。
enum FormType {
    /// 刻度、星期、两端的小字：最小就是 9.5。
    static let tiny: CGFloat = 9.5
    /// 列表右边的小标签、月历的日子。
    static let note: CGFloat = 10.5
    /// 大数上面的小字、左下角。
    static let lead: CGFloat = 11.5
    /// 一行一条的清单。
    static let item: CGFloat = 12.5
    /// 一句意思、条目的说明。
    static let strong: CGFloat = 13.5
    /// 键值的值、券面倒计时。
    static let value: CGFloat = 15
    /// 条目名。
    static let entry: CGFloat = 16
    /// 小样式标题（衬线）。
    static let title: CGFloat = 18
    /// 环中间的数、几列并排的数。
    static let middle: CGFloat = 22
    /// 一句引语。
    static let quote: CGFloat = 23
    /// 一个词。
    static let word: CGFloat = 25
    /// 号码、钟点。
    static let code: CGFloat = 30
    /// 一句大字。
    static let headline: CGFloat = 34
    /// 渐变刻度上的指数（1.1.7）。
    static let gauge: CGFloat = 38
    /// 排队取号的号码（2.1.12）。
    static let queue: CGFloat = 56
    /// 直播的大比分（4.1.3）。
    static let score: CGFloat = 46
    /// 位置卡的分钟数（6.3.3）。
    static let hero: CGFloat = 64
    /// 券面的面额。
    static let coupon: CGFloat = 64
}

extension Font {
    /// 事卡上的衬线字：标题的大数和一两行话。
    static func thingSerif(_ size: CGFloat) -> Font { .sofySerif(size, relativeTo: .title2) }
    /// 事卡上的系统字。
    static func thingText(_ size: CGFloat, weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight) }
    /// 事卡上的数字：等宽的数位，钟点、比分对得齐。
    static func thingDigits(_ size: CGFloat, weight: Font.Weight = .semibold) -> Font { .system(size: size, weight: weight).monospacedDigit() }
}
