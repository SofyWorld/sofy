import Foundation
import os
import SofyCore
#if os(iOS)
import CryptoKit
import MetricKit
import UIKit
#endif

private let logger = Logger(subsystem: "com.example.sofy", category: "diagnostics")

/// 崩溃、卡顿和每天的性能数。MetricKit 交来的东西先存在这台手机上（DiagnosticsQueue），
/// 有了登录的 token 就交给后端（POST /me/diagnostics，格式见 protocol.schema.json 的 DiagnosticsUpload），
/// 断网、没登录、后端出错就留着，下次打开或回到前台再交。后端按签名合起来，在花费看板上看（apps/api/src/diagnostics.ts）。
///
/// 交的只有系统记的技术信息：出问题的那条线程的调用栈、异常类型、App 和系统版本、机型，每天启动多快、卡了几次、
/// 占多少内存、异常退出几次。不交异常的说明文字（里面可能夹着他的数据），也不交他说的话。
/// Mac 上编译进来但不收（MetricKit 的诊断只接 iPhone）。
@MainActor
final class Diagnostics {
    static let shared = Diagnostics()

    /// 一批最多多大、几条（后端的上限是 256 KB、50 条，留点余量）。
    static let maxBatchBytes = 200 * 1024
    static let maxBatchCount = 50
    /// 没 token、断网时隔多久再试，一次打开最多试几回。
    private static let retryDelay: Duration = .seconds(60)
    private static let maxRetries = 10
    /// 打开 App 以后先等一会儿再交：别和启动抢网、抢 CPU。
    private static let firstUploadDelay: Duration = .seconds(10)

    private let queue = DiagnosticsQueue()
    private var started = false
    private var uploading = false
    private var retries = 0
    private var retryTask: Task<Void, Never>?
    #if os(iOS)
    private var subscriber: DiagnosticsSubscriber?
    private var activeObserver: (any NSObjectProtocol)?
    #endif

    private init() {}

    /// App 启动时调一次（SofyAppDelegate 的 didFinishLaunching）：接上 MetricKit，排着的过一会儿交。
    func start() {
        guard !started else { return }
        started = true
        #if os(iOS)
        let subscriber = DiagnosticsSubscriber { entries in
            Task { @MainActor in await Diagnostics.shared.enqueue(entries) }
        }
        self.subscriber = subscriber
        MXMetricManager.shared.add(subscriber)
        activeObserver = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in Diagnostics.shared.uploadSoon() }
        }
        #if DEBUG
        // 自测上报用：-diagnosticsSample 一打开就排一条假的崩溃，照常交给后端（模拟器里收不到真的 MetricKit）。
        if ProcessInfo.processInfo.arguments.contains("-diagnosticsSample") {
            Task { await enqueue([DiagnosticEntry.sample()]) }
        }
        #endif
        #endif
        retryTask = Task {
            do {
                try await Task.sleep(for: Self.firstUploadDelay)
            } catch {
                return
            }
            uploadSoon()
        }
    }

    func enqueue(_ entries: [DiagnosticEntry]) async {
        guard !entries.isEmpty else { return }
        await queue.append(entries)
        logger.info("queued \(entries.count, privacy: .public) diagnostics")
        uploadSoon()
    }

    /// 有排着的就交；正在交就不再起一个。
    func uploadSoon() {
        guard !uploading else { return }
        uploading = true
        Task {
            await uploadAll()
            uploading = false
        }
    }

    private enum Outcome { case delivered, rejected, later }

    private func uploadAll() async {
        // 离线演示（没配后端）：什么都不交，排着的留着。
        guard let baseURL = AccountGate.shared.baseURL else { return }
        // 一次最多交几批，免得排了很多时一直占着网。
        for _ in 0..<5 {
            let batch = await queue.batch(maxBytes: Self.maxBatchBytes, maxCount: Self.maxBatchCount)
            guard !batch.isEmpty else { return }
            guard let token = SofyAccount.currentToken else {
                scheduleRetry()
                return
            }
            switch await send(batch, baseURL: baseURL, token: token) {
            case .delivered, .rejected:
                await queue.remove(Set(batch.map(\.id)))
                retries = 0
            case .later:
                scheduleRetry()
                return
            }
        }
    }

    private func scheduleRetry() {
        guard retries < Self.maxRetries else { return }
        retries += 1
        retryTask?.cancel()
        retryTask = Task {
            do {
                try await Task.sleep(for: Self.retryDelay)
            } catch {
                return
            }
            uploadSoon()
        }
    }

    /// 交一批。200 交上了；400、413 交上去也认不出，删掉别再交；401、5xx、断网下次再交。
    private func send(_ batch: [DiagnosticEntry], baseURL: URL, token: String) async -> Outcome {
        var request = URLRequest(url: baseURL.appending(path: "me/diagnostics"), timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        do {
            request.httpBody = try DiagnosticEntry.uploadBody(batch)
            let (_, response) = try await URLSession.shared.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            switch status {
            case 200:
                logger.info("uploaded \(batch.count, privacy: .public) diagnostics")
                return .delivered
            case 400, 413:
                logger.error("diagnostics rejected (\(status, privacy: .public)), dropping \(batch.count, privacy: .public)")
                return .rejected
            default:
                logger.error("diagnostics upload failed (\(status, privacy: .public)), will retry")
                return .later
            }
        } catch {
            logger.error("diagnostics upload failed: \(error.localizedDescription, privacy: .public)")
            return .later
        }
    }
}

/// 排着要交的一条：id（MetricKit 的同一份内容每次算出来一样，重交时后端按它去重）和这一条的 JSON。
struct DiagnosticEntry: Codable, Sendable {
    let id: String
    let report: Data
}

extension DiagnosticEntry {
    /// 交给后端的请求体：整批的版本、系统、机型，加上每一条。
    static func uploadBody(_ batch: [DiagnosticEntry]) throws -> Data {
        let reports = try batch.map { try JSONSerialization.jsonObject(with: $0.report) }
        let info = Bundle.main.infoDictionary
        var body: [String: Any] = ["reports": reports, "os": osVersion, "device": deviceModel]
        if let app = info?["CFBundleShortVersionString"] as? String { body["app"] = app }
        if let build = info?["CFBundleVersion"] as? String { body["build"] = build }
        return try JSONSerialization.data(withJSONObject: body)
    }

    static var osVersion: String {
        let version = ProcessInfo.processInfo.operatingSystemVersion
        return "iOS \(version.majorVersion).\(version.minorVersion).\(version.patchVersion)"
    }

    /// 机型代号（iPhone17,1）；模拟器报它模拟的那一款。
    static var deviceModel: String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { buffer in
            String(decoding: buffer.prefix { $0 != 0 }, as: UTF8.self)
        }
    }
}

/// 这台手机上排着的诊断：存在 Application Support 里一个 JSON 文件，最多 200 条、2 MB，多了扔最早的。
actor DiagnosticsQueue {
    private static let maxEntries = 200
    private static let maxBytes = 2 * 1024 * 1024

    private var entries: [DiagnosticEntry]?

    private var file: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appending(path: "Diagnostics", directoryHint: .isDirectory)
            .appending(path: "queue.json")
    }

    func append(_ new: [DiagnosticEntry]) {
        var list = load()
        let known = Set(list.map(\.id))
        list.append(contentsOf: new.filter { !known.contains($0.id) })
        if list.count > Self.maxEntries { list.removeFirst(list.count - Self.maxEntries) }
        while list.count > 1, list.reduce(0, { $0 + $1.report.count }) > Self.maxBytes { list.removeFirst() }
        save(list)
    }

    /// 从最早的起，加起来不超过 maxBytes、maxCount 的一批。单条就超过上限的直接扔掉（交上去也是 413）。
    func batch(maxBytes: Int, maxCount: Int) -> [DiagnosticEntry] {
        var list = load()
        let oversized = list.filter { $0.report.count > maxBytes }
        if !oversized.isEmpty {
            logger.error("dropping \(oversized.count, privacy: .public) oversized diagnostics")
            list.removeAll { $0.report.count > maxBytes }
            save(list)
        }
        var batch: [DiagnosticEntry] = []
        var bytes = 0
        for entry in list {
            guard batch.count < maxCount, bytes + entry.report.count <= maxBytes else { break }
            batch.append(entry)
            bytes += entry.report.count
        }
        return batch
    }

    func remove(_ ids: Set<String>) {
        save(load().filter { !ids.contains($0.id) })
    }

    private func load() -> [DiagnosticEntry] {
        if let entries { return entries }
        var loaded: [DiagnosticEntry] = []
        if let file, FileManager.default.fileExists(atPath: file.path(percentEncoded: false)) {
            do {
                loaded = try JSONDecoder().decode([DiagnosticEntry].self, from: Data(contentsOf: file))
            } catch {
                // 读不出来（写到一半断电、格式改了）：扔掉重来，诊断丢几条不要紧。
                logger.error("diagnostics queue unreadable, starting over: \(error.localizedDescription, privacy: .public)")
            }
        }
        entries = loaded
        return loaded
    }

    private func save(_ list: [DiagnosticEntry]) {
        entries = list
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(list).write(to: file, options: .atomic)
        } catch {
            logger.error("diagnostics queue not saved: \(error.localizedDescription, privacy: .public)")
        }
    }
}

#if os(iOS)
/// 接 MetricKit：系统在后台线程上交来，马上换成能跨线程传的 DiagnosticEntry，交给 sink。
final class DiagnosticsSubscriber: NSObject, MXMetricManagerSubscriber, Sendable {
    private let sink: @Sendable ([DiagnosticEntry]) -> Void

    init(sink: @escaping @Sendable ([DiagnosticEntry]) -> Void) {
        self.sink = sink
    }

    func didReceive(_ payloads: [MXMetricPayload]) {
        sink(payloads.compactMap(DiagnosticEntry.daily))
    }

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        sink(payloads.flatMap(DiagnosticEntry.reports))
    }
}

extension DiagnosticEntry {
    /// 一份诊断里的崩溃、卡顿、CPU、写盘、启动，一样一条。
    static func reports(_ payload: MXDiagnosticPayload) -> [DiagnosticEntry] {
        let at = payload.timeStampEnd
        var entries: [DiagnosticEntry] = []
        for crash in payload.crashDiagnostics ?? [] {
            var fields: [String: Any] = ["kind": "crash"]
            if let type = crash.exceptionType { fields["exceptionType"] = type.intValue }
            if let code = crash.exceptionCode { fields["exceptionCode"] = code.intValue }
            if let signal = crash.signal { fields["signal"] = signal.intValue }
            if let reason = crash.terminationReason { fields["terminationReason"] = String(reason.prefix(120)) }
            // ObjC 异常只要名字；说明文字（composedMessage）可能夹着他的数据，不要。
            if let objc = crash.exceptionReason { fields["exceptionName"] = String(objc.exceptionName.prefix(80)) }
            entries += entry(fields, at: at, diagnostic: crash, tree: crash.callStackTree)
        }
        for hang in payload.hangDiagnostics ?? [] {
            entries += entry(["kind": "hang", "durationMs": milliseconds(hang.hangDuration)], at: at, diagnostic: hang, tree: hang.callStackTree)
        }
        for cpu in payload.cpuExceptionDiagnostics ?? [] {
            entries += entry(["kind": "cpu", "cpuMs": milliseconds(cpu.totalCPUTime), "sampledMs": milliseconds(cpu.totalSampledTime)], at: at, diagnostic: cpu, tree: cpu.callStackTree)
        }
        for disk in payload.diskWriteExceptionDiagnostics ?? [] {
            entries += entry(["kind": "disk", "writesBytes": disk.totalWritesCaused.converted(to: .bytes).value.rounded()], at: at, diagnostic: disk, tree: disk.callStackTree)
        }
        for launch in payload.appLaunchDiagnostics ?? [] {
            entries += entry(["kind": "launch", "durationMs": milliseconds(launch.launchDuration)], at: at, diagnostic: launch, tree: launch.callStackTree)
        }
        return entries
    }

    /// 一天的指标：启动、回到前台的中位数，卡了几次和最久那一成，峰值内存，前台退出。
    static func daily(_ payload: MXMetricPayload) -> DiagnosticEntry? {
        var daily: [String: Any] = ["day": dayString(payload.timeStampBegin)]
        if let launch = payload.applicationLaunchMetrics {
            if let median = percentile(launch.histogrammedTimeToFirstDraw, 0.5) { daily["launchMs"] = median }
            if let median = percentile(launch.histogrammedApplicationResumeTime, 0.5) { daily["resumeMs"] = median }
        }
        if let hangs = payload.applicationResponsivenessMetrics?.histogrammedApplicationHangTime {
            daily["hangs"] = buckets(hangs).reduce(0) { $0 + $1.bucketCount }
            if let slowest = percentile(hangs, 0.9) { daily["hangP90Ms"] = slowest }
        }
        if let memory = payload.memoryMetrics {
            daily["peakMemoryMB"] = memory.peakMemoryUsage.converted(to: .megabytes).value.rounded()
        }
        if let exits = payload.applicationExitMetrics?.foregroundExitData {
            let reasons = [
                "memoryLimit": exits.cumulativeMemoryResourceLimitExitCount,
                "badAccess": exits.cumulativeBadAccessExitCount,
                "illegalInstruction": exits.cumulativeIllegalInstructionExitCount,
                "watchdog": exits.cumulativeAppWatchdogExitCount,
                "other": exits.cumulativeAbnormalExitCount,
            ]
            daily["exitsNormal"] = exits.cumulativeNormalAppExitCount
            daily["exitsAbnormal"] = reasons.values.reduce(0, +)
            daily["exitReasons"] = reasons.filter { $0.value > 0 }
        }
        var fields: [String: Any] = ["kind": "daily", "daily": daily]
        fields["app"] = payload.latestApplicationVersion
        if let meta = payload.metaData {
            fields["build"] = meta.applicationBuildVersion
            fields["os"] = meta.osVersion
            fields["device"] = meta.deviceType
        }
        return make(fields, at: payload.timeStampEnd, stable: Data(dayString(payload.timeStampBegin).utf8))
    }

    private static func entry(_ fields: [String: Any], at: Date, diagnostic: MXDiagnostic, tree: MXCallStackTree) -> [DiagnosticEntry] {
        var fields = fields
        fields["app"] = diagnostic.applicationVersion
        fields["build"] = diagnostic.metaData.applicationBuildVersion
        fields["os"] = diagnostic.metaData.osVersion
        fields["device"] = diagnostic.metaData.deviceType
        let raw = tree.jsonRepresentation()
        if let attributed = attributedThread(raw) { fields["callStack"] = attributed }
        return make(fields, at: at, stable: raw).map { [$0] } ?? []
    }

    /// 一条记录的 JSON。id 由内容算：系统重复交同一份时 id 一样，后端只记一次。
    private static func make(_ fields: [String: Any], at: Date, stable: Data) -> DiagnosticEntry? {
        var fields = fields
        fields["at"] = at.formatted(.iso8601)
        do {
            let report = try JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys])
            var hasher = SHA256()
            hasher.update(data: report)
            hasher.update(data: stable)
            let id = hasher.finalize().prefix(16).map { String(format: "%02x", $0) }.joined()
            var withId = fields
            withId["id"] = id
            return DiagnosticEntry(id: id, report: try JSONSerialization.data(withJSONObject: withId))
        } catch {
            logger.error("diagnostic not encoded: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// 调用栈只留出问题的那条线程（threadAttributed），别的线程一律不交：小得多，也不带无关的东西。
    private static func attributedThread(_ data: Data) -> [String: Any]? {
        do {
            guard var tree = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
            if let stacks = tree["callStacks"] as? [[String: Any]] {
                let attributed = stacks.filter { ($0["threadAttributed"] as? Bool) == true }
                tree["callStacks"] = attributed.isEmpty ? Array(stacks.prefix(1)) : attributed
            }
            return tree
        } catch {
            logger.error("call stack unreadable: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    private static func milliseconds(_ duration: Measurement<UnitDuration>) -> Double {
        duration.converted(to: .milliseconds).value.rounded()
    }

    private static func buckets(_ histogram: MXHistogram<UnitDuration>) -> [MXHistogramBucket<UnitDuration>] {
        histogram.bucketEnumerator.compactMap { $0 as? MXHistogramBucket<UnitDuration> }
            .sorted { $0.bucketStart.converted(to: .milliseconds).value < $1.bucketStart.converted(to: .milliseconds).value }
    }

    /// 直方图里第 fraction 的那个数（毫秒，取那一格的中间）。
    private static func percentile(_ histogram: MXHistogram<UnitDuration>, _ fraction: Double) -> Double? {
        let list = buckets(histogram)
        let total = list.reduce(0) { $0 + $1.bucketCount }
        guard total > 0 else { return nil }
        var seen = 0
        for bucket in list {
            seen += bucket.bucketCount
            if Double(seen) >= fraction * Double(total) {
                return ((bucket.bucketStart.converted(to: .milliseconds).value + bucket.bucketEnd.converted(to: .milliseconds).value) / 2).rounded()
            }
        }
        return nil
    }

    private static func dayString(_ date: Date) -> String {
        date.formatted(.iso8601.year().month().day())
    }

    #if DEBUG
    /// -diagnosticsSample 用的一条假崩溃：调用栈的样子和 MetricKit 的一样。
    static func sample() -> DiagnosticEntry {
        let frame: [String: Any] = ["binaryName": "Sofy", "offsetIntoBinaryTextSegment": 0x1a2b3c, "sampleCount": 1, "subFrames": [["binaryName": "SwiftUI", "offsetIntoBinaryTextSegment": 0x99, "sampleCount": 1]]]
        let tree: [String: Any] = ["callStackPerThread": true, "callStacks": [["threadAttributed": true, "callStackRootFrames": [["binaryName": "libswiftCore.dylib", "offsetIntoBinaryTextSegment": 0x3c1a8, "sampleCount": 1, "subFrames": [frame]]]]]]
        let fields: [String: Any] = ["kind": "crash", "exceptionType": 6, "signal": 5, "callStack": tree, "app": "0.0.0", "build": "sample", "os": osVersion, "device": deviceModel]
        return make(fields, at: .now, stable: Data(UUID().uuidString.utf8)) ?? DiagnosticEntry(id: UUID().uuidString, report: Data("{}".utf8))
    }
    #endif
}
#endif
