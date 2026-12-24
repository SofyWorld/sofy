import SwiftUI
import SofyCore
import SofyWire

// 第八批（一）：配在一角、一张图上标出局部、大图加细节、图文对照、认图题、封面领奖台。

// MARK: 3.1.2 配在一角

/// 左边一块示范小图，右边大数秒和一句红字提醒。右下角「开始」从秒数往下数，数完记一组；左下角写做完几组，旁边「撤销」去掉一组；做满变「做完了」。
struct CornerTimerForm: View {
    let timer: CardForm.CornerTimer
    let state: FormState
    @State private var left: Int?
    @State private var done = 0
    @State private var runner: Task<Void, Never>?
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline + 1) {
                FormPhoto(src: timer.image)
                    .frame(width: FormMetrics.cornerImage.width, height: FormMetrics.cornerImage.height)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text("\(left ?? timer.seconds)").font(.thingDigits(FormType.gauge - 2, weight: .bold)).contentTransition(.numericText())
                        Text(timer.unit).font(.thingText(FormType.lead, weight: .heavy)).thingInk(.tertiary)
                    }
                    .foregroundStyle(ink)
                    Text(timer.cue).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(accent).lineLimit(1)
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: done > 0 ? String(localized: "form.timer.rounds", defaultValue: "做完 \(done) 组", comment: "配在一角：今天做完了几组") : state.label) {
                if done > 0, left == nil {
                    Button(String(localized: "撤销", comment: "记一下的卡：撤销刚才记的那一个")) { withAnimation(Motion.small) { done -= 1 } }
                        .font(.thingText(FormType.note, weight: .heavy)).underline().thingInk(.secondary).buttonStyle(.plain)
                    Spacer(minLength: 0)
                }
                FormButton(title: title, done: left != nil || done >= timer.rounds) { tap() }
            }
        }
        .onDisappear { runner?.cancel() }
    }

    private var title: String {
        if left != nil { return String(localized: "停下", comment: "呼吸圈右下角：停下回到开头") }
        if done >= timer.rounds { return String(localized: "做完了", comment: "配在一角：今天的组数都做完了") }
        return String(localized: "开始", comment: "呼吸圈右下角：开始跟着圈呼吸")
    }

    private func tap() {
        if left != nil { runner?.cancel(); withAnimation(Motion.small) { left = nil }; return }
        guard done < timer.rounds else { return }
        Haptics.play(.press)
        left = timer.seconds
        runner = Task { @MainActor in
            while let current = left, current > 0 {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                withAnimation(Motion.small) { left = current - 1 }
            }
            withAnimation(Motion.small) { left = nil; done += 1 }
            Haptics.play(.success)
        }
    }
}

// MARK: 3.4.1 一张图上标出局部

/// 铺满卡的图上几个点，第一个红，标题旁边一个胶囊写当前点。有时长时右下角计时，红点和胶囊按提示在几个点之间挪，左下角写这会儿做什么；再点停下复原。
struct HotspotsForm: View {
    let spots: CardForm.Hotspots
    let state: FormState
    @State private var left: Int?
    @State private var runner: Task<Void, Never>?
    @Environment(\.thingAccent) private var accent

    private var current: Int { left.flatMap { spots.cue(left: $0)?.point } ?? 0 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(spots.points[current].text)
                .font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(Color.inkOnWhite)
                .padding(.horizontal, Space.pair + 2).frame(height: Space.row * 2 - 4)
                .background(Capsule().fill(Color.white))
                .contentTransition(.opacity)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                if let total = spots.seconds {
                    FormButton(title: left.map { clockText(Double($0)) } ?? state.buttonText ?? String(localized: "form.hotspots.start", defaultValue: "跟着做 \(total / 60) 分钟", comment: "一张图上标出局部右下角：跟着做几分钟"), done: left != nil) { tap(total) }
                } else {
                    FormCorner(state: state)
                }
            }
        }
        .background {
            GeometryReader { proxy in
                ForEach(Array(spots.points.enumerated()), id: \.offset) { index, point in
                    Circle().fill(index == current ? accent : Color.white)
                        .overlay(Circle().strokeBorder(Color.white, lineWidth: 2))
                        .frame(width: Space.row + 2, height: Space.row + 2)
                        .shadow(color: .black.opacity(Fill.strong), radius: 3)
                        .position(x: proxy.size.width * CGFloat(point.x), y: proxy.size.height * CGFloat(point.y))
                        .animation(Motion.quick, value: current)
                }
            }
            .padding(-ThingCardMetrics.padding)
        }
        .onDisappear { runner?.cancel() }
    }

    private func tap(_ total: Int) {
        if left != nil { runner?.cancel(); withAnimation(Motion.small) { left = nil }; state.reset(); return }
        Haptics.play(.press)
        left = total
        runner = Task { @MainActor in
            while let now = left, now > 0 {
                if let cue = spots.cue(left: now) { state.note = cue.text }
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                left = now - 1
            }
            withAnimation(Motion.small) { left = nil }
            state.reset()
            Haptics.play(.success)
        }
    }
}

// MARK: 3.4.2 大图加细节

/// 左边整件东西的大图，右边几个小圆是从同一张图裁出的细节。
struct ZoomDetailsForm: View {
    let zoom: CardForm.ZoomDetails
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                GeometryReader { proxy in
                    FormPhoto(src: zoom.image)
                        .frame(width: proxy.size.width, height: proxy.size.height)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
                }
                VStack(spacing: 0) {
                    ForEach(Array(zoom.details.enumerated()), id: \.offset) { index, detail in
                        if index > 0 { Spacer(minLength: 2) }
                        FormPhoto(src: zoom.image)
                            .scaleEffect(3, anchor: UnitPoint(x: detail.x, y: detail.y))
                            .frame(width: FormMetrics.detailDot, height: FormMetrics.detailDot)
                            .clipShape(Circle())
                            .overlay(Circle().strokeBorder(ink.opacity(Fill.regular), lineWidth: 1))
                    }
                }
            }
            .frame(height: FormMetrics.zoomHeight)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.1.4 图文对照

/// 两栏并排：小图、字母、两行规格，推荐那栏黑框。
struct VersusForm: View {
    let versus: CardForm.Versus
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        let shown = versus.highlight
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                ForEach(Array(versus.items.enumerated()), id: \.offset) { index, item in
                    VStack(alignment: .leading, spacing: 2) {
                        FormPhoto(src: item.image).frame(height: FormMetrics.versusImage).clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                        Text(item.tag).font(.thingDigits(FormType.lead, weight: .black)).padding(.top, 2)
                        ForEach(item.specs, id: \.self) { spec in Text(spec).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary).lineLimit(1) }
                    }
                    .foregroundStyle(ink)
                    .padding(Space.pair)
                    .background(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous).strokeBorder(index == shown ? ink : ink.opacity(Fill.regular), lineWidth: index == shown ? 2 : 1))
                }
            }
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.1.5 认图题

/// 照片铺满整张卡（卡底就是照片），下面几个玻璃胶囊选项。点一个作答：对了变红、标题换成答案，错了说「不是」；再点同一个收回。
struct PhotoQuizForm: View {
    let quiz: CardForm.PhotoQuiz
    let state: FormState
    @State private var picked: Int?
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            Text(state.label ?? "").font(.thingText(FormType.lead, weight: .bold)).foregroundStyle(Color.white.opacity(Fill.secondaryOnDark)).lineLimit(1)
            HStack(spacing: 4) {
                ForEach(Array(quiz.options.enumerated()), id: \.offset) { index, option in
                    let chosen = picked == index
                    Text(option.text)
                        .font(.thingText(FormType.lead, weight: .heavy))
                        .foregroundStyle(chosen && !option.correct ? Color.inkOnWhite : Color.white)
                        .lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                        .frame(maxWidth: .infinity).frame(height: ThingCardMetrics.button + 2)
                        .background(Capsule().fill(chosen ? (option.correct ? accent : Color.white) : Color.white.opacity(Fill.strong - Fill.hairline)))
                        .onTapGesture { answer(index, option) }
                }
            }
            .padding(.top, Space.pair)
        }
    }

    private func answer(_ index: Int, _ option: CardForm.QuizOption) {
        if picked == index {
            withAnimation(Motion.small) { picked = nil }
            state.reset()
            return
        }
        withAnimation(Motion.small) {
            picked = index
            state.note = option.correct ? quiz.rightLabel : quiz.wrongHint
        }
        state.heading = .words(option.correct ? quiz.rightTitle : String(localized: "form.quiz.not", defaultValue: "不是\(option.text)", comment: "认图题答错时标题：不是这个"))
        Haptics.play(option.correct ? .success : .select)
    }
}

// MARK: 6.1.6 封面领奖台

/// 三本封面站上领奖台（第一名在中间、最高最大），下面写名次。
struct PodiumForm: View {
    let items: [CardForm.Snap]
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            HStack(alignment: .bottom, spacing: 5) {
                ForEach([1, 0, 2], id: \.self) { index in
                    if items.indices.contains(index) {
                        let first = index == 0
                        VStack(spacing: Space.pair) {
                            FormPhoto(src: items[index].image)
                                .frame(width: first ? FormMetrics.podiumCover.width + 6 : FormMetrics.podiumCover.width,
                                       height: first ? FormMetrics.podiumCover.height + 8 : FormMetrics.podiumCover.height)
                                .clipShape(RoundedRectangle(cornerRadius: Radius.bar, style: .continuous))
                                .shadow(color: .black.opacity(Fill.faded - Fill.regular), radius: 5, y: 5)
                            Text("\(index + 1)").font(.thingDigits(FormType.lead, weight: .heavy)).foregroundStyle(ink)
                                .frame(width: Space.row * 3 + 4, height: first ? Space.row * 2 : index == 1 ? Space.row + 6 : Space.row + 2)
                                .background(UnevenRoundedRectangle(topLeadingRadius: Radius.mark, topTrailingRadius: Radius.mark).fill(ink.opacity(Fill.regular + Fill.subtle)))
                        }
                    }
                }
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}
