import SwiftUI
import SofyCore

// 第四批（三）：链接预览、名片、航班卡、站牌、换算、词典卡。

// MARK: 6.1.13 链接预览

/// 标题下面一块浅底：文章标题两行，下面网页配图缩成的小方块和域名。点卡片交给浏览器打开。
struct LinkForm: View {
    let link: CardForm.LinkPreview
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            // 标题在卡框左上角，下面这块只剩约 146 宽：文章标题占满整行（两行），配图缩成域名前面的小方块，
            // 不和标题抢宽度（真机：标题和配图并排，只剩「Agents 记…」）。
            VStack(alignment: .leading, spacing: Space.pair + 1) {
                Text(link.headline).font(.thingText(FormType.lead, weight: .heavy)).lineLimit(2)
                    .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: Space.pair) {
                    if link.thumb != nil {
                        FormRemoteImage(src: link.thumb)
                            .frame(width: Space.row + 4, height: Space.row + 4)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                    } else {
                        Image(systemName: "globe").font(.glyph(.mini)).opacity(Fill.faded)
                    }
                    Text(Self.domain(link.site)).font(.thingText(FormType.tiny, weight: .bold)).lineLimit(1).truncationMode(.middle).opacity(Fill.faded)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(ink)
            .padding(Space.inline)
            .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(ink.opacity(Fill.subtle)))
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .modifier(OpenCardModifier(handoff: link.handoff, done: String(localized: "已在浏览器打开", comment: "链接预览点过以后左下角"),
                                   state: state))
    }

    /// 域名去掉协议和 www.，省下的宽度给名字本身。
    private static func domain(_ site: String) -> String {
        var text = site
        for prefix in ["https://", "http://", "www."] where text.hasPrefix(prefix) { text.removeFirst(prefix.count) }
        return text.hasSuffix("/") ? String(text.dropLast()) : text
    }
}

// MARK: 6.1.14 名片

/// 圆头像、名字、职位、单位。右下角是卡上原有的按钮（加好友、打电话，交给 Sofy 或别的 App）。
struct ContactForm: View {
    let contact: CardForm.Contact
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 这是谁、为什么拿出来在卡框的标题里；下面头像和名字、身份并排。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: Space.inline) {
                FormRemoteImage(src: contact.avatar)
                    .frame(width: FormMetrics.avatar, height: FormMetrics.avatar)
                    .background(Circle().fill(ink.opacity(Fill.subtle)))
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 1) {
                    Text(contact.name).font(.thingSerif(FormType.value)).lineLimit(1)
                    Text(contact.role).font(.thingText(FormType.note, weight: .bold)).thingFade(.tertiary).lineLimit(1)
                    if let org = contact.org { Text(org).font(.thingText(FormType.note, weight: .heavy)).lineLimit(1) }
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .foregroundStyle(ink)
    }
}

// MARK: 6.2.1 航班卡

/// 航班号在标题，下面出发、到达三字码和钟点，中间一道虚线弧（飞机按进度停在弧上），再下面用时、状态和登机口。
struct FlightForm: View {
    let flight: CardForm.Flight
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                end(flight.from, flight.depart, alignment: .leading)
                Spacer(minLength: Space.pair)
                FlightArc(progress: flight.progress).frame(width: Space.row * 4 - 4, height: Space.row * 2 - 2)
                Spacer(minLength: Space.pair)
                end(flight.to, flight.arrive, alignment: .trailing)
            }
            .padding(.top, Space.pair)
            Text([flight.status, flight.gate].compactMap { $0 }.joined(separator: "\n"))
                .font(.thingText(FormType.note, weight: .bold))
                .opacity(Fill.soft)
                .lineSpacing(2)
                .padding(.top, Space.inline - 1)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .foregroundStyle(ink)
        .accessibilityElement(children: .combine)
    }

    private func end(_ code: String, _ time: String, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 1) {
            Text(code).font(.thingDigits(FormType.title + 1, weight: .heavy))
            Text(time).font(.thingDigits(FormType.tiny, weight: .bold)).thingFade(.secondary)
        }
    }
}

/// 两地之间一道虚线弧，一个点是飞机走到的位置。
private struct FlightArc: View {
    let progress: Double
    @Environment(\.thingInk) private var ink

    private static func control(in size: CGSize) -> CGPoint { CGPoint(x: size.width / 2, y: -size.height * 0.18) }

    /// 二次贝塞尔上 t 那一点：两端贴底，控制点在正上方。
    private static func point(_ t: Double, in size: CGSize) -> CGPoint {
        let start = CGPoint(x: size.width * 0.07, y: size.height * 0.86)
        let end = CGPoint(x: size.width * 0.93, y: size.height * 0.86)
        let mid = control(in: size)
        let u = CGFloat(1 - t), v = CGFloat(t)
        let x = u * u * start.x + 2 * u * v * mid.x + v * v * end.x
        let y = u * u * start.y + 2 * u * v * mid.y + v * v * end.y
        return CGPoint(x: x, y: y)
    }

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            ZStack(alignment: .topLeading) {
                Path { path in
                    path.move(to: Self.point(0, in: size))
                    path.addQuadCurve(to: Self.point(1, in: size), control: Self.control(in: size))
                }
                .stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 1.4, dash: [2.5, 2.5]))
                Circle().fill(ink).frame(width: 6.4, height: 6.4).position(Self.point(max(progress, 0.22), in: size))
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: 6.2.3 站牌

/// 每条线一行：线名、一条站点小路（车停在离你几站的位置）、还差几站。亮最近那条。
struct StopsForm: View {
    let stops: CardForm.Stops
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 2) {
                ForEach(Array(stops.rows.enumerated()), id: \.offset) { index, row in
                    let on = stops.highlight == index
                    HStack(spacing: Space.pair + 1) {
                        Text(row.name).font(.thingDigits(FormType.lead, weight: .heavy)).frame(width: Space.row * 3, alignment: .leading).lineLimit(1)
                        road(left: row.left, red: on)
                        Text(row.leftText).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(on ? ink : ink.opacity(Fill.faded))
                    }
                    .padding(.horizontal, Space.pair)
                    .padding(.vertical, 3)
                }
            }
            .foregroundStyle(ink)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 六个点：最右是你在的站，车停在离你 left 站的地方。
    private func road(left: Int, red: Bool) -> some View {
        HStack(spacing: 0) {
            ForEach(0..<6, id: \.self) { stop in
                let bus = stop == 5 - left, here = stop == 5
                ZStack {
                    if stop < 5 { Rectangle().fill(ink.opacity(Fill.regular)).frame(height: 1.5).offset(x: Space.inline / 2) }
                    Circle()
                        .fill(bus ? (red ? accent : ink) : here ? ink : ink.opacity(Fill.strong))
                        .frame(width: bus || here ? Space.inline - 1 : Space.pair, height: bus || here ? Space.inline - 1 : Space.pair)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: 6.2.4 换算

/// 上格一个数，下格按比率跟着算。
struct ConvertForm: View {
    let convert: CardForm.Convert
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        let amount = convert.amounts[0]
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 2) {
                cell(convert.fromName, amount, on: false)
                Text("⇅").font(.thingText(FormType.note, weight: .bold)).thingFade(.tertiary)
                cell(convert.toName, amount * convert.rate, on: true)
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func cell(_ name: String, _ value: Double, on: Bool) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(name).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary)
            Spacer(minLength: Space.pair)
            Text(value.formatted(.number.precision(.fractionLength(0)))).font(.thingDigits(FormType.value + 2, weight: .bold))
                .lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.value + 2))
        }
        .foregroundStyle(on ? paper : ink)
        .padding(.horizontal, Space.inline)
        .padding(.vertical, Space.pair + 1)
        .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(on ? ink : ink.opacity(Fill.subtle)))
    }
}

// MARK: 6.6.4 词典卡

/// 第几次见到、词、音标、词性和意思。上次见到它的那句不在卡上翻。
struct DictionaryForm: View {
    let entry: CardForm.Dictionary
    let state: FormState

    var body: some View {
        front
            .foregroundStyle(ink)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .accessibilityElement(children: .combine)
    }

    @Environment(\.thingInk) private var ink

    private var front: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 为什么今天看这个词在卡框的标题里；下面词和音标一行，词性和意思一行。
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                Text(entry.word).font(.thingDigits(FormType.word, weight: .bold)).lineLimit(1).minimumScaleFactor(ThingType.shrink(from: FormType.word))
                if let phonetic = entry.phonetic { Text(phonetic).font(.thingText(FormType.note, weight: .medium)).thingFade(.tertiary).lineLimit(1) }
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                if let pos = entry.pos { Text(pos).font(.thingText(FormType.lead).italic()).thingFade(.tertiary) }
                Text(entry.meaning).font(.thingSerif(FormType.strong)).lineLimit(state.context.large ? 2 : 1)
            }
            .padding(.top, Space.pair)
        }
    }
}
