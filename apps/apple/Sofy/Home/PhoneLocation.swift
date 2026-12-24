import CoreLocation
import os
import SofyWire
import SofyLog
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

private let locationLog = Logger.sofy("location")

/// 手机的大致位置。只要「使用 App 时」和模糊定位，坐标截到 0.1 度（约 10 公里），只认到城市。
/// 不在进 App 时问：他问天气、附近时后端调 location.here 再弹一次（兜底），或者他在工具页里自己点连接。
/// 给过以后，回到前台时顺带交一份（PhoneContext），半小时内不重复定位。
@MainActor
final class PhoneLocation: NSObject {
    static let shared = PhoneLocation()

    enum Access { case granted, notAsked, denied }
    enum Outcome { case place(WirePlace), denied, failed }

    private let manager = CLLocationManager()
    private var authorizationWaiters: [CheckedContinuation<Void, Never>] = []
    private var fixWaiters: [CheckedContinuation<CLLocation?, Never>] = []
    private var lastPlace: (place: WirePlace, at: Date)?
    /// 回前台时这么久以内定过位就用上次的，不再开定位。
    private static let reuseWithin: TimeInterval = 30 * 60

    override private init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyReduced
    }

    var access: Access {
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: .granted
        case .notDetermined: .notAsked
        default: .denied
        }
    }

    /// 没问过就弹系统授权，等他点完。问过的直接返回现状（拒过的系统不会再弹，要去设置里开）。
    func request() async -> Access {
        guard access == .notAsked else { return access }
        await withCheckedContinuation { continuation in
            authorizationWaiters.append(continuation)
            if authorizationWaiters.count == 1 { manager.requestWhenInUseAuthorization() }
        }
        return access
    }

    /// Sofy 要知道他在哪（location.here）：没问过就这时候问。
    func here() async -> Outcome {
        guard await request() == .granted else { return .denied }
        guard let place = await locate() else { return .failed }
        return .place(place)
    }

    /// 回前台时交的那一份：给过权限才有，半小时内用上次的。
    func recent() async -> WirePlace? {
        guard access == .granted else { return nil }
        if let lastPlace, Date.now.timeIntervalSince(lastPlace.at) < Self.reuseWithin { return lastPlace.place }
        return await locate()
    }

    private func locate() async -> WirePlace? {
        let fix: CLLocation? = await withCheckedContinuation { continuation in
            fixWaiters.append(continuation)
            guard fixWaiters.count == 1 else { return }
            manager.requestLocation()
            // 室内、信号差时系统可能很久不回，15 秒没定到就当这次没拿到（后端等 30 秒）。
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(15))
                self?.finishFix(nil)
            }
        }
        guard let fix else { return nil }
        // 反查不到城市（断网、系统限流）就只交坐标。
        let mark = await locationLog.attempt("reverse geocode") { try await CLGeocoder().reverseGeocodeLocation(fix, preferredLocale: .current) }?.first
        let place = WirePlace(lat: Self.coarse(fix.coordinate.latitude),
                              lon: Self.coarse(fix.coordinate.longitude),
                              city: mark?.locality ?? mark?.subAdministrativeArea,
                              region: mark?.administrativeArea,
                              country: mark?.isoCountryCode,
                              at: fix.timestamp.formatted(.iso8601))
        lastPlace = (place, .now)
        return place
    }

    private static func coarse(_ degrees: Double) -> Double {
        (degrees * 10).rounded() / 10
    }

    private func finishFix(_ location: CLLocation?) {
        let waiters = fixWaiters
        fixWaiters = []
        waiters.forEach { $0.resume(returning: location) }
    }

    private func authorizationSettled() {
        guard access != .notAsked else { return }
        let waiters = authorizationWaiters
        authorizationWaiters = []
        waiters.forEach { $0.resume() }
    }
}

extension PhoneLocation: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in self.authorizationSettled() }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let latest = locations.last
        Task { @MainActor in self.finishFix(latest) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        Task { @MainActor in self.finishFix(nil) }
    }
}

/// 回到前台时交给 Sofy 的手机情况（device_context）：不用弹权限的每次都有，位置、日历给过权限才带。
@MainActor
enum PhoneContext {
    static func current() async -> ClientMessage {
        let device = UIDevice.current
        device.isBatteryMonitoringEnabled = true
        // 模拟器、拿不到时电量是 -1，状态是 unknown：都不报。
        let battery = device.batteryLevel >= 0 ? (Double(device.batteryLevel) * 100).rounded() / 100 : nil
        let charging: Bool? = switch device.batteryState {
        case .charging, .full: true
        case .unplugged: false
        default: nil
        }
        return .deviceContext(battery: battery, charging: charging,
                              lowPower: ProcessInfo.processInfo.isLowPowerModeEnabled,
                              place: await PhoneLocation.shared.recent(),
                              calendar: await PhoneCalendar.upcoming())
    }
}
