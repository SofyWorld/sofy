import SwiftUI
import SofyCore

/// 回顾：一页一枚成就，右边竖着一条时间轴，一个点一页，上下滑翻页。不写日期、不贴徽章。
/// 一页就是这枚成就的详情：大卡、Sofy 的一句话、相关卡片。
struct ReviewView: View {
    let review: ReviewStore
    let open: (ThingCard, MainDrawer.Tab) -> Void
    /// 现在停在哪一页：只跟这一页有关，不进 store。
    @State private var current: String?

    var body: some View {
        let cards = review.cards
        if cards.isEmpty {
            ScrollView {
                // 线上空态的样子（HubEmptyState）：一件黏土物件、一句宋体大字。回顾还没有按钮可给：成就只能做出来。
                HubEmptyState(headline: String(localized: "review.empty", defaultValue: "做成一件事，这里就多一枚", comment: "回顾里还没有成就时中间那一句"),
                              line: String(localized: "review.empty.line", defaultValue: "做完的事、攒满的数、连着好多天，都会留在这里", comment: "回顾空着时大字下面那行灰字：哪些事会留在回顾里")) {
                    StageSticker(order: 0, angle: -6) { ClayObjectView(object: .gift, size: 96) }
                }
            }
            .contentMargins(.horizontal, PageLayout.margin, for: .scrollContent)
        } else {
            HStack(spacing: 0) {
                pages(cards)
                timeline(cards)
            }
            .onAppear { if current == nil { current = cards.first?.id } }
        }
    }

    private func pages(_ cards: [ThingCard]) -> some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
                ForEach(cards) { card in
                    ReviewPage(card: card, related: review.related(to: card)) { open($0, .review) }
                        .containerRelativeFrame(.vertical)
                        .id(card.id)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $current)
        .scrollIndicators(.hidden)
    }

    /// 右边的时间轴：一个点一页，停着的那页的点是实心长条。点一下跳过去。
    private func timeline(_ cards: [ThingCard]) -> some View {
        VStack(spacing: Space.row) {
            ForEach(cards) { card in
                let on = card.id == current
                Button { withAnimation(Motion.move) { current = card.id } } label: {
                    Capsule()
                        .fill(on ? Color.ink : Color.fillRegular)
                        .frame(width: Space.pair + 2, height: on ? Space.card : Space.pair + 2)
                        .frame(width: Control.chip, height: Space.card)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(card.title)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .frame(maxHeight: .infinity)
        .overlay {
            Rectangle().fill(Color.line).frame(width: 0.5).allowsHitTesting(false).zIndex(-1)
        }
        .padding(.trailing, Space.inline)
        .animation(Motion.small, value: current)
    }
}

/// 一枚成就的那一页。
private struct ReviewPage: View {
    let card: ThingCard
    let related: [ThingCard]
    let onOpen: (ThingCard) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.card) {
            ThingCardView(card: card, scale: .large)
            if let quote = card.quote {
                Text(quote).sofyText(.headline)
            }
            if !related.isEmpty {
                RelatedThings(cards: related, onOpen: onOpen)
            }
            Spacer(minLength: 0)
        }
        .padding(.leading, PageLayout.margin)
        .padding(.top, Space.card)
    }
}

/// 详情和回顾尾部的「相关卡片」：一排小方卡，横着滑。
struct RelatedThings: View {
    let cards: [ThingCard]
    let onOpen: (ThingCard) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            Text(String(localized: "thing.related", defaultValue: "相关卡片", comment: "详情页尾部的小标题：同一个话题的别的事")).sofyText(.eyebrow)
            ScrollView(.horizontal) {
                HStack(spacing: Space.row) {
                    ForEach(cards) { card in
                        ThingCardView(card: card).frame(width: ThingCardMetrics.width)
                            .opensThing { onOpen(card) }
                    }
                }
                // 方卡的高就是宽：回顾一页是整屏高，不定住会被撑成竖条。
                .fixedSize(horizontal: false, vertical: true)
            }
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
        }
    }
}
