import SwiftUI
import SofyCore
import SofyWire

// 第四批（二）：通知、转账、卡面、邮件预览、设备开关格、徽章墙。

/// 一张远程小图（App 图标、头像、配图）：后端 /media/ 下的路径或完整地址；拿不到就露出底下的占位。
struct FormRemoteImage: View {
    let src: String?

    var body: some View {
        if let src, let url = WireCard.mediaURLs([src]).first { CollageImage(url: url) } else { Color.clear }
    }
}

/// 点整张卡交给别的 App（通知、链接预览），左下角写交出去了；再点再打开一次。
struct OpenCardModifier: ViewModifier {
    let handoff: CardForm.Handoff
    let done: String
    let state: FormState
    @Environment(\.openURL) private var openURL

    func body(content: Content) -> some View {
        content
            .contentShape(Rectangle())
            .onTapGesture {
                guard let link = handoff.url, let url = URL(string: link) else { return }
                openURL(url)
                Haptics.play(.success)
                withAnimation(Motion.small) { state.note = done }
            }
            .accessibilityAddTraits(.isButton)
    }
}

// MARK: 2.1.10 通知

/// 像系统通知那样一条叠在卡中间（同一个 App 还有未读时后面露一张）。点通知交给那个 App，左下角写已打开。
struct NoticeForm: View {
    let notice: CardForm.Notice
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: Space.pair) {
                    ZStack {
                        RoundedRectangle(cornerRadius: Radius.mark - 1, style: .continuous).fill(accent)
                        if let letter = notice.iconLetter { Text(letter).font(.thingDigits(FormType.tiny, weight: .black)).foregroundStyle(Color.white) }
                        FormRemoteImage(src: notice.appIcon)
                    }
                    .frame(width: Space.row + 4, height: Space.row + 4)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.mark - 1, style: .continuous))
                    Text(notice.appName.uppercased()).font(.thingText(FormType.tiny, weight: .heavy)).tracking(0.5).thingFade(.tertiary)
                    Spacer(minLength: 0)
                    Text(notice.time).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.tertiary)
                }
                Text(notice.headline).font(.thingText(FormType.strong, weight: .heavy)).lineLimit(1).padding(.top, Space.pair)
                // 标题占了上面两行，方块里只放通知的标题；放大的卡才放正文那一行。
                if state.context.large, let body = notice.body { Text(body).font(.thingText(FormType.note, weight: .semibold)).thingFade(.secondary).lineLimit(1).padding(.top, 2) }
            }
            .foregroundStyle(ink)
            .padding(.horizontal, Space.inline + 1)
            .padding(.vertical, Space.inline)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: Radius.media, style: .continuous).fill(ink.opacity(Fill.regular)))
            // 同一个 App 还有未读：后面那张只从下沿露出一截。
            .background(alignment: .bottom) {
                if notice.stacked {
                    RoundedRectangle(cornerRadius: Radius.media, style: .continuous)
                        .fill(ink.opacity(Fill.subtle))
                        .frame(height: Space.row * 2)
                        .padding(.horizontal, Space.inline - 1)
                        .offset(y: Space.inline - 1)
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .modifier(OpenCardModifier(handoff: notice.handoff,
                                   done: String(localized: "form.notice.opened", defaultValue: "已打开 \(notice.appName)", comment: "通知卡点过以后左下角：交给那个 App 了"),
                                   state: state))
    }
}

// MARK: 2.1.11 转账

/// 上面一行谁转给你，金额大字，一道细线下是对方的留言。右下角「去收」交给那个 App。
struct TransferForm: View {
    let transfer: CardForm.Transfer
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 谁转来、要做什么在卡框的标题里；下面金额、一根线、附言一行。
            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Text(transfer.amount.symbol).font(.thingDigits(FormType.entry + 1, weight: .bold))
                Text(transfer.amount.value.formatted(.number.precision(.fractionLength(2)))).font(.thingDigits(FormType.code + 2, weight: .bold))
                    .lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.code + 2))
            }
            .padding(.top, Space.pair)
            Rectangle().fill(ink.opacity(Fill.strong)).frame(height: 1).padding(.top, Space.pair)
            if let message = transfer.message {
                Text(message).font(.thingText(FormType.item - 0.5, weight: .heavy)).lineLimit(1).padding(.top, Space.pair)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                HandoffButton(handoff: transfer.handoff, state: state,
                              label: String(localized: "去收", comment: "转账卡右下角：去那个 App 收钱"),
                              doneLabel: String(localized: "form.open.app", defaultValue: "已打开\(transfer.appName)", comment: "卡片右下角的按钮点过：交给某个 App 了"))
            }
        }
        .foregroundStyle(ink)
    }
}

// MARK: 2.1.13 卡面

/// 长得像那张卡：左上卡名、右上城市，一块芯片、卡号，下面余额（低于不够的线时红）。右下角「充值」交给钱包。
struct StoredCardForm: View {
    let card: CardForm.StoredCard
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 哪张卡、怎么了在卡框的标题里；下面芯片和卡号一行，余额一行。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: Space.pair + 1) {
                RoundedRectangle(cornerRadius: Radius.mark - 1, style: .continuous)
                    .fill(LinearGradient(colors: CardChip.gold, startPoint: .topLeading, endPoint: .bottomTrailing))
                    .frame(width: FormMetrics.cardChip.width, height: FormMetrics.cardChip.height)
                Text(card.maskedNumber).font(.thingDigits(FormType.strong, weight: .bold)).tracking(1).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                Spacer(minLength: 0)
                if let region = card.region { Text(region).font(.thingText(FormType.note, weight: .bold)).thingFade(.tertiary).lineLimit(1) }
            }
            HStack(alignment: .firstTextBaseline, spacing: Space.pair + 1) {
                Text(card.balanceLabel ?? String(localized: "余额", comment: "卡面上余额前面那两个字")).font(.thingText(FormType.note, weight: .bold)).thingFade(.tertiary)
                Text(card.balance.text()).font(.thingDigits(FormType.middle, weight: .bold)).foregroundStyle(card.isLow ? accent : ink)
            }
            .padding(.top, 3)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                HandoffButton(handoff: card.handoff, state: state,
                              label: String(localized: "充值", comment: "卡面右下角：去充钱"),
                              doneLabel: String(localized: "form.open.app", defaultValue: "已打开\(card.appName)", comment: "卡片右下角的按钮点过：交给某个 App 了"))
            }
        }
        .foregroundStyle(ink)
    }
}

// MARK: 2.2.4 邮件预览

/// 邮件头（头像圆点、发件人、时间）、标题、正文开头两行。左下角红字说多久没回，右下角「回复」把 Sofy 写好的草稿交给邮件 App。
struct MailForm: View {
    let mail: CardForm.Mail
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                ZStack {
                    Circle().fill(ThingGround.klein.fill)
                    if let initial = mail.senderInitial { Text(initial).font(.thingDigits(FormType.note, weight: .bold)).foregroundStyle(Color.white) }
                    FormRemoteImage(src: mail.senderAvatar)
                }
                .frame(width: Space.row + 8, height: Space.row + 8)
                .clipShape(Circle())
                Text(mail.sender).font(.thingText(FormType.lead, weight: .heavy)).lineLimit(1)
                Spacer(minLength: 0)
                Text(mail.time).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.tertiary)
            }
            Text(mail.subject).font(.thingText(FormType.strong, weight: .heavy)).lineLimit(1).padding(.top, Space.pair)
            Text(mail.preview).font(.thingText(FormType.note, weight: .medium)).thingFade(.secondary).lineLimit(state.context.large ? 2 : 1).padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, accent: state.note == nil) {
                HandoffButton(handoff: mail.handoff, state: state,
                              label: String(localized: "回复", comment: "邮件卡右下角：回这封信"),
                              doneLabel: String(localized: "已打开邮件", comment: "邮件卡右下角点过：交给邮件 App 了"))
            }
        }
        .foregroundStyle(ink)
    }
}

// MARK: 2.5.6 设备开关格

/// 两两一行的格子：能关的亮着、可点。点一格把「关掉它」交给 Sofy（Sofy 用连着的设备去办），那格写「已发关闭」，
/// 左下角说发过去了；等设备回报再改。再点撤回。
struct DevicesForm: View {
    let devices: [CardForm.Device]
    let state: FormState
    @State private var sent: Set<Int> = []
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.pair + 1), GridItem(.flexible())], spacing: Space.pair + 1) {
                ForEach(Array(devices.enumerated()), id: \.offset) { index, device in
                    let lit = device.canTurnOff && !sent.contains(index)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(device.name).font(.thingText(FormType.lead, weight: .heavy)).lineLimit(1)
                        Text(sent.contains(index) ? String(localized: "已发关闭", comment: "设备开关格：关掉的指令发出去了") : device.state)
                            .font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary).lineLimit(1)
                    }
                    .foregroundStyle(lit ? paper : ink)
                    .padding(.horizontal, Space.inline)
                    .padding(.vertical, Space.pair + 2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(lit ? ink : ink.opacity(Fill.regular)))
                    .onTapGesture { if device.canTurnOff { toggle(index, device) } }
                    .accessibilityAddTraits(device.canTurnOff ? .isButton : [])
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func toggle(_ index: Int, _ device: CardForm.Device) {
        if sent.contains(index) {
            withAnimation(Motion.small) { _ = sent.remove(index) }
            if sent.isEmpty { state.reset() }
            return
        }
        let ask = String(localized: "form.devices.ask", defaultValue: "把\(device.name)关掉", comment: "设备开关格点了一格：交给 Sofy 的那句话")
        guard let onAction = state.context.onAction,
              onAction(.card(WireCardAction(id: "device-off-\(device.deviceId ?? device.name)", title: ask, verb: .reply, value: ask))) else { return }
        Haptics.play(.success)
        withAnimation(Motion.small) {
            sent.insert(index)
            state.note = String(localized: "发过去了，关好告诉你", comment: "设备开关格发出关闭指令后左下角")
        }
    }
}

// MARK: 2.5.7 徽章墙

/// 三个一排的圆徽章：拿到的实心，最新拿到的那个红，没拿到的灰。
struct BadgesForm: View {
    let badges: [CardForm.Badge]
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 3), spacing: Space.pair + 1) {
                ForEach(Array(badges.enumerated()), id: \.offset) { _, badge in
                    let fill = badge.isNew ? accent : badge.got ? ink : ink.opacity(Fill.subtle)
                    Text(badge.short)
                        .font(.thingDigits(FormType.lead - 0.5, weight: .bold))
                        .foregroundStyle(badge.got ? paper : ink.opacity(Fill.strong))
                        .lineLimit(1)
                        .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                        .frame(width: FormMetrics.badge, height: FormMetrics.badge)
                        .background(Circle().fill(fill))
                        .overlay(Circle().strokeBorder(badge.got ? paper : ink.opacity(Fill.regular), lineWidth: badge.got ? 1.5 : 1.5).padding(badge.got ? 2.5 : 0))
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}
