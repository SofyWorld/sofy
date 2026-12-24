import SwiftUI

/// 详情正文、走势页里的柱子。
/// 比卡面上的高，柱顶写数；主角一根是强调色，其余淡墨。有平常的量就画一道虚线，一眼看出哪天高哪天低。
/// 柱子多了（走势页的 14 天）只给主角写数、只写头尾和中间的日子，不挤成一排小字。
struct DetailBars: View {
    struct Bar {
        var label: String
        var value: Double
        var text: String
    }

    let bars: [Bar]
    var lead: Int?
    var usual: Double?
    /// 平常那道虚线上写的字（「平常 6时50分」）：只画线不写数，看不出它是多少。
    var usualText: String?
    var accent: Color = .accent
    var ink: Color = .ink

    private var crowded: Bool { bars.count > 7 }

    var body: some View {
        let top = max(bars.map(\.value).max() ?? 0, usual ?? 0, .leastNonzeroMagnitude)
        let lit = lead.flatMap { bars.indices.contains($0) ? $0 : nil } ?? bars.count - 1
        VStack(spacing: Space.pair) {
            HStack(alignment: .bottom, spacing: crowded ? Space.pair : Space.inline) {
                ForEach(bars.indices, id: \.self) { index in
                    VStack(spacing: Space.pair) {
                        if !crowded || index == lit {
                            Text(bars[index].text)
                                .font(.chartLabel)
                                .foregroundStyle(index == lit ? ink : Color.mute)
                                .lineLimit(1)
                                .minimumScaleFactor(0.6)
                                .fixedSize(horizontal: crowded, vertical: false)
                                .frame(height: ChartMetrics.barValue)
                        }
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(index == lit ? accent : ink.opacity(Fill.regular))
                            .frame(maxWidth: ChartMetrics.barWidth)
                            .frame(height: max(Space.pair, ChartMetrics.detailBars * CGFloat(max(bars[index].value, 0) / top)))
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: ChartMetrics.detailBars + ChartMetrics.barValue + Space.pair, alignment: .bottom)
            .overlay(alignment: .bottom) {
                if let usual, usual > 0 {
                    Line()
                        .stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: ChartMetrics.line, dash: [Space.pair, Space.pair]))
                        .frame(height: ChartMetrics.line)
                        .offset(y: -ChartMetrics.detailBars * CGFloat(usual / top))
                }
            }
            HStack(spacing: crowded ? Space.pair : Space.inline) {
                ForEach(bars.indices, id: \.self) { index in
                    Text(showsLabel(index, lit: lit) ? bars[index].label : " ")
                        .font(.chartLabel)
                        .foregroundStyle(Color.mute)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .fixedSize(horizontal: crowded, vertical: false)
                        .frame(maxWidth: .infinity)
                }
            }
            // 平常那道虚线写什么，放在图下面一行（图例），不写在线上：线上的字会压到柱顶的数。
            if let usual, usual > 0, let usualText {
                HStack(spacing: Space.inline) {
                    Line()
                        .stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: ChartMetrics.line, dash: [Space.pair, Space.pair]))
                        .frame(width: ChartMetrics.swatch * 2, height: ChartMetrics.line)
                    Text(usualText).font(.chartLabel).foregroundStyle(Color.mute)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, Space.pair)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(bars.map { "\($0.label) \($0.text)" }.formatted())
    }

    private func showsLabel(_ index: Int, lit: Int) -> Bool {
        !crowded || index == 0 || index == lit || index == bars.count - 1 || index == bars.count / 2
    }

    private struct Line: Shape {
        func path(in rect: CGRect) -> Path {
            var path = Path()
            path.move(to: CGPoint(x: rect.minX, y: rect.midY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            return path
        }
    }
}

/// 几块合起来是一个整体（钱花在哪几样、一晚睡眠的几段）：一条按比例分开的横条，下面每一块一行，名字、量、占几成。
/// 主角那块是强调色，其余几块淡墨一块比一块浅。
struct ShareBar: View {
    struct Part {
        var label: String
        var value: Double
        /// 占几成，写好的（「42%」）。
        var share: String
        /// 这一块自己的量（「26.08元」），只有百分比的没有。
        var note: String?
    }

    let parts: [Part]
    var lead = 0
    /// 整条代表多少（写的是百分比时是 100）：几块加起来不到它，剩下那截空着，不把几块撑满整条。
    var whole: Double?
    var accent: Color = .accent
    var ink: Color = .ink

    var body: some View {
        let total = max(parts.map { max($0.value, 0) }.reduce(0, +), whole ?? 0, .leastNonzeroMagnitude)
        VStack(alignment: .leading, spacing: Space.row) {
            GeometryReader { box in
                let gaps = Space.pair / 2 * CGFloat(max(parts.count - 1, 0))
                HStack(spacing: Space.pair / 2) {
                    ForEach(parts.indices, id: \.self) { index in
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(tint(index))
                            .frame(width: max(Space.pair, (box.size.width - gaps) * CGFloat(max(parts[index].value, 0) / total)))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(ink.opacity(Fill.subtle), in: RoundedRectangle(cornerRadius: Radius.bar, style: .continuous))
            }
            .frame(height: ChartMetrics.shareBar)
            VStack(alignment: .leading, spacing: Space.inline) {
                ForEach(parts.indices, id: \.self) { index in
                    HStack(spacing: Space.inline) {
                        RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                            .fill(tint(index))
                            .frame(width: ChartMetrics.swatch, height: ChartMetrics.swatch)
                        Text(parts[index].label).font(.small14).foregroundStyle(ink).lineLimit(1)
                        Spacer(minLength: Space.inline)
                        if let note = parts[index].note { Text(note).font(.small14).foregroundStyle(Color.mute).lineLimit(1) }
                        Text(parts[index].share)
                            .font(.small14.weight(index == lead ? .semibold : .regular))
                            .foregroundStyle(index == lead ? ink : Color.mute)
                            .monospacedDigit()
                    }
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// 主角强调色；其余几块按先后一块比一块浅。
    private func tint(_ index: Int) -> Color {
        if index == lead { return accent }
        let rest = [Fill.strong, Fill.regular, Fill.hairline]
        let order = index < lead ? index : index - 1
        return ink.opacity(rest[min(order, rest.count - 1)])
    }
}
