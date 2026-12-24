import SwiftUI
import SofyWire

/// 故事页冷启动时的一叠剧本牌（WorldHub 用）：
/// 顶上一张完整露出，后面两张错开一点角度压着；左右甩走顶上那张，它插回最底下；点一下就用它。
/// 牌是白底墨字的实物，和气泡、玻璃件区分开，但不带颜色（世界的颜色只在主持人身上）。
struct DeckCard: Identifiable {
    /// 牌面中间的主角：用这样道具真实的样子做预览，而不是一个图标。
    enum Face {
        /// 新故事里的剧本：主持人站在牌面中间。
        case world(WireHost)
    }

    let id: String
    let face: Face
    let title: String
    let line: String
    let action: () -> Void
}

struct CardDeck: View {
    let cards: [DeckCard]
    /// 牌的顺序（id），甩走的插到最后。新来的牌接在后面。
    @State private var order: [String] = []
    @State private var drag: CGSize = .zero
    /// 他动过这叠牌之后，后到的牌（比如存档取回来了）接到最后；没动过就按给的顺序重排。
    @State private var touched = false

    private static let size = CGSize(width: 248, height: 296)
    /// 甩过这个距离就算甩走。
    private static let throwDistance: CGFloat = 90

    private var stacked: [DeckCard] {
        let known = order.compactMap { id in cards.first { $0.id == id } }
        let fresh = cards.filter { !order.contains($0.id) }
        return known + fresh
    }

    var body: some View {
        let visible = Array(stacked.prefix(3).enumerated())
        ZStack {
            ForEach(visible.reversed(), id: \.element.id) { depth, card in
                CardFace(card: card, showsHero: depth == 0)
                    .frame(width: Self.size.width, height: Self.size.height)
                    .scaleEffect(1 - CGFloat(depth) * 0.05, anchor: .bottom)
                    .rotationEffect(.degrees(depth == 0 ? Double(drag.width / 18) : (depth == 1 ? -4 : 5)), anchor: .bottom)
                    .offset(x: depth == 0 ? drag.width : (depth == 1 ? -10 : 12),
                            y: depth == 0 ? drag.height * 0.2 : -CGFloat(depth) * 12)
                    .allowsHitTesting(depth == 0)
                    .onTapGesture { card.action() }
                    .gesture(depth == 0 ? throwGesture(card) : nil)
                    .accessibilityAddTraits(depth == 0 ? .isButton : [])
                    .accessibilityHidden(depth != 0)
            }
        }
        .frame(height: Self.size.height + 28, alignment: .bottom)
        .frame(maxWidth: .infinity)
        .haptic(.select, trigger: order.first)
        .onAppear { order = cards.map(\.id) }
        .onChange(of: cards.map(\.id)) { _, ids in if !touched { order = ids } }
        .accessibilityAction(named: "下一张") { putBack(stacked.first) }
    }

    private func throwGesture(_ card: DeckCard) -> some Gesture {
        DragGesture(minimumDistance: 8)
            .onChanged { drag = $0.translation }
            .onEnded { value in
                guard abs(value.translation.width) > Self.throwDistance else {
                    withAnimation(Motion.pop) { drag = .zero }
                    return
                }
                let direction: CGFloat = value.translation.width > 0 ? 1 : -1
                withAnimation(Motion.exit) { drag = CGSize(width: direction * 420, height: value.translation.height) }
                Task {
                    try? await Task.sleep(for: .milliseconds(180))
                    var instant = Transaction()
                    instant.disablesAnimations = true
                    withTransaction(instant) { drag = .zero }
                    withAnimation(Motion.heavy) { putBack(card) }
                }
            }
    }

    private func putBack(_ card: DeckCard?) {
        guard let card else { return }
        touched = true
        var next = stacked.map(\.id)
        next.removeAll { $0 == card.id }
        next.append(card.id)
        order = next
    }
}

/// 一张牌：中间是主角，底下是名字和一句话。
private struct CardFace: View {
    let card: DeckCard
    /// 压在下面的牌只露出边，不画主角：主持人是逐帧动画，三张一起画太费。
    var showsHero = true

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            if showsHero {
                hero
                    .frame(maxWidth: .infinity)
            }
            Spacer(minLength: 0)
            Text(card.title)
                .sofyText(.pageTitle)
                .lineLimit(1)
            Text(card.line)
                .sofyText(.caption)
                .lineLimit(2, reservesSpace: true)
                .padding(.top, Space.pair)
        }
        .padding(Space.card)
        // 阴影只投在不动的底板上，主持人每一帧动的时候不用重算阴影。
        .background {
            RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                .fill(Color.card)
                .shadow(color: .black.opacity(0.08), radius: 1, y: 1)
                .shadow(color: .black.opacity(0.12), radius: 22, y: 14)
        }
        .contentShape(.rect(cornerRadius: Radius.card, style: .continuous))
    }

    @ViewBuilder
    private var hero: some View {
        switch card.face {
        case .world(let wire):
            let host = HostCharacter(wire: wire)
            WorldFigure(host: host)
                .frame(width: 128)
        }
    }
}
