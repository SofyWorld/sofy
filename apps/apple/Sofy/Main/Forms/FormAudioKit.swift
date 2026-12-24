import AVFoundation
import Observation
import os
import Synchronization

private let audioLog = Logger.sofy("card-audio")

// 卡上自己出声、自己录的两样：背景声（App 现算的噪声，不带音频文件）和跟读录音（只量音量画波形，不存不传）。

/// 背景声：雨、海浪、林子、柴火、白噪、褐噪、咖啡馆，都是现算的有色噪声加起伏，不下载文件。
@MainActor @Observable
final class FormAmbient {
    private(set) var playing = false
    private var engine: AVAudioEngine?

    func start(_ sound: String) {
        stop()
        let engine = AVAudioEngine()
        let format = engine.outputNode.inputFormat(forBus: 0)
        let node = Self.sourceNode(sound: NoiseColor(rawValue: sound) ?? .brown, sampleRate: format.sampleRate)
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: AVAudioFormat(standardFormatWithSampleRate: format.sampleRate, channels: 1))
        engine.mainMixerNode.outputVolume = 0.6
        do {
            #if os(iOS)
            try AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
            try AVAudioSession.sharedInstance().setActive(true)
            #endif
            try engine.start()
            self.engine = engine
            playing = true
        } catch {
            audioLog.error("ambient sound not started: \(error.logReason, privacy: .public)")
        }
    }

    func stop() {
        engine?.stop()
        engine = nil
        playing = false
    }

    /// 渲染在音频线程上跑：闭包在非隔离的地方造，只碰自己那份噪声状态。
    nonisolated private static func sourceNode(sound: NoiseColor, sampleRate: Double) -> AVAudioSourceNode {
        let noise = NoiseSource(NoiseState(color: sound, sampleRate: sampleRate))
        return AVAudioSourceNode { _, _, frameCount, bufferList -> OSStatus in
            let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
            // 一整块缓冲锁一次（不是每个样点一次）；只有音频线程在用，锁基本不会等。
            noise.state.withLock { state in
                for frame in 0..<Int(frameCount) {
                    let sample = state.next()
                    for buffer in buffers { buffer.mData?.assumingMemoryBound(to: Float.self)[frame] = sample }
                }
            }
            return noErr
        }
    }
}

private enum NoiseColor: String, Sendable { case rain, waves, forest, fire, white, brown, cafe }

/// 一路噪声的状态放在锁里，渲染闭包跨线程拿着它也是安全的。
private final class NoiseSource: Sendable {
    let state: Mutex<NoiseState>
    init(_ state: NoiseState) { self.state = Mutex(state) }
}

/// 一路噪声的状态：有色噪声的几个累加量和起伏的相位。
private struct NoiseState: Sendable {
    private let color: NoiseColor
    private let sampleRate: Double
    private var brown: Float = 0
    private var pink: (Float, Float, Float) = (0, 0, 0)
    private var phase: Double = 0
    private var crackle: Float = 0

    init(color: NoiseColor, sampleRate: Double) { self.color = color; self.sampleRate = sampleRate }

    mutating func next() -> Float {
        let white = Float.random(in: -1...1)
        brown = (brown + white * 0.02) * 0.998
        pink = (0.997 * pink.0 + white * 0.029, 0.985 * pink.1 + white * 0.032, 0.95 * pink.2 + white * 0.048)
        let pinkSample = (pink.0 + pink.1 + pink.2) * 0.9
        phase += 1 / sampleRate
        switch color {
        case .white: return white * 0.25
        case .brown: return brown * 3
        case .rain: return pinkSample * 0.7 + drops(chance: 0.0006) * 0.4
        case .waves:
            let swell = Float(0.55 + 0.45 * sin(phase * 2 * .pi / 8))
            return brown * 3.2 * swell + pinkSample * 0.15 * swell
        case .forest: return pinkSample * 0.35 * Float(0.8 + 0.2 * sin(phase * 2 * .pi / 5))
        case .fire: return brown * 2.4 + drops(chance: 0.0002) * 0.7
        case .cafe: return pinkSample * 0.45 + brown * 1.2
        }
    }

    /// 偶尔一下的噼啪（雨点、柴火）：随机触发，很快衰减。
    private mutating func drops(chance: Float) -> Float {
        if Float.random(in: 0...1) < chance { crackle = Float.random(in: 0.5...1) }
        crackle *= 0.995
        return crackle * Float.random(in: -1...1)
    }
}

/// 跟读录音：只量音量画一排波形，录到临时文件、停下就删，不上传。
@MainActor @Observable
final class FormRecorder {
    private(set) var recording = false
    private(set) var levels: [Double] = []
    private var recorder: AVAudioRecorder?
    private var ticker: Task<Void, Never>?
    private let file = FileManager.default.temporaryDirectory.appending(path: "form-read-along.m4a")

    /// 要麦克风权限；没给就不录。
    func start(bars: Int) async {
        guard await AVAudioApplication.requestRecordPermission() else { return }
        do {
            #if os(iOS)
            try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: .defaultToSpeaker)
            try AVAudioSession.sharedInstance().setActive(true)
            #endif
            let recorder = try AVAudioRecorder(url: file, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 22_050, AVNumberOfChannelsKey: 1])
            recorder.isMeteringEnabled = true
            guard recorder.record() else { return }
            self.recorder = recorder
            levels = []
            recording = true
            ticker = Task { [weak self] in
                while !Task.isCancelled, let self, let recorder = self.recorder {
                    recorder.updateMeters()
                    // 分贝 -50…0 换成 0…100。
                    let level = Double(max(recorder.averagePower(forChannel: 0) + 50, 0)) * 2
                    self.levels = Array((self.levels + [level]).suffix(bars))
                    try? await Task.sleep(for: .milliseconds(120))
                }
            }
        } catch {
            audioLog.error("read-along recording not started: \(error.logReason, privacy: .public)")
        }
    }

    func stop() {
        ticker?.cancel()
        recorder?.stop()
        recorder = nil
        recording = false
        levels = []
        do {
            try FileManager.default.removeItem(at: file)
        } catch CocoaError.fileNoSuchFile {
            // 没录成（没给麦克风权限、刚开就停）就没有文件，不用删。
        } catch {
            audioLog.error("read-along temp file not removed: \(error.logReason, privacy: .public)")
        }
    }
}
