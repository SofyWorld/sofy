import SwiftUI
import SofyCore

// 第三批数的样子（一）：渐变刻度、日出日落弧、月相、雷达图、世界时钟。
// 图都照 library.html 画在 146 宽的格子里（FormCanvas），按卡的实际宽度等比放大。

/// 样张那块 146 宽的格子：坐标、长度按卡的实际宽度等比换算。
struct FormCanvas {
    let scale: CGFloat

    init(width: CGFloat) { scale = width / FormMetrics.canvas }

    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * scale, y: y * scale) }
    func length(_ value: CGFloat) -> CGFloat { value * scale }

    /// 极坐标（和样张一样：0° 朝上，顺时针）。
    func polar(_ cx: CGFloat, _ cy: CGFloat, _ radius: CGFloat, _ degrees: Double) -> CGPoint {
        let angle = (degrees - 90) * .pi / 180
        return point(cx + radius * CGFloat(cos(angle)), cy + radius * CGFloat(sin(angle)))
    }
}

/// 一段字钉在某一点：起头、居中或收尾对齐到这一点（刻度两端的字不出格）。
struct PinnedText: View {
    let text: String
    let at: CGPoint
    var anchor: HorizontalAlignment = .center
    var font: Font = .thingText(FormType.tiny, weight: .bold)
    var color: Color

    var body: some View {
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .fixedSize()
            .frame(width: 1, alignment: Alignment(horizontal: anchor, vertical: .center))
            .position(at)
    }
}

/// 一天里第几分钟写成「06:32」。
func minuteClock(_ minute: Int) -> String {
    let whole = ((minute % 1440) + 1440) % 1440
    return String(format: "%02d:%02d", whole / 60, whole % 60)
}

// MARK: 1.1.7 渐变刻度

/// 大数是指数，下面一条从淡蓝渐到红的色带，钮停在当前值上，色带下三处小字。
struct ScaleForm: View {
    let scale: CardForm.Scale
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(scale.value.formatted(.number.precision(.fractionLength(0))))
                .font(.thingDigits(FormType.gauge, weight: .heavy))
                .foregroundStyle(ink)
                .padding(.top, Space.pair)
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                ZStack(alignment: .topLeading) {
                    Capsule()
                        .fill(LinearGradient(stops: zip(ScaleBand.stops, ScaleBand.locations).map { Gradient.Stop(color: $0, location: $1) },
                                             startPoint: .leading, endPoint: .trailing))
                        .frame(width: proxy.size.width, height: canvas.length(FormMetrics.scaleBand))
                        .offset(y: canvas.length(9))
                    Circle()
                        .fill(paper)
                        .overlay(Circle().strokeBorder(ink, lineWidth: 3))
                        .frame(width: canvas.length(FormMetrics.scaleKnob), height: canvas.length(FormMetrics.scaleKnob))
                        .position(canvas.point(x(scale.value), 13.5))
                    ForEach(Array(scale.ticks.enumerated()), id: \.offset) { index, tick in
                        PinnedText(text: tick.text, at: canvas.point(CGFloat(scale.position(tick.at)) * FormMetrics.canvas, 31),
                                   anchor: index == 0 ? .leading : index == scale.ticks.count - 1 ? .trailing : .center,
                                   color: ink.opacity(Fill.faded))
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 38, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }

    /// 一个数在格子里的横坐标；钮不贴出两端。
    private func x(_ number: Double) -> CGFloat {
        min(max(CGFloat(scale.position(number)) * FormMetrics.canvas, 8), FormMetrics.canvas - 8)
    }
}

// MARK: 1.1.9 日出日落弧

/// 一道从开始到结束的弧，走过的那段实线，红点是现在。按住在弧上拖，红点跟着走，左下角说那个钟点离结束还剩多久；松手回到现在。
struct ArcForm: View {
    let arc: CardForm.Arc
    let state: FormState
    @State private var dragged: Double?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let shown = dragged ?? arc.position(arc.now)
                ZStack(alignment: .topLeading) {
                    Path { path in
                        path.move(to: canvas.point(0, 54))
                        path.addLine(to: canvas.point(FormMetrics.canvas, 54))
                    }
                    .stroke(ink.opacity(Fill.regular), lineWidth: 1.4)
                    trail(to: 1, canvas: canvas).stroke(ink.opacity(Fill.strong), style: StrokeStyle(lineWidth: 1.4, dash: [3, 4]))
                    trail(to: shown, canvas: canvas).stroke(ink, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                    Circle().fill(accent)
                        .frame(width: canvas.length(13), height: canvas.length(13))
                        .position(spot(shown, canvas: canvas))
                    PinnedText(text: minuteClock(arc.start), at: canvas.point(13, 65), color: ink.opacity(Fill.faded))
                    PinnedText(text: minuteClock(arc.end), at: canvas.point(133, 65), font: .thingDigits(FormType.tiny, weight: .heavy), color: ink)
                }
                .contentShape(Rectangle())
                .scrub(onChanged: { scrub(to: $0.x / canvas.scale) }, onEnded: {
                    withAnimation(Motion.small) { dragged = nil }
                    state.reset()
                })
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    /// 弧上 0...1 那一点（样张：圆心 73,54，横半径 60，竖半径 46）。
    private func spot(_ fraction: Double, canvas: FormCanvas) -> CGPoint {
        let theta = Double.pi * (1 - fraction)
        return canvas.point(73 + 60 * CGFloat(cos(theta)), 54 - 46 * CGFloat(sin(theta)))
    }

    private func trail(to fraction: Double, canvas: FormCanvas) -> Path {
        Path { path in
            let steps = 32
            path.move(to: spot(0, canvas: canvas))
            for step in 1...steps { path.addLine(to: spot(fraction * Double(step) / Double(steps), canvas: canvas)) }
        }
    }

    private func scrub(to x: CGFloat) {
        let fraction = Double(min(max((x - 13) / 120, 0), 1))
        dragged = fraction
        let minute = arc.start + Int((fraction * Double(arc.end - arc.start)).rounded())
        let left = arc.end - minute
        let clock = minuteClock(minute)
        let remaining: String
        if left >= 60 {
            let hours = (Double(left) / 60).formatted(.number.precision(.fractionLength(0...1)))
            remaining = String(localized: "form.arc.hours", defaultValue: "\(clock)，还剩 \(hours) 小时", comment: "日出日落弧拖到某个钟点：离结束还剩几小时")
        } else if left > 0 {
            remaining = String(localized: "form.arc.minutes", defaultValue: "\(clock)，还剩 \(left) 分钟", comment: "日出日落弧拖到某个钟点：离结束还剩几分钟")
        } else {
            remaining = String(localized: "form.arc.end", defaultValue: "\(clock)，\(arc.endText)", comment: "日出日落弧拖到末尾：结束时说的那句（天黑了）")
        }
        state.note = remaining
    }
}

// MARK: 1.1.10 月相

/// 左边一轮月亮，右边月出时间和方位。
struct MoonForm: View {
    let moon: CardForm.Moon
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var night: CardForm.MoonNight { moon.tonight }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.row) {
                MoonDisc(phase: night.phase)
                    .aspectRatio(1, contentMode: .fit)
                    .frame(maxWidth: FormMetrics.moon, maxHeight: FormMetrics.moon)
                VStack(alignment: .leading, spacing: 2) {
                    Text(String(localized: "月出", comment: "月相卡：月亮升起的时间前面那两个字"))
                        .font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                    Text(night.rise).font(.thingDigits(FormType.middle, weight: .heavy)).foregroundStyle(ink).contentTransition(.numericText())
                    Text(night.direction).font(.thingText(FormType.tiny, weight: .bold)).thingInk(.tertiary).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }
}

/// 一轮月亮：亮的那块按月相算（明暗交界是一道半椭圆），暗的那块露出卡底。月亮一直是白的。
private struct MoonDisc: View {
    let phase: Double

    var body: some View {
        let lit = MoonLit(phase: phase)
        ZStack {
            Circle().fill(Color.white.opacity(Fill.subtle))
            ZStack {
                Color.white
                // 三个淡淡的环形山（样张里的位置，按 56 的月面）。
                GeometryReader { proxy in
                    let unit = proxy.size.width / 56
                    ForEach(Array([(x: 19.0, y: 19.0, r: 4.5), (x: 35.0, y: 34.0, r: 6.5), (x: 34.0, y: 16.0, r: 3.0)].enumerated()), id: \.offset) { _, crater in
                        Circle().fill(Color.inkOnWhite.opacity(Fill.subtle))
                            .frame(width: crater.r * 2 * unit, height: crater.r * 2 * unit)
                            .position(x: crater.x * unit, y: crater.y * unit)
                    }
                }
            }
            .clipShape(lit)
        }
        .padding(5)
        .shadow(color: .white.opacity(Fill.strong), radius: 12)
        .animation(Motion.small, value: phase)
        .accessibilityHidden(true)
    }
}

/// 月亮亮的那块。phase 0 新月、0.25 上弦（右半亮）、0.5 满月、0.75 下弦（左半亮）。
private struct MoonLit: Shape {
    var phase: Double
    var animatableData: Double {
        get { phase }
        set { phase = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let radius = min(rect.width, rect.height) / 2
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let waxing = phase.truncatingRemainder(dividingBy: 1) < 0.5
        // 交界线上每一点的横坐标 = 半宽 × cos(2π·月相)；上半月亮在右边，下半月亮在左边。
        let bend = CGFloat(cos(2 * .pi * phase)) * (waxing ? 1 : -1)
        let limb: CGFloat = waxing ? 1 : -1
        let steps = 32
        var path = Path()
        for step in 0...steps {
            let y = -radius + 2 * radius * CGFloat(step) / CGFloat(steps)
            let half = sqrt(max(radius * radius - y * y, 0))
            let point = CGPoint(x: center.x + limb * half, y: center.y + y)
            if step == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        for step in stride(from: steps, through: 0, by: -1) {
            let y = -radius + 2 * radius * CGFloat(step) / CGFloat(steps)
            let half = sqrt(max(radius * radius - y * y, 0))
            path.addLine(to: CGPoint(x: center.x + bend * half, y: center.y + y))
        }
        path.closeSubpath()
        return path
    }
}

// MARK: 1.2.3 雷达图

/// 几项分数围成一圈，最弱那一角红点。
struct RadarForm: View {
    let radar: CardForm.Radar
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private let center = (x: CGFloat(94), y: CGFloat(33))
    private let radius: CGFloat = 21

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let points = radar.items.indices.map { corner($0, reach: share(radar.items[$0].value), canvas: canvas) }
                ZStack(alignment: .topLeading) {
                    ForEach([1.0, 0.5], id: \.self) { ring in
                        polygon(radar.items.indices.map { corner($0, reach: ring, canvas: canvas) })
                            .stroke(ink.opacity(Fill.regular), lineWidth: 1)
                    }
                    polygon(points).fill(ink.opacity(Fill.hairline))
                    polygon(points).stroke(ink, style: StrokeStyle(lineWidth: 2, lineJoin: .round))
                    if let highlight = radar.highlight, points.indices.contains(highlight) {
                        Circle().fill(accent).frame(width: canvas.length(9), height: canvas.length(9)).position(points[highlight])
                    }
                    ForEach(Array(radar.items.enumerated()), id: \.offset) { index, item in
                        Text(item.label)
                            .font(.thingText(FormType.note, weight: .heavy))
                            .foregroundStyle(index == radar.highlight ? accent : ink)
                            .frame(width: canvas.length(24), height: canvas.length(24))
                            .position(corner(index, reach: (radius + 9) / radius, canvas: canvas))
                    }
                }
            }
            .aspectRatio(FormMetrics.canvas / 68, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func share(_ value: Double) -> Double {
        min(max((value - radar.scaleMin) / max(radar.scaleMax - radar.scaleMin, 1), 0), 1)
    }

    /// 第几个角上、离圆心几成远的那一点：上、右、下、左（几项就均分一圈）。
    private func corner(_ index: Int, reach: Double, canvas: FormCanvas) -> CGPoint {
        canvas.polar(center.x, center.y, radius * CGFloat(reach), 360 / Double(max(radar.items.count, 1)) * Double(index))
    }

    private func polygon(_ points: [CGPoint]) -> Path {
        Path { path in
            path.addLines(points)
            path.closeSubpath()
        }
    }
}

// MARK: 1.2.6 世界时钟

/// 几个钟并排，下面地名和钟点（按时区和此刻算）。白天白盘、夜里黑盘，红只给白盘的分针。
struct ClocksForm: View {
    let clocks: [CardForm.WorldClock]
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        TimelineView(.everyMinute) { timeline in
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                HStack(alignment: .top, spacing: 0) {
                    ForEach(Array(clocks.enumerated()), id: \.offset) { _, clock in
                        let parts = time(clock, at: timeline.date)
                        VStack(spacing: Space.pair) {
                            ClockFace(hour: parts.hour, minute: parts.minute)
                                .frame(width: FormMetrics.clock, height: FormMetrics.clock)
                            VStack(spacing: 1) {
                                Text(clock.label).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).lineLimit(1)
                                Text(minuteClock(parts.hour * 60 + parts.minute))
                                    .font(.thingDigits(FormType.tiny, weight: .bold)).thingInk(.tertiary)
                            }
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                Spacer(minLength: 0)
                FormFooter(label: state.label, state: state)
            }
        }
    }

    private func time(_ clock: CardForm.WorldClock, at date: Date) -> (hour: Int, minute: Int) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: clock.timeZone) ?? .current
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return (parts.hour ?? 0, parts.minute ?? 0)
    }
}

/// 一个钟面：12 道刻度、时针、分针。6 点到 18 点白盘（墨色针、分针红），夜里黑盘（白针）。
/// 盘色是钟本身的颜色，不跟着卡底和深浅模式反过来。
private struct ClockFace: View {
    let hour: Int
    let minute: Int

    private var night: Bool { hour < 6 || hour >= 18 }

    var body: some View {
        GeometryReader { proxy in
            let side = proxy.size.width
            let face = night ? Color.inkOnWhite : Color.white
            let hand = night ? Color.white : Color.inkOnWhite
            let red = night ? hand : ThingGround.cadmium.fill
            ZStack {
                Circle().fill(face)
                Circle().strokeBorder((night ? Color.white : Color.inkOnWhite).opacity(Fill.regular), lineWidth: 1.4)
                ForEach(0..<12, id: \.self) { tick in
                    Rectangle().fill(hand.opacity(Fill.strong))
                        .frame(width: 1, height: side * 0.06)
                        .offset(y: -side * 0.41)
                        .rotationEffect(.degrees(Double(tick) * 30))
                }
                needle(length: side * 0.24, width: 2.4, color: hand, degrees: (Double(hour % 12) + Double(minute) / 60) * 30)
                needle(length: side * 0.36, width: 1.8, color: red, degrees: Double(minute) * 6)
                Circle().fill(red).frame(width: 3.6, height: 3.6)
            }
        }
        .accessibilityHidden(true)
    }

    private func needle(length: CGFloat, width: CGFloat, color: Color, degrees: Double) -> some View {
        Capsule().fill(color)
            .frame(width: width, height: length)
            .offset(y: -length / 2)
            .rotationEffect(.degrees(degrees))
    }
}
