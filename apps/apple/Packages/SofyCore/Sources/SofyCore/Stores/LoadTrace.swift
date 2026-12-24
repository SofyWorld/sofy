import Darwin
import Foundation
import os
import SofyLog

/// 打开 App、打开主控台和 Sofy Plus 时每一块内容什么时候到。
/// 每个点记一行 `load <名字> launch=<从进程起来的毫秒> since=<从最近一次打开那一页的毫秒>`，同时打一个 signpost，
/// Instruments 的 os_signpost 轨道里看得到。只记种类和毫秒，不带内容。
/// 看：`xcrun simctl spawn <设备> log show --last 2m --predicate 'subsystem == "com.example.sofy" AND category == "load"'`。
@MainActor
public enum LoadTrace {
    private static let log = Logger.sofy("load")
    private static let signposter = OSSignposter(subsystem: "com.example.sofy", category: "load")
    /// 最近一次打开的那一页（hub、plus）和打开的时刻。
    private static var opened: (page: String, at: TimeInterval)?

    /// 进程起来的时刻（内核记的），冷启动从这里算，不靠 App 里谁先跑。
    private static let processStart: TimeInterval = {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&name, u_int(name.count), &info, &size, nil, 0) == 0 else { return Date().timeIntervalSince1970 }
        let started = info.kp_proc.p_un.__p_starttime
        return TimeInterval(started.tv_sec) + TimeInterval(started.tv_usec) / 1_000_000
    }()

    /// 他打开了一页：之后的点都按这一刻算 since。
    public static func open(_ page: StaticString) {
        opened = (String(describing: page), Date().timeIntervalSince1970)
        mark(page)
    }

    /// 一块内容到了（或者一步做完了）。
    public static func mark(_ name: StaticString) {
        let now = Date().timeIntervalSince1970
        let launch = Int((now - processStart) * 1000)
        signposter.emitEvent(name)
        if let opened {
            let since = Int((now - opened.at) * 1000)
            log.notice("load \(String(describing: name), privacy: .public) launch=\(launch, privacy: .public) since=\(since, privacy: .public) page=\(opened.page, privacy: .public)")
        } else {
            log.notice("load \(String(describing: name), privacy: .public) launch=\(launch, privacy: .public)")
        }
    }
}
