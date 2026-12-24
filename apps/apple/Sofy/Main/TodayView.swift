import SwiftUI
import SofyCore

/// 今天：两列方卡。不做左右滑、✕、♥，顶上不写说明；双击置顶，置顶的排最前；点一下进详情。
struct TodayView: View {
    let today: TodayStore
    let open: (ThingCard, MainDrawer.Tab) -> Void
    /// 卡右下角的按钮（和对话里同一套）；返回 true 是当场办完了。
    let act: (ThingCard, ThingAction) -> Bool
    /// 空态的按钮：收起抽屉，打开对话、输入框里写好开头。
    let onStart: (String) -> Void
    /// 长按一张卡选「不想看这类」：收起这张，告诉 Sofy 以后少给这类。
    var onDismiss: ((ThingCard) -> Void)?

    var body: some View {
        let cards = today.cards
        ScrollView {
            if cards.isEmpty {
                if today.shelfArrived {
                    NowEmpty(onStart: onStart)
                } else {
                    SofyWorking(lines: 4) // 第一次装、卡还在路上：先摆骨架（线上一样）
                }
            } else {
                ThingGrid(cards: cards, onOpen: { open($0, .today) }, onPin: { today.togglePin($0.id) }, onAction: act, onDismiss: onDismiss)
                    .animation(Motion.heavy, value: cards.map(\.id))
            }
        }
        .contentMargins(.horizontal, PageLayout.margin, for: .scrollContent)
        .contentMargins(.top, Space.card, for: .scrollContent)
        .contentMargins(.bottom, Space.page, for: .scrollContent)
        .scrollIndicators(.hidden)
    }
}

/// 两张一排的方卡（列宽 × 列宽的正方形），今天、长期展开共用。摆法是线上近期的拼贴（EditionCollage）：像贴纸一样各歪一点、
/// 一张高一点一张低一点（左 2°、右 -1.5°，上下各错 4 点），扫读不吃力。
struct ThingGrid: View {
    let cards: [ThingCard]
    let onOpen: (ThingCard) -> Void
    /// 长按菜单里的「置顶」：给了才有。原来是双击置顶，可有双击，单击就得等系统确认不是双击才进详情，
    /// 点一张卡要顿一下。挪进长按菜单，单击当场进。
    var onPin: ((ThingCard) -> Void)?
    /// 右下角的按钮：点按钮只做按钮的事，点卡其余地方进详情。
    var onAction: ((ThingCard, ThingAction) -> Bool)?
    /// 长按菜单里的「不想看这类」。置顶和它都不给就没有长按菜单。
    var onDismiss: ((ThingCard) -> Void)?

    /// 每一排的歪法：线上一对小方卡是 2° 和 -1.5°；往下几排轮着换个方向，不排成一模一样的格子。
    private static let tilts: [(left: Double, right: Double)] = [(2, -1.5), (-1.5, 2.5), (1.5, -2), (-2, 1.5)]

    /// 懒排：抽屉弹出那一下只排看得见的两三排。原来整列一次排完，还要先按宽 0 排一遍、量到宽再排一遍，
    /// 卡一多主线程就停三四百毫秒，点了像没反应。方卡用 aspectRatio 撑，不用先量宽。
    var body: some View {
        LazyVStack(spacing: Space.card) {
            ForEach(Array(stride(from: 0, to: cards.count, by: 2).enumerated()), id: \.element) { row, start in
                let tilt = Self.tilts[row % Self.tilts.count]
                HStack(alignment: .top, spacing: Space.row) {
                    tile(cards[start], tilt: tilt.left, lift: 4)
                    if start + 1 < cards.count {
                        tile(cards[start + 1], tilt: tilt.right, lift: -4)
                    } else {
                        Color.clear.aspectRatio(1, contentMode: .fit).frame(maxWidth: .infinity)
                    }
                }
            }
        }
        .padding(.top, 6)
        .frame(maxWidth: .infinity)
    }

    #if DEBUG
    /// -flatGrid：卡不歪、不错位（截对照图时按格子裁）。
    private static let flat = ProcessInfo.processInfo.arguments.contains("-flatGrid")
    #else
    private static let flat = false
    #endif

    private func tile(_ card: ThingCard, tilt: Double, lift: CGFloat) -> some View {
        let (tilt, lift) = Self.flat ? (0, 0) : (tilt, lift)
        return ThingCardView(card: card, onAction: onAction.map { act in { act(card, $0) } })
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .aspectRatio(1, contentMode: .fit)
            .contentShape(.rect(cornerRadius: ThingCardMetrics.radius, style: .continuous))
            .modifier(ThingTaps(card: card, onOpen: onOpen, onPin: onPin))
            .contextMenu {
                if let onPin {
                    Button(card.pinTitle,
                           systemImage: card.pinned ? "pin.slash" : "pin") { onPin(card) }
                }
                if let onDismiss, card.dismissKey != nil {
                    Button(String(localized: "不想看这类", comment: "今天的卡长按菜单：收起这张，以后少给这类"), systemImage: "hand.thumbsdown") { onDismiss(card) }
                }
            }
            .rotationEffect(.degrees(tilt))
            .offset(y: lift)
    }
}

/// 点一下进详情：按下去当场缩一下，松手当场推进去，不等任何手势判定（置顶在长按菜单里）。
private struct ThingTaps: ViewModifier {
    let card: ThingCard
    let onOpen: (ThingCard) -> Void
    let onPin: ((ThingCard) -> Void)?

    func body(content: Content) -> some View {
        content.opensThing { onOpen(card) }
            .accessibilityActions {
                if let onPin {
                    Button(card.pinTitle) { onPin(card) }
                }
            }
    }
}

extension ThingCard {
    /// 长按菜单和读屏里置顶那一项的字。
    var pinTitle: String {
        pinned ? String(localized: "取消置顶", comment: "今天的卡长按菜单和读屏动作：把置顶的卡放回去")
               : String(localized: "置顶", comment: "今天的卡长按菜单和读屏动作：把这张卡排到最前")
    }

    /// 能说「不想看这类」的卡：对话、后台来的卡（有 key）。提醒、在追的事不算。
    var dismissKey: String? {
        guard case .card(_, let wire) = source else { return nil }
        return wire.key
    }
}
