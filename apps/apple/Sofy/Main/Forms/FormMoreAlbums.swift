import SwiftUI
import SofyCore

// 第七批（二）：拼贴、拼团、卡包、左右滑、分步图、时间推移。

// MARK: 3.2.5 拼贴

/// 四张照片拼成一块（第一列稍宽）。
struct CollageForm: View {
    let items: [CardForm.Snap]
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                let wide = (proxy.size.width - 3) * 0.575, narrow = proxy.size.width - 3 - wide, half = (proxy.size.height - 3) / 2
                ZStack(alignment: .topLeading) {
                    ForEach(Array(items.prefix(4).enumerated()), id: \.offset) { index, item in
                        let left = index % 2 == 0
                        FormPhoto(src: item.image)
                            .frame(width: left ? wide : narrow, height: half)
                            .offset(x: left ? 0 : wide + 3, y: index < 2 ? 0 : half + 3)
                    }
                }
                .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
                .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
            }
            .padding(.top, Space.pair)
            FormFooter(label: state.label, state: state)
                .padding(.top, Space.pair)
        }
    }
}

// MARK: 3.2.6 拼团

/// 一排圆头像：进了的人是头像，还差的是问号空位；下面一行几人成、成了有什么。右下角「叫朋友」打开分享；人数只随真有人进来变。
struct GroupBuyForm: View {
    let group: CardForm.GroupBuy
    let state: FormState
    @State private var shared = false
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 2) {
                ForEach(Array(group.joined.enumerated()), id: \.offset) { _, avatar in
                    FormAvatar(src: avatar).frame(width: FormMetrics.joiner, height: FormMetrics.joiner)
                }
                ForEach(0..<group.missing, id: \.self) { _ in
                    Text("?").font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink.opacity(Fill.strong))
                        .frame(width: FormMetrics.joiner, height: FormMetrics.joiner)
                        .overlay(Circle().strokeBorder(ink.opacity(Fill.strong), lineWidth: 1.5))
                }
            }
            .padding(.top, Space.inline)
            Text(group.terms).font(.thingText(FormType.note, weight: .bold)).thingInk(.tertiary).lineLimit(1).padding(.top, Space.pair + 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                ShareLink(item: group.terms) {
                    Text(shared ? String(localized: "已分享", comment: "卡片右下角的按钮点过：分享出去了") : String(localized: "叫朋友", comment: "拼团右下角：分享给朋友叫他来"))
                        .font(.thingText(ThingType.button, weight: .heavy))
                        .padding(.horizontal, Space.row)
                        .frame(height: ThingCardMetrics.button)
                        .foregroundStyle(shared ? ink : paper)
                        .background(Capsule().fill(shared ? Color.clear : ink))
                        .overlay(Capsule().strokeBorder(ink, lineWidth: shared ? 1.5 : 0))
                }
                .simultaneousGesture(TapGesture().onEnded {
                    withAnimation(Motion.small) {
                        shared = true
                        state.note = group.doneLabel ?? String(localized: "等朋友点开", comment: "拼团分享以后左下角")
                    }
                })
            }
        }
    }
}

// MARK: 3.2.7 卡包

/// 几张卡叠着，只露出上沿，最前面那张露全（该刷的那张，带一行小字）。
struct WalletForm: View {
    let wallet: CardForm.Wallet
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let front = wallet.cards.count - 1
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .top) {
                ForEach(Array(wallet.cards.enumerated()), id: \.offset) { index, card in
                    let order = index == front ? wallet.cards.count : index
                    face(card, front: index == front)
                        .offset(y: CGFloat(order) * FormMetrics.walletStep)
                        .zIndex(Double(order))
                }
            }
            .frame(maxWidth: .infinity, alignment: .top)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func face(_ card: CardForm.WalletCard, front: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text(card.name).font(.thingText(FormType.note, weight: .heavy))
                Spacer(minLength: Space.pair)
                Text(card.detail).font(.thingDigits(FormType.tiny, weight: .bold)).thingFade(.secondary)
            }
            Spacer(minLength: 0)
            if front, let hint = wallet.hint { Text(hint).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary) }
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, Space.inline)
        .padding(.top, 2)
        .padding(.bottom, Space.pair + 2)
        .frame(height: FormMetrics.walletCard)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(color(card.tint)))
        .shadow(color: .black.opacity(Fill.regular), radius: 3, y: -1)
    }

    private func color(_ tint: CardForm.WalletCard.Tint) -> Color {
        switch tint {
        case .black: Color.inkOnWhite
        case .blue: ThingGround.klein.fill
        case .red: accent
        }
    }
}

// MARK: 3.3.1 左右滑

/// 标题下面一块圆角照片，几家店左右滑换一家，名字评分和圆点跟着换。右下角对当前那家导航，左下角写它的话；再点复原。
/// 点照片和点卡别处一样进详情，不换一家。
struct SwipeForm: View {
    let swipe: CardForm.Swipe
    let state: FormState
    private var spots: [CardForm.Spot] { swipe.spots }
    @State private var index = 0
    @State private var opened = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        let spot = spots[index]
        // 标题在卡框左上角；下面一块圆角的照片，左右滑换一家，名字评分和圆点压在照片下沿。
        VStack(alignment: .leading, spacing: 0) {
            FormPhoto(src: spot.image)
                .overlay(LinearGradient(colors: [.clear, .black.opacity(Fill.faded)], startPoint: .center, endPoint: .bottom))
                .overlay(alignment: .bottom) {
                    HStack(spacing: Space.pair) {
                        Text(spot.rating.map { String(localized: "form.swipe.rated", defaultValue: "\(spot.name) \($0.formatted(.number.precision(.fractionLength(1)))) 分", comment: "左右滑卡上的名字和评分（一兰 4.6 分）") } ?? spot.name)
                            .font(.thingText(FormType.note, weight: .heavy))
                            .foregroundStyle(Color.inkOnWhite)
                            .padding(.horizontal, Space.pair + 2)
                            .frame(height: Space.row * 2 - 2)
                            .background(Capsule().fill(Color.white))
                        Spacer(minLength: 0)
                        HStack(spacing: 4) {
                            ForEach(spots.indices, id: \.self) { dot in
                                Circle().fill(Color.white.opacity(dot == index ? 1 : Fill.faded)).frame(width: Space.pair, height: Space.pair)
                            }
                        }
                    }
                    .padding(Space.inline)
                    .environment(\.thingInk, .white)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: Space.row).onEnded { drag in step(drag.translation.width < 0 ? 1 : -1) })
                .id(index)
                .transition(.opacity)
                .padding(.top, ThingCardMetrics.gap)
            FormFooter(label: state.label) {
                if let place = spot.place {
                    FormButton(title: opened ? String(localized: "已打开地图", comment: "卡片右下角的按钮点过：交给地图了")
                                             : state.buttonText ?? String(localized: "去这家", comment: "左右滑右下角：导航去这一家"), done: opened) {
                        if opened { withAnimation(Motion.small) { opened = false }; state.reset(); return }
                        guard let url = MapsLink.directions(to: place, name: spot.name) else { return }
                        openURL(url)
                        withAnimation(Motion.small) { opened = true; state.note = spot.doneLabel }
                    }
                } else {
                    FormCorner(state: state)
                }
            }
            .padding(.top, ThingCardMetrics.gap)
        }
    }

    private func step(_ by: Int) {
        withAnimation(Motion.fade) {
            index = (index + by + spots.count) % spots.count
            opened = false
        }
        state.reset()
        Haptics.play(.select)
    }
}

// MARK: 3.3.2 分步图

/// 几步的小方图一排，左上角标序号。
struct StepperForm: View {
    let stepper: CardForm.Stepper
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 2) {
                ForEach(Array(stepper.steps.enumerated()), id: \.offset) { index, step in
                    FormPhoto(src: step.image)
                        .frame(width: FormMetrics.stepImage, height: FormMetrics.stepImage)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.inset - 2, style: .continuous))
                        .overlay(alignment: .topLeading) {
                            Text("\(index + 1)").font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(ink)
                                .frame(width: Space.row + 3, height: Space.row + 3).background(Circle().fill(paper)).padding(3)
                        }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 3.3.3 时间推移

/// 一条胶片上按时间先后排几格照片，下面写时间。
struct TimelapseForm: View {
    let frames: [CardForm.Snap]
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 3) {
                ForEach(Array(frames.enumerated()), id: \.offset) { _, frame in
                    VStack(spacing: 3) {
                        FormPhoto(src: frame.image)
                            .frame(height: FormMetrics.filmFrame)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous))
                        Text(frame.tag ?? "").font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(Color.white.opacity(Fill.secondaryOnDark)).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(.horizontal, 4)
            .padding(.vertical, Space.pair + 1)
            .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(Color.black))
            .overlay(alignment: .top) { sprockets.padding(.top, 2) }
            .overlay(alignment: .bottom) { sprockets.padding(.bottom, 2) }
            .padding(.horizontal, -4)
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 胶片上下两排小孔。
    private var sprockets: some View {
        Rectangle().fill(Color.white.opacity(Fill.strong)).frame(height: 2).mask {
            HStack(spacing: 4) { ForEach(0..<24, id: \.self) { _ in Rectangle().frame(width: 4) } }
        }
        .padding(.horizontal, 4)
    }
}
