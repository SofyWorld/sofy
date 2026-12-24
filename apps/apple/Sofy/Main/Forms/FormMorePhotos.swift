import CoreImage.CIFilterBuiltins
import SwiftUI
import SofyCore
import SofyWire

// 第七批（一）：头像、二维码、宫格、一摞、一排头像、前后两张对照。

/// 一张照片铺进给的框里（圆角由外面裁）；拿不到时是浅底。
struct FormPhoto: View {
    let src: String?
    @Environment(\.thingInk) private var ink

    var body: some View {
        ZStack {
            ink.opacity(Fill.subtle)
            FormRemoteImage(src: src)
        }
        .clipped()
    }
}

/// 头像：通讯录里的人（contact://）拿不到照片，就用名字的第一个字。
struct FormAvatar: View {
    let src: String
    var initial: String?
    var grayscale = false
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        ZStack {
            Circle().fill(ink.opacity(Fill.regular))
            if let initial { Text(initial).font(.thingText(FormType.note, weight: .heavy)).thingInk(.secondary) }
            if !src.hasPrefix("contact://") { FormRemoteImage(src: src).clipShape(Circle()) }
        }
        .saturation(grayscale ? 0 : 1)
    }
}

/// 一段字画成二维码（App 端生成，不显示原文）。
struct QRImage: View {
    let code: String

    var body: some View {
        if let image = Self.render(code) {
            Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
        } else {
            Color.white
        }
    }

    static func render(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage, let image = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: image)
    }
}

// MARK: 3.1.4 头像

/// 一个人的灰度圆头像，右边一行红字倒数。右下角是卡上原有的按钮（挑礼物、打电话、提醒）。
struct PortraitForm: View {
    let portrait: CardForm.Portrait
    let state: FormState
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline + 1) {
                FormAvatar(src: portrait.avatar, grayscale: true)
                    .frame(width: FormMetrics.portrait, height: FormMetrics.portrait)
                    .overlay(Circle().strokeBorder(Color.white, lineWidth: 2))
                Text(portrait.aside).font(.thingText(FormType.strong - 0.5, weight: .heavy)).foregroundStyle(accent)
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 3.1.5 二维码

/// 一个小二维码，旁边大字（座位、柜号）和两行小字。右下角「亮屏」白底大码盖满整张卡，下面两行全称；点一下收起。
struct QRCodeForm: View {
    let qr: CardForm.QRCode
    let state: FormState
    @State private var big = false
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline + 1) {
                QRImage(code: qr.code).frame(width: FormMetrics.qrSmall, height: FormMetrics.qrSmall)
                VStack(alignment: .leading, spacing: 2) {
                    Text(qr.primary).font(.thingDigits(FormType.middle + 4, weight: .bold)).foregroundStyle(ink)
                        .lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.middle + 4))
                    ForEach(qr.lines, id: \.self) { line in
                        Text(line).font(.thingText(FormType.tiny, weight: .heavy)).thingInk(.tertiary).lineLimit(1)
                    }
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                FormButton(title: String(localized: "亮屏", comment: "二维码卡右下角：把码放大盖满整张卡给人扫")) { show(true) }
            }
        }
        .overlay {
            if big {
                VStack(spacing: Space.pair) {
                    QRImage(code: qr.code).frame(width: FormMetrics.qrLarge, height: FormMetrics.qrLarge)
                    ForEach(qr.detail, id: \.self) { line in
                        Text(line).font(.thingText(FormType.tiny, weight: .bold)).foregroundStyle(Color.inkOnWhite.opacity(Fill.soft)).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.white)
                .padding(-ThingCardMetrics.padding)
                .contentShape(Rectangle())
                .onTapGesture { show(false) }
                .transition(.opacity)
            }
        }
    }

    private func show(_ on: Bool) {
        withAnimation(Motion.fade) { big = on }
        Haptics.play(.select)
    }
}

// MARK: 3.2.1 宫格

/// 四张封面排成 2×2。
struct AlbumsForm: View {
    let items: [CardForm.Snap]
    let state: FormState

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: [GridItem(.fixed(FormMetrics.album), spacing: 5), GridItem(.fixed(FormMetrics.album))], alignment: .leading, spacing: 5) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    FormPhoto(src: item.image)
                        .frame(width: FormMetrics.album, height: FormMetrics.album)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 3.2.2 一摞

/// 几本（几样）叠成一摞斜着摆开，第一样在最前面。右下角「开始读」把第一样交给 Sofy 记成在做，左下角写记好了；再点撤销。
struct PileForm: View {
    let pile: CardForm.Pile
    let state: FormState
    @State private var started = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 一摞按标题和最下面一行之间剩的高度画：两三张也撑得满，不缩在左上角一小块。
            GeometryReader { proxy in
                let count = CGFloat(pile.items.count)
                // 每张错开自身宽度的四成五；高度先吃满，横向放不下再按宽度缩。
                let byHeight = max(proxy.size.height, FormMetrics.pile.height)
                let ratio = FormMetrics.pile.width / FormMetrics.pile.height
                let width = min(byHeight * ratio, proxy.size.width / (1 + (count - 1) * 0.45) * 0.92)
                let height = width / ratio
                if pile.items.count == 2 {
                    // 只有两样：叠着只看得见一张，并排摆开、各占一半，像相册里两张。
                    HStack(spacing: Space.inline) {
                        ForEach(Array(pile.items.enumerated()), id: \.offset) { _, item in
                            FormPhoto(src: item.image)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                        }
                    }
                    .frame(width: proxy.size.width, height: proxy.size.height)
                } else {
                ZStack(alignment: .leading) {
                    ForEach(Array(pile.items.enumerated()).reversed(), id: \.offset) { index, item in
                        FormPhoto(src: item.image)
                            .frame(width: width, height: height)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                            .shadow(color: .black.opacity(Fill.regular + Fill.subtle), radius: 5, y: 4)
                            .rotationEffect(.degrees(-3 + Double(index) * 4.3))
                            .offset(x: CGFloat(index) * width * 0.45)
                    }
                }
                .frame(width: proxy.size.width, height: proxy.size.height, alignment: .leading)
                }
            }
            .frame(minHeight: FormMetrics.pile.height)
            .padding(.vertical, Space.inline)
            FormFooter(label: state.label) {
                FormButton(title: started ? String(localized: "在读", comment: "一摞右下角点过：记成在读了") : state.buttonText ?? String(localized: "开始读", comment: "一摞右下角：把最前面那本记成在读"),
                           done: started) { toggle() }
            }
        }
    }

    private func toggle() {
        if started {
            withAnimation(Motion.small) { started = false }
            state.reset()
            return
        }
        let note = pile.items.first?.note ?? ""
        let ask = String(localized: "form.pile.ask", defaultValue: "开始做这一样：\(note)", comment: "一摞点了开始：交给 Sofy 记成在做的那句话")
        guard let onAction = state.context.onAction, onAction(.card(WireCardAction(id: "pile-start", title: ask, verb: .reply, value: ask))) else { return }
        Haptics.play(.success)
        withAnimation(Motion.small) {
            started = true
            state.note = pile.doneLabel ?? String(localized: "记下了", comment: "一摞点了开始以后左下角：Sofy 记下了")
        }
    }
}

// MARK: 3.2.3 一排头像

/// 一排叠着的圆头像，关键那个人带红点；下面一行写他现在怎样。
struct FacesForm: View {
    let faces: CardForm.Faces
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        let shown = faces.highlight
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: -Space.pair) {
                ForEach(Array(faces.people.enumerated()), id: \.offset) { index, person in
                    FormAvatar(src: person.avatar)
                        .frame(width: FormMetrics.face, height: FormMetrics.face)
                        .overlay(Circle().strokeBorder(paper, lineWidth: 2))
                        .overlay(alignment: .topTrailing) {
                            if index == faces.highlight { Circle().fill(accent).overlay(Circle().strokeBorder(paper, lineWidth: 1.5)).frame(width: Space.inline, height: Space.inline) }
                        }
                        .scaleEffect(index == shown ? 1.08 : 1)
                        .zIndex(index == shown ? 1 : 0)
                }
            }
            .padding(.top, Space.inline)
            Text(faces.people[shown].status).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(1).padding(.top, Space.pair + 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 3.2.4 前后两张对照

/// 同一个角度的两张照片叠在一起，中间一条线分开，左边之前、右边现在。按住中线左右拖看之前和现在；松手线回到中间。
struct PhotoPairForm: View {
    let pair: CardForm.PhotoPair
    let state: FormState
    @State private var split: CGFloat = 0.5

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    FormPhoto(src: pair.before)
                    FormPhoto(src: pair.after)
                        .mask(alignment: .trailing) { Rectangle().frame(width: proxy.size.width * (1 - split)) }
                    Rectangle().fill(Color.white).frame(width: 2).offset(x: proxy.size.width * split - 1)
                    Circle().fill(Color.white).shadow(color: .black.opacity(Fill.strong), radius: 4, y: 2)
                        .frame(width: Space.row * 2 - 2, height: Space.row * 2 - 2)
                        .offset(x: proxy.size.width * split - Space.row + 1)
                    tag(pair.beforeTag ?? String(localized: "之前", comment: "前后两张对照左边的小标签"), alignment: .bottomLeading)
                    tag(pair.afterTag ?? String(localized: "现在", comment: "前后两张对照右边的小标签"), alignment: .bottomTrailing)
                }
                .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
                .contentShape(Rectangle())
                .scrub(onChanged: { split = min(max($0.x / proxy.size.width, 0.04), 0.96) },
                       onEnded: { withAnimation(Motion.settle) { split = 0.5 } })
            }
            .padding(.top, Space.pair)
            FormFooter(label: state.label, state: state)
                .padding(.top, Space.pair)
        }
    }

    private func tag(_ text: String, alignment: Alignment) -> some View {
        Text(text).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(Color.white)
            .padding(.horizontal, Space.pair + 1).padding(.vertical, 2)
            .background(Capsule().fill(Color.black.opacity(Fill.faded)))
            .padding(Space.pair + 1)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
    }
}
