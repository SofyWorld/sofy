#if DEBUG && canImport(UIKit)
import QuartzCore
import UIKit
import os
import SofyLog

private let hitchLog = Logger.sofy("hitch")

/// -hitchProbe：量主线程掉帧（模拟器上 Instruments 的 Animation Hitches 用不了，量抽屉开关卡顿用）。
/// 每一帧比上一帧晚到多少：超过一帧半算一次掉帧，掉帧的那几帧多花的时间加起来是 hitch 时间。每秒有掉帧就写一行日志：
///   xcrun simctl spawn <UDID> log stream --predicate 'category == "hitch"'
@MainActor
final class HitchProbe: NSObject {
    static let shared = HitchProbe()
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private var windowStart: CFTimeInterval = 0
    private var frames = 0
    private var hitches = 0
    private var hitchTime: CFTimeInterval = 0
    private var worst: CFTimeInterval = 0

    /// 在日志里记一笔现在在做什么（开、关），后面几行掉帧算到它头上。
    func mark(_ phase: String) {
        flush()
        hitchLog.notice("phase \(phase, privacy: .public)")
    }

    private func flush() {
        if hitches > 0 {
            hitchLog.notice("hitch frames=\(self.frames, privacy: .public) dropped=\(self.hitches, privacy: .public) hitchMs=\(Int(self.hitchTime * 1000), privacy: .public) worstMs=\(Int(self.worst * 1000), privacy: .public)")
        }
        (frames, hitches, hitchTime, worst) = (0, 0, 0, 0)
        windowStart = last
    }

    func start() {
        guard link == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    @objc private func tick(_ link: CADisplayLink) {
        let expected = link.targetTimestamp - link.timestamp
        defer { last = link.timestamp }
        guard last > 0, expected > 0 else { windowStart = link.timestamp; return }
        let delta = link.timestamp - last
        frames += 1
        if delta > expected * 1.5 {
            hitches += 1
            hitchTime += delta - expected
            worst = max(worst, delta)
        }
        guard link.timestamp - windowStart >= 1 else { return }
        flush()
        windowStart = link.timestamp
    }
}
#elseif DEBUG
/// Mac 上没有 CADisplayLink 这一套：只留个空壳，HomeView 的抽屉演示照样编得过（Mac 版不量掉帧）。
@MainActor
final class HitchProbe {
    static let shared = HitchProbe()
    func mark(_ phase: String) {}
    func start() {}
}
#endif
