import SofyLog
#if DEBUG && os(iOS)
import os
import QuartzCore
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

private let frameLog = Logger.sofy("frame-meter")

/// 调试用的帧率表：`-frameMeter` 启动时每 2 秒打一行「几帧、平均帧率、几帧超时、最长一帧」；超过 50 毫秒的那一帧另打一行，
/// 带上 CADisplayLink 的时刻（和 CACurrentMediaTime 同一个钟），好和别的日志对上是哪一步卡住的。
/// 看：xcrun simctl spawn <UDID> log show --last 30s --info --predicate 'category == "frame-meter"'
/// 模拟器上 Instruments 的 Animation Hitches 不能用，横着翻、拿起来这些动效顺不顺用它看。
@MainActor
final class FrameMeter: NSObject {
    static let shared = FrameMeter()

    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private var windowStart: CFTimeInterval = 0
    private var frames = 0
    private var late = 0
    private var longest: CFTimeInterval = 0

    static func startIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("-frameMeter"), shared.link == nil else { return }
        let link = CADisplayLink(target: shared, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        shared.link = link
    }

    @objc private func tick(_ link: CADisplayLink) {
        let now = link.timestamp
        defer { last = now }
        guard last > 0 else { windowStart = now; return }
        let gap = now - last
        let budget = link.targetTimestamp - link.timestamp
        frames += 1
        longest = max(longest, gap)
        // 一帧拖过预算的 1.5 倍，算一次掉帧。
        if budget > 0, gap > budget * 1.5 { late += 1 }
        // 拖得很长的那一帧单独记一行，带上时刻，好和别的日志对上是哪一步卡住的。
        if gap > 0.05 {
            frameLog.notice("long frame \(gap * 1000, format: .fixed(precision: 1))ms ending at \(now, format: .fixed(precision: 3))")
        }
        guard now - windowStart >= 2 else { return }
        let fps = Double(frames) / (now - windowStart)
        frameLog.notice("frames=\(self.frames) fps=\(fps, format: .fixed(precision: 1)) late=\(self.late) longest=\(self.longest * 1000, format: .fixed(precision: 1))ms")
        frames = 0
        late = 0
        longest = 0
        windowStart = now
    }
}
#endif
