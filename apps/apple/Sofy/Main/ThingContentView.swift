import SwiftUI
import SofyCore

/// 卡的内容层：现有的几种内容块的画法（样子库按编号做好以前的通用画法）。字色跟着底走（thingInk）。
/// 字号跟着 thingBody（放不下整张卡缩到 9.5），条数已经按方卡的高度裁过（ThingFace.fitted），不截断。
struct ThingContentView: View {
    let content: ThingFace.Content
    /// 卡的标题：物件没写是哪件时按它猜。
    let title: String
    let large: Bool
    @Environment(\.thingInk) private var ink
    @Environment(\.thingObjectBare) private var objectBare
    @Environment(\.thingBody) private var size

    var body: some View {
        switch content {
        case .text(let paragraphs):
            VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
                ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, paragraph in
                    body(paragraph, level: Fill.soft)
                }
            }
        case .list(let items):
            lines(items.map { (mark: "circle.fill", text: $0) }, markSize: .mini)
        case .steps(let done, let total, let next):
            VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
                meter(total > 0 ? Double(done) / Double(total) : 0)
                Text(String(localized: "做完 \(done) 步，一共 \(total) 步", comment: "事卡上步骤的进度"))
                    .font(.thingText(ThingType.tag, weight: .medium))
                    .thingInk(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                lines(next.map { (mark: "circle", text: $0) }, markSize: .mini)
            }
        case .rows(let rows):
            VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                        Text(row.time)
                            .font(.thingDigits(size))
                            .thingInk(.secondary)
                            .fixedSize()
                        body(row.title, level: 1)
                    }
                }
            }
        case .facts(let facts):
            VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
                ForEach(Array(facts.enumerated()), id: \.offset) { _, fact in
                    // 一行放得下就左右排；放不下换成上下两行，名字不被挤成一列竖字，值整句换行、不截省略号
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                            if !fact.label.isEmpty { body(fact.label, level: Fill.soft).fixedSize() }
                            Spacer(minLength: 0)
                            Text(fact.value)
                                .font(.thingDigits(ThingType.fact))
                                .foregroundStyle(ink)
                                .fixedSize()
                        }
                        VStack(alignment: .leading, spacing: ThingCardMetrics.line / 2) {
                            if !fact.label.isEmpty { body(fact.label, level: Fill.soft) }
                            Text(fact.value)
                                .font(.thingText(ThingType.body, weight: .semibold))
                                .foregroundStyle(ink)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        case .meter(let value):
            meter(value)
        case .quote(let who, let text):
            VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
                Text(text)
                    .font(.thingSerif(ThingType.words.tile * 0.8))
                    .foregroundStyle(ink)
                    .minimumScaleFactor(ThingType.shrink(from: ThingType.words.tile * 0.8))
                    .fixedSize(horizontal: false, vertical: true)
                if !who.isEmpty { body(who, level: Fill.soft) }
            }
        case .object(let name):
            if let name = ClayObject.corner(name, title: title) { object(name) }
        case .awaiting:
            // 还没有进展的在追的事：猜得出物件就摆物件，猜不出写一行灰字，不留一块空色。
            if let name = ClayObject.corner(nil, title: title) {
                object(name)
            } else {
                Text(String(localized: "有了新动静会放在这里", comment: "长期里一件在追的事还没有任何进展时，卡上的一行灰字"))
                    .font(.thingText(size))
                    .thingInk(.tertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// 方卡里位置不够时物件自己缩，不把卡撑高。
    private func object(_ name: String) -> some View {
        let side = large ? ThingCardMetrics.object.large : ThingCardMetrics.object.tile
        return NamedClayObjectView(name: name, size: side, bare: objectBare)
            .frame(width: side, height: side)
            .frame(maxWidth: .infinity, maxHeight: side)
            .layoutPriority(-1)
            .accessibilityHidden(true)
    }

    private func body(_ text: String, level: Double) -> some View {
        Text(text)
            .font(.thingText(size))
            .foregroundStyle(ink.opacity(level))
            .fixedSize(horizontal: false, vertical: true)
    }

    private func lines(_ items: [(mark: String, text: String)], markSize: GlyphSize) -> some View {
        VStack(alignment: .leading, spacing: ThingCardMetrics.line) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Image(systemName: item.mark)
                        .font(.glyph(markSize))
                        .thingInk(.tertiary)
                    body(item.text, level: 1)
                }
            }
        }
    }

    private func meter(_ value: Double) -> some View {
        Capsule()
            .fill(ink.opacity(Fill.regular))
            .frame(height: ThingCardMetrics.meter)
            .overlay(alignment: .leading) {
                GeometryReader { proxy in
                    Capsule().fill(ink).frame(width: proxy.size.width * min(max(value, 0), 1))
                }
            }
            .accessibilityLabel(Text(value, format: .percent.precision(.fractionLength(0))))
    }
}
