import AVFoundation
import Foundation
import Observation
import SwiftUI
import os
import SofyLog

/// Sofy 的声音：长按她的一句话选"听一下"，用云端 TTS 念出来（境外微软的晓晓，大陆千问的谢舒柔）。
/// 密钥在后端，这里带登录 token 去要声音。
/// 成边收边播：第一句单独要好快点出声，后面的一起合成（太长才按 300 字左右切）。
/// 念的那条消息逐字由灰变黑，
/// 消息下面有个小胶囊显示在准备、在念，点一下停（见 SofyBubble 和 VoicePlaybackPill）。语速调快一点。
/// 连续语音对话里 Sofy 念回话也走这里：
/// 同一套切段、同一条播放链路、同样的跟读和胶囊，只是字一边出一边念（见 beginLive）。
/// 云端语音太贵，先用手机自带的声音（LocalVoice），云端这套留着以后做增值功能。切换只看 usesCloudVoice。
@MainActor
@Observable
final class SofyVoice {
    static let shared = SofyVoice()

    enum State { case idle, loading, playing }
    private(set) var state: State = .idle
    /// 正在念的整段字（和"听一下"传进来的一样），界面拿它认出是哪条消息。
    private(set) var readingText: String?
    /// 语音对话里边出字边念的那条消息的 id（字还在长，没法拿整段字认）。
    private(set) var readingItemID: String?
    /// 念到第几个字（估的：按每段声音播了多少比例折算成字数）。
    private(set) var spokenCount = 0

    /// 后端地址，首页连上时（HomeStores.startInApp）设好。没有就念不了（离线演示）。
    @ObservationIgnored var baseURL: URL?
    @ObservationIgnored var token: () -> String? = { nil }
    /// 出错时怎么告诉他（首页的 toast）。
    @ObservationIgnored var onFailure: (String) -> Void = { _ in }
    /// 语音对话开着：音频会话归它管（要一直录音），这里不改类别、念完也不关。
    @ObservationIgnored var sharesRecordingSession = false

    /// 用不用云端的声音。关着时用手机自带的声音，不连后端也能念。
    static let usesCloudVoice = false

    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private let player = AVAudioPlayerNode()
    @ObservationIgnored private let speed = AVAudioUnitTimePitch()
    @ObservationIgnored private var session: Task<Void, Never>?
    @ObservationIgnored private var progress: Task<Void, Never>?
    // 边出字边念：切好的段排进队列，播放那边按顺序取。
    @ObservationIgnored private var liveSplitter = PartSplitter()
    @ObservationIgnored private var liveQueue: AsyncStream<Clip>.Continuation?
    /// 这一轮念完（interrupted 为 false）或被停掉（true）时告诉语音对话。只调一次。
    @ObservationIgnored private var liveEnded: ((_ interrupted: Bool) -> Void)?

    private typealias Clip = (text: String, chunks: AsyncThrowingStream<VoiceChunk, Error>)

    private init() {
        speed.rate = VoiceStream.speechRate
        engine.attach(player)
        engine.attach(speed)
        engine.connect(player, to: speed, format: VoiceStream.format)
        engine.connect(speed, to: engine.mainMixerNode, format: VoiceStream.format)
    }

    func speak(_ text: String) {
        stop()
        EpisodePlayer.shared.stop()
        let parts = Self.parts(text)
        guard !parts.isEmpty else { return }
        guard !Self.usesCloudVoice || baseURL != nil else {
            onFailure(String(localized: "现在连不上 Sofy，念不了"))
            return
        }
        state = .loading
        readingText = text
        spokenCount = 0
        // 几段都先发出去要声音，播放按顺序。
        let clips = parts.map { Clip(text: $0, chunks: clip($0)) }
        // 每段在整段字里占多少：按字数比例折回原文的位置（切段时去掉的空白忽略不计）。
        let scale = Double(text.count) / Double(max(parts.reduce(0) { $0 + $1.count }, 1))
        play(AsyncStream { continuation in
            clips.forEach { continuation.yield($0) }
            continuation.finish()
        }, scale: scale)
    }

    /// 语音对话：Sofy 这条回话开始出字了，接下来一边出字一边念。念法和"听一下"一样：第一句单独要声音好快点出声，
    /// 后面的攒成一大段一起要（语气才连贯），字出完了剩下的也念掉。
    func beginLive(itemID: String, onEnd: @escaping (_ interrupted: Bool) -> Void) {
        stop()
        guard !Self.usesCloudVoice || baseURL != nil else {
            onEnd(false)
            return
        }
        state = .loading
        // 更自然的声音要先把模型读进来（大约一秒），趁他还在等第一段字的时候读。
        if NaturalVoice.shared.isActive { LocalNeuralVoice.prepare() }
        readingItemID = itemID
        spokenCount = 0
        liveSplitter = PartSplitter()
        liveEnded = onEnd
        let (stream, continuation) = AsyncStream<Clip>.makeStream()
        liveQueue = continuation
        play(stream, scale: 1)
    }

    /// 这条回话又出了一段字。
    func appendLive(_ delta: String) {
        guard liveQueue != nil else { return }
        liveSplitter.add(delta).forEach(enqueueLive)
    }

    /// 这条回话的字出完了：剩下没凑成段的也念掉，念完结束。
    func finishLive() {
        guard let liveQueue else { return }
        liveSplitter.flush().forEach(enqueueLive)
        liveQueue.finish()
        self.liveQueue = nil
    }

    private func enqueueLive(_ part: String) {
        // 和"听一下"念的一样是去掉 Markdown 记号的字。
        let plain = ReplyMarkdown.plain(part).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !plain.isEmpty else { return }
        liveQueue?.yield(Clip(text: plain, chunks: clip(plain)))
    }

    /// 按顺序念一段段声音，同时跟读。
    private func play(_ clips: AsyncStream<Clip>, scale: Double) {
        session = Task {
            do {
                #if os(iOS)
                if !sharesRecordingSession {
                    try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
                    try AVAudioSession.sharedInstance().setActive(true)
                }
                #endif
                try engine.start()
            } catch {
                onFailure(String(localized: "声音没打开"))
                finish()
                return
            }
            var played = false
            var attempted = false
            var charsBefore = 0
            for await clip in clips {
                guard !Task.isCancelled else { break }
                attempted = true
                let playback = StreamingPlayback(node: player)
                follow(playback, chars: clip.text.count, perSecond: SpeechLanguage.charactersPerSecond(for: clip.text), before: charsBefore, scale: scale)
                let spoke = await Logger.voice.attempt("play clip") { try await playback.play(clip.chunks) { self.state = .playing } } ?? false
                progress?.cancel()
                played = played || spoke
                charsBefore += clip.text.count
            }
            // 被 stop 掉的（包括又点了别的"听一下"）不再收尾，免得把新开的一段也关了。
            guard !Task.isCancelled else { return }
            if attempted, !played { onFailure(String(localized: "Sofy 的声音暂时用不了")) }
            finish()
        }
    }

    /// 念的时候一秒更新十几次念到第几个字。还没收完的一段按一秒念几个字估它有多长
    /// （perSecond：中文大约 4.5 个字，假名、韩文 7 个，英文这类字母文字 14 个，见 SpeechLanguage）。
    private func follow(_ playback: StreamingPlayback, chars: Int, perSecond: Double, before: Int, scale: Double) {
        progress?.cancel()
        progress = Task {
            while !Task.isCancelled {
                let sampleRate = VoiceStream.format.sampleRate
                let estimated = AVAudioFramePosition(Double(chars) / perSecond * sampleRate)
                let total = playback.finishedReceiving ? playback.receivedFrames : max(playback.receivedFrames, estimated)
                let fraction = total > 0 ? Double(playback.playedFrames) / Double(total) : 0
                let count = Int((Double(before) + Double(chars) * min(fraction, 1)) * scale)
                if count != spokenCount { spokenCount = count }
                try? await Task.sleep(for: .milliseconds(70))
            }
        }
    }

    /// 要一段话的声音，边收边解。不用云端时在本机合成：他在设置里下了更自然的声音，普通话用它念（LocalNeuralVoice），其余用手机自带的。
    func clip(_ text: String) -> AsyncThrowingStream<VoiceChunk, Error> {
        guard Self.usesCloudVoice else {
            if NaturalVoice.shared.isActive, LocalNeuralVoice.speaks(text) { return LocalNeuralVoice.chunks(for: text) }
            return LocalVoice.chunks(for: text)
        }
        guard let baseURL else { return AsyncThrowingStream { $0.finish(throwing: URLError(.notConnectedToInternet)) } }
        var request = URLRequest(url: baseURL.appending(path: "tts"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = token() { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = Logger.voice.attempt("encode speech request") { try JSONEncoder().encode(["text": text]) }
        return VoiceStream.chunks(for: request)
    }

    func stop() {
        session?.cancel()
        session = nil
        progress?.cancel()
        liveQueue?.finish()
        liveQueue = nil
        player.stop()
        if engine.isRunning { engine.stop() }
        state = .idle
        readingText = nil
        readingItemID = nil
        endLive(interrupted: true)
    }

    private func finish() {
        progress?.cancel()
        liveQueue = nil
        player.stop()
        if engine.isRunning { engine.stop() }
        session = nil
        state = .idle
        readingText = nil
        readingItemID = nil
        #if os(iOS)
        if !sharesRecordingSession {
            Logger.voice.attempt("release audio session") { try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        }
        #endif
        endLive(interrupted: false)
    }

    private func endLive(interrupted: Bool) {
        guard let ended = liveEnded else { return }
        liveEnded = nil
        ended(interrupted)
    }

    /// 第一句单独一段，好快点出声：千问合成的时间随字数涨，70 字要 11 秒才出第一段声音。
    /// 后面的尽量一次念完，语气才连贯；太长时在句号、问号、感叹号、换行处切成几段（英文这类的句号是 ". "）。几段同时去要。
    static func parts(_ text: String) -> [String] {
        var splitter = PartSplitter()
        return splitter.add(text.replacingOccurrences(of: "**", with: "")) + splitter.flush()
    }
}

/// 把要念的字切成几段（规则见 SofyVoice.parts）。字可以一点点喂进来：语音对话里回话是边出字边念的。
private struct PartSplitter {
    private static let partLength = 300
    private var current = ""
    /// 第一段切出去没有。
    private var emitted = false

    mutating func add(_ text: String) -> [String] {
        var result: [String] = []
        for character in text {
            // 英文、西语的句号后面跟空格才算一句完（"3.5""v2.0"里的点不算）。
            let latinStop = character == " " && current.last == "."
            current.append(character)
            let sentenceEnd = latinStop || "。！？!?；\n".contains(character)
            if !emitted, sentenceEnd, current.trimmingCharacters(in: .whitespacesAndNewlines).count >= 6 {
                result.append(take())
            } else if current.count >= Self.partLength, sentenceEnd {
                result.append(take())
            } else if current.count >= Self.partLength * 2 {
                // 一大段都没有句号：硬切，免得超过后端的上限被截掉。
                result.append(take())
            }
        }
        return result.filter { !$0.isEmpty }
    }

    mutating func flush() -> [String] {
        let rest = take()
        return rest.isEmpty ? [] : [rest]
    }

    private mutating func take() -> String {
        defer { current = "" }
        emitted = true
        return current.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// "听一下"的状态：挂在正在念的那条消息下面。在准备声音时转圈，在念时声波跳，点一下停。
struct VoicePlaybackPill: View {
    let voice: SofyVoice

    var body: some View {
        Button { voice.stop() } label: {
            HStack(spacing: 7) {
                if voice.state == .loading {
                    ProgressView().controlSize(.mini)
                } else {
                    Image(systemName: "waveform")
                        .symbolEffect(.variableColor.iterative, options: .repeating)
                }
                Text(voice.state == .loading ? String(localized: "在准备声音") : String(localized: "正在念"))
                Rectangle().fill(Color.line).frame(width: 0.5, height: 12)
                Image(systemName: "stop.fill")
                    .font(.glyph(.mini, weight: .bold))
                Text("停", comment: "Sofy 念话时消息下面的胶囊：点了停止念")
            }
            .sofyText(.item)
            .padding(.horizontal, 12)
            .frame(height: 30)
            .glassSurface(in: .capsule)
            .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(voice.state == .loading ? String(localized: "在准备声音，停止") : String(localized: "正在念，停止"))
    }
}
