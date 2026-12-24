import SwiftUI
import SofyWire

// MARK: 行（一个家族）

/// 行只有一个家族：装在圆角 32 的白卡里（HubListCard），三种密度：
/// - 管理（manage，64 高）：左边 40 的字形、名字（15 半粗）、一行说明（14 灰），右边是状态（箭头、勾、开关、小胶囊）。
/// - 浏览（browse，至少 48 高）：一行字（15 中粗），可以带左边的时间那一栏或一件物件、下面一行灰字，右边一句灰字。
/// - 往里走（more，52 高）：一句字（15 中粗），右边灰字和箭头（「添加插件」「之后还有 3 件」）。
/// 危险的事（清空、删号）是管理那一档，名字用红字、不放字形。以前是 HubRow、HubCompactRow、HubMoreRow、NowCardRow、DangerRow 五个，各写各的。
struct SofyRow<Accessory: View>: View {
    enum Density {
        case manage, browse, more

        var height: CGFloat {
            switch self {
            case .manage: HubRowMetrics.manage
            case .browse: HubRowMetrics.compact
            case .more: HubRowMetrics.more
            }
        }
    }

    enum Leading {
        case none
        case glyph(HubGlyph.Face)
        /// Sofy 给这件事配的黏土物件（按名字取，库里没有的去后端要）。
        case object(WireCard.CardObject)
        /// 左边一栏时间（宋体），几行的时间对齐。
        case time(String)
        /// 这件事的真图或兜底的物件（CardPicture）；没有图也占着 40 这一栏，几行的字对齐。
        case picture(CardPicture?)
    }

    var density: Density
    var leading: Leading = .none
    let title: String
    var detail: String?
    /// 右边一句灰字（浏览、往里走）。
    var end: String?
    var dimmed = false
    /// 危险的事：名字红字。
    var danger = false
    @ViewBuilder var accessory: Accessory

    var body: some View {
        HStack(spacing: density == .more ? Space.inline : Space.row) {
            leadingView
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(density == .manage ? .nodeName : .label15)
                    .foregroundStyle(danger ? Color.stickerRed : Color.ink)
                    .opacity(dimmed ? 0.5 : 1)
                    .lineLimit(density == .browse && detail != nil ? 2 : 1)
                if let detail { Text(detail).sofyText(.caption).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let end { Text(end).sofyText(.caption).lineLimit(1) }
            accessory
        }
        .padding(.horizontal, Space.card)
        .padding(.vertical, density == .browse && detail != nil ? Space.row : 0)
        .frame(minHeight: density.height)
        .frame(height: density == .browse && detail != nil ? nil : density.height)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var leadingView: some View {
        switch leading {
        case .none:
            EmptyView()
        case .glyph(let face):
            HubGlyph(face: face).grayscale(dimmed ? 1 : 0).opacity(dimmed ? 0.5 : 1)
        case .object(let object):
            NamedClayObjectView(name: object.name, hint: object.hint, size: HubRowMetrics.glyph).accessibilityHidden(true)
        case .picture(let picture):
            RowPictureView(picture: picture)
        case .time(let time):
            // 至少 64 宽，几行的时间对齐；别的语言写得长（Last night、8:00 PM）就按字撑开，不截。
            Text(time)
                .font(.faceTitleSmall)
                .foregroundStyle(Color.ink)
                .lineLimit(1)
                .fixedSize()
                .frame(minWidth: HubRowMetrics.timeColumn - Space.row, alignment: .leading)
        }
    }
}

extension SofyRow where Accessory == HubChevron {
    /// 管理用的一行，右边是箭头（这一行点不开时箭头自己不画）。
    init(glyph: HubGlyph.Face, title: String, detail: String? = nil, dimmed: Bool = false) {
        self.init(density: .manage, leading: .glyph(glyph), title: title, detail: detail, dimmed: dimmed) { HubChevron() }
    }

    /// 往里走的一行：字、右边灰字和箭头。
    init(more title: String, detail: String? = nil) {
        self.init(density: .more, title: title, end: detail) { HubChevron() }
    }

    /// 一件事一行（近期、兴趣、之前几期）：左边物件，名字和一行灰字，右边箭头（只是记录的不画）。
    init(object: WireCard.CardObject?, title: String, detail: String?, showsChevron: Bool = true) {
        self.init(density: .browse, leading: object.map(Leading.object) ?? .none, title: title, detail: detail) { HubChevron(hidden: !showsChevron) }
    }

    /// 一期里的一件一行：左边是这件事的真图（没有才是物件，见 RowPictures），名字和一行灰字，右边箭头。
    init(picture: CardPicture?, title: String, detail: String?) {
        self.init(density: .browse, leading: .picture(picture), title: title, detail: detail) { HubChevron() }
    }
}

extension SofyRow where Accessory == EmptyView {
    /// 浏览用的一行：一行字，左边可以有时间，右边一句灰字。
    init(text: String, time: String? = nil, end: String? = nil) {
        self.init(density: .browse, leading: time.map(Leading.time) ?? .none, title: text, end: end) { EmptyView() }
    }

    /// 危险的事（清空数据、删除账号）：红字，下面一行说清后果。
    init(danger title: String, detail: String) {
        self.init(density: .manage, title: title, detail: detail, danger: true) { EmptyView() }
    }
}

extension SofyRow {
    /// 管理用的一行，右边自己放状态（勾、开关、小胶囊）。
    init(glyph: HubGlyph.Face, title: String, detail: String? = nil, dimmed: Bool = false, @ViewBuilder accessory: () -> Accessory) {
        self.init(density: .manage, leading: .glyph(glyph), title: title, detail: detail, dimmed: dimmed, accessory: accessory)
    }
}

/// 一组的名字：14 半粗灰字，在离屏幕 40 的线上；右边可以带一个墨色的「全部 5」。
struct HubGroupLabel: View {
    let text: String
    var trailing: String?
    var onTrailing: (() -> Void)?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(text).accessibilityAddTraits(.isHeader)
            Spacer(minLength: Space.inline)
            if let trailing {
                Button(trailing) { onTrailing?() }
                    .buttonStyle(.plain)
                    .foregroundStyle(Color.ink)
            }
        }
        .font(.small14.weight(.semibold))
        .foregroundStyle(Color.mute)
        .padding(.horizontal, PageLayout.outsideInset)
    }
}

/// 一组行的白卡：圆角 32，上下各留 8，行间 0.5 的细线从字的位置起（有字形的行 72，没有的 20）。
struct HubListCard<Content: View>: View {
    /// 细线从左边多远起。
    var separatorInset: CGFloat = HubRowMetrics.glyphSeparator
    @ViewBuilder var content: Content

    var body: some View {
        VStack(spacing: 0) {
            Group(subviews: content) { rows in
                ForEach(rows) { row in
                    row.overlay(alignment: .bottom) {
                        if row.id != rows.last?.id {
                            Hairline().padding(.leading, separatorInset).padding(.trailing, Space.card)
                        }
                    }
                }
            }
        }
        .padding(.vertical, Space.inline)
        .background { CardBackground() }
    }
}

enum HubRowMetrics {
    /// 管理用的行（连接、技能）：64 高，左边 40 的字形。
    static let manage: CGFloat = 64
    /// 浏览用的紧凑行（记忆）：48 高，没有字形，一行字。
    static let compact: CGFloat = 48
    /// 「全部」「添加插件」这种往里走的行：52 高。
    static let more: CGFloat = 52
    static let glyph: CGFloat = 40
    static let glyphSeparator: CGFloat = Space.card + glyph + Space.row
    static let timeColumn: CGFloat = 76
}

/// 行左边 40 的字形：黏土物件是贴纸（不垫底），系统字形是墨色，技能没有物件时是类型色上的一个宋体字。
struct HubGlyph: View {
    enum Face {
        case object(ClayObject)
        case symbol(String)
        /// dimmed 是关着的，浅灰底灰字。
        case letter(String, TaskTone, dimmed: Bool)
    }

    let face: Face

    var body: some View {
        let size = HubRowMetrics.glyph
        Group {
            switch face {
            case .object(let object):
                ClayObjectView(object: object, size: size)
            case .symbol(let symbol):
                Image(systemName: symbol).font(.glyph(.xlarge, weight: .medium)).foregroundStyle(Color.ink)
            case .letter(let text, let tone, let dimmed):
                RoundedRectangle(cornerRadius: Radius.inset, style: .continuous)
                    .fill(dimmed ? AnyShapeStyle(Color.panel) : AnyShapeStyle(tone.field))
                    .overlay {
                        Text(text.prefix(1)).font(.rowInitial).foregroundStyle(dimmed ? Color.mute : tone.onField)
                    }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// 行尾的箭头。这一行点不开时（外面说了 cardOpens = false）不画：箭头是承诺，点了要有东西。
struct HubChevron: View {
    /// 只是一条记录、不能点（之前几期、兴趣）：不画。
    var hidden = false
    @Environment(\.cardOpens) private var opens

    var body: some View {
        if opens, !hidden {
            Image(systemName: "chevron.right")
                .font(.glyph(.small))
                .foregroundStyle(Color.mute.opacity(0.7))
        }
    }
}

/// 行尾的「连上了」：24 的墨色圆，白勾。
struct HubCheck: View {
    var body: some View {
        Circle().fill(Color.ink)
            .frame(width: 24, height: 24)
            .overlay { Image(systemName: "checkmark").font(.glyph(.small, weight: .bold)).foregroundStyle(Color.canvas) }
            .accessibilityLabel("已连接")
    }
}

