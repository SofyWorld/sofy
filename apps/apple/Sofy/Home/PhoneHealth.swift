import HealthKit
import os
import SofyCore
import SofyLog

private let healthLog = Logger.sofy("health")

/// iPhone「健康」里的数据（Apple Watch、iPhone 自己记的）交给 Sofy。
/// 他在健康数据页点「连接」才问读权限（不在进 App 时成批问）；给过以后每次回前台把上次以来的新数据按 /v1/health/ingest 的格式推上去，
/// 和 Galaxy Watch 走同一条路（source 是 healthkit），后端不用为它另写什么。
/// 推数据用一个只能写入的设备令牌，第一次推时用登录的 token 换一个，按账号存在钥匙串里。
@MainActor
enum PhoneHealth {
    nonisolated private static let store = HKHealthStore()

    /// 只读这些：睡眠、步数、心率和 HRV、活动消耗、体重、运动。
    nonisolated private static let quantityTypes: [(HKQuantityTypeIdentifier, String, HKUnit)] = [
        (.restingHeartRate, "resting_heart_rate", .count().unitDivided(by: .minute())),
        (.heartRateVariabilitySDNN, "hrv", .secondUnit(with: .milli)),
        (.bodyMass, "weight", .gramUnit(with: .kilo)),
    ]
    /// 量大的按小时加总再推，不一条条推。
    nonisolated private static let hourlyTypes: [(HKQuantityTypeIdentifier, String, HKUnit)] = [
        (.stepCount, "steps", .count()),
        (.activeEnergyBurned, "active_energy", .kilocalorie()),
        (.distanceWalkingRunning, "distance", .meter()),
    ]

    private static var readTypes: Set<HKObjectType> {
        var types: Set<HKObjectType> = [HKCategoryType(.sleepAnalysis), HKObjectType.workoutType()]
        for (identifier, _, _) in quantityTypes + hourlyTypes { types.insert(HKQuantityType(identifier)) }
        return types
    }

    static var isAvailable: Bool { HKHealthStore.isHealthDataAvailable() }

    /// 还没问过读权限。HealthKit 不告诉 App 他给了哪几样，只告诉问没问过。
    static func needsAsking() async -> Bool {
        guard isAvailable else { return false }
        let status = await healthLog.attempt("read health permission status") { try await store.statusForAuthorizationRequest(toShare: [], read: readTypes) }
        return status == .shouldRequest
    }

    static func requestAccess() async {
        guard isAvailable else { return }
        await healthLog.attempt("request health permission") { try await store.requestAuthorization(toShare: [], read: readTypes) }
    }

    // MARK: 推给 Sofy

    private static let lastSyncKey = "health-kit-last-sync"
    /// 第一次推看多久以前的。
    private static let firstLookback: TimeInterval = 14 * 86_400
    /// 两次推之间至少隔这么久，回前台太勤不重复查。
    private static let minInterval: TimeInterval = 20 * 60
    private static var syncing = false

    /// 回前台时：问过权限、有新东西就推。读不到（他没给）就什么都不发。
    static func syncIfNeeded() async {
        guard isAvailable, !syncing, let account = SofyAccount.currentId else { return }
        let status = await healthLog.attempt("read health permission status") { try await store.statusForAuthorizationRequest(toShare: [], read: readTypes) }
        guard status == .unnecessary else { return }
        let defaults = UserDefaults.standard
        let last = defaults.object(forKey: "\(lastSyncKey)-\(account)") as? Date
        if let last, Date.now.timeIntervalSince(last) < minInterval { return }
        syncing = true
        defer { syncing = false }
        // 往前多看一天：昨晚的睡眠、手表晚到的数据补得上；后端按 (source, type, start, end) 去重。
        let since = last.map { $0.addingTimeInterval(-86_400) } ?? Date.now.addingTimeInterval(-firstLookback)
        // 查询和整理都在后台：第一次要翻两周的数据，几千条，放主线程会卡住界面。
        let samples = await collect(since: since)
        guard !samples.isEmpty else {
            defaults.set(Date.now, forKey: "\(lastSyncKey)-\(account)")
            return
        }
        guard let token = await deviceToken(for: account) else { return }
        for chunk in stride(from: 0, to: samples.count, by: 2000).map({ Array(samples[$0..<min($0 + 2000, samples.count)]) }) {
            guard await push(chunk, token: token, account: account) else { return }
        }
        defaults.set(Date.now, forKey: "\(lastSyncKey)-\(account)")
    }

    private struct Sample: Encodable, Sendable {
        let type: String
        let start: String
        let end: String
        var value: Double?
        var stage: String?
        var activity: String?
    }

    private struct Batch: Encodable, Sendable {
        let source = "healthkit"
        let device: String
        let timezone: String
        let samples: [Sample]
    }

    nonisolated private static func collect(since: Date) async -> [Sample] {
        var samples: [Sample] = []
        samples += await sleep(since: since)
        for (identifier, type, unit) in quantityTypes {
            samples += await discrete(identifier, as: type, unit: unit, since: since)
        }
        for (identifier, type, unit) in hourlyTypes {
            samples += await hourly(identifier, as: type, unit: unit, since: since)
        }
        samples += await workouts(since: since)
        return samples
    }

    nonisolated private static func iso(_ date: Date) -> String { date.formatted(.iso8601) }

    nonisolated private static func range(since: Date) -> NSPredicate {
        HKQuery.predicateForSamples(withStart: since, end: .now, options: .strictStartDate)
    }

    /// 睡眠分期原样推（后端认 core、deep、rem、awake、asleep），再把连着的几段合成一次睡眠。
    nonisolated private static func sleep(since: Date) async -> [Sample] {
        let descriptor = HKSampleQueryDescriptor(predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: range(since: since))],
                                                 sortDescriptors: [SortDescriptor(\.startDate)])
        guard let results = await healthLog.attempt("query sleep", { try await descriptor.result(for: store) }) else { return [] }
        var stages: [Sample] = []
        var sessions: [(start: Date, end: Date)] = []
        for sample in results {
            let stage: String? = switch HKCategoryValueSleepAnalysis(rawValue: sample.value) {
            case .asleepCore: "core"
            case .asleepDeep: "deep"
            case .asleepREM: "rem"
            case .awake: "awake"
            case .asleepUnspecified: "asleep"
            default: nil  // 躺在床上不算睡着
            }
            guard let stage else { continue }
            stages.append(Sample(type: "sleep_stage", start: iso(sample.startDate), end: iso(sample.endDate), stage: stage))
            guard stage != "awake" else { continue }
            // 隔不到一小时的算同一觉。
            if let last = sessions.last, sample.startDate.timeIntervalSince(last.end) < 3600 {
                sessions[sessions.count - 1].end = max(last.end, sample.endDate)
            } else {
                sessions.append((sample.startDate, sample.endDate))
            }
        }
        let nights = sessions.filter { $0.end.timeIntervalSince($0.start) >= 1800 }
            .map { Sample(type: "sleep_session", start: iso($0.start), end: iso($0.end)) }
        return stages + nights
    }

    nonisolated private static func discrete(_ identifier: HKQuantityTypeIdentifier, as type: String, unit: HKUnit, since: Date) async -> [Sample] {
        let descriptor = HKSampleQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(identifier), predicate: range(since: since))],
                                                 sortDescriptors: [SortDescriptor(\.startDate)], limit: 2000)
        guard let results = await healthLog.attempt("query health samples", { try await descriptor.result(for: store) }) else { return [] }
        return results.map { Sample(type: type, start: iso($0.startDate), end: iso($0.endDate), value: $0.quantity.doubleValue(for: unit)) }
    }

    nonisolated private static func hourly(_ identifier: HKQuantityTypeIdentifier, as type: String, unit: HKUnit, since: Date) async -> [Sample] {
        let start = Calendar.current.dateInterval(of: .hour, for: since)?.start ?? since
        let descriptor = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(identifier), predicate: HKQuery.predicateForSamples(withStart: start, end: .now)),
            options: .cumulativeSum, anchorDate: start, intervalComponents: DateComponents(hour: 1))
        guard let collection = await healthLog.attempt("query hourly health totals", { try await descriptor.result(for: store) }) else { return [] }
        var samples: [Sample] = []
        collection.enumerateStatistics(from: start, to: .now) { statistics, _ in
            guard let sum = statistics.sumQuantity()?.doubleValue(for: unit), sum > 0 else { return }
            samples.append(Sample(type: type, start: iso(statistics.startDate), end: iso(min(statistics.endDate, .now)), value: sum))
        }
        return samples
    }

    nonisolated private static func workouts(since: Date) async -> [Sample] {
        let descriptor = HKSampleQueryDescriptor(predicates: [.workout(range(since: since))], sortDescriptors: [SortDescriptor(\.startDate)], limit: 200)
        guard let results = await healthLog.attempt("query workouts", { try await descriptor.result(for: store) }) else { return [] }
        return results.map { workout in
            let energy = workout.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
            return Sample(type: "workout", start: iso(workout.startDate), end: iso(workout.endDate), value: energy, activity: activityName(workout.workoutActivityType))
        }
    }

    nonisolated private static func activityName(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: "running"
        case .walking: "walking"
        case .cycling: "cycling"
        case .swimming: "swimming"
        case .hiking: "hiking"
        case .yoga: "yoga"
        case .traditionalStrengthTraining, .functionalStrengthTraining: "strength"
        case .highIntensityIntervalTraining: "hiit"
        default: "other"
        }
    }

    // MARK: 设备令牌

    private static func tokenAccount(_ account: String) -> String { "health-kit-token-\(account)" }

    /// 这个账号在这台手机上推健康数据用的令牌：没有就用登录的 token 换一个。
    private static func deviceToken(for account: String) async -> String? {
        if let saved = Keychain.read(tokenAccount(account)) { return saved }
        guard let created = await healthLog.attempt("create health token", { try await HealthLink.createToken(label: String(localized: "iPhone 健康", comment: "手机推健康数据用的令牌的设备名，显示在健康数据页连着的设备里")) }) else { return nil }
        Keychain.write(created.token, for: tokenAccount(account))
        return created.token
    }

    /// 推一批。令牌被他在 App 里作废了（401）就丢掉，下次重新换。
    private static func push(_ samples: [Sample], token: String, account: String) async -> Bool {
        let batch = Batch(device: "iPhone", timezone: TimeZone.current.identifier, samples: samples)
        guard let baseURL = SofyVoice.shared.baseURL,
              let body = await Task.detached(priority: .utility, operation: { healthLog.attempt("encode health batch") { try JSONEncoder().encode(batch) } }).value else { return false }
        var request = URLRequest(url: baseURL.appending(path: "v1/health/ingest"))
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        guard let (_, response) = await healthLog.attempt("push health samples", { try await URLSession.shared.data(for: request) }),
              let status = (response as? HTTPURLResponse)?.statusCode else { return false }
        if status == 401 { Keychain.delete(tokenAccount(account)) }
        if status != 200 { healthLog.error("health push rejected: HTTP \(status)") }
        return status == 200
    }
}
