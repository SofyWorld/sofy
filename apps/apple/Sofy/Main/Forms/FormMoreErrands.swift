import SwiftUI
import SofyCore
import SofyWire

// 第八批（二）：图片时间线、照片标数、动态、订单卡、打车卡、图加走势。

// MARK: 6.1.7 图片时间线

/// 一天的几站排成一列：钟点、小图、做什么；走过的淡、轮到的红点。
struct ItineraryForm: View {
    let itinerary: CardForm.Itinerary
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let marks = itinerary.stops.map(\.done)
        let next = marks.firstIndex(of: false)
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: Space.pair) {
                ForEach(Array(itinerary.stops.enumerated()), id: \.offset) { index, stop in
                    HStack(spacing: Space.pair + 1) {
                        Circle().fill(index == next ? accent : marks[index] ? ink.opacity(Fill.strong) : ink).frame(width: Space.pair + 2, height: Space.pair + 2)
                        Text(stop.time).font(.thingDigits(FormType.tiny + 0.5, weight: .bold)).frame(width: Space.row * 3, alignment: .leading)
                        FormPhoto(src: stop.image).frame(width: FormMetrics.stopThumb.width, height: FormMetrics.stopThumb.height)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous))
                        Text(stop.text).font(.thingText(FormType.note, weight: .heavy)).strikethrough(marks[index]).lineLimit(1)
                    }
                    .foregroundStyle(ink)
                    .opacity(marks[index] ? Fill.faded : 1)
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.1.8 照片标数

/// 户型图（或实拍）上几个牌子写着数，要标的那个红。
struct FloorPlanForm: View {
    let plan: CardForm.FloorPlan
    let state: FormState
    @Environment(\.thingAccent) private var accent

    var body: some View {
        let shown = plan.highlight
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                ZStack(alignment: .topLeading) {
                    FormPhoto(src: plan.photo)
                    ForEach(Array(plan.pins.enumerated()), id: \.offset) { index, pin in
                        Text(pin.text)
                            .font(.thingDigits(FormType.tiny, weight: .heavy))
                            .foregroundStyle(index == shown ? Color.white : Color.inkOnWhite)
                            .padding(.horizontal, Space.pair).frame(height: Space.row + 6)
                            .background(Capsule().fill(index == shown ? accent : Color.white))
                            .shadow(color: .black.opacity(Fill.regular + Fill.subtle), radius: 3, y: 1)
                            .position(x: proxy.size.width * CGFloat(pin.x), y: proxy.size.height * CGFloat(pin.y))
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
            }
            .padding(.top, Space.pair)
            FormFooter(label: state.label, state: state).padding(.top, Space.pair)
        }
    }
}

// MARK: 6.1.15 动态

/// 头像、名字、多久前，两行原话，三张小图。
/// 以前点卡片是让 Sofy 去点赞：每点一下就是一轮对话（花模型），点卡也进不了详情，拿掉了。
struct PostForm: View {
    let post: CardForm.Post
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 谁发了什么在卡框的标题里；下面头像一行、原话一行、一排小图。
            Spacer(minLength: 0)
            HStack(spacing: Space.pair + 1) {
                FormAvatar(src: post.avatar, initial: String(post.name.prefix(1))).frame(width: Space.row * 2 - 4, height: Space.row * 2 - 4)
                Text(post.name).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink)
                Spacer(minLength: 0)
                Text(post.ago)
                    .font(.thingText(FormType.tiny, weight: .bold)).foregroundStyle(ink.opacity(Fill.faded))
            }
            Text(post.text).font(.thingText(FormType.lead, weight: .bold)).foregroundStyle(ink).lineLimit(state.context.large ? 2 : 1).padding(.top, Space.pair)
            Spacer(minLength: 0)
            HStack(spacing: 4) {
                ForEach(Array(post.photos.enumerated()), id: \.offset) { _, photo in
                    FormPhoto(src: photo).frame(maxWidth: .infinity, minHeight: Space.row * 2, maxHeight: FormMetrics.reviewPhoto).clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                }
            }
            FormFooter(label: state.label, state: state).padding(.top, Space.pair)
        }
    }
}

// MARK: 6.1.16 订单卡

/// 商品小图、名字、价钱数量和红色的状态。物流几步不在卡上翻。
struct OrderForm: View {
    let order: CardForm.Order
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 2) {
                FormPhoto(src: order.image).frame(width: FormMetrics.orderImage, height: FormMetrics.orderImage).clipShape(RoundedRectangle(cornerRadius: Radius.inset - 3, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(order.item).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).lineLimit(2)
                    Text(order.detail).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).lineLimit(1)
                    Text(order.status).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(accent).lineLimit(1).padding(.top, 3)
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.1.17 打车卡

/// 蓝底车牌、车的颜色车型，右边车的小图，下面司机和评分。
struct RideForm: View {
    let ride: CardForm.Ride
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: Space.pair) {
                    plate
                    Text(ride.vehicle).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                }
                Spacer(minLength: 0)
                if let image = ride.image {
                    FormPhoto(src: image).frame(width: FormMetrics.rideImage, height: FormMetrics.rideImage).clipShape(Circle())
                }
            }
            .padding(.top, Space.pair)
            if let driver = ride.driver {
                Text(driver).font(.thingText(FormType.note, weight: .bold)).thingInk(.tertiary).padding(.top, Space.pair)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private var plate: some View {
        Text(ride.plate)
            .font(.thingDigits(FormType.strong - 0.5, weight: .heavy))
            .tracking(0.5)
            .foregroundStyle(Color.white)
            .lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
            .padding(.horizontal, Space.pair + 1).padding(.vertical, 4)
            .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(ThingGround.klein.fill))
            .overlay(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).strokeBorder(Color.white.opacity(Fill.soft), lineWidth: 1.5).padding(2))
    }
}

// MARK: 6.4.1 图加走势

/// 左边东西的小图，右边一条走势线，今天那点红。右下角交给对应 App 打开（有链接时），左下角换成下单那句。
struct PriceTrendForm: View {
    let trend: CardForm.PriceTrend
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 2) {
                FormPhoto(src: trend.image).frame(width: FormMetrics.trendImage, height: FormMetrics.trendImage).clipShape(RoundedRectangle(cornerRadius: Radius.inset - 2, style: .continuous))
                GeometryReader { proxy in
                    let scale = ValueScale(trend.series, height: proxy.size.height, inset: Space.pair)
                    let points = trend.series.indices.map { CGPoint(x: proxy.size.width * CGFloat($0) / CGFloat(max(trend.series.count - 1, 1)), y: scale.y(trend.series[$0])) }
                    ZStack(alignment: .topLeading) {
                        Path { $0.addLines(points) }.stroke(ink, style: StrokeStyle(lineWidth: 1.8, lineJoin: .round))
                        if let last = points.last { Circle().fill(accent).frame(width: Space.pair * 2 + 3, height: Space.pair * 2 + 3).position(last) }
                    }
                }
                .frame(height: FormMetrics.trendImage - Space.row)
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let handoff = trend.handoff {
                    HandoffButton(handoff: handoff, state: state, label: String(localized: "去买", comment: "商品卡右下角：去购物 App 买"))
                } else {
                    FormCorner(state: state)
                }
            }
        }
    }
}
