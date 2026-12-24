import SwiftUI
import SofyCore
import SofyWire
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: 卡右下角的按钮

/// 事卡右下角的按钮点了做什么：对话、今天、长期都走这一套，各处只给自己那几条路。
/// 回一句话、复制当场办完（按钮变「办好了」）；打开链接、进故事交出去；加日历要在详情里确认，点开详情。
struct ThingActionRoute {
    let reply: (String) -> Void
    let openDetail: () -> Void
    let openURL: (URL) -> Void
    let openWorld: (String) -> Void

    /// 返回 true 是事当场办完了。按钮点了才调，在主线程上（复制要动剪贴板）。
    @MainActor
    func perform(_ action: ThingAction) -> Bool {
        switch action {
        case .calendar:
            openDetail()
            return false
        case .card(let action):
            switch action.verb {
            case .reply:
                reply(action.value ?? action.title)
                return true
            case .copy:
                UIPasteboard.general.string = action.value
                return true
            case .open:
                if let value = action.value, let url = URL(string: value) { openURL(url) }
                return false
            case .world:
                if let value = action.value { openWorld(value) }
                return false
            case .calendar:
                openDetail()
                return false
            }
        }
    }
}

// MARK: AUI 卡片

/// 按卡片数据画一张卡：事卡或者图卡。点了以后做什么由 CardDetail 定：
/// 卡面就是全部的不能点；有折掉的在原地接着往下长，不弹一张放大的同样的卡；只露名字的方块在原地长成整张卡。
/// 卡片一律不弹抽屉。
struct AUICardView: View {
    let card: WireCard
    var context: CardContext = .chat
    var onReply: (String) -> Void = { _ in }
    /// 卡片上的日程加进了手机日历。
    var onEventAdded: () -> Void = {}
    var onOpenWorld: (String) -> Void = { _ in }
    /// 它在对话流里那一条（详情页里加进日历后回写那一条）。
    var itemId: String?
    @Environment(\.openCard) private var openCard
    @Environment(\.openURL) private var openURL
    /// 只露名字的方块在原地长成了整张卡。
    @State private var unfolded = false
    /// 对话里点开的详情页。
    @State private var detail = false
    /// 详情报告（弹出的详情页里也要用）。
    @Environment(\.cardReports) private var reports

    var body: some View {
        Group {
            if card.size == .tile && context.folded && !unfolded {
                // 方块只露名字和一行灰字：有内容才能点，点了在原地长成整张卡。
                if CardDetail.hasMore(card, beyond: .summary) {
                    Button { withAnimation(Motion.morph) { unfolded = true } } label: { AUITileView(card: card).contentShape(.rect) }
                        .buttonStyle(PressableStyle())
                } else {
                    AUITileView(card: card)
                }
            } else if card.holdsToComplete, let face = EventFace(card: card) {
                // 按住完成的事卡：键帽要按住，卡面照原样。
                EventCardView(card: card, face: face, context: context, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
            } else {
                // 别的卡在哪儿都是同一张卡面（WireCard.face）：近期一期、对话、长期、人物页、详情页一个样，点开不变样
                //卡面没放下的接在下面：对话里直接长出来，主控台里点进详情页。
                let face = context == .chat ? Self.chatFace(card.face) : card.face
                let extra = CardDetail.beyondComposed(card, face: face)
                // 点进去看：主控台里往里推进详情页，对话里整页弹出同一张详情页。
                // 带 key 的卡点开都有一篇详情报告，卡面放下了也能点。
                let opens = card.hasReport || !extra.isEmpty
                // 卡面是五层骨架的事卡，主按钮在卡的右下角；
                // 第二个按钮五层里放不下，接在卡下面。
                let thing = ThingCard(card: card, itemId: itemId ?? card.key ?? card.title, pinned: false)
                let rest = Self.actions(card, without: thing.corner)
                VStack(alignment: .leading, spacing: Space.row) {
                    if opens {
                        ThingCardView(card: thing, scale: .large, onAction: perform)
                            .contentShape(.rect)
                            .opensThing { open() }
                    } else {
                        ThingCardView(card: thing, scale: .large, onAction: perform)
                    }
                    if !rest.actions.isEmpty {
                        CardActions(card: rest, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
                    }
                }
                .sheet(isPresented: $detail) {
                    NavigationStack {
                        CardDetailView(card: card, onReply: { text in
                            detail = false
                            onReply(text)
                        }, onEventAdded: onEventAdded, onOpenWorld: { id in
                            detail = false
                            onOpenWorld(id)
                        })
                    }
                    .environment(\.cardReports, reports)
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
                }
            }
        }
        .contentShape(.rect(cornerRadius: Radius.card))
        .contentShape(.contextMenuPreview, .rect(cornerRadius: Radius.card, style: .continuous))
        // 有按住完成的键帽时不给长按菜单：长按是留给键帽的，菜单会把按住抢走。菜单是空的就不弹。
        .contextMenu { if !card.holdsToComplete { MessageMenu(text: card.plainText) } }
    }

    /// 点开卡面：推进详情页
    /// 外面没给推进的路（卡片实验室）才整页弹出。
    private func open() {
        if let openCard { openCard(card, itemId: itemId) } else { detail = true }
    }

    /// 右下角的按钮：和今天、长期同一套（ThingActionRoute）。
    private func perform(_ action: ThingAction) -> Bool {
        ThingActionRoute(reply: onReply, openDetail: open, openURL: { openURL($0) }, openWorld: onOpenWorld).perform(action)
    }

    /// 卡下面接着放的按钮：去掉已经在卡右下角的那个。
    static func actions(_ card: WireCard, without corner: ThingCorner) -> WireCard {
        var rest = card
        if case .action(.card(let shown)) = corner { rest.actions.removeAll { $0.id == shown.id } }
        return rest
    }

    /// 对话里一张卡占满一行、单独一张：方块卡面撑成宽的。纸、马克笔、贴纸由 ComposedCard 按位置的装饰预算管（CardPlacement.chat）。
    static func chatFace(_ layout: ComposedLayout) -> ComposedLayout {
        var face = layout
        if face.size == "square" { face.size = "wide" }
        return face
    }

}

/// 对话里的小卡：只有名字和一行灰字，一屏宽、高度贴着字。
/// 左边 40 的缩略图，右边宋体名字和一行详情。
struct AUITileView: View {
    let card: WireCard

    var body: some View {
        HStack(spacing: Space.row) {
            CardThumbnail(card: card, size: ModuleGrid.glyph)
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(card.title)
                    .font(.cardTile)
                    .foregroundStyle(Color.ink)
                    .lineLimit(2)
                if let detail = card.detail {
                    Text(detail)
                        .sofyText(.caption)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(Space.card)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { CardBackground() }
    }
}

/// 近期里折起来的一张卡：一行，左边 56 的缩略图，右边名字和一行灰字。点开在主控台里往里推进详情页。
struct CollapsedCardRow: View {
    let card: WireCard
    /// 它在对话流里那一条：详情页里加进日历后回写。
    var itemId: String?
    @Environment(\.openCard) private var openCard

    var body: some View {
        // 卡上只有名字和这行灰字：没东西可看，就是一行字，不给箭头、不能点。
        let opens = openCard != nil && CardDetail.interactive(card, beyond: .summary)
        Button { openCard?(card, itemId: itemId) } label: {
            HStack(spacing: Space.row) {
                CardThumbnail(card: card)
                VStack(alignment: .leading, spacing: Space.pair) {
                    Text(card.title)
                        .sofyText(.name)
                        .lineLimit(1)
                    if let line = subtitle {
                        Text(line)
                            .sofyText(.caption)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if opens {
                    Image(systemName: "chevron.right")
                        .font(.glyph(.small))
                        .foregroundStyle(Color.mute)
                }
            }
            .padding(.vertical, Space.inline)
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .disabled(!opens)
        .contextMenu { MessageMenu(text: card.plainText) }
    }

    /// 事卡写「今晚 · 学习  19:30」，图卡写详情或眉。
    private var subtitle: String? {
        if let face = EventFace(card: card) {
            let time = face.unit.map { String(localized: "event.timeWithUnit", defaultValue: "\(face.time)\($0)", comment: "几号加单位：「28日」；不用单位的语言单位是空的") } ?? face.time
            return String(localized: "event.subtitle", defaultValue: "\(face.kicker)  \(time)", comment: "近期一行的灰字：哪天、几点，比如「今晚  19:30」")
        }
        return card.detail ?? CardAnatomy(card: card).eyebrow
    }
}

/// 详情页：主控台里一行、一块点开后往里推进的那一页，大标题，所有内容不折叠，图画大一号。
/// 自己不铺底色、不另起抽屉；推它的那一层给它铺实底（对话里 canvas，主控台里 drawer）：推进来、左滑回去的一路上，
/// 后面那页的卡和字不能从详情底下透出来、和正文叠在一起。
struct CardDetailView: View {
    let card: WireCard
    var onReply: (String) -> Void = { _ in }
    var onEventAdded: () -> Void = {}
    var onOpenWorld: (String) -> Void = { _ in }
    @State private var query = ""

    /// 列表超过 12 条时顶上加搜索框（规范第九节）。
    private var searchable: Bool {
        card.blocks.contains { if case .list(let items) = $0 { items.count > 12 } else { false } }
    }

    /// 搜的时候只筛列表里的条目，别的块不动。
    private func filtered(_ blocks: [WireCardBlock]) -> [WireCardBlock] {
        let needle = query.trimmingCharacters(in: .whitespaces)
        guard !needle.isEmpty else { return blocks }
        return blocks.map { block in
            guard case .list(let items) = block else { return block }
            return .list(items.filter { $0.text.localizedCaseInsensitiveContains(needle) || ($0.detail?.localizedCaseInsensitiveContains(needle) ?? false) })
        }
    }

    var body: some View {
        ScrollView {
            Group {
                if card.holdsToComplete, let face = EventFace(card: card) {
                    EventCardView(card: card, face: face, context: .detail, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
                } else {
                    // 顶上还是外面那张卡面（WireCard.face），标题、图、数都一样，点进来不变样；
                    // 下面只接卡面没放下的。presenting.md「点开」：卡还是那张卡，多出来的接着长。
                    composed(card.face)
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.group)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
    }

    private func composed(_ face: ComposedLayout) -> some View {
        VStack(alignment: .leading, spacing: Space.row) {
            ThingCardView(card: ThingCard(card: card, itemId: card.key ?? card.title, pinned: false), scale: .large)
            if searchable {
                HStack(spacing: Space.inline) {
                    Image(systemName: "magnifyingglass").font(.glyph(.regular, weight: .medium))
                    TextField("搜一搜", text: $query)
                        .font(.subheadline)
                }
                .foregroundStyle(Color.mute)
                .padding(.horizontal, Space.card)
                .frame(height: Control.button)
                .glassSurface(in: .capsule)
            }
            // 卡面下面是这张卡的详情报告；还没要到、写不成时退回卡面没放下的内容块。
            CardReportBody(card: card, fallback: filtered(CardDetail.beyondComposed(card, face: face)), textInset: PageLayout.outsideInset - CardMetrics.padding, onReply: onReply)
                .environment(\.cardImages, card.namedImages(for: face))
            if !card.actions.isEmpty {
                CardActions(card: card, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onOpenWorld)
                    .padding(.horizontal, PageLayout.outsideInset - CardMetrics.padding)
                    .padding(.top, Space.inline)
            }
        }
    }
}
