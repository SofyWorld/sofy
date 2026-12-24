import Foundation
import Observation

/// 运行时开关：后端在连上时（sync）发来对这台设备生效的那些，按号、按比例、按 App 版本算好的（apps/api/src/flags.ts）。
/// 不发版就能开关 App 上的一样东西：界面上要按开关显示的，读 FeatureFlags.shared.isOn("名字")。
/// 存一份在本机，下次打开、还没连上时先用上次的。
@MainActor
@Observable
final class FeatureFlags {
    static let shared = FeatureFlags()

    private static let storageKey = "featureFlags"

    private(set) var values: [String: Bool]

    private init() {
        values = UserDefaults.standard.dictionary(forKey: Self.storageKey) as? [String: Bool] ?? [:]
    }

    /// 后端没发过这个开关（老后端、还没连上过）就用 fallback。
    func isOn(_ name: String, fallback: Bool = false) -> Bool {
        values[name] ?? fallback
    }

    /// 连上时后端发来的一整份：照它换掉（老后端不发是空的，空的不覆盖上次的）。
    func apply(_ flags: [String: Bool]) {
        guard !flags.isEmpty, flags != values else { return }
        values = flags
        UserDefaults.standard.set(flags, forKey: Self.storageKey)
    }
}
