import SwiftUI

/// 第一次打开、还没说过话时，输入框上方摊开的一手牌。牌上写的是事，不是功能：
/// 「到点叫我睡觉」「下周有面试」，点了把这件事写进输入框，他改一改发出去，Sofy 接着问两三句、约好下一次。
/// 摆哪几张跟着他在引导页选的几类走（StarterDeck）。
/// 牌扇形排开，每张上半截是一块彩纸衬着一张贴纸（和卡片上同一套），下半截白底宋体写名字。
/// 进场时从下面一张张发出来；按住会抬起一点，点了就用。
struct StarterHand: View {
    let cards: [StarterCard]

    private static let cardSize = CGSize(width: 98, height: 128)

    var body: some View {
        GeometryReader { proxy in
            let count = cards.count
            // 牌之间只压一点边：每张的名字和贴纸都要完整露出来。屏幕宽就散开一点，最多隔 104。
            let spread = min(104, (proxy.size.width - Self.cardSize.width - 20) / CGFloat(max(count - 1, 1)))
            ZStack {
                ForEach(Array(cards.enumerated()), id: \.element.id) { index, card in
                    let center = CGFloat(count - 1) / 2
                    let position = CGFloat(index) - center
                    StarterCardButton(card: card, order: index)
                        .frame(width: Self.cardSize.width, height: Self.cardSize.height)
                        .rotationEffect(.degrees(Double(position) * 4), anchor: .bottom)
                        .offset(x: position * spread, y: abs(position) * abs(position) * 4)
                        .zIndex(Double(index))
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .bottom)
        }
        .frame(height: Self.cardSize.height + 16)
    }
}

struct StarterCard: Identifiable {
    let id: String
    /// 上半截彩纸上的黏土物件（开场的牌一律用物件库里的黏土物件，不混便签、徽章）。
    let object: ClayObject
    let title: String
    /// 上半截彩纸的颜色。
    let tint: Color
    let action: () -> Void
}

private struct StarterCardButton: View {
    let card: StarterCard
    let order: Int
    @State private var dealt = false

    var body: some View {
        Button(action: card.action) {
            VStack(spacing: 0) {
                ZStack {
                    card.tint
                    ClayObjectView(object: card.object, size: 88)
                }
                .frame(height: 84)
                .clipShape(UnevenRoundedRectangle(topLeadingRadius: Radius.starterArt, topTrailingRadius: Radius.starterArt, style: .continuous))
                Text(card.title)
                    .sofyText(.faceTitleSmall)
                    // 别的语言名字长：最多两行，再挤就缩一点。
                    .lineLimit(2)
                    .minimumScaleFactor(0.7)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 4)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .padding(4)
            .background {
                RoundedRectangle(cornerRadius: Radius.starter, style: .continuous)
                    .fill(Color.card)
                    .shadow(color: .black.opacity(0.06), radius: 1, y: 1)
                    .shadow(color: .black.opacity(0.12), radius: 14, y: 10)
            }
            .contentShape(.rect(cornerRadius: Radius.starter, style: .continuous))
        }
        .buttonStyle(LiftStyle())
        .accessibilityLabel(card.title)
        .offset(y: dealt ? 0 : 220)
        .rotationEffect(.degrees(dealt ? 0 : -10), anchor: .bottom)
        .onAppear {
            withAnimation(Motion.heavy.delay(0.12 + Double(order) * 0.07)) { dealt = true }
        }
    }
}

/// 按住时牌抬起一点、放大一点，像从扇子里抽出来。
private struct LiftStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 1.05 : 1, anchor: .bottom)
            .offset(y: configuration.isPressed ? -14 : 0)
            .animation(Motion.pop, value: configuration.isPressed)
    }
}

#Preview("一手牌") {
    VStack {
        Spacer()
        StarterHand(cards: StarterDeck.cards(focuses: ["money", "health"]) { _ in })
        .padding(.horizontal, 12)
    }
    .background(Color.canvas)
}
