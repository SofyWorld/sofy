import AVFoundation
import CryptoKit
import Foundation
import Observation
import os
import Synchronization
import SofyLog
#if canImport(SherpaOnnxC)
import SherpaOnnxC
#endif
#if canImport(UIKit)
import UIKit
#endif

// MARK: - 合成

#if canImport(SherpaOnnxC)
/// 一次合成：sherpa-onnx 每念完一句回调一次，在这里拷成 PCM 交出去。他停掉以后让回调返回 0，sherpa 就不再往下念。
/// 停不停在流被取消的那条线程上改，念了多少在合成的队列上记：都放在一把锁里。
final class KokoroJob: Sendable {
    let continuation: AsyncThrowingStream<VoiceChunk, Error>.Continuation
    private let state = Mutex(State())

    private struct State {
        var cancelled = false
        var producedFrames = 0
    }

    init(continuation: AsyncThrowingStream<VoiceChunk, Error>.Continuation) {
        self.continuation = continuation
    }

    var isCancelled: Bool { state.withLock { $0.cancelled } }
    var producedFrames: Int { state.withLock { $0.producedFrames } }

    func cancel() {
        state.withLock { $0.cancelled = true }
    }

    /// 交出一句的声音。返回 false 表示不用再往下念了。
    func deliver(_ samples: UnsafePointer<Float>, count: Int) -> Bool {
        guard !isCancelled else { return false }
        guard count > 0 else { return true }
        state.withLock { $0.producedFrames += count }
        continuation.yield(VoiceChunk(samples: samples, count: count))
        return true
    }
}

/// 拿着 sherpa-onnx 的合成器。读模型、合成都在自己的一条队列上排队做（一次只念一段，「听一下」几段一起要也按顺序来），不占 Swift 并发的线程。
final class KokoroEngine: Sendable {
    static let shared = KokoroEngine()

    private let queue = DispatchQueue(label: "com.example.sofy.kokoro", qos: .userInitiated)
    /// 合成器和跟着它的两样。只在 queue 上碰，一次一件，锁从来不用等；有了它 Swift 才看得出没有两边同时碰。
    private let state = Mutex(Loaded())

    private struct Loaded {
        var tts: OpaquePointer?
        /// 读进来的是哪个声音；他换了声音，下次念之前重读。
        var speaker: String?
        /// 英文词典里有的词（小写）。词典里没有的英文缩写拆成字母念，否则 sherpa 会整个跳过（见 KokoroText）。
        var englishWords: Set<Substring> = []
    }

    func prepare() {
        queue.async { self.state.withLock { _ = Self.load(&$0) } }
    }

    func unload() {
        queue.async {
            self.state.withLock { loaded in
                guard let tts = loaded.tts else { return }
                SherpaOnnxDestroyOfflineTts(tts)
                loaded = Loaded()
                Logger.voice.info("kokoro unloaded")
            }
        }
    }

    func synthesize(_ text: String, job: KokoroJob) {
        queue.async {
            self.state.withLock { Self.synthesize(text, job: job, with: &$0) }
        }
    }

    private static func synthesize(_ text: String, job: KokoroJob, with loaded: inout Loaded) {
        guard !job.isCancelled else {
            job.continuation.finish()
            return
        }
        guard let tts = load(&loaded) else {
            // 读不了模型：这一段改用系统的声音念。
            Task {
                do {
                    for try await chunk in LocalVoice.chunks(for: text) { job.continuation.yield(chunk) }
                    job.continuation.finish()
                } catch {
                    job.continuation.finish(throwing: error)
                }
            }
            return
        }
        let spoken = KokoroText.prepare(text, knownWords: loaded.englishWords)
        let started = ContinuousClock.now
        var firstChunk: Duration?
        var config = SherpaOnnxGenerationConfig()
        config.sid = 0
        config.speed = 1
        config.silence_scale = 0.2
        let box = Unmanaged.passRetained(CallbackBox(job: job) { if firstChunk == nil { firstChunk = ContinuousClock.now - started } })
        let audio = spoken.withCString { cText in
            SherpaOnnxOfflineTtsGenerateWithConfig(tts, cText, &config, { samples, count, _, arg in
                guard let samples, let arg else { return 0 }
                let box = Unmanaged<CallbackBox>.fromOpaque(arg).takeUnretainedValue()
                box.onFirst()
                return box.job.deliver(samples, count: Int(count)) ? 1 : 0
            }, box.toOpaque())
        }
        box.release()
        if let audio { SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio) }
        let seconds = Double(job.producedFrames) / VoiceStream.format.sampleRate
        let elapsed = ContinuousClock.now - started
        Logger.voice.info("kokoro \(spoken.count) chars: first \(firstChunk?.formatted(.units(allowed: [.milliseconds])) ?? "-", privacy: .public), total \(elapsed.formatted(.units(allowed: [.milliseconds])), privacy: .public), audio \(seconds, format: .fixed(precision: 1))s")
        if job.isCancelled || job.producedFrames > 0 {
            job.continuation.finish()
        } else {
            job.continuation.finish(throwing: LocalVoiceError.noAudio)
        }
    }

    /// 读好的合成器，没读就读（大约一秒）。读不了返回 nil。只在 queue 上调。
    private static func load(_ loaded: inout Loaded) -> OpaquePointer? {
        let pack = VoicePack.current
        let speaker = pack.selectedSpeaker.id
        if let tts = loaded.tts {
            if loaded.speaker == speaker { return tts }
            // 换了声音：声音是建合成器时读进去的，重建一个（大约一秒）。
            SherpaOnnxDestroyOfflineTts(tts)
            loaded.tts = nil
        }
        guard pack.isInstalled else { return nil }
        let started = ContinuousClock.now
        let path: (String) -> String = { pack.directory.appending(path: $0).path }
        // 几份词典里同一个词，sherpa 后读的盖掉先读的（见 sherpa 的 offline-tts-kokoro-impl.h LoadLexicon）：
        // Sofy 自己的词排最后，盖过大词典里的念法（以前排在最前面，反被英文词典盖掉）。
        // 试过用 phrase-pinyin-data 的大词库补词：多是生僻词，读音也不都标准（「下载」标成 zǎi），撤了。
        let lexicons: String = ["lexicon-zh.txt", "lexicon-us-en.txt", "lexicon-sofy.txt"].map(path).joined(separator: ",")
        let rules: String = ["date-zh.fst", "phone-zh.fst", "number-zh.fst"].map(path).joined(separator: ",")
        let values: [String] = [path("model.int8.onnx"), path("voices-\(speaker).bin"), path("tokens.txt"), lexicons, rules, "cpu"]
        let strings: [UnsafeMutablePointer<CChar>?] = values.map { strdup($0) }
        defer { strings.forEach { free($0) } }

        var config = SherpaOnnxOfflineTtsConfig()
        config.model.kokoro.model = UnsafePointer(strings[0])
        config.model.kokoro.voices = UnsafePointer(strings[1])
        config.model.kokoro.tokens = UnsafePointer(strings[2])
        config.model.kokoro.lexicon = UnsafePointer(strings[3])
        config.model.kokoro.length_scale = 1
        config.model.num_threads = Self.threads
        config.model.provider = UnsafePointer(strings[5])
        config.rule_fsts = UnsafePointer(strings[4])
        // 一句一回调：第一句念好就能出声，不等整段。
        config.max_num_sentences = 1
        config.silence_scale = 0.2

        guard let created = SherpaOnnxCreateOfflineTts(&config) else {
            Logger.voice.error("kokoro failed to load \(pack.name, privacy: .public)")
            return nil
        }
        loaded.tts = created
        loaded.speaker = speaker
        loaded.englishWords = Self.words(in: [pack.directory.appending(path: "lexicon-sofy.txt"), pack.directory.appending(path: "lexicon-us-en.txt")])
        Logger.voice.info("kokoro \(speaker, privacy: .public) loaded in \((ContinuousClock.now - started).formatted(.units(allowed: [.milliseconds])), privacy: .public), \(Self.threads) threads")
        return created
    }

    /// 几个线程合成：iPhone 是两个性能核，多开的落到能效核上反而拖慢。启动参数 `-voiceThreads <n>` 改。
    private static var threads: Int32 {
        let arguments = ProcessInfo.processInfo.arguments
        if let index = arguments.firstIndex(of: "-voiceThreads"), index + 1 < arguments.count, let value = Int32(arguments[index + 1]), value > 0 {
            return value
        }
        return 2
    }

    /// 词典第一列（词），小写。
    private static func words(in files: [URL]) -> Set<Substring> {
        var words = Set<Substring>()
        for file in files {
            guard let text = Logger.voice.attempt("read lexicon", { try String(contentsOf: file, encoding: .utf8) }) else { continue }
            for line in text.split(separator: "\n") {
                if let word = line.split(separator: " ", maxSplits: 1).first { words.insert(word) }
            }
        }
        return words
    }
}

/// C 回调里没法带闭包，靠这个指针把一次合成带进去。
private final class CallbackBox {
    let job: KokoroJob
    let onFirst: () -> Void

    init(job: KokoroJob, onFirst: @escaping () -> Void) {
        self.job = job
        self.onFirst = onFirst
    }
}
#endif

/// 交给 Kokoro 前整理一下字：sherpa-onnx 2.0 起不带 espeak，词典里没有的英文词整个跳过不念（「TOEFL」就没了）。
/// 词典里没有的缩写（全大写，或者四个字母以内）拆成一个个字母念；长的生词拆了更怪，留给 sherpa（多半是人名，跳过的少）。
enum KokoroText {
    static func prepare(_ text: String, knownWords: Set<Substring>) -> String {
        guard !knownWords.isEmpty else { return text }
        var result = ""
        result.reserveCapacity(text.count)
        var word = ""
        func flush() {
            guard !word.isEmpty else { return }
            let lower = word.lowercased()
            let isAcronym = word == word.uppercased() && word.count > 1
            if !knownWords.contains(Substring(lower)), isAcronym || word.count <= 4 {
                result += word.map { String($0).lowercased() }.joined(separator: " ")
            } else {
                result += word
            }
            word = ""
        }
        for character in text {
            if character.isASCII, character.isLetter {
                word.append(character)
            } else {
                flush()
                result.append(character)
            }
        }
        flush()
        return result
    }
}
