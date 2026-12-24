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

/// 更自然的声音。
/// 模型是 Kokoro v1.1-zh（8200 万参数，Apache 2.0），用 sherpa-onnx 在本机 CPU 上合成，不走网络、不花钱。
/// 只念普通话（夹着的英文也行）；日、英、西、韩和繁体照旧用系统的声音（LocalVoice）。
/// 安装包里只有 sherpa-onnx 的库（apps/apple/scripts/fetch-vendor.sh 拉）；声音包约 120 MB，设置里点了才从 api.example.com/voice 下，
/// 包怎么打见 apps/apple/scripts/voice-pack.py。没下、下到一半、加载失败都退回系统的声音，Sofy 不会没声音。
enum LocalNeuralVoice {
    /// 这个平台能不能用：Mac 版没有 sherpa-onnx 的库，照旧用系统的声音。
    static var isSupported: Bool {
        #if canImport(SherpaOnnxC)
        true
        #else
        false
        #endif
    }

    /// 这段字能不能用它念：只有普通话。繁体字的句子词典里不全，交给系统台湾的声音。
    static func speaks(_ text: String) -> Bool {
        SpeechLanguage.voiceLanguage(for: text) == "zh-CN"
    }

    /// 合成一段话，一句一句吐出 PCM（VoiceStream.format：24kHz 单声道，和 Kokoro 出的一样，不用转）。
    /// 模型加载不了（包坏了、内存不够）就改用系统的声音念这一段。
    nonisolated static func chunks(for text: String) -> AsyncThrowingStream<VoiceChunk, Error> {
        #if canImport(SherpaOnnxC)
        AsyncThrowingStream { continuation in
            let job = KokoroJob(continuation: continuation)
            continuation.onTermination = { _ in job.cancel() }
            KokoroEngine.shared.synthesize(text, job: job)
        }
        #else
        LocalVoice.chunks(for: text)
        #endif
    }

    /// 先把模型读进来（打电话一开始就调，第一句不用等加载）。
    nonisolated static func prepare() {
        #if canImport(SherpaOnnxC)
        KokoroEngine.shared.prepare()
        #endif
    }

    /// 放掉模型占的内存（退到后台、内存紧张、删了声音包）。下次念的时候再读。
    nonisolated static func unload() {
        #if canImport(SherpaOnnxC)
        KokoroEngine.shared.unload()
        #endif
    }
}

// MARK: - 声音包

/// 设置里下载的声音包：一个文件夹，几个文件，每个都校验大小和 sha256。
/// 包名带版本，换声音、换模型就换包名（voice-pack.py 打出来的名字和下面的表要一致），旧包装着的会被清掉。
struct VoicePack: Sendable {
    struct File: Sendable {
        let name: String
        let size: Int64
        let sha256: String
    }

    /// 包里的一个声音：Kokoro 里的名字（voices-<id>.bin）、设置里叫什么、一句话说它是什么样的。
    struct Speaker: Sendable, Identifiable, Equatable {
        let id: String
        let name: String
        let detail: String
    }

    let name: String
    /// 设置里能挑的声音，第一个是默认的。
    let speakers: [Speaker]
    let files: [File]

    /// 几个不同类型的普通话声音。
    /// 模型和原来几份词典和第一版（kokoro-zh-zf008-1）一模一样，装过的人换包时直接挪过来，只下几个声音文件（2.6 MB）。
    static let current = VoicePack(name: "kokoro-zh-2", speakers: [
        .init(id: "zf_087", name: String(localized: "自然女声", comment: "设置里更自然的声音之一：中等音高的女声"),
              detail: String(localized: "不高不低，像朋友聊天", comment: "设置里自然女声的说明")),
        .init(id: "zf_007", name: String(localized: "温柔女声", comment: "设置里更自然的声音之一：偏低、温和的女声"),
              detail: String(localized: "声音低一点，说话慢慢的", comment: "设置里温柔女声的说明")),
        .init(id: "zf_085", name: String(localized: "清亮女声", comment: "设置里更自然的声音之一：偏高、明亮的女声"),
              detail: String(localized: "声音亮，听着有精神", comment: "设置里清亮女声的说明")),
        .init(id: "zm_012", name: String(localized: "清爽男声", comment: "设置里更自然的声音之一：年轻、轻快的男声"),
              detail: String(localized: "年轻一点，语气轻快", comment: "设置里清爽男声的说明")),
        .init(id: "zm_064", name: String(localized: "沉稳男声", comment: "设置里更自然的声音之一：低沉的男声"),
              detail: String(localized: "声音低，说话稳", comment: "设置里沉稳男声的说明")),
    ], files: [
        .init(name: "model.int8.onnx", size: 114_200_951, sha256: "f62badbd307193abddb90f93f4e51f2cd00f25f3fb1bcd828aeeac312ea425b8"),
        .init(name: "lexicon-us-en.txt", size: 5_956_885, sha256: "7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14"),
        .init(name: "lexicon-zh.txt", size: 2_120_131, sha256: "fea060803db3e59193987f1a3436f56917bda09f3b3595b6588e46ae60cebf93"),
        .init(name: "voices-zf_087.bin", size: 522_240, sha256: "e0347f1430b80781d910bf1499cf64d231c34b70d6e46f30f3598254d5114d44"),
        .init(name: "voices-zf_007.bin", size: 522_240, sha256: "23b6c4312208de7f195e4e78eef0ec9e498cd52907b1678ecb7a0a1996a51573"),
        .init(name: "voices-zf_085.bin", size: 522_240, sha256: "2451d63f576c9ffbe91acd11f2720b6e76dc75b293d7350a9620a28c23da9ef8"),
        .init(name: "voices-zm_012.bin", size: 522_240, sha256: "50d1986f71ea1a2b3ab1bfc0c95bedc59e8de45e650bc5bde87fd99ceb83cdfb"),
        .init(name: "voices-zm_064.bin", size: 522_240, sha256: "6e712d18758f2d8654c97fb274c23b5148dbafc1027ee6539446d4c8aff308cd"),
        .init(name: "phone-zh.fst", size: 88_630, sha256: "1ac2b6fa56b1442320c4de7db08353bab8963a2b57f365eebcdd3a2d3562f8d7"),
        .init(name: "number-zh.fst", size: 64_482, sha256: "743f402181fcfebf76cc2f0546b71fa26476e626fbe4e460fb7b4c3a7a8bd5bd"),
        .init(name: "date-zh.fst", size: 59_154, sha256: "eb8aa079ae3cb81d8f4404992f39d61a0cb990947512b5b8d1e54d1f6980e718"),
        .init(name: "tokens.txt", size: 1_111, sha256: "931ab2df2400cd65d580a22402024c2347ced8ae9ea300e545144b1aacc48e14"),
        .init(name: "lexicon-sofy.txt", size: 103, sha256: "53a920cdb6223e8ab1890a9a5c55e8b4b2e7f5cdcf941c080617d35ec3d3fb2a"),
    ])

    var totalSize: Int64 { files.reduce(0) { $0 + $1.size } }

    nonisolated static let speakerKey = "voice.speaker"

    /// 他挑的声音；没挑过、或者挑的那个新包里没有了，就用第一个。UserDefaults 哪条线程上读都行，合成的队列上也读它。
    nonisolated var selectedSpeaker: Speaker {
        let id = UserDefaults.standard.string(forKey: Self.speakerKey)
        return speakers.first { $0.id == id } ?? speakers[0]
    }

    /// 所有声音包放在这里；不进 iCloud 备份（随时能重新下）。
    nonisolated static var root: URL {
        URL.applicationSupportDirectory.appending(path: "voice-packs", directoryHint: .isDirectory)
    }

    nonisolated var directory: URL { Self.root.appending(path: name, directoryHint: .isDirectory) }

    /// 下完、校验过才写这个记号；有它才算装好。
    nonisolated var installedMarker: URL { directory.appending(path: ".installed") }

    nonisolated var isInstalled: Bool { FileManager.default.fileExists(atPath: installedMarker.path) }

    /// 从哪儿下。启动参数 `-voiceBase <地址>` 指定别的（模拟器里连本机起的文件服务器测下载）。
    nonisolated static var baseURL: URL {
        let arguments = ProcessInfo.processInfo.arguments
        if let index = arguments.firstIndex(of: "-voiceBase"), index + 1 < arguments.count, let url = URL(string: arguments[index + 1]) {
            return url
        }
        return URL(string: "https://api.example.com/voice/")!
    }
}

/// 设置里「Sofy 的声音」那一页的状态：用哪种声音、声音包下没下、下到哪了。
@MainActor
@Observable
final class NaturalVoice {
    static let shared = NaturalVoice()

    enum Phase: Equatable {
        /// 没下。
        case absent
        /// 在下，0 到 1。
        case downloading(Double)
        /// 下好了。
        case ready
        /// 没下成，带一句给他看的原因。
        case failed(String)
    }

    private(set) var phase: Phase
    /// 他选了更自然的声音（下好以后才真用上）。
    private(set) var chosen: Bool
    /// 更自然的声音里用哪一个。
    private(set) var speaker: VoicePack.Speaker

    /// 现在念普通话用不用它。
    var isActive: Bool { chosen && phase == .ready }

    @ObservationIgnored private var download: Task<Void, Never>?
    @ObservationIgnored private let pack = VoicePack.current
    private static let chosenKey = "voice.natural"

    private init() {
        chosen = UserDefaults.standard.bool(forKey: Self.chosenKey)
        speaker = VoicePack.current.selectedSpeaker
        phase = VoicePack.current.isInstalled ? .ready : .absent
        if VoicePack.current.isInstalled {
            Self.removeStalePacks(keeping: VoicePack.current.name)
        } else if chosen {
            // 换了新包：装过旧包、用着更自然声音的人接着把新包下好。和旧包一样的文件（114 MB 的模型）直接挪过来，只下新的几个小文件；
            // 下好之前先用手机自带的声音。旧包等新包装好才清。
            startDownload()
        }
        #if canImport(UIKit)
        // 退到后台、内存紧张时放掉模型（200 多 MB），回来再念时重新读，大约一秒。
        for name in [UIApplication.didEnterBackgroundNotification, UIApplication.didReceiveMemoryWarningNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in LocalNeuralVoice.unload() }
        }
        #endif
    }

    /// 用手机自带的声音。声音包留着，想换回来不用再下。
    func useSystem() {
        setChosen(false)
    }

    /// 用更自然的声音：没下就开始下，下好自动换过去。
    func useNatural() {
        setChosen(true)
        switch phase {
        case .absent, .failed: startDownload()
        case .downloading, .ready: break
        }
    }

    /// 挑一个声音：同时就是要用更自然的声音（没下就开始下）。合成器下次念的时候换成这个声音。
    func choose(_ speaker: VoicePack.Speaker) {
        guard pack.speakers.contains(speaker) else { return }
        self.speaker = speaker
        UserDefaults.standard.set(speaker.id, forKey: VoicePack.speakerKey)
        useNatural()
        if phase == .ready { LocalNeuralVoice.prepare() }
    }

    /// 停下正在下的。
    func cancelDownload() {
        download?.cancel()
        download = nil
        phase = .absent
        setChosen(false)
    }

    /// 删掉声音包，换回手机自带的声音。
    func remove() {
        download?.cancel()
        download = nil
        LocalNeuralVoice.unload()
        FileManager.default.removeIfPresent(pack.directory, log: .voice)
        phase = .absent
        setChosen(false)
    }

    private func setChosen(_ value: Bool) {
        chosen = value
        UserDefaults.standard.set(value, forKey: Self.chosenKey)
    }

    private func startDownload() {
        download?.cancel()
        phase = .downloading(0)
        let pack = pack
        download = Task {
            do {
                try await VoicePackDownload(pack: pack).run { fraction in
                    // 回调可能在别的线程上来，回到主线程改状态；取消以后不再改。
                    Task { @MainActor in
                        if case .downloading = self.phase { self.phase = .downloading(fraction) }
                    }
                }
                guard !Task.isCancelled else { return }
                phase = .ready
                Self.removeStalePacks(keeping: pack.name)
                Logger.voice.info("voice pack \(pack.name, privacy: .public) installed")
            } catch is CancellationError {
                // 他自己停的：cancelDownload 已经改好状态。
            } catch let error as VoicePackDownload.Failure {
                guard !Task.isCancelled else { return }
                phase = .failed(error.message)
                setChosen(false)
            } catch let error as URLError where error.code == .cancelled {
                // 同上。
            } catch {
                guard !Task.isCancelled else { return }
                Logger.voice.error("voice pack download failed: \(error.localizedDescription, privacy: .public)")
                phase = .failed(String(localized: "voice.download.failed.network", defaultValue: "没下完，网络断了，再点一次接着下", comment: "设置里下载声音包失败：网络问题"))
                setChosen(false)
            }
        }
    }

    /// 换了包名以后旧包占着地方，开 App 时清掉。
    private static func removeStalePacks(keeping name: String) {
        let manager = FileManager.default
        let packs: [URL]
        do {
            packs = try manager.contentsOfDirectory(at: VoicePack.root, includingPropertiesForKeys: nil)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return // 还没下过声音包。
        } catch {
            Logger.voice.notice("list voice packs failed: \(error.logReason, privacy: .public)")
            return
        }
        for url in packs where url.lastPathComponent != name {
            manager.removeIfPresent(url, log: .voice)
        }
    }
}

/// 一个个文件下，下完一个校验一个；已经下好、校验过的文件（上次下到一半）不重下。
private struct VoicePackDownload {
    struct Failure: Error {
        let message: String
    }

    let pack: VoicePack

    func run(progress: @escaping @Sendable (Double) -> Void) async throws {
        let manager = FileManager.default
        var directory = pack.directory
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        Logger.voice.attempt("exclude voice pack from backup") { try directory.setResourceValues(values) }

        // 留 100 MB 余量：别把他手机最后一点空间用光。
        // 旧包里一模一样的文件（换声音时模型、词典都没变）直接挪过来，不重下。
        for file in pack.files where !Self.isValid(file, in: directory) {
            guard let old = Self.reusable(file, besides: pack) else { continue }
            let destination = directory.appending(path: file.name)
            if manager.fileExists(atPath: destination.path) { try manager.removeItem(at: destination) }
            try manager.moveItem(at: old, to: destination)
            Logger.voice.info("voice pack \(file.name, privacy: .public) moved over from an older pack")
        }

        let capacity = Logger.voice.attempt("read free space") {
            try URL.applicationSupportDirectory.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        }
        let free = capacity?.volumeAvailableCapacityForImportantUsage ?? .max
        let missing = pack.files.filter { !Self.isValid($0, in: directory) }.reduce(Int64(0)) { $0 + $1.size }
        if free < missing + 100_000_000 {
            throw Failure(message: String(localized: "voice.download.failed.space", defaultValue: "手机空间不够，要先腾出 \(ByteCountFormatter.string(fromByteCount: missing + 100_000_000, countStyle: .file))", comment: "设置里下载声音包失败：空间不够，后面是要腾出的大小"))
        }

        let total = Double(pack.totalSize)
        var done: Int64 = 0
        for file in pack.files {
            let destination = directory.appending(path: file.name)
            if Self.isValid(file, in: directory) {
                done += file.size
                progress(Double(done) / total)
                continue
            }
            try Task.checkCancellation()
            let before = done
            let downloaded = try await Self.fetch(VoicePack.baseURL.appending(path: "\(pack.name)/\(file.name)")) { received in
                progress(Double(before + min(received, file.size)) / total)
            }
            guard try Self.sha256(of: downloaded) == file.sha256 else {
                manager.removeIfPresent(downloaded, log: .voice)
                throw Failure(message: String(localized: "voice.download.failed.corrupt", defaultValue: "下下来的文件不完整，再点一次重新下", comment: "设置里下载声音包失败：文件校验没过"))
            }
            manager.removeIfPresent(destination, log: .voice)
            try manager.moveItem(at: downloaded, to: destination)
            done += file.size
            progress(Double(done) / total)
        }
        manager.createFile(atPath: pack.installedMarker.path, contents: nil)
    }

    /// 别的包（旧版本）里有没有大小、sha256 都对得上的同名文件。
    private static func reusable(_ file: VoicePack.File, besides pack: VoicePack) -> URL? {
        let manager = FileManager.default
        // 第一次下的时候还没有这个文件夹，没有旧包可挪。
        guard manager.fileExists(atPath: VoicePack.root.path) else { return nil }
        do {
            for other in try manager.contentsOfDirectory(at: VoicePack.root, includingPropertiesForKeys: nil)
            where other.lastPathComponent != pack.name && isValid(file, in: other) {
                let url = other.appending(path: file.name)
                if try sha256(of: url) == file.sha256 { return url }
            }
        } catch {
            // 读不了旧包就照常从网上下，只是多下一些。
            Logger.voice.error("voice pack reuse check failed: \(error.localizedDescription, privacy: .public)")
        }
        return nil
    }

    private static func isValid(_ file: VoicePack.File, in directory: URL) -> Bool {
        let url = directory.appending(path: file.name)
        let attributes: [FileAttributeKey: Any]
        do {
            attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return false // 还没下这个文件。
        } catch {
            Logger.voice.notice("read voice file size failed: \(error.logReason, privacy: .public)")
            return false
        }
        guard let size = attributes[.size] as? Int64 else { return false }
        return size == file.size
    }

    /// 下一个文件到临时位置，下的时候每 0.2 秒报一次收到多少。
    private static func fetch(_ url: URL, received: @escaping @Sendable (Int64) -> Void) async throws -> URL {
        let watcher = TaskWatcher()
        let ticker = Task {
            while !Task.isCancelled {
                if let bytes = watcher.task?.countOfBytesReceived { received(bytes) }
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
        defer { ticker.cancel() }
        let (location, response) = try await URLSession.shared.download(from: url, delegate: watcher)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            FileManager.default.removeIfPresent(location, log: .voice)
            Logger.voice.error("voice pack \(url.lastPathComponent, privacy: .public): HTTP \((response as? HTTPURLResponse)?.statusCode ?? -1)")
            throw Failure(message: String(localized: "voice.download.failed.server", defaultValue: "现在下不了，过一会儿再试", comment: "设置里下载声音包失败：服务器没给文件"))
        }
        // download(from:) 给的临时文件返回后就会被删，先挪到自己的地方。
        let kept = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.moveItem(at: location, to: kept)
        return kept
    }

    private static func sha256(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { Logger.voice.attempt("close voice file") { try handle.close() } }
        var hasher = SHA256()
        while let block = try handle.read(upToCount: 1 << 20), !block.isEmpty {
            hasher.update(data: block)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

/// 拿到 download(from:) 建出来的那个任务，好读它收了多少字节。
private final class TaskWatcher: NSObject, URLSessionTaskDelegate, Sendable {
    private let lock = OSAllocatedUnfairLock<URLSessionTask?>(initialState: nil)
    var task: URLSessionTask? { lock.withLock { $0 } }

    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
        lock.withLock { $0 = task }
    }
}

extension Logger {
    static let voice = Logger(subsystem: "com.example.sofy", category: "voice")
}
