import AVFoundation
import Observation
import Speech
import Synchronization
import os
import SofyCore
import SofyLog

/// 按住说话。
/// 按着的时候一边录一边在本机转字，松手把转出来的字当这句话发给 Sofy，录音留在本机，气泡上能点开听。
/// 连续的语音对话挪进加号里的「打电话」，还是 VoiceSession 那一套。
@MainActor
final class HoldToTalk {
    /// 最长录一分钟，和微信一样；到了自动发出。
    static let maxDuration: TimeInterval = 60
    /// 短于这个当手滑。
    static let minDuration: TimeInterval = 1

    /// 他正在说的话（转出来的字）。
    var onPartial: (String) -> Void = { _ in }

    /// 识别器一直留着；开会话、开引擎这些慢活全在 AudioRig 的后台队列上做，主线程一刻也不等
    /// 按界面语言识别（SpeechLanguage.recognitionLocale）。
    private static let recognizer = SFSpeechRecognizer(locale: SpeechLanguage.recognitionLocale)
    private let sink = RecordingSink()
    private var recognition: SFSpeechRecognitionTask?
    private var heard = ""
    /// 识别给了最终结果（或者出错结束了）。松手以后等它，等到就接着走。
    private var settled = false
    /// 识别出错、一个字也没出来：多半是本机这种语言的识别模型没装好，下一次退回系统的联网识别（同 VoiceSession）。
    private static var preferOnDevice = true
    private var failed = false
    private var startedAt: Date?
    private let id = UUID().uuidString

    /// 麦克风和语音识别都允许过了。没问过的话按下去先弹系统的询问，这一下不录。
    static var authorized: Bool {
        if fakeSpeech { return AVAudioApplication.shared.recordPermission == .granted }
        return SFSpeechRecognizer.authorizationStatus() == .authorized && AVAudioApplication.shared.recordPermission == .granted
    }

    /// 模拟器里语音识别的授权弹窗点不掉、也识别不出字：-fakeTranscript 时不用识别，只录音，松手补一句字。
    private static var fakeSpeech: Bool {
        #if DEBUG && targetEnvironment(simulator)
        ProcessInfo.processInfo.arguments.contains("-fakeTranscript")
        #else
        false
        #endif
    }

    /// 问一遍权限。返回 false 是被拒了（或者设备不支持）。
    static func requestAuthorization() async -> Bool {
        guard await speechAuthorized() else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }

    private nonisolated static func speechAuthorized() async -> Bool {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
        }
    }

    /// 提前把录音要的东西准备好：会话类别设成录放（不激活，不打断别的 App 放的音乐）、取一次麦克风节点。
    /// Sofy 正在念时不动会话，免得她的声音被换了路由。
    static func prewarm() {
        guard authorized, SofyVoice.shared.state == .idle else { return }
        _ = recognizer?.isAvailable
        AudioRig.shared.prewarm()
    }

    /// 开始录：识别请求马上建好，引擎在后台队列上开，开不起来回调 onFailure。
    func start(onFailure: @escaping @MainActor (String) -> Void) throws {
        SofyVoice.shared.stop()
        VoiceNotePlayer.shared.stop()
        sink.open(VoiceNotes.url(for: id))
        if Self.fakeSpeech {
            AudioRig.shared.start(tap: Self.tapBlock(sink)) { error in
                Task { @MainActor in onFailure(String(localized: "麦克风没打开：\(error.localizedDescription)")) }
            }
            return
        }
        guard let recognizer = Self.recognizer, recognizer.isAvailable else { throw HoldToTalkError.recognizerUnavailable }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        if Self.preferOnDevice, recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        sink.request = request
        recognition = recognizer.recognitionTask(with: request, resultHandler: Self.resultHandler { [weak self] text, final, failed in
            Task { @MainActor in self?.recognized(text, final: final, failed: failed) }
        })

        AudioRig.shared.start(tap: Self.tapBlock(sink)) { error in
            Task { @MainActor in onFailure(String(localized: "麦克风没打开：\(error.localizedDescription)")) }
        }
    }

    /// 手指按下的那一刻：从这里算秒数，界面马上进录音的样子，引擎随后跟上。
    func markPressed() {
        VoiceMeter.shared.reset()
        startedAt = .now
    }

    /// 松手：停录，等最后一段字（最多一秒半），交出这一条。
    func finish() async -> VoiceTake? {
        guard let startedAt else { return nil }
        let duration = min(Date.now.timeIntervalSince(startedAt), Self.maxDuration)
        await AudioRig.shared.stop()
        sink.close()
        sink.request?.endAudio()
        if recognition == nil { settled = true }
        for _ in 0..<15 where !settled {
            try? await Task.sleep(for: .milliseconds(100))
        }
        if failed, heard.isEmpty { Self.preferOnDevice = false }
        #if DEBUG
        // 模拟器里多半识别不出字：-fakeTranscript 时补一句，走通发语音的整条路。
        if heard.isEmpty, ProcessInfo.processInfo.arguments.contains("-fakeTranscript") { heard = "明天早上七点叫我起床，要去机场" }
        #endif
        tearDown()
        return VoiceTake(id: id, transcript: heard.trimmingCharacters(in: .whitespacesAndNewlines), duration: duration, file: VoiceNotes.url(for: id))
    }

    /// 上滑取消：什么都不发，录音也删掉。
    func cancel() {
        let file = VoiceNotes.url(for: id)
        let sink = sink
        tearDown()
        Task {
            await AudioRig.shared.stop()
            sink.close()
            FileManager.default.removeIfPresent(file, log: .voice)
        }
    }

    var elapsed: TimeInterval { startedAt.map { Date.now.timeIntervalSince($0) } ?? 0 }

    private func recognized(_ text: String, final: Bool, failed: Bool) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty, trimmed != heard {
            heard = trimmed
            onPartial(trimmed)
        }
        if failed { self.failed = true }
        if final || failed { settled = true }
    }

    private func tearDown() {
        recognition?.cancel()
        recognition = nil
        sink.request = nil
        startedAt = nil
        VoiceMeter.shared.reset()
    }

    // 这两个回调由系统在后台线程调用，闭包要在 nonisolated 的地方创建（见 VoiceSession 里的说明）。

    private nonisolated static func tapBlock(_ sink: RecordingSink) -> @Sendable (AVAudioPCMBuffer, AVAudioTime) -> Void {
        { buffer, _ in
            sink.append(buffer)
            let level = VoiceSession.loudness(of: buffer)
            Task { @MainActor in VoiceMeter.shared.push(level) }
        }
    }

    private nonisolated static func resultHandler(_ deliver: @escaping @Sendable (String, Bool, Bool) -> Void) -> (SFSpeechRecognitionResult?, Error?) -> Void {
        { result, error in
            deliver(result?.bestTranscription.formattedString ?? "", result?.isFinal ?? false, error != nil)
        }
    }
}

enum HoldToTalkError: LocalizedError {
    case recognizerUnavailable
    case noMicrophone

    var errorDescription: String? {
        switch self {
        case .recognizerUnavailable: String(localized: "这台手机现在用不了语音识别")
        case .noMicrophone: String(localized: "没找到能用的麦克风")
        }
    }
}

/// 录音线程往这里写：同一段声音写进文件，也喂给识别。
/// 识别请求是苹果设计成两边共用的：主线程交给识别器、结束时 endAudio，录音线程往里 append。它没标 Sendable，
/// Swift 证明不了这种共用，所以这里是 @unchecked Sendable，靠 lock 保证：下面的状态只在锁里读写。
private final class RecordingSink: @unchecked Sendable {
    private let lock = NSLock()
    /// 要写的地方；第一段声音来了才按它的格式建文件（麦克风的格式开录以后才定，模拟器上和事先问到的不一样）。
    private var destination: URL?
    private var file: AVAudioFile?
    private var _request: SFSpeechAudioBufferRecognitionRequest?

    var request: SFSpeechAudioBufferRecognitionRequest? {
        get { lock.withLock { _request } }
        set { lock.withLock { _request = newValue } }
    }

    func open(_ url: URL) {
        lock.withLock { destination = url }
    }

    /// 放掉文件，录音才算写完。
    func close() {
        lock.withLock {
            file = nil
            destination = nil
        }
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.withLock {
            _request?.append(buffer)
            do {
                if file == nil, let destination {
                    // 一律存成单声道：手机麦克风本来就是一路，模拟器上借的 Mac 声卡可能是十几路，AAC 写不进去。
                    file = try AVAudioFile(forWriting: destination, settings: [
                        AVFormatIDKey: kAudioFormatMPEG4AAC,
                        AVSampleRateKey: buffer.format.sampleRate,
                        AVNumberOfChannelsKey: 1,
                        AVEncoderBitRateKey: 48_000,
                    ], commonFormat: .pcmFormatFloat32, interleaved: false)
                }
                if let file, let mono = Self.firstChannel(of: buffer, as: file.processingFormat) {
                    try file.write(from: mono)
                }
            } catch {
                Logger.voice.error("recording not written: \(error.logReason, privacy: .public)")
                file = nil
                destination = nil
            }
        }
    }

    /// 取第一路声音做成单声道的一段；本来就是单声道浮点就原样用。
    private static func firstChannel(of buffer: AVAudioPCMBuffer, as format: AVAudioFormat) -> AVAudioPCMBuffer? {
        if buffer.format == format { return buffer }
        guard let source = buffer.floatChannelData?[0],
              let mono = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength),
              let target = mono.floatChannelData?[0] else { return nil }
        let stride = buffer.format.isInterleaved ? Int(buffer.format.channelCount) : 1
        for frame in 0..<Int(buffer.frameLength) {
            target[frame] = source[frame * stride]
        }
        mono.frameLength = buffer.frameLength
        return mono
    }
}

/// 他发的语音存在本机，按发送时的 clientId 命名。只留最近的一些，旧的清掉。
enum VoiceNotes {
    static let keep = 200

    static var directory: URL {
        let url = URL.applicationSupportDirectory.appending(path: "voice-notes", directoryHint: .isDirectory)
        FileManager.default.makeDirectory(url, log: .voice)
        return url
    }

    static func url(for id: String) -> URL {
        directory.appending(path: "\(id).m4a")
    }

    static func exists(_ id: String?) -> Bool {
        guard let id else { return false }
        return FileManager.default.fileExists(atPath: url(for: id).path)
    }

    static func prune() {
        let manager = FileManager.default
        guard let files = Logger.voice.attempt("list voice notes", {
            try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.contentModificationDateKey])
        }) else { return }
        guard files.count > keep else { return }
        let dated = files.map { url in
            (url, Logger.voice.attempt("read voice note date") { try url.resourceValues(forKeys: [.contentModificationDateKey]) }?.contentModificationDate ?? .distantPast)
        }
        for (url, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(keep) {
            manager.removeIfPresent(url, log: .voice)
        }
    }
}

/// 点语音气泡放他自己录的那条；同一时间只放一条，点正在放的那条是停。
@MainActor
@Observable
final class VoiceNotePlayer: NSObject, AVAudioPlayerDelegate {
    static let shared = VoiceNotePlayer()

    /// 正在放的那条的 clientId。
    private(set) var playing: String?
    @ObservationIgnored private var player: AVAudioPlayer?

    func toggle(_ id: String) {
        if playing == id {
            stop()
            return
        }
        stop()
        SofyVoice.shared.stop()
        do {
            #if os(iOS)
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try AVAudioSession.sharedInstance().setActive(true)
            #endif
            let player = try AVAudioPlayer(contentsOf: VoiceNotes.url(for: id))
            player.delegate = self
            player.play()
            self.player = player
            playing = id
        } catch {
            Logger.voice.error("voice note not played: \(error.logReason, privacy: .public)")
        }
    }

    func stop() {
        player?.stop()
        player = nil
        playing = nil
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.stop() }
    }
}

/// 录音引擎和录音会话，全在自己的串行队列上动：激活会话、开引擎都要几百毫秒，放在主线程上手指按下去界面就卡住。
/// 引擎一直留着不重建；松手后会话过一会儿才放掉，连着发几条不用每次重新激活。
private final class AudioRig: Sendable {
    static let shared = AudioRig()

    private let queue = DispatchQueue(label: "sofy.hold-to-talk", qos: .userInteractive)
    /// 引擎和跟着它的两样。只在 queue 上碰，一次一件，锁从来不用等；有了它 Swift 才看得出没有两边同时碰。
    private let rig = Mutex(Rig())

    private struct Rig {
        var engine = AVAudioEngine()
        var tapped = false
        var release: DispatchWorkItem?
    }

    func prewarm() {
        queue.async {
            do {
                try Self.configure()
            } catch {
                Logger.voice.notice("recording session not prepared: \(error.logReason, privacy: .public)")
            }
        }
    }

    func start(tap: @escaping @Sendable (AVAudioPCMBuffer, AVAudioTime) -> Void, onFailure: @escaping @Sendable (Error) -> Void) {
        queue.async { [self] in
            rig.withLock { rig in
                rig.release?.cancel()
                rig.release = nil
                do {
                    try Self.configure()
                    #if os(iOS)
                    try AVAudioSession.sharedInstance().setActive(true)
                    #endif
                    if rig.tapped { rig.engine.inputNode.removeTap(onBus: 0) }
                    // 引擎在会话还不是录音时碰过麦克风，记下的格式是 0 Hz，装 tap 会直接让 App 崩掉：换一个新引擎再取。
                    var format = rig.engine.inputNode.outputFormat(forBus: 0)
                    if format.sampleRate == 0 || format.channelCount == 0 {
                        rig.engine = AVAudioEngine()
                        format = rig.engine.inputNode.outputFormat(forBus: 0)
                    }
                    guard format.sampleRate > 0, format.channelCount > 0 else { throw HoldToTalkError.noMicrophone }
                    rig.engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: format, block: tap)
                    rig.tapped = true
                    rig.engine.prepare()
                    try rig.engine.start()
                } catch {
                    onFailure(error)
                }
            }
        }
    }

    /// 停引擎、摘掉 tap（之后不会再有声音写进来）；会话两秒后没人再按才放掉。
    func stop() async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            queue.async { [self] in
                rig.withLock { rig in
                    if rig.engine.isRunning { rig.engine.stop() }
                    if rig.tapped {
                        rig.engine.inputNode.removeTap(onBus: 0)
                        rig.tapped = false
                    }
                    let item = DispatchWorkItem {
                        #if os(iOS)
                        // 这两秒里别处（听一下、放语音）换了会话就不管它。
                        let session = AVAudioSession.sharedInstance()
                        guard session.category == .playAndRecord else { return }
                        Logger.voice.attempt("release recording session") { try session.setActive(false, options: .notifyOthersOnDeactivation) }
                        #endif
                    }
                    rig.release = item
                    queue.asyncAfter(deadline: .now() + 2, execute: item)
                }
                continuation.resume()
            }
        }
    }

    private static func configure() throws {
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        guard session.category != .playAndRecord else { return }
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        #endif
    }
}
