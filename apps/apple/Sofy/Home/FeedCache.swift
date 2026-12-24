import Foundation
import os
import SofyWire
import SofyLog

private let cacheLog = Logger.sofy("cache")

/// 首页最近一页对话存在本机：冷启动先摆出来，开屏一收首页就是满的，服务端的最新一页到了再原地换上。
/// 按账号分文件，换号不串。只是显示用的快照：卡片会原地更新、半截的回话会撤掉，所以打开时照样要服务端的最近一页，
/// 重连用的序号也不从这里来。
enum FeedCache {
    /// 存最近几条，和服务端冷启动给的一页一样多。
    static let limit = 40

    private struct Snapshot: Codable {
        var items: [JSONValue]
    }

    static func load(account: String) -> [WireItem] {
        guard let url = url(for: account), let data = Data.readIfPresent(url, log: cacheLog) else { return [] }
        do {
            let snapshot = try JSONDecoder().decode(Snapshot.self, from: data)
            let encoder = JSONEncoder()
            // 一条一条解：新版存下的条目老版本不认识时，跳过那一条，别让整页都没了。
            return snapshot.items.compactMap { raw in
                cacheLog.attempt("decode a cached feed item") { try JSONDecoder().decode(WireItem.self, from: encoder.encode(raw)) }
            }
        } catch {
            cacheLog.notice("cached feed unreadable, dropped: \(error.logReason, privacy: .public)")
            FileManager.default.removeIfPresent(url, log: cacheLog)
            return []
        }
    }

    static func save(_ items: [WireItem], account: String) {
        guard let url = url(for: account) else { return }
        let snapshot = Snapshot(items: items.sorted { $0.seq < $1.seq }.suffix(limit).map(\.raw))
        Task.detached(priority: .utility) {
            do {
                try JSONEncoder().encode(snapshot).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            } catch {
                cacheLog.error("feed cache not saved: \(error.logReason, privacy: .public)")
            }
        }
    }

    static func clear(account: String) {
        guard let url = url(for: account) else { return }
        FileManager.default.removeIfPresent(url, log: cacheLog)
    }

    private static func url(for account: String) -> URL? {
        let safe = account.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
        guard !safe.isEmpty else { return nil }
        return URL.cachesDirectory.appending(path: "feed-\(safe).json")
    }
}

/// 主控台存在本机：
/// 服务端发来的还摆着的卡、近期一期、长期这三种消息，原样存下最近一份；冷启动先把它们重放一遍，主控台一打开就是上次的样子，
/// 服务端的新一份到了原地换上。以前只存对话最近 40 条，主控台靠它拼，近期是旧卡、走老的兜底排法。
/// 长期页的在追的事（goals）、记忆、接下来的提醒、偏好、连接和能力、技能也存（这几样原来要等连上再要，打开主控台空着等 0.4 到 1.3 秒）。
enum HubCache {
    /// 存哪几种消息、重放的先后：后到的一份替掉先存的那份。
    private static let order = ["shelf", "editions", "tracked", "goals", "upcoming", "memories", "learned", "toolkit", "skills"]
    private static let kept = Set(order)

    private struct Peek: Decodable { let type: String }

    /// 收到的一帧：是主控台的那几种就存下来。认种类和写文件都在后台：每一帧都要过这里（回话时一个字一帧），别在主线程上多解一遍。
    static func keep(_ frame: Data, account: String) {
        Task.detached(priority: .utility) {
            guard let type = cacheLog.attempt("peek frame type", { try JSONDecoder().decode(Peek.self, from: frame).type }),
                  kept.contains(type), let url = url(for: account, type: type) else { return }
            do {
                try frame.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            } catch {
                cacheLog.error("hub cache not saved: \(error.logReason, privacy: .public)")
            }
        }
    }

    /// 存着的几帧，按 order 的顺序。
    static func load(account: String) -> [Data] {
        order.compactMap { type in url(for: account, type: type).flatMap { Data.readIfPresent($0, log: cacheLog) } }
    }

    static func clear(account: String) {
        for type in kept { if let url = url(for: account, type: type) { FileManager.default.removeIfPresent(url, log: cacheLog) } }
    }

    private static func url(for account: String, type: String) -> URL? {
        let safe = account.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
        guard !safe.isEmpty else { return nil }
        return URL.cachesDirectory.appending(path: "hub-\(type)-\(safe).json")
    }
}
