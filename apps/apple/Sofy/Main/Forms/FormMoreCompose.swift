import SwiftUI
import SofyCore

// 后端卡面积木（compose.layout）直接对上的两种样子：对阵、只有地名的地图。

// MARK: 对阵（faceoff）

/// 两方各一个圆标（标志、照片，没有就写名字的第一个字），中间一个大的钟点或比分，下面一行小字。
struct FaceoffForm: View {
    let faceoff: CardForm.Faceoff
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            // 上面是两行大字标题（卡片库默认的大标题），两方的圆标和它之间至少空一格。
            Spacer(minLength: Space.inline)
            HStack(alignment: .center, spacing: Space.inline) {
                side(faceoff.a)
                VStack(spacing: Space.pair) {
                    Text(faceoff.mid).font(.thingDigits(FormType.title, weight: .heavy)).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                    if let below = faceoff.below { Text(below).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).lineLimit(1) }
                }
                .frame(maxWidth: .infinity)
                side(faceoff.b)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func side(_ side: CardForm.Side) -> some View {
        VStack(spacing: Space.pair) {
            FormAvatar(src: side.image ?? "contact://", initial: String(side.name.prefix(1)))
                .frame(width: FormMetrics.face, height: FormMetrics.face)
            Text(side.name).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
            if let num = side.num { Text(num).font(.thingDigits(FormType.lead, weight: .bold)).foregroundStyle(ink) }
        }
        .frame(width: FormMetrics.face + Space.inline)
    }
}

// MARK: 地图（map）

/// 一个地名：手机上搜出位置，拍一块地图，中间一个点；找不到就只剩标题和左下角。
struct PlaceMapForm: View {
    let place: CardForm.PlaceName
    let state: FormState
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            // 地图铺满标题和最下面一行之间剩下的高度（下半截不留空）。
            PlaceMap(place: place.query, tint: accent, height: FormMetrics.placeMap * 2, fills: true)
                .clipShape(RoundedRectangle(cornerRadius: Radius.slip + 2, style: .continuous))
                .padding(.top, Space.pair)
            // 左下角没话、右下角没东西就不留那一行，地图一直铺到底。
            if state.label != nil || state.context.corner != .none {
                FormFooter(label: state.label, state: state)
                    .padding(.top, Space.inline)
            }
        }
    }
}
