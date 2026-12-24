import Accelerate
import AVFoundation
import Observation
import Speech
import os
import SofyLog

/// 连续语音对话：听和判断打断在手机上做，想在云端，说用微软 TTS。
/// - 听：系统的语音识别，能在本机识别就只在本机识别；他停顿一会儿，这句就算说完，交给 Sofy。
/// - 说：交给 SofyVoice，和"听一下"同一套念法、同一条播放链路，气泡里一样跟读、一样有"正在念 · 停"
///   。回话边出字边念，第一句不等整段说完。
/// - 打断：点声波。她念的时候麦克风听到的不算（靠声音打断总和她自己的回声搅在一起）；她不说话时随时能说，连说几条也行。
@MainActor
final class VoiceSession {
    /// 他正在说的话（还没说完），用来在输入框上方显示。
    var onPartial: (String) -> Void = { _ in }
    /// 他说完了一句，交给 Sofy。
    var onUtterance: (String) -> Void = { _ in }
    /// Sofy 这一轮的话念完了，回到听。
    var onSpeakingDone: () -> Void = {}
    /// 他在气泡那里点了停：这一轮不念了，回到听。
    var onSpeakingStopped: () -> Void = {}
    /// 没权限、没法识别之类，说一声。
    var onProblem: (String) -> Void = { _ in }

    /// 他停顿多久算这句说完。字幕旁边会走一圈进度，点一下能马上发，所以可以比原来的 0.9 秒宽松一点，
    /// 想一下再接着说不会被半句发走。
    static let endOfUtterance: Duration = .milliseconds(1200)
    /// 她说话时，他至少说出几个字才算打断（防止回声残留误触发）。

    private let engine = AVAudioEngine()
    /// 按界面语言识别（SpeechLanguage.recognitionLocale）。
    private let recognizer = SFSpeechRecognizer(locale: SpeechLanguage.recognitionLocale)
    /// 当前这次识别请求。录音回调在音频线程上，经这个带锁的盒子把声音交给它。
    private let requestBox = RequestBox()
    private var recognition: SFSpeechRecognitionTask?
    private var endTimer: Task<Void, Never>?
    private var heard = ""
    /// 识别连着失败了几次；失败后歇一下再重开。
    private var failures = 0
    /// 第几次识别。只认当前这次的回调。
    private var generation = 0
    private var preferOnDevice = true
    private var restart: Task<Void, Never>?
    private var running = false

    private(set) var isSpeaking = false
    /// 这一轮她已经念出去的字，用来认出回声。
    private var spokenText = ""
    private var lastSpokeAt = Date.distantPast

    // MARK: 开始、结束

    func start() async {
        guard await Self.authorized() else {
            onProblem(String(localized: "要先允许麦克风和语音识别，才能语音聊天"))
            return
        }
        guard let recognizer, recognizer.isAvailable else {
            onProblem(String(localized: "这台手机现在用不了语音识别"))
            return
        }
        do {
            #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            // 不开通话式的回声消除（voiceChat 模式）：开着时她的声音被当成通话处理，发闷、发小，和"听一下"不是一个声音。
            // 她念的时候麦克风听到的本来就一律不算（见 recognized），回声消除用不上。
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
            try session.setActive(true)
            #endif
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.tapBlock(requestBox))
            engine.prepare()
            try engine.start()
            SofyVoice.shared.sharesRecordingSession = true
            VoiceMeter.shared.reset()
            running = true
            listen()
        } catch {
            onProblem(String(localized: "麦克风没打开：\(error.localizedDescription)"))
            stop()
        }
    }

    func stop() {
        running = false
        endTimer?.cancel()
        VoiceMeter.shared.reset()
        restart?.cancel()
        recognition?.cancel()
        recognition = nil
        requestBox.set(nil)
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        stopSpeaking()
        SofyVoice.shared.sharesRecordingSession = false
        #if os(iOS)
        Logger.voice.attempt("release voice session") { try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        #endif
    }

    private static func authorized() async -> Bool {
        guard await speechAuthorized() else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }

    // 下面几个回调由系统在后台线程调用。闭包要在 nonisolated 的地方创建，否则 Swift 6 会把它当成主线程代码，
    // 在后台线程一调用就直接终止 App（ 点语音闪退）。

    private nonisolated static func speechAuthorized() async -> Bool {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
        }
    }

    /// 录音回调：直接把声音喂给当前这次识别请求（请求本身是线程安全的），顺便量一下音量给底部声波用。
    private nonisolated static func tapBlock(_ box: RequestBox) -> AVAudioNodeTapBlock {
        { buffer, _ in
            box.append(buffer)
            let level = loudness(of: buffer)
            Task { @MainActor in VoiceMeter.shared.push(level) }
        }
    }

    /// 这一小段有多响，折成 0...1：-55 dB 以下算没声音，-15 dB 算很响。
    nonisolated static func loudness(of buffer: AVAudioPCMBuffer) -> Float {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var rms: Float = 0
        vDSP_rmsqv(samples, 1, &rms, vDSP_Length(buffer.frameLength))
        let decibels = 20 * log10(max(rms, 1e-7))
        return min(max((decibels + 55) / 40, 0), 1)
    }

    /// 识别结果回调：拿出要的字段，回主线程处理。
    private nonisolated static func resultHandler(_ deliver: @escaping @Sendable (String, Bool, Bool) -> Void) -> (SFSpeechRecognitionResult?, Error?) -> Void {
        { result, error in
            deliver(result?.bestTranscription.formattedString ?? "", result?.isFinal ?? false, error != nil)
        }
    }

    // MARK: 听

    /// 开一次新的识别：一句话一次，说完就换新的，系统的单次识别有时长上限。
    private func listen() {
        guard running, let recognizer else { return }
        recognition?.cancel()
        heard = ""
        VoiceMeter.shared.sendCountdown = nil
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        // 能在本机识别就只在本机识别；本机这种语言的识别模型没装好（识别一开就失败）时，退回系统的联网识别。
        if preferOnDevice, recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        requestBox.set(request)
        generation += 1
        let current = generation
        recognition = recognizer.recognitionTask(with: request, resultHandler: Self.resultHandler { [weak self] text, final, failed in
            Task { @MainActor in self?.recognized(text, final: final, failed: failed, generation: current) }
        })
    }

    private func recognized(_ text: String, final: Bool, failed: Bool, generation: Int) {
        // 上一次识别被取消时还会回调一次"出错"：那是旧的，不管它。不认的话它会把刚开的新识别也重开掉，
        // 一直重开、一直听不进去。
        guard running, generation == self.generation else { return }
        if failed, text.isEmpty {
            // 一段时间没人说话识别会自己结束，歇一下再重开接着听。立刻重开会在识别一直失败时空转。
            failures += 1
            if failures >= 2 { preferOnDevice = false }
            guard failures < 8 else {
                onProblem(String(localized: "语音识别一直起不来，先用打字吧"))
                return
            }
            restart?.cancel()
            restart = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(600))
                guard !Task.isCancelled else { return }
                self?.listen()
            }
            return
        }
        failures = 0
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != heard else { return }
        // 她在说话（或刚说完）时听到的，多半是她自己的声音从扬声器漏进麦克风：和她念的内容大半重合就当回声丢掉，
        // 不显示、不发出去、也不算打断。
        if isSpeaking || Date.now.timeIntervalSince(lastSpokeAt) < 1.2 {
            if Self.isEcho(trimmed, of: spokenText) {
                heard = trimmed
                return
            }
            // 她说话时不听：靠声音打断总会和她自己的回声搅在一起，
            // 所以她念的时候麦克风听到的一律不算，想打断就点声波。她不说话的时候（包括在想）随时能说，连说几条也行。
            if isSpeaking { return }
            heard = trimmed
            onPartial(trimmed)
            scheduleEnd(final: final)
            return
        }
        heard = trimmed
        onPartial(trimmed)
        scheduleEnd(final: final)
    }

    /// 他停顿一会儿就算这句说完；识别给了最终结果就马上算。
    private func scheduleEnd(final: Bool) {
        endTimer?.cancel()
        if final {
            finishUtterance()
            return
        }
        VoiceMeter.shared.sendCountdown = .now
        endTimer = Task { [weak self] in
            try? await Task.sleep(for: Self.endOfUtterance)
            guard !Task.isCancelled else { return }
            self?.finishUtterance()
        }
    }

    /// 不等停顿，现在就把听到的这句发出去（点字幕或声波）。
    func sendNow() {
        guard !heard.isEmpty, !isSpeaking else { return }
        finishUtterance()
    }

    private func finishUtterance() {
        endTimer?.cancel()
        VoiceMeter.shared.sendCountdown = nil
        let utterance = heard
        listen()
        guard !utterance.isEmpty else { return }
        onUtterance(utterance)
    }

    // MARK: 说

    /// Sofy 的回话又出了一段字（itemID 是那条消息，气泡里跟着念到的位置变黑）。
    func speak(_ delta: String, itemID: String) {
        if !isSpeaking {
            isSpeaking = true
            SofyVoice.shared.beginLive(itemID: itemID) { [weak self] interrupted in
                self?.liveEnded(interrupted: interrupted)
            }
        }
        spokenText += delta
        SofyVoice.shared.appendLive(delta)
    }

    /// 这一轮说完了：剩下的也念掉，念完回到听。这一轮一个字都没念就直接回到听。
    func finishReply() {
        if isSpeaking {
            SofyVoice.shared.finishLive()
        } else {
            finishedSpeaking()
        }
    }

    func stopSpeaking() {
        let wasSpeaking = isSpeaking
        if isSpeaking { lastSpokeAt = .now }
        isSpeaking = false
        spokenText = ""
        guard wasSpeaking else { return }
        SofyVoice.shared.stop()
        // 她念的时候识别一直开着，他那会儿说的话（还有她的回声）都攒在这次识别里。打断后重开一次干净的识别，
        // 不然那些字会跟着下一句一起冒出来。
        listen()
    }

    private func liveEnded(interrupted: Bool) {
        // 是自己（stopSpeaking）停的就不用再管。
        guard isSpeaking else { return }
        if interrupted {
            stopSpeaking()
            onSpeakingStopped()
        } else {
            finishedSpeaking()
        }
    }

    /// 听到的话是不是她自己的声音漏回来了：和她念的内容有一长段一模一样的连续字才算。
    /// 原来按"字有七成出现过"判断，中文常用字（的、我、你、了）几乎总能对上，他真开口也被当成回声，打断不了她
    /// 现在回声已经由音频引擎消掉大半，这里只兜底整句漏回来的情况。
    /// 按书写分开比：汉字一个字信息多，连着 3 个字一样就够；假名、韩文一个字信息少，要 5 个；
    /// 英文、西语按词比（不分大小写），连着 3 个词一样才算，不然 "the" "de" 这种字母串到处都对得上。
    private static func isEcho(_ heard: String, of spoken: String) -> Bool {
        let script = SpeechLanguage.script(of: heard)
        let units: (String) -> [String]
        let minimumRun: Int
        switch script {
        case .han, .kana, .hangul:
            units = { text in text.filter { $0.isLetter || $0.isNumber }.map(String.init) }
            minimumRun = script == .han ? 3 : 5
        case .alphabetic:
            units = { text in
                text.lowercased().split { !($0.isLetter || $0.isNumber) }.map(String.init)
            }
            minimumRun = 3
        }
        let heardUnits = units(heard)
        let source = units(spoken)
        guard heardUnits.count >= 2, !source.isEmpty else { return false }
        let run = longestCommonRun(heardUnits, source)
        return Double(run) / Double(heardUnits.count) >= 0.6 && run >= minimumRun
    }

    /// 两段字（字或词）最长的一段完全相同的连续部分有多长。
    private static func longestCommonRun(_ a: [String], _ b: [String]) -> Int {
        var best = 0
        var previous = [Int](repeating: 0, count: b.count + 1)
        for i in 1...a.count {
            var current = [Int](repeating: 0, count: b.count + 1)
            for j in 1...b.count where a[i - 1] == b[j - 1] {
                current[j] = previous[j - 1] + 1
                best = max(best, current[j])
            }
            previous = current
        }
        return best
    }

    private func finishedSpeaking() {
        isSpeaking = false
        lastSpokeAt = .now
        spokenText = ""
        // 她说话期间识别里混进的回声不要带到下一句：重开一次干净的识别。
        listen()
        onSpeakingDone()
    }
}

/// 底部声波看的东西：麦克风真实的音量，和这句话还有多久自动发出。
/// 单独放一个对象：音量一秒变几十次，只让声波和字幕跟着重画，不惊动整个首页。
@MainActor
@Observable
final class VoiceMeter {
    static let shared = VoiceMeter()
    static let historyLength = 64

    /// 最近一阵的音量，最新的在最后。
    private(set) var history = [Float](repeating: 0, count: historyLength)
    /// 他停顿了、开始倒数自动发出的时刻；nil 是没在倒数。
    var sendCountdown: Date?

    func push(_ level: Float) {
        // 起得快、落得慢一点，声波不至于一跳一跳地闪。
        let previous = history.last ?? 0
        let smoothed = level > previous ? level : previous * 0.6 + level * 0.4
        history.removeFirst()
        history.append(smoothed)
    }

    func reset() {
        history = [Float](repeating: 0, count: Self.historyLength)
        sendCountdown = nil
    }
}

/// 录音线程和主线程共用的"当前识别请求"。识别请求是苹果设计成两边共用的（主线程交给识别器，录音线程往里 append），
/// 它没标 Sendable，Swift 证明不了这种共用，所以这里是 @unchecked Sendable，靠 lock 保证：request 只在锁里读写。
private final class RequestBox: @unchecked Sendable {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?

    func set(_ request: SFSpeechAudioBufferRecognitionRequest?) {
        lock.withLock { self.request?.endAudio(); self.request = request }
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.withLock { request?.append(buffer) }
    }
}
