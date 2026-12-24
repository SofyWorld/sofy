import SwiftUI
import SofyCore
import SofyWire

// 第九批（三）：直播解说、背景声、歌单、分章节的节目、两段对比。

@MainActor private func audioURL(_ src: String) -> URL? { WireCard.mediaURLs([src]).first }

/// 正在出声时按钮里的三根跳动小竖条。
private struct SoundBars: View {
    @State private var bounce = false

    var body: some View {
        HStack(alignment: .bottom, spacing: 1.5) {
            ForEach(0..<3, id: \.self) { index in
                Capsule().frame(width: 2, height: bounce ? [10, 6, 9][index] : [4, 9, 5][index])
            }
        }
        .frame(height: 10)
        .onAppear { withAnimation(Motion.breath(seconds: 1).speed(2.5).repeatForever(autoreverses: true)) { bounce = true } }
    }
}

/// 按钮：在出声时前面三根跳动的竖条，不出声时一个图标。
private struct ListenButton: View {
    let title: String
    let glyph: String
    let active: Bool
    let action: () -> Void
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        Button(action: action) {
            HStack(spacing: Space.pair + 1) {
                if active { SoundBars() } else { Image(systemName: glyph).font(.glyph(.mini, weight: .bold)) }
                Text(title).font(.thingText(FormType.lead, weight: .heavy)).lineLimit(1)
            }
            .foregroundStyle(active ? ink : paper)
            .padding(.horizontal, Space.row)
            .frame(height: ThingCardMetrics.button)
            .background(Capsule().fill(active ? .clear : ink))
            .overlay(Capsule().strokeBorder(ink, lineWidth: active ? 1.5 : 0))
            .fixedSize()
        }
        .buttonStyle(PressableStyle())
    }
}

// MARK: 5.1.3 直播

/// 赛事照片做底，中间一块玻璃：左边大比分，右边红点「直播中」和「第 67 分钟」（按 startedAt 真实时间走）。右下角「听解说」就地放音频流，再点停。
struct LiveAudioForm: View {
    let live: CardForm.LiveAudio
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(live.scoreText).font(.thingDigits(FormType.word, weight: .bold)).lineLimit(1).fixedSize()
                Spacer(minLength: Space.inline)
                VStack(alignment: .trailing, spacing: 2) {
                    HStack(spacing: Space.pair) {
                        Circle().fill(accent).frame(width: FormMetrics.liveDot, height: FormMetrics.liveDot)
                        Text(live.liveText ?? String(localized: "直播中", comment: "直播卡红点后面：正在直播"))
                    }
                    TimelineView(.periodic(from: .now, by: 30)) { context in
                        Text(String(localized: "form.live.minute", defaultValue: "第 \(live.minute(at: context.date)) 分钟", comment: "直播卡：进行到第几分钟")).opacity(Fill.soft + Fill.hairline)
                    }
                }
                .font(.thingText(FormType.tiny, weight: .bold))
                .lineLimit(1)
            }
            .padding(.horizontal, Space.inline + 2).padding(.vertical, Space.pair + 3)
            .background(RoundedRectangle(cornerRadius: Radius.media, style: .continuous).fill(.white.opacity(Fill.regular + Fill.hairline / 4)))
            .overlay(RoundedRectangle(cornerRadius: Radius.media, style: .continuous).strokeBorder(.white.opacity(Fill.strong + Fill.subtle), lineWidth: 1))
            .padding(.top, Space.inline + 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                ListenButton(title: player.playing ? String(localized: "在听", comment: "直播卡右下角在放解说") : String(localized: "听解说", comment: "直播卡右下角：听解说"),
                             glyph: "headphones", active: player.playing) {
                    guard let url = audioURL(live.stream) else { return }
                    player.toggle(url, rewind: false)
                    Haptics.play(.press)
                }
            }
        }
        .foregroundStyle(.white)
        .environment(\.thingInk, .white)
        .environment(\.thingPaper, Color.inkOnWhite)
        .onDisappear { player.stop() }
    }
}

// MARK: 5.1.4 背景声

/// 照片做底，标题下面一个大数「45」和两行小字「分钟后 / 慢慢停」。点数字换下一档，左下角写放几分钟就停；
/// 点「放着」开始放（App 现算的声音），数字按真实分钟倒数；再点停下回到选的那档。
struct AmbientForm: View {
    let ambient: CardForm.Ambient
    let state: FormState
    @State private var sound = FormAmbient()
    @State private var option = 0
    @State private var left: Int?
    @State private var runner: Task<Void, Never>?

    private var minutes: Int { ambient.timerOptions[option % ambient.timerOptions.count] }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 2) {
                Text("\(left ?? minutes)").font(.thingDigits(FormType.headline + 6, weight: .bold)).monospacedDigit().contentTransition(.numericText())
                    .frame(minWidth: FormMetrics.avatar, alignment: .leading)
                Text(ambient.timerNote ?? String(localized: "分钟后\n慢慢停", comment: "背景声大数右边两行小字：几分钟后慢慢停下")).font(.thingText(FormType.note, weight: .bold)).lineSpacing(1).opacity(Fill.soft + Fill.regular)
            }
            .contentShape(Rectangle())
            .onTapGesture { nextOption() }
            .padding(.top, Space.row)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                ListenButton(title: sound.playing ? String(localized: "暂停", comment: "节目卡：正在放，点了暂停") : String(localized: "放着", comment: "背景声右下角：开始放"),
                             glyph: "play.fill", active: sound.playing) { toggle() }
            }
        }
        .foregroundStyle(.white)
        .environment(\.thingInk, .white)
        .environment(\.thingPaper, Color.inkOnWhite)
        .onDisappear { stop() }
    }

    private func nextOption() {
        guard !sound.playing, ambient.timerOptions.count > 1 else { return }
        withAnimation(Motion.small) { option += 1 }
        state.note = String(localized: "form.ambient.stopAfter", defaultValue: "放 \(minutes) 分钟就停", comment: "背景声点数字换档后左下角：放几分钟就停")
        Haptics.play(.select)
    }

    private func toggle() {
        if sound.playing { stop(); return }
        sound.start(ambient.sound)
        guard sound.playing else { return }
        Haptics.play(.press)
        left = minutes
        runner = Task { @MainActor in
            while let current = left, current > 0 {
                try? await Task.sleep(for: .seconds(60))
                guard !Task.isCancelled else { return }
                withAnimation(Motion.small) { left = current - 1 }
            }
            stop()
        }
    }

    private func stop() {
        runner?.cancel()
        sound.stop()
        withAnimation(Motion.small) { left = nil }
    }
}

// MARK: 5.2.1 歌单

/// 一排柱，一首一根，高低是这首的劲头；柱下几段分段名。右下角「开跑」把歌单交给音乐 App。
struct PlaylistForm: View {
    let playlist: CardForm.Playlist
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(alignment: .bottom, spacing: Space.pair) {
                ForEach(Array(playlist.tracks.enumerated()), id: \.offset) { _, track in
                    RoundedRectangle(cornerRadius: Radius.bar + 1, style: .continuous)
                        .fill(ink.opacity(Fill.regular))
                        .frame(height: FormMetrics.playlistBars * CGFloat(min(max(track.level, 10), 100) / 100))
                        .frame(maxWidth: .infinity)
                }
            }
            .frame(height: FormMetrics.playlistBars, alignment: .bottom)
            if !playlist.phases.isEmpty {
                HStack {
                    ForEach(Array(playlist.phases.enumerated()), id: \.offset) { index, phase in
                        if index > 0 { Spacer(minLength: 0) }
                        Text(phase)
                    }
                }
                .font(.thingText(FormType.tiny, weight: .bold))
                .thingInk(.tertiary)
                .lineLimit(1)
                .padding(.top, Space.pair)
            }
            FormFooter(label: state.label) {
                HandoffButton(handoff: playlist.handoff, state: state, label: String(localized: "开跑", comment: "歌单右下角：交给音乐 App 开始放"),
                              doneLabel: String(localized: "已打开", comment: "卡片右下角的按钮点过：交给别的 App 了"))
            }
            .padding(.top, Space.pair + 2)
        }
    }
}

// MARK: 5.2.2 分章节的节目

/// 蓝卡，一排细格一格一章：听完的白、正在听的那格按听到多少填白、没听的淡。下面「20 章」「还剩 9 小时」。
/// 「接着听」就地放这一章，那格往前走、剩余跟着减，左下角写在听第几章；再点暂停停在听到的地方。
struct AudiobookForm: View {
    let book: CardForm.Audiobook
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink

    private var chapterLength: Double { player.duration ?? book.audio.duration }
    private var heard: Double { player.started ? player.position / max(chapterLength, 0.1) : book.currentProgress }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: 2) {
                ForEach(1...book.chapterCount, id: \.self) { chapter in
                    GeometryReader { proxy in
                        ZStack(alignment: .bottom) {
                            RoundedRectangle(cornerRadius: Radius.bar - 1, style: .continuous).fill(ink.opacity(Fill.strong))
                            RoundedRectangle(cornerRadius: Radius.bar - 1, style: .continuous).fill(ink)
                                .frame(height: proxy.size.height * CGFloat(fill(chapter)))
                        }
                    }
                }
            }
            .frame(height: FormMetrics.bookCells)
            HStack {
                Text(String(localized: "form.book.count", defaultValue: "\(book.chapterCount) 章", comment: "分章节的节目：一共几章"))
                Spacer(minLength: 0)
                if let remaining { Text(remaining).contentTransition(.numericText()) }
            }
            .font(.thingText(FormType.note, weight: .bold))
            .thingInk(.secondary)
            .padding(.top, Space.pair + 2)
            FormFooter(label: player.playing ? String(localized: "form.book.listening", defaultValue: "在听第 \(book.current) 章", comment: "分章节的节目放着时左下角：在听第几章") : state.label) {
                FormButton(title: player.playing ? String(localized: "暂停", comment: "节目卡：正在放，点了暂停") : String(localized: "接着听", comment: "节目卡：从上次听到的地方接着放"),
                           done: player.playing) { play() }
            }
            .padding(.top, Space.pair)
        }
        .onDisappear { player.stop() }
    }

    private func fill(_ chapter: Int) -> Double {
        if chapter == book.current { return min(max(heard, 0), 1) }
        return chapter <= book.doneCount ? 1 : 0
    }

    private var remaining: String? {
        guard let total = book.remainingSec else { return nil }
        let left = max(Double(total) - (player.started ? player.position - book.currentProgress * chapterLength : 0), 0)
        if left >= 3600 { return String(localized: "form.book.hours", defaultValue: "还剩 \(Int((left / 3600).rounded())) 小时", comment: "分章节的节目：全部还剩几小时") }
        return String(localized: "form.book.minutes", defaultValue: "还剩 \(Int((left / 60).rounded(.up))) 分钟", comment: "分章节的节目：全部还剩几分钟")
    }

    private func play() {
        guard let url = audioURL(book.audio.url) else { return }
        if !player.started { player.load(url, at: book.currentProgress * chapterLength) }
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }
}

// MARK: 5.3.1 两段对比

/// 两行波形：上面标准（灰，点它听一遍），下面他的录音，差的那段红。点「再读」开始录，他那行换成正在录的音量、左下角「跟着标准读」；再点停下复原。
struct PronounceForm: View {
    let pronounce: CardForm.Pronounce
    let state: FormState
    @State private var recorder = FormRecorder()
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            row(label: pronounce.rowLabels[safe: 0] ?? String(localized: "标准", comment: "两段并排左边的小标签：标准示范"),
                samples: pronounce.referenceWave, color: { index in
                    player.playing && Double(index) / Double(pronounce.referenceWave.count) < player.position / max(player.duration ?? pronounce.reference.duration, 0.1)
                        ? ink : ink.opacity(Fill.strong - Fill.hairline)
                })
                .contentShape(Rectangle())
                .onTapGesture {
                    guard let url = audioURL(pronounce.reference.url) else { return }
                    player.toggle(url, rewind: true)
                }
            row(label: pronounce.rowLabels[safe: 1] ?? String(localized: "你", comment: "两段并排右边的小标签：你自己拍的"),
                samples: recorder.recording ? padded(recorder.levels) : pronounce.userWave, color: { index in
                    recorder.recording ? ink.opacity(Fill.faded) : pronounce.mismatch.contains(index) ? accent : ink
                })
                .padding(.top, Space.pair + 3)
            Spacer(minLength: 0)
            FormFooter(label: recorder.recording ? String(localized: "跟着标准读", comment: "两段对比在录的时候左下角") : state.label) {
                FormButton(title: recorder.recording ? String(localized: "在录", comment: "两段对比右下角在录音") : String(localized: "再读", comment: "两段对比右下角：再录一遍"),
                           done: recorder.recording) { toggle() }
            }
        }
        .onDisappear { recorder.stop(); player.stop() }
    }

    private func row(label: String, samples: [Double], color: @escaping (Int) -> Color) -> some View {
        HStack(spacing: 0) {
            Text(label).font(.thingText(FormType.note, weight: .heavy)).thingInk(.tertiary).lineLimit(1).frame(width: FormMetrics.rowLabel, alignment: .leading)
            GeometryReader { proxy in
                let top = max(samples.max() ?? 1, 1)
                HStack(alignment: .center, spacing: 1.5) {
                    ForEach(Array(samples.enumerated()), id: \.offset) { index, value in
                        Capsule().fill(color(index)).frame(maxWidth: FormMetrics.waveBar).frame(height: max(proxy.size.height * CGFloat(value / top), 2))
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .frame(height: FormMetrics.rowWave)
        }
        .accessibilityElement(children: .combine)
    }

    /// 录的时候音量从左往右长出来，没录到的地方是平的。
    private func padded(_ levels: [Double]) -> [Double] { levels + Array(repeating: 2, count: max(pronounce.userWave.count - levels.count, 0)) }

    private func toggle() {
        if recorder.recording { recorder.stop(); return }
        player.stop()
        Haptics.play(.press)
        Task { await recorder.start(bars: pronounce.userWave.count) }
    }
}
