import SwiftUI
import SofyCore
import SofyWire

// 第七批（三）：人物卡、地点卡、票面、新闻卡、商品卡、点评卡。

// MARK: 6.1.1 人物卡

/// 左边圆形小像，右边三行属性（身份、生卒、代表作）。
struct PersonForm: View {
    let person: CardForm.Person
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline + 1) {
                FormPhoto(src: person.image)
                    .frame(width: FormMetrics.avatar, height: FormMetrics.avatar)
                    .clipShape(Circle())
                    .overlay(Circle().strokeBorder(ink, lineWidth: 1.5).padding(-2))
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(person.facts.enumerated()), id: \.offset) { _, fact in
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(fact.label).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).frame(width: Space.row * 2 + 6, alignment: .leading)
                            Text(fact.value).font(.thingText(FormType.note + 0.5, weight: .heavy)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                        }
                        .padding(.vertical, 2)
                    }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.1.2 地点卡

/// 上半张铺满实拍照片，下面店名、红色评分和价钱距离。有订位内容时右下角「订位」交给 Sofy 去订，左下角写等店里确认；不然是卡上原有的按钮。
struct PlaceForm: View {
    let place: CardForm.Venue
    let state: FormState
    @State private var asked = false
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 地点的名字在卡框的标题里；和新闻卡一样，下面一张圆角照片吃掉剩下的高度，放大的卡照片跟着大。
            FormPhoto(src: place.photo)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
                .padding(.top, ThingCardMetrics.gap)
            HStack(spacing: Space.pair + 1) {
                if let rating = place.rating { Text("★ " + rating.formatted(.number.precision(.fractionLength(1)))).font(.thingDigits(FormType.tiny + 0.5, weight: .heavy)).foregroundStyle(accent) }
                ForEach(place.facts, id: \.self) { fact in Text(fact) }
            }
            .font(.thingText(FormType.tiny + 0.5, weight: .bold))
            .thingInk(.tertiary)
            .lineLimit(1)
            .padding(.top, Space.pair + 2)
            .padding(.bottom, Space.pair)
            FormFooter(label: state.label) {
                if place.booking != nil {
                    FormButton(title: asked ? String(localized: "已提交", comment: "地点卡订位按钮点过：交给 Sofy 去订了") : state.buttonText ?? String(localized: "订位", comment: "地点卡右下角：订个位"),
                               done: asked) { reserve() }
                } else {
                    FormCorner(state: state)
                }
            }
        }
    }

    private func reserve() {
        if asked { withAnimation(Motion.small) { asked = false }; state.reset(); return }
        let when = place.booking?.time.map { $0.formatted(.dateTime.month(.defaultDigits).day().hour().minute()) } ?? ""
        let people = place.booking?.people.map { String(localized: "form.place.people", defaultValue: "\($0) 位", comment: "订位几个人") } ?? ""
        let ask = String(localized: "form.place.ask", defaultValue: "帮我订\(place.name) \(when) \(people)", comment: "地点卡点了订位：交给 Sofy 的那句话")
        guard let onAction = state.context.onAction, onAction(.card(WireCardAction(id: "reserve", title: ask, verb: .reply, value: ask))) else { return }
        Haptics.play(.success)
        withAnimation(Motion.small) { asked = true; state.note = String(localized: "等店里确认", comment: "地点卡订位交出去以后左下角") }
    }
}

// MARK: 6.1.3 票面

/// 上面一张活动照片，一道撕口虚线下是时间、地点、座位，像一张票。右下角「入场码」在照片那块盖上二维码，左下角写检票时给他扫；点「收起」复原。
struct TicketForm: View {
    let ticket: CardForm.Ticket
    let state: FormState
    @State private var showing = false
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                FormPhoto(src: ticket.photo)
                if showing {
                    Color.inkOnWhite.opacity(Fill.faded)
                    QRImage(code: ticket.code).padding(5).background(RoundedRectangle(cornerRadius: Radius.slip - 1, style: .continuous).fill(Color.white))
                        .frame(width: FormMetrics.qrSmall - Space.row, height: FormMetrics.qrSmall - Space.row)
                        .transition(.opacity)
                }
            }
            // 什么活动、哪天在卡框的标题里；下面一张圆角的照片，撕线，场次和座位。
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
            .padding(.bottom, Space.pair + 1)
            Rectangle().fill(.clear).frame(height: 1.5)
                .overlay(Line().stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])))
                .padding(.horizontal, -ThingCardMetrics.padding)
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Text(ticket.when).font(.thingDigits(FormType.item, weight: .heavy)).lineLimit(1)
                    Spacer(minLength: 0)
                    HStack(spacing: 4) {
                        if let label = ticket.seatLabel { Text(label).thingFade(.tertiary) }
                        Text(ticket.seat)
                    }
                    .font(.thingText(FormType.note, weight: .heavy))
                    .lineLimit(1)
                }
                if state.context.large { Text(ticket.place).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary) }
            }
            .foregroundStyle(ink)
            .padding(.top, Space.pair + 1)
            .padding(.bottom, Space.pair)
            FormFooter(label: state.label) {
                FormButton(title: showing ? String(localized: "收起", comment: "票面右下角：把入场码收起来") : String(localized: "入场码", comment: "票面右下角：亮出入场二维码"), done: showing) {
                    withAnimation(Motion.fade) {
                        showing.toggle()
                        state.note = showing ? String(localized: "检票时给他扫", comment: "票面亮出入场码以后左下角") : nil
                    }
                    Haptics.play(.select)
                }
            }
        }
    }
}

/// 一条横线（票面撕口）。
private struct Line: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in path.move(to: CGPoint(x: rect.minX, y: rect.midY)); path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY)) }
    }
}

// MARK: 6.1.9 新闻卡

/// 上面来源自带的配图，下面来源（红）、多久前、两行标题。点卡片看细节。
struct NewsForm: View {
    let news: CardForm.News
    let state: FormState
    @Environment(\.thingAccent) private var accent

    var body: some View {
        // 标题就是左上角的大标题（新闻的那句话）；下面一张圆角的配图，来源和多久前，最下面一行。
        VStack(alignment: .leading, spacing: 0) {
            FormPhoto(src: news.photo)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
            HStack(spacing: Space.pair + 1) {
                Text(news.source).foregroundStyle(accent)
                Text(news.ago).thingInk(.tertiary)
            }
            .font(.thingText(FormType.tiny, weight: .bold))
            .lineLimit(1)
            .padding(.top, Space.pair + 2)
            .padding(.bottom, Space.pair)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: 6.1.11 商品卡

/// 大数是现价（在标题里，红），下面一行原价和比较，商品白底图斜着垫在左下。右下角「去买」交给购物 App 打开商品页。
struct ProductForm: View {
    let product: CardForm.Product
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(product.subline).font(.thingText(FormType.note, weight: .bold)).thingInk(.tertiary).lineLimit(1).padding(.top, 4)
            Spacer(minLength: 0)
            FormFooter(label: nil) {
                HandoffButton(handoff: product.handoff, state: state, label: String(localized: "去买", comment: "商品卡右下角：去购物 App 买"))
            }
        }
        .background(alignment: .bottomLeading) {
            FormRemoteImage(src: product.image)
                .frame(width: FormMetrics.productImage.width, height: FormMetrics.productImage.height)
                .clipShape(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                .rotationEffect(.degrees(-8))
                .offset(x: -Space.pair / 2, y: -Space.pair / 2)
                .allowsHitTesting(false)
        }
    }
}

// MARK: 6.1.12 点评卡

/// 头像、名字、五颗星，一句原话，下面三张小照片。
struct ReviewForm: View {
    let review: CardForm.Review
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.pair + 1) {
                FormAvatar(src: review.avatar, initial: String(review.name.prefix(1))).frame(width: Space.row * 2 - 2, height: Space.row * 2 - 2)
                Text(review.name).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink)
                Spacer(minLength: 0)
                Text(String(repeating: "★", count: review.stars)).font(.thingText(FormType.tiny, weight: .bold)).foregroundStyle(ink)
            }
            // 评价的结论在卡框的标题里；这里一行原话，有照片的话一排小图按剩下的高度缩。
            Text(review.quote).font(.thingSerif(FormType.strong - 0.5)).foregroundStyle(ink).lineLimit(state.context.large ? 2 : 1).padding(.top, Space.pair)
            Spacer(minLength: 0)
            HStack(spacing: 4) {
                ForEach(Array(review.photos.enumerated()), id: \.offset) { _, photo in
                    FormPhoto(src: photo).frame(maxWidth: .infinity, minHeight: Space.row * 2, maxHeight: FormMetrics.reviewPhoto)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                }
            }
            FormFooter(label: state.label, state: state).padding(.top, Space.pair)
        }
    }
}
