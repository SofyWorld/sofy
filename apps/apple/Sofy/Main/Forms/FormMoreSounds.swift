import SwiftUI
import SofyCore
import SofyWire

// 第八批（三）：正在播放、谁在说、翻译卡、几秒短音、语音留言、逐句同步。

/// 一排竖条波形；played 之前的实、之后的淡。
struct FormWave: View {
    let samples: [Double]
    var played: Double = 1
    @Environment(\.thingInk) private var ink

    var body: some View {
        GeometryReader { proxy in
            let top = max(samples.max() ?? 1, 1)
            HStack(alignment: .center, spacing: 2) {
                ForEach(Array(samples.enumerated()), id: \.offset) { index, value in
                    Capsule()
                        .fill(Double(index) / Double(max(samples.count, 1)) < played ? ink : ink.opacity(Fill.strong))
                        .frame(maxWidth: FormMetrics.waveBar)
                        .frame(height: max(proxy.size.height * CGFloat(value / top), 2))
                }
            }
            .frame(maxHeight: .infinity)
        }
        .accessibilityHidden(true)
    }
}

/// 媒体地址交给播放器：后端 /media/ 下的路径或完整地址。
@MainActor private func soundURL(_ src: String) -> URL? { WireCard.mediaURLs([src]).first }

// MARK: 6.6.1 正在播放

/// 封面、正在放第几首，下面歌单名和还剩多少，一根进度条。点卡片看细节；原来点卡片把「暂停一下」发给 Sofy，每点一下都要调一次模型，去掉。
struct NowPlayingForm: View {
    let playing: CardForm.NowPlaying
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 在放什么在卡框的标题里；下面封面和曲名、放到哪并排，一根进度线。
            Spacer(minLength: 0)
            HStack(spacing: Space.inline) {
                FormPhoto(src: playing.cover).frame(width: FormMetrics.nowCover * 0.75, height: FormMetrics.nowCover * 0.75)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(playing.name).font(.thingSerif(FormType.value)).lineLimit(1)
                    Text(playing.remaining).font(.thingText(FormType.tiny, weight: .bold)).opacity(Fill.faded).lineLimit(1)
                }
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(ink.opacity(Fill.regular))
                    Capsule().fill(ink).frame(width: proxy.size.width * CGFloat(playing.progress))
                }
            }
            .frame(height: 3)
            .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .foregroundStyle(ink)
    }
}

// MARK: 6.6.2 谁在说

/// 两三个人的头像一排，正在说的那个黑底加声波，下面一行他的话。
struct SpeakersForm: View {
    let speakers: CardForm.Speakers
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        let shown = speakers.speaking
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.inline) {
                ForEach(Array(speakers.speakers.enumerated()), id: \.offset) { index, speaker in
                    HStack(spacing: 4) {
                        FormAvatar(src: speaker.avatar, initial: String(speaker.name.prefix(1))).frame(width: FormMetrics.face, height: FormMetrics.face)
                            .environment(\.thingInk, index == shown ? paper : ink)
                        if index == shown {
                            FormWave(samples: .placeholderWave(count: 6, seed: Double(index))).frame(width: Space.row * 2, height: Space.row).environment(\.thingInk, paper)
                        }
                    }
                    .padding(index == shown ? 3 : 0)
                    .padding(.trailing, index == shown ? 4 : 0)
                    .background(Capsule().fill(index == shown ? ink : .clear))
                }
            }
            .padding(.top, Space.inline)
            Text(speakers.speakers[shown].quote).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(1).padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }
}

// MARK: 6.6.3 翻译卡

/// 上面原文淡一点，一道线下是译文大字和读音。右下角用手机本地的声音把译文读出来；再点停下，读完自己复原。
struct TranslationForm: View {
    let translation: CardForm.Translation
    let state: FormState
    @State private var reader = FormReader()
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(translation.source).font(.thingText(FormType.lead, weight: .heavy)).opacity(Fill.soft - Fill.hairline).lineLimit(1).padding(.top, 2)
            Rectangle().fill(ink.opacity(Fill.strong)).frame(height: 1.5).padding(.vertical, Space.pair + 1)
            Text(translation.target).font(.thingSerif(FormType.entry + 1)).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                .scaleEffect(reader.reading ? 1.04 : 1, anchor: .leading)
            if let reading = translation.reading { Text(reading).font(.thingText(FormType.tiny + 0.5, weight: .semibold).italic()).opacity(Fill.faded + Fill.hairline).padding(.top, 3) }
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                FormButton(title: reader.reading ? String(localized: "■ 正在读", comment: "翻译卡右下角在读：点了停下") : String(localized: "▶ 读给他听", comment: "翻译卡右下角：把译文读出来"),
                           done: reader.reading) {
                    if reader.reading { reader.stop() } else { reader.read([translation.target], indices: [0]) }
                }
            }
        }
        .foregroundStyle(ink)
        .onDisappear { reader.stop() }
    }
}

// MARK: 5.1.1 几秒短音

/// 那个词大字，下面读法加意思和一道波形。右下角「听一下」放一遍，波形从左往右走，左下角依次写拆分；放完或再点回到开头。
struct ShortSoundForm: View {
    let sound: CardForm.ShortSound
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink

    private var fraction: Double { player.playing ? player.position / max(player.duration ?? sound.audio.duration, 0.1) : 1 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(sound.word).font(.thingDigits(FormType.word, weight: .bold)).lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink).padding(.top, Space.pair)
            if let subline = sound.subline { Text(subline).font(.thingText(FormType.note, weight: .medium)).opacity(Fill.faded).lineLimit(1).padding(.top, 4) }
            FormWave(samples: sound.waveform, played: fraction).frame(width: FormMetrics.wordWave, height: Space.row + 4).padding(.top, Space.pair + 1)
            Spacer(minLength: 0)
            FormFooter(label: syllable ?? state.label) {
                FormButton(title: player.playing ? String(localized: "在放", comment: "几秒短音右下角：正在放") : String(localized: "听一下", comment: "几秒短音右下角：放一遍读音"), done: player.playing) {
                    guard let url = soundURL(sound.audio.url) else { return }
                    player.toggle(url, rewind: true)
                }
            }
        }
        .foregroundStyle(ink)
        .onDisappear { player.stop() }
    }

    private var syllable: String? {
        guard player.playing, !sound.syllables.isEmpty else { return nil }
        return sound.syllables[min(Int(fraction * Double(sound.syllables.count)), sound.syllables.count - 1)]
    }
}

// MARK: 5.1.5 语音留言

/// 一条语音气泡：播放钮、波形、时长；下面是转写。点播放，波形一格格变黑、时间倒数、转写换成正在放的那句；再点停回开头。
struct VoiceMemoForm: View {
    let memo: CardForm.VoiceMemo
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    private var total: Double { player.duration ?? memo.audio.duration }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                Image(systemName: player.playing ? "stop.fill" : "play.fill").font(.glyph(.mini, weight: .bold)).foregroundStyle(paper)
                    .frame(width: Space.row * 2 - 2, height: Space.row * 2 - 2).background(Circle().fill(ink))
                FormWave(samples: memo.waveform, played: player.playing ? player.position / max(total, 0.1) : 0).frame(height: Space.row + 6)
                Text(clockText(player.playing ? max(total - player.position, 0) : total)).font(.thingDigits(FormType.tiny + 0.5, weight: .bold)).foregroundStyle(ink.opacity(Fill.soft))
            }
            .padding(.leading, 5).padding(.trailing, Space.pair + 2).padding(.vertical, 5)
            .background(UnevenRoundedRectangle(topLeadingRadius: Radius.inset + 1, bottomLeadingRadius: Radius.mark - 1, bottomTrailingRadius: Radius.inset + 1, topTrailingRadius: Radius.inset + 1, style: .continuous).fill(ink.opacity(Fill.subtle)))
            .contentShape(Rectangle())
            .onTapGesture {
                guard let url = soundURL(memo.audio.url) else { return }
                player.toggle(url, rewind: true)
            }
            .padding(.top, Space.pair)
            Text(segment ?? memo.transcript).font(.thingText(FormType.lead, weight: .heavy)).foregroundStyle(ink).lineLimit(2).padding(.top, Space.pair + 1)
                .contentTransition(.opacity)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .onDisappear { player.stop() }
    }

    private var segment: String? {
        guard player.playing, !memo.segments.isEmpty else { return nil }
        return memo.segments.last { $0.start <= player.position }?.text ?? memo.segments.first?.text
    }
}

// MARK: 5.2.3 逐句同步

/// 几句字幕从上往下，亮着的那句放大变亮，下面一根进度条。点哪句从哪句放，左下角写在放第几句；再点那句停下。空白处点开细节。
struct KaraokeForm: View {
    let karaoke: CardForm.Karaoke
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink

    private var current: Int { player.playing ? karaoke.line(at: player.position) : karaoke.current }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(karaoke.lines.enumerated()), id: \.offset) { index, line in
                    Text(line.text)
                        .font(.thingText(index == current ? FormType.strong : FormType.note, weight: .heavy))
                        .foregroundStyle(index == current ? ink : ink.opacity(Fill.faded))
                        .lineLimit(1).minimumScaleFactor(FormMetrics.tightShrink)
                        .onTapGesture { play(from: index) }
                }
            }
            .animation(Motion.small, value: current)
            Spacer(minLength: 0)
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(ink.opacity(Fill.regular))
                    Capsule().fill(ink).frame(width: proxy.size.width * CGFloat(player.position / max(player.duration ?? karaoke.audio.duration, 0.1)))
                }
            }
            .frame(height: 3)
            FormFooter(label: player.playing ? String(localized: "form.karaoke.line", defaultValue: "在放第 \(current + 1) 句", comment: "逐句同步放的时候左下角：在放第几句") : state.label, state: state)
                .padding(.top, Space.pair)
        }
        .onDisappear { player.stop() }
    }

    private func play(from index: Int) {
        guard let url = soundURL(karaoke.audio.url) else { return }
        if player.playing, current == index { player.stop(); return }
        if !player.playing { player.toggle(url, rewind: true) }
        player.seek(to: karaoke.lines[index].start)
    }
}
