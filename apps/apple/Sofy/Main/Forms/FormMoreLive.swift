import AVFoundation
import SwiftUI
import SofyCore
import SofyWire

// 第六批（三）：一段对话、思维导图、线路条、天气条、比分、呼吸圈。

// MARK: 2.3.4 一段对话

/// 用手机本地的声音一句句念（LocalVoice 挑声音，和跟读同一套）；念完一句接下一句，停下就清空。
@MainActor @Observable
final class FormReader: NSObject {
    private(set) var current: Int?
    @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
    @ObservationIgnored private var lines: [String] = []
    @ObservationIgnored private var queue: [Int] = []

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    var reading: Bool { current != nil }

    /// 从 indices 里的第一句念起，念完一句接下一句。
    func read(_ lines: [String], indices: [Int]) {
        stop()
        self.lines = lines
        queue = indices
        next()
    }

    func stop() {
        queue = []
        current = nil
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
    }

    fileprivate func next() {
        guard !queue.isEmpty else { current = nil; return }
        let index = queue.removeFirst()
        current = index
        let utterance = AVSpeechUtterance(string: lines[index])
        utterance.voice = LocalVoice.voice(for: lines[index])
        synthesizer.speak(utterance)
    }
}

extension FormReader: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.next() }
    }
}

/// 几句对话的气泡：对方的浅底在左，他自己的黑底在右，正在念的那句描红边。右下角从头放一遍，左下角写在读第几句；放的时候再点停。
struct DialogueForm: View {
    let dialogue: CardForm.Dialogue
    let state: FormState
    @State private var reader = FormReader()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(spacing: 4) {
                ForEach(Array(dialogue.lines.enumerated()), id: \.offset) { index, line in
                    Text(line.text)
                        .font(.thingText(FormType.lead, weight: .bold))
                        .foregroundStyle(line.mine ? paper : ink)
                        .lineLimit(2)
                        .padding(.horizontal, Space.pair + 3)
                        .padding(.vertical, Space.pair + 1)
                        .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).fill(line.mine ? ink : ink.opacity(Fill.subtle)))
                        .overlay(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).strokeBorder(accent, lineWidth: reader.current == index ? 2 : 0))
                        .frame(maxWidth: .infinity, alignment: line.mine ? .trailing : .leading)
                        .padding(line.mine ? .leading : .trailing, Space.row * 2)
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: reader.current.map { String(localized: "form.dialogue.reading", defaultValue: "在读第 \($0 + 1) 句", comment: "一段对话放的时候左下角：在读第几句") } ?? state.label) {
                Button {
                    if reader.reading { reader.stop() } else { reader.read(dialogue.lines.map(\.text), indices: Array(dialogue.lines.indices)) }
                    Haptics.play(.press)
                } label: {
                    Image(systemName: reader.reading ? "stop.fill" : "play.fill")
                        .font(.glyph(.mini, weight: .bold))
                        .foregroundStyle(paper)
                        .frame(width: ThingCardMetrics.button, height: ThingCardMetrics.button)
                        .background(Circle().fill(ink))
                }
                .buttonStyle(PressableStyle())
                .accessibilityLabel(reader.reading ? String(localized: "停", comment: "一段对话右下角：停下不念了") : String(localized: "放一遍", comment: "一段对话右下角：从头念一遍"))
            }
        }
        .onDisappear { reader.stop() }
    }
}

// MARK: 2.6.1 思维导图

/// 中间一个词（黑底），四个角四个分支连着线。
struct MindmapForm: View {
    let mindmap: CardForm.Mindmap
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { proxy in
                let size = proxy.size
                let corners: [(Alignment, CGPoint)] = [(.topLeading, CGPoint(x: size.width * 0.15, y: size.height * 0.13)), (.topTrailing, CGPoint(x: size.width * 0.85, y: size.height * 0.13)),
                                                       (.bottomLeading, CGPoint(x: size.width * 0.15, y: size.height * 0.87)), (.bottomTrailing, CGPoint(x: size.width * 0.85, y: size.height * 0.87))]
                ZStack {
                    Path { path in
                        for corner in corners { path.move(to: CGPoint(x: size.width / 2, y: size.height / 2)); path.addLine(to: corner.1) }
                    }
                    .stroke(ink.opacity(Fill.faded - Fill.hairline), lineWidth: 1.2)
                    ForEach(Array(mindmap.branches.prefix(4).enumerated()), id: \.offset) { index, branch in
                        Text(branch.label)
                            .font(.thingText(FormType.note, weight: .bold))
                            .foregroundStyle(ink)
                            .lineLimit(1)
                            .padding(.horizontal, 4)
                            .frame(height: Space.row + 6)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: corners[index].0)
                    }
                    Text(mindmap.center)
                        .font(.thingSerif(FormType.item))
                        .foregroundStyle(paper)
                        .padding(.horizontal, Space.row)
                        .frame(height: Space.row * 2)
                        .background(Capsule().fill(ink))
                }
            }
            .frame(height: FormMetrics.chart + Space.inline)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.2.2 线路条

/// 卡顶线路号和方向，下一班几分钟是翻牌大数，下面五站一条线（你在的站红点）。只画第一个方向：卡上不换内容。
struct LineStripForm: View {
    let strip: CardForm.LineStrip
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper
    @Environment(\.thingOnDark) private var onDark

    private var direction: CardForm.Direction { strip.directions[0] }
    private var stations: [String] { strip.stations }
    private var here: Int { strip.here }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 几分钟到在卡框的标题里；下面一行线路、方向和翻牌的分钟数，再下面一排站。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: 5) {
                Text(strip.line).font(.thingDigits(FormType.lead, weight: .heavy)).foregroundStyle(paper)
                    .frame(width: Space.row + 5, height: Space.row + 5)
                    .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(ink))
                Text(String(localized: "form.line.toward", defaultValue: "\(strip.lineSuffix) 往\(direction.toward)", comment: "线路条卡顶：几号线往哪个方向"))
                    .font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                Spacer(minLength: 0)
                Text("\(direction.minutes)")
                    .font(.thingDigits(FormType.value, weight: .heavy))
                    .foregroundStyle(paper)
                    .frame(minWidth: Space.row * 2)
                    .frame(height: Space.row * 2)
                    .padding(.horizontal, 2)
                    .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(ink))
                    .overlay(Rectangle().fill(paper.opacity(Fill.regular)).frame(height: 1))
                Text(String(localized: "分钟", comment: "线路条：下一班还有几分钟")).font(.thingText(FormType.note, weight: .heavy)).thingInk(.tertiary)
            }
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(stations.enumerated()), id: \.offset) { index, name in
                    VStack(spacing: 3) {
                        Circle().fill(index == here ? accent : ink).frame(width: index == here ? Space.inline : Space.pair * 2, height: index == here ? Space.inline : Space.pair * 2)
                            .frame(height: Space.inline)
                        Text(name).font(.thingText(FormType.tiny - 1, weight: index == here ? .heavy : .semibold))
                            .foregroundStyle(index == here ? ink : ink.opacity(InkLevel.tertiary.thingAlpha(onDark: onDark)))
                            .lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .background(alignment: .top) { Rectangle().fill(ink).frame(height: 2.5).padding(.horizontal, Space.inline).offset(y: Space.inline / 2 - 1) }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.2.5 天气条

/// 几个钟点一排天气图标（要注意的红），下面一条折线写着温度，再下面钟点。右下角「提醒带伞」设提醒，左下角写几点提醒你；再点取消。
struct WeatherStripForm: View {
    let strip: CardForm.WeatherStrip
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: 0) {
                ForEach(Array(strip.hours.enumerated()), id: \.offset) { _, hour in
                    Image(systemName: Self.symbol(hour.icon)).font(.glyph(.mini, weight: .semibold))
                        .foregroundStyle(hour.mark ? accent : ink)
                        .frame(maxWidth: .infinity)
                }
            }
            GeometryReader { proxy in
                let scale = ValueScale(strip.hours.map(\.value), height: proxy.size.height, inset: Space.row)
                let step = proxy.size.width / CGFloat(strip.hours.count)
                let points = strip.hours.indices.map { CGPoint(x: step * (CGFloat($0) + 0.5), y: scale.y(strip.hours[$0].value)) }
                ZStack(alignment: .topLeading) {
                    Path { $0.addLines(points) }.stroke(ink, lineWidth: 1.8)
                    ForEach(Array(points.enumerated()), id: \.offset) { index, point in
                        Circle().fill(ink).frame(width: 4.4, height: 4.4).position(point)
                        Text(strip.hours[index].value.formatted(.number.precision(.fractionLength(0))) + strip.valueUnit)
                            .font(.thingSerif(FormType.tiny)).foregroundStyle(ink).position(x: point.x, y: point.y - Space.inline)
                    }
                }
            }
            .frame(height: FormMetrics.chart - Space.row * 2)
            HStack(spacing: 0) {
                ForEach(Array(strip.hours.enumerated()), id: \.offset) { _, hour in
                    Text("\(hour.hour)").font(.thingDigits(FormType.tiny, weight: .bold)).thingInk(.tertiary).frame(maxWidth: .infinity)
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let handoff = strip.handoff {
                    HandoffButton(handoff: handoff, state: state, label: String(localized: "提醒带伞", comment: "天气条右下角：到点提醒带伞"))
                } else {
                    FormCorner(state: state)
                }
            }
        }
    }

    private static func symbol(_ icon: String) -> String {
        switch icon {
        case "sun": "sun.max.fill"
        case "cloud": "cloud.fill"
        case "rain": "umbrella.fill"
        case "snow": "snowflake"
        case "wind": "wind"
        case "fog": "cloud.fog.fill"
        case "moon": "moon.fill"
        default: "cloud.fill"
        }
    }
}

// MARK: 6.2.6 比分

/// 主队、比分、客队一行，中间进行到哪；下面一条时间轴，进球点在上面（主队红、客队蓝）。右下角「看直播」交给直播 App。
struct ScoreForm: View {
    let score: CardForm.Score
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                team(score.home, score.homeScore, color: accent, leading: true)
                Spacer(minLength: Space.pair)
                Text(score.clock).font(.thingDigits(FormType.lead, weight: .bold)).thingInk(.secondary)
                Spacer(minLength: Space.pair)
                team(score.away, score.awayScore, color: ThingGround.klein.fill, leading: false)
            }
            .padding(.top, ThingCardMetrics.gap)
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(ink.opacity(Fill.regular)).frame(height: 3)
                    Capsule().fill(ink.opacity(Fill.faded)).frame(width: proxy.size.width * CGFloat(score.progress), height: 3)
                    ForEach(Array(score.events.enumerated()), id: \.offset) { _, goal in
                        Circle().fill(goal.home ? accent : ThingGround.klein.fill).overlay(Circle().strokeBorder(ink, lineWidth: 1.2))
                            .frame(width: Space.inline - 1, height: Space.inline - 1)
                            .position(x: proxy.size.width * CGFloat(goal.at), y: proxy.size.height / 2)
                        Text(goal.text).font(.thingDigits(FormType.tiny - 1, weight: .bold)).thingInk(.tertiary)
                            .position(x: proxy.size.width * CGFloat(goal.at), y: proxy.size.height / 2 + Space.row)
                    }
                }
            }
            .frame(height: Space.row * 2)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let handoff = score.handoff {
                    HandoffButton(handoff: handoff, state: state, label: String(localized: "看直播", comment: "比分卡右下角：交给直播 App 看"))
                } else {
                    FormCorner(state: state)
                }
            }
        }
    }

    private func team(_ name: String, _ goals: Int, color: Color, leading: Bool) -> some View {
        HStack(spacing: Space.pair + 1) {
            if !leading { Text("\(goals)").font(.thingDigits(FormType.code, weight: .heavy)).foregroundStyle(ink) }
            Text(name).font(.thingSerif(FormType.value)).foregroundStyle(Color.white)
                .frame(width: Space.row * 2 + 4, height: Space.row * 2 + 4)
                .background(Circle().fill(color))
            if leading { Text("\(goals)").font(.thingDigits(FormType.code, weight: .heavy)).foregroundStyle(ink) }
        }
    }
}

// MARK: 呼吸圈

/// 一个圈跟着吸气变大、停住、呼气变小，圈外一道进度线；中间写吸、停、呼。右下角「开始」一轮轮往下数，左下角写第几轮；「停下」随时回到开头。
struct BreathForm: View {
    let breath: CardForm.Breath
    let state: FormState
    @State private var round = 0
    @State private var phase: Phase = .idle
    @State private var grow: CGFloat = 0.62
    @State private var runner: Task<Void, Never>?
    @Environment(\.thingInk) private var ink

    private enum Phase { case idle, inhale, hold, exhale }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                Circle().stroke(ink.opacity(Fill.regular), lineWidth: 1.5).frame(width: FormMetrics.breath, height: FormMetrics.breath)
                Circle()
                    .fill(RadialGradient(colors: [ink, ink.opacity(Fill.soft), ink.opacity(Fill.regular)], center: UnitPoint(x: 0.5, y: 0.36), startRadius: 0,
                                         endRadius: FormMetrics.breath * 0.5))
                    .frame(width: FormMetrics.breath * 0.9, height: FormMetrics.breath * 0.9)
                    .scaleEffect(grow)
                    .shadow(color: ink.opacity(Fill.strong), radius: 20)
                Text(word).font(.thingSerif(FormType.value)).foregroundStyle(ThingGround.klein.fill).contentTransition(.opacity)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            FormFooter(label: phase == .idle ? breath.idleText : String(localized: "form.breath.round", defaultValue: "第 \(round) 轮，共 \(breath.rounds) 轮", comment: "呼吸圈做的时候左下角：第几轮")) {
                FormButton(title: phase == .idle ? String(localized: "开始", comment: "呼吸圈右下角：开始跟着圈呼吸") : String(localized: "停下", comment: "呼吸圈右下角：停下回到开头"),
                           done: phase != .idle) {
                    phase == .idle ? start() : stop()
                }
            }
        }
        .onDisappear { stop() }
    }

    private var word: String {
        switch phase {
        case .idle: ""
        case .inhale: String(localized: "吸", comment: "呼吸圈中间：吸气")
        case .hold: String(localized: "停", comment: "呼吸圈中间：屏住")
        case .exhale: String(localized: "呼", comment: "呼吸圈中间：呼气")
        }
    }

    private func start() {
        Haptics.play(.press)
        runner = Task { @MainActor in
            for current in 1...breath.rounds {
                round = current
                phase = .inhale
                withAnimation(Motion.breath(seconds: breath.inhale)) { grow = 1 }
                try? await Task.sleep(for: .seconds(breath.inhale))
                guard !Task.isCancelled else { return }
                if breath.hold > 0 {
                    phase = .hold
                    try? await Task.sleep(for: .seconds(breath.hold))
                    guard !Task.isCancelled else { return }
                }
                phase = .exhale
                withAnimation(Motion.breath(seconds: breath.exhale)) { grow = 0.62 }
                try? await Task.sleep(for: .seconds(breath.exhale))
                guard !Task.isCancelled else { return }
            }
            stop()
            Haptics.play(.success)
        }
    }

    private func stop() {
        runner?.cancel()
        runner = nil
        round = 0
        phase = .idle
        withAnimation(Motion.quick) { grow = 0.62 }
    }
}
