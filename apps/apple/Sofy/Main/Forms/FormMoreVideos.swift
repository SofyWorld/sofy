import SwiftUI
import AVFoundation
import os
import SofyCore
import SofyWire

// 第九批（二）：几秒循环、直播、带章节的长视频、几段合集、剧集、两段并排、视频加曲线、分段视频。

@MainActor private func mediaURL(_ src: String) -> URL? { WireCard.mediaURLs([src]).first }

/// 卡里的一块视频：封面垫底，放起来盖上画面；圆角由这里裁。
struct FormVideoFrame: View {
    let poster: String?
    var player: AVPlayer?
    /// 没给封面时从这段视频取第一帧。
    var firstFrameOf: URL?
    @State private var frame: CGImage?

    var body: some View {
        ZStack {
            Color.inkOnWhite
            if let poster {
                FormPhoto(src: poster)
            } else if let frame {
                Image(decorative: frame, scale: 1).resizable().scaledToFill()
            }
            if let player { PlayerLayerView(player: player) }
        }
        .clipShape(RoundedRectangle(cornerRadius: Radius.media - 2, style: .continuous))
        .task(id: firstFrameOf) {
            guard poster == nil, let url = firstFrameOf else { return }
            let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 240, height: 240)
            do {
                frame = try await generator.image(at: .zero).image
            } catch {
                videoLog.info("first frame not read: \(error.logReason, privacy: .public)")
            }
        }
    }
}

private let videoLog = Logger.sofy("card-video")

/// 视频上的小玻璃胶囊（「↻ 3 秒」「第 3 章 方差分析」「标准」）；red 是唯一的红标签。
struct FormGlassChip: View {
    let text: String
    var red = false
    var dot = false
    @Environment(\.thingAccent) private var accent
    @State private var blink = false

    var body: some View {
        HStack(spacing: Space.pair) {
            if dot {
                Circle().fill(accent).frame(width: FormMetrics.liveDot, height: FormMetrics.liveDot).opacity(blink ? Fill.strong : 1)
                    .onAppear { withAnimation(Motion.breath(seconds: 1).repeatForever(autoreverses: true)) { blink = true } }
            }
            Text(text).font(.thingText(FormType.tiny, weight: .heavy)).monospacedDigit().lineLimit(1)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, Space.inline)
        .frame(height: Space.card)
        .background(Capsule().fill(red ? AnyShapeStyle(accent) : AnyShapeStyle(Color.black.opacity(Fill.strong))))
        .fixedSize()
    }
}

/// 静音一直循环放的几秒视频。
@MainActor @Observable
final class FormLoopPlayer {
    private(set) var player: AVQueuePlayer?
    private var looper: AVPlayerLooper?

    func start(_ url: URL) {
        guard player == nil else { player?.play(); return }
        let queue = AVQueuePlayer()
        queue.isMuted = true
        looper = AVPlayerLooper(player: queue, templateItem: AVPlayerItem(url: url))
        queue.play()
        player = queue
    }

    func stop() { player?.pause() }
}

// MARK: 4.1.1 几秒循环

/// 蓝卡，中间一条几秒的循环视频（静音），左下角「↻ 3 秒」、底下一根走的细线。右下角「跟着做」倒数 followSeconds 秒，再点停下复原。
struct LoopForm: View {
    let loop: CardForm.Loop
    let state: FormState
    @State private var video = FormLoopPlayer()
    @State private var left: Int?
    @State private var finished = false
    @State private var runner: Task<Void, Never>?
    @State private var sweep = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            FormVideoFrame(poster: loop.poster, player: video.player)
                .frame(height: FormMetrics.loopVideo)
                .overlay(alignment: .bottomLeading) {
                    GeometryReader { proxy in
                        Rectangle().fill(.white).frame(width: proxy.size.width * (sweep ? 1 : 0), height: 2).frame(maxHeight: .infinity, alignment: .bottom)
                    }
                }
                .overlay(alignment: .bottomLeading) {
                    FormGlassChip(text: String(localized: "form.loop.seconds", defaultValue: "↻ \(Int(loop.media.duration.rounded())) 秒", comment: "几秒循环视频上的小标签：几秒一遍")).padding(Space.pair + 2)
                }
                .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                FormButton(title: title, done: left != nil) { tap() }
            }
        }
        .onAppear {
            if let url = mediaURL(loop.media.url) { video.start(url) }
            withAnimation(Motion.sweep(seconds: max(loop.media.duration, 1))) { sweep = true }
        }
        .onDisappear { video.stop(); runner?.cancel() }
    }

    private var title: String {
        if let left { return String(localized: "form.loop.left", defaultValue: "\(left) 秒", comment: "几秒循环跟着做的时候：还剩几秒") }
        if finished { return String(localized: "做完了", comment: "配在一角：今天的组数都做完了") }
        return String(localized: "跟着做", comment: "几秒循环右下角：跟着倒数做")
    }

    private func tap() {
        if left != nil || finished {
            runner?.cancel()
            withAnimation(Motion.small) { left = nil; finished = false }
            return
        }
        Haptics.play(.press)
        left = loop.followSeconds
        runner = Task { @MainActor in
            while let current = left, current > 0 {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                left = current - 1
            }
            withAnimation(Motion.small) { left = nil; finished = true }
            Haptics.play(.success)
        }
    }
}

// MARK: 4.1.3 直播

/// 直播画面铺满做底，左上很大的比分、下面一行现在的局面；左下一颗胶囊「● 直播 63'」，分钟跟着真实时间一分钟走一格。右下角「看直播」交出去。
struct LiveMatchForm: View {
    let match: CardForm.LiveMatch
    let state: FormState
    @State private var appeared = Date.now

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 比赛到哪了在卡框的标题里；下面比分和直播了多久一行。
            Spacer(minLength: 0)
            HStack(alignment: .center, spacing: Space.inline) {
                if let score = match.score { Text(score).font(.thingDigits(FormType.code, weight: .bold)).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink) }
                Spacer(minLength: 0)
                TimelineView(.periodic(from: appeared, by: 60)) { context in
                    FormGlassChip(text: chipText(at: context.date), dot: true)
                }
            }
            .padding(.bottom, Space.pair + 2)
            FormFooter(label: state.label) {
                HandoffButton(handoff: match.handoff, state: state, label: String(localized: "看直播", comment: "直播卡右下角：打开直播"),
                              doneLabel: String(localized: "已打开", comment: "卡片右下角的按钮点过：交给别的 App 了"))
            }
        }
        .foregroundStyle(.white)
        .shadow(color: .black.opacity(Fill.strong), radius: Space.inline)
    }

    private func chipText(at date: Date) -> String {
        let live = String(localized: "直播", comment: "直播卡左下的小胶囊：在直播")
        guard let elapsed = match.elapsed else { return live }
        let minute = min(elapsed + Int(date.timeIntervalSince(appeared) / 60), match.elapsedMax)
        return "\(live) \(minute)'"
    }
}

// MARK: 4.2.1 带章节的长视频

/// 课名在卡框左上角，下面一块画面写在第几章，下面分段进度条一章一段（当前章蓝）。点「接着看」从上次的地方就地放，再点暂停；
/// 点一段跳到那章，再点同一段回到上次看到的地方。
struct CourseForm: View {
    let course: CardForm.Course
    let state: FormState
    @State private var player = FormPlayer()
    @State private var jump: Double?
    @Environment(\.thingInk) private var ink

    /// 放着、或停在半路：跟着播放器；没放过、或放完回到开头：回到上次看到的地方（或点过的那章）。
    private var position: Double { player.playing || (player.started && player.position > 0) ? player.position : jump ?? course.resume }
    private var current: Int { course.chapter(at: position) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 课名是卡框左上角的大标题；画面吃掉标题下面剩下的高度，第几章写在画面上。
            FormVideoFrame(poster: course.poster, player: player.started ? player.avPlayer : nil)
                .frame(maxWidth: .infinity, minHeight: FormMetrics.courseVideo / 2, maxHeight: .infinity)
                .overlay(alignment: .bottomLeading) {
                    FormGlassChip(text: String(localized: "form.course.chapter", defaultValue: "第 \(current + 1) 章 \(course.chapters[current].name)", comment: "长视频画面上：第几章叫什么")).padding(Space.pair + 2)
                }
                .padding(.top, Space.pair + 2)
            HStack(spacing: 3) {
                ForEach(Array(course.chapters.enumerated()), id: \.offset) { index, _ in
                    GeometryReader { proxy in
                        ZStack(alignment: .leading) {
                            Capsule().fill(ink.opacity(Fill.regular))
                            Capsule().fill(index == current ? ThingGround.klein.fill : ink).frame(width: proxy.size.width * CGFloat(progress(index)))
                        }
                        .frame(height: FormMetrics.chapterBar).frame(maxHeight: .infinity)
                    }
                    .frame(height: FormMetrics.chapterHit)
                    .contentShape(Rectangle())
                    .onTapGesture { pick(index) }
                }
            }
            .padding(.top, Space.pair + 3)
            FormFooter(label: state.label) {
                FormButton(title: player.playing ? String(localized: "暂停", comment: "节目卡：正在放，点了暂停") : String(localized: "接着看", comment: "长视频右下角：从上次看到的地方接着放"),
                           done: player.playing) { play() }
            }
        }
        .animation(Motion.small, value: current)
        .onDisappear { player.stop() }
    }

    private func progress(_ index: Int) -> Double {
        guard player.playing || player.position > 0 || jump != nil else { return course.chapters[index].progress }
        if index < current { return 1 }
        if index > current { return 0 }
        let start = course.chapters[index].start, end = course.end(index)
        return end > start ? (position - start) / (end - start) : 0
    }

    private func pick(_ index: Int) {
        let target = index == current && abs(position - course.resume) > 1 ? course.resume : course.chapters[index].start
        jump = target
        if player.started { player.seek(to: target) }
        Haptics.play(.select)
    }

    private func play() {
        guard let url = mediaURL(course.media.url) else { return }
        if !player.playing, player.position == 0 { player.load(url, at: position) }
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }
}

// MARK: 4.2.2 几段合集

/// 黑卡，一排缩略图，下面一段一格的进度。点「连着看」一段段就地放，进度一格格满、缩略图往左挪，左下角写这段是什么；再点暂停，放完回到开头。
struct ClipsForm: View {
    let clips: [CardForm.VideoClip]
    let state: FormState
    @State private var player = FormPlayer()
    @State private var index = 0
    @State private var paused = false
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                ForEach(Array(clips.enumerated()), id: \.offset) { item, clip in
                    FormVideoFrame(poster: clip.thumb, player: item == index && player.started ? player.avPlayer : nil)
                        .frame(width: FormMetrics.clipThumb.width, height: FormMetrics.clipThumb.height)
                }
            }
            .offset(x: -CGFloat(min(index, max(clips.count - 2, 0))) * (FormMetrics.clipThumb.width + Space.pair + 1))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.trailing, -ThingCardMetrics.padding)
            .clipped()
            .padding(.top, Space.inline)
            HStack(spacing: 3) {
                ForEach(clips.indices, id: \.self) { item in
                    GeometryReader { proxy in
                        ZStack(alignment: .leading) {
                            Capsule().fill(ink.opacity(Fill.strong - Fill.subtle))
                            Capsule().fill(ink).frame(width: proxy.size.width * CGFloat(filled(item)))
                        }
                    }
                    .frame(height: 3)
                }
            }
            .padding(.top, Space.pair + 3)
            Spacer(minLength: 0)
            FormFooter(label: running ? clips[index].note : state.label) {
                FormButton(title: player.playing ? String(localized: "暂停", comment: "节目卡：正在放，点了暂停")
                                                 : paused ? String(localized: "接着放", comment: "几段合集暂停后：接着放") : String(localized: "连着看", comment: "几段合集右下角：一段段连着放"),
                           done: player.playing) { tap() }
            }
        }
        .animation(Motion.move, value: index)
        .onChange(of: player.playing) { wasPlaying, playing in
            // 自己放完了（不是点了暂停）：接下一段，最后一段放完回到开头。
            guard wasPlaying, !playing, !paused else { return }
            next()
        }
        .onDisappear { player.stop() }
    }

    private var running: Bool { player.playing || paused }

    private func filled(_ item: Int) -> Double {
        guard running else { return 0 }
        if item < index { return 1 }
        if item > index { return 0 }
        return player.position / max(player.duration ?? clips[item].media.duration, 0.1)
    }

    private func tap() {
        if player.playing { paused = true; player.stop(); return }
        guard let url = mediaURL(clips[index].media.url) else { return }
        paused = false
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }

    private func next() {
        guard index + 1 < clips.count, let url = mediaURL(clips[index + 1].media.url) else {
            withAnimation(Motion.small) { index = 0 }
            return
        }
        index += 1
        player.load(url, at: 0)
        player.toggle(url, rewind: false)
    }
}

// MARK: 4.2.3 剧集

/// 黑卡，一行十格一格一集：看过的浅白，当前那集红、大一点带数字。右下角「接着看」交出去从停下的地方放，左下角换成 doneLabel。
struct SeriesForm: View {
    let series: CardForm.Series
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 3), count: 10), spacing: 3) {
                ForEach(1...series.total, id: \.self) { episode in
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(episode == series.current ? accent : ink.opacity(episode < series.current ? Fill.faded : Fill.regular))
                        .aspectRatio(1, contentMode: .fit)
                        .overlay {
                            if episode == series.current { Text("\(episode)").font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(.white).minimumScaleFactor(FormMetrics.tightShrink) }
                        }
                        .scaleEffect(episode == series.current ? 1.25 : 1)
                        .zIndex(episode == series.current ? 1 : 0)
                }
            }
            .padding(.top, Space.inline + 1)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                HandoffButton(handoff: series.handoff, state: state, label: String(localized: "接着看", comment: "长视频右下角：从上次看到的地方接着放"),
                              doneLabel: String(localized: "已打开", comment: "卡片右下角的按钮点过：交给别的 App 了"))
            }
        }
    }
}

// MARK: 4.3.1 两段并排

/// 黑卡，左边标准示范、右边他自己拍的，各带小标签和进度线，中间一个播放钮两段一起放；到 mark 的那一秒右边跳出红字。
/// 右下角「再拍一次」交给 Sofy 打开拍摄。
struct DualVideoForm: View {
    let dual: CardForm.DualVideo
    let state: FormState
    @State private var reference = FormPlayer()
    @State private var mine = FormPlayer()
    @State private var asked = false
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                side(poster: dual.referencePoster, player: reference, tag: dual.referenceTag ?? String(localized: "标准", comment: "两段并排左边的小标签：标准示范"), red: false, duration: dual.reference.duration)
                side(poster: dual.minePoster, player: mine, tag: dual.mineTag ?? String(localized: "你", comment: "两段并排右边的小标签：你自己拍的"), red: true, duration: dual.mine.duration)
                    .overlay(alignment: .bottomLeading) {
                        if let mark = activeMark {
                            Text(mark.text).font(.thingText(FormType.tiny, weight: .heavy)).foregroundStyle(.white).lineLimit(1)
                                .padding(.horizontal, Space.pair + 1).padding(.vertical, 2)
                                .background(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(accent))
                                .padding(Space.pair + 1).padding(.bottom, Space.pair)
                                .transition(.scale.combined(with: .opacity))
                        }
                    }
            }
            .overlay {
                Button { toggle() } label: {
                    Image(systemName: reference.playing ? "pause.fill" : "play.fill").font(.glyph(.mini, weight: .bold)).foregroundStyle(Color.inkOnWhite)
                        .frame(width: FormMetrics.smallPlay, height: FormMetrics.smallPlay).background(Circle().fill(.white))
                }
                .buttonStyle(PressableStyle())
                .accessibilityLabel(reference.playing ? String(localized: "暂停", comment: "读屏：暂停卡上的视频") : String(localized: "一起播放", comment: "读屏：两段视频一起放"))
            }
            .frame(maxHeight: .infinity)
            .padding(.vertical, Space.inline)
            .animation(Motion.small, value: activeMark)
            FormFooter(label: state.label) {
                FormButton(title: asked ? String(localized: "说好了", comment: "两段并排点过再拍一次：交给 Sofy 了") : String(localized: "再拍一次", comment: "两段并排右下角：再拍一段对比"), done: asked) { retake() }
            }
        }
        .onDisappear { reference.stop(); mine.stop() }
    }

    private func side(poster: String, player: FormPlayer, tag: String, red: Bool, duration: Double) -> some View {
        FormVideoFrame(poster: poster, player: player.started ? player.avPlayer : nil)
            .overlay(alignment: .topLeading) { FormGlassChip(text: tag, red: red).padding(Space.pair + 1) }
            .overlay(alignment: .bottom) {
                GeometryReader { proxy in
                    Rectangle().fill(.white).frame(width: proxy.size.width * CGFloat(player.position / max(player.duration ?? duration, 0.1)), height: 2)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                }
            }
    }

    /// 放到 mark 那一秒前后一秒，亮出那句。
    private var activeMark: CardForm.TimeMark? {
        guard mine.playing else { return nil }
        return dual.marks.first { abs(mine.position - $0.at) < 1 }
    }

    private func toggle() {
        guard let left = mediaURL(dual.reference.url), let right = mediaURL(dual.mine.url) else { return }
        reference.toggle(left, rewind: false)
        mine.toggle(right, rewind: false)
        Haptics.play(.press)
    }

    private func retake() {
        if asked { withAnimation(Motion.small) { asked = false }; return }
        let ask = String(localized: "再拍一次", comment: "两段并排右下角：再拍一段对比")
        guard let onAction = state.context.onAction, onAction(.card(WireCardAction(id: "retake", title: ask, verb: .reply, value: ask))) else { return }
        withAnimation(Motion.small) { asked = true }
        Haptics.play(.success)
    }
}

// MARK: 6.5.1 视频加曲线

/// 视频封面做底，中间一个播放钮，下面一条白色曲线、红竖线停在某个点、下面写那个点的数。点播放，红线沿曲线走、数和左下角跟着换；再点暂停，放完回到开头。
struct VideoCurveForm: View {
    let curve: CardForm.VideoCurve
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingAccent) private var accent

    private var index: Int {
        guard player.started, player.position > 0 else { return curve.start }
        let fraction = player.position / max(player.duration ?? curve.video.duration, 0.1)
        return min(Int(fraction * Double(curve.points.count)), curve.points.count - 1)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let points = plotted(in: proxy.size)
                ZStack(alignment: .topLeading) {
                    Path { path in path.addLines(points) }.stroke(.white, style: StrokeStyle(lineWidth: 1.8, lineCap: .round, lineJoin: .round))
                    Rectangle().fill(accent).frame(width: 2, height: proxy.size.height).position(x: points[index].x, y: proxy.size.height / 2)
                    Circle().fill(accent).frame(width: Space.inline - 1, height: Space.inline - 1).position(points[index])
                }
                .animation(Motion.small, value: index)
            }
            .frame(height: FormMetrics.curve)
            Text(curve.points[index].text).font(.thingDigits(FormType.note, weight: .heavy)).lineLimit(1).padding(.top, 1).contentTransition(.numericText())
            FormFooter(label: player.playing ? String(localized: "form.curve.segment", defaultValue: "第 \(index + 1) \(curve.segmentName)", comment: "视频加曲线放的时候左下角：第几公里") : state.label) {
                Button { toggle() } label: {
                    Image(systemName: player.playing ? "pause.fill" : "play.fill").font(.glyph(.mini, weight: .bold)).foregroundStyle(Color.inkOnWhite)
                        .frame(width: FormMetrics.smallPlay, height: FormMetrics.smallPlay).background(Circle().fill(.white.opacity(Fill.soft + Fill.regular)))
                }
                .buttonStyle(PressableStyle())
                .accessibilityLabel(player.playing ? String(localized: "暂停", comment: "读屏：暂停卡上的视频") : String(localized: "播放", comment: "读屏：播放卡上的视频"))
            }
            .padding(.top, 2)
        }
        .foregroundStyle(.white)
        .background {
            if player.started, let avPlayer = player.avPlayer {
                PlayerLayerView(player: avPlayer)
                    .padding(-ThingCardMetrics.padding)
                    .overlay(LinearGradient(colors: [.black.opacity(Fill.faded), .black.opacity(Fill.regular - Fill.subtle), .black.opacity(Fill.soft - Fill.regular)], startPoint: .top, endPoint: .bottom)
                        .padding(-ThingCardMetrics.padding))
            }
        }
        .onDisappear { player.stop() }
    }

    /// 曲线点铺满宽度，数大的在上。
    private func plotted(in size: CGSize) -> [CGPoint] {
        let values = curve.points.map(\.y)
        let low = values.min() ?? 0, high = values.max() ?? 1
        let span = max(high - low, 0.0001)
        let inset: CGFloat = 3
        return values.enumerated().map { item, value in
            CGPoint(x: inset + (size.width - inset * 2) * CGFloat(item) / CGFloat(max(values.count - 1, 1)),
                    y: inset + (size.height - inset * 2) * CGFloat(1 - (value - low) / span))
        }
    }

    private func toggle() {
        guard let url = mediaURL(curve.video.url) else { return }
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }
}

// MARK: 6.5.2 分段视频

/// 两到四步并排，每步一小段视频（第一帧）带 ▶，下面序号和步名，选中那步红框。点一步红框移过去、就地放那一段，左下角写要点；再点复原。
struct VideoStepsForm: View {
    let steps: CardForm.VideoSteps
    let state: FormState
    @State private var picked: Int?
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private var lit: Int { picked ?? steps.highlight }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: Space.pair + 2) {
                ForEach(Array(steps.steps.enumerated()), id: \.offset) { index, step in
                    VStack(alignment: .leading, spacing: Space.pair) {
                        FormVideoFrame(poster: nil, player: index == picked && player.started ? player.avPlayer : nil, firstFrameOf: mediaURL(step.video.url))
                            .frame(height: FormMetrics.stepTile)
                            .overlay {
                                if !(index == picked && player.playing) {
                                    Image(systemName: "play.fill").font(.glyph(.mini, weight: .bold)).foregroundStyle(.white.opacity(Fill.soft))
                                }
                            }
                            .overlay(RoundedRectangle(cornerRadius: Radius.media - 2, style: .continuous).strokeBorder(accent, lineWidth: index == lit ? 2.5 : 0))
                        HStack(spacing: 3) {
                            Text("\(index + 1)").font(.thingDigits(FormType.tiny, weight: .heavy)).foregroundStyle(index == lit ? accent : ink.opacity(Fill.faded))
                            Text(step.name).font(.thingText(FormType.note, weight: .heavy)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { pick(index, step) }
                }
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .onDisappear { player.stop() }
    }

    private func pick(_ index: Int, _ step: CardForm.VideoStep) {
        let same = picked == index
        player.stop()
        withAnimation(Motion.small) { picked = same ? nil : index }
        state.toggle(step.tip, same: same)
        guard !same, let url = mediaURL(step.video.url) else { return }
        player.load(url, at: 0)
        player.toggle(url, rewind: true)
    }
}
