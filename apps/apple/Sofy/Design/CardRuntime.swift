import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif
import os
import SofyWire
import SofyLog

private let pageLog = Logger.sofy("cards")

// MARK: - 运行时（模板库 + 引擎 + 样式）

/// 卡片容器要跑的那份代码：后端 /cards/runtime 给的模板库、引擎和样式。存在本机缓存里，冷启动直接用；
/// 每次启动再问一次后端，有新版本就换。
@MainActor @Observable
final class CardRuntime {
    struct Script: Codable, Equatable {
        let version: String
        let js: String
        let css: String
        /// 卡的设计宽度（pt），老后端不给就是 360。
        var cardWidth: Double?
    }

    static let shared = CardRuntime()

    private(set) var current: Script?
    /// 卡上相对路径的图（covers/…、media/…）按它补全。
    var apiBase: URL? { SofyVoice.shared.baseURL }
    private var loading: Task<Void, Never>?
    private var refreshed = false

    private static var cacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "card-runtime.json")
    }

    private init() {
        if let data = Data.readIfPresent(Self.cacheURL, log: pageLog) {
            current = pageLog.attempt("decode cached card runtime") { try JSONDecoder().decode(Script.self, from: data) }
        }
    }

    /// 本机没有就等后端给；有了也在后台问一次新版本（每次启动一次）。
    func load() async {
        if let loading { return await loading.value }
        guard !refreshed, let base = apiBase else { return }
        let task = Task { [weak self] in
            do {
                // 每次启动问一次最新的，不用系统缓存里的旧版本。
                let request = URLRequest(url: base.appending(path: "cards/runtime"), cachePolicy: .reloadIgnoringLocalCacheData)
                let (data, response) = try await URLSession.shared.data(for: request)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { return }
                let script = try JSONDecoder().decode(Script.self, from: data)
                self?.refreshed = true
                if script != self?.current {
                    self?.current = script
                    pageLog.attempt("cache card runtime") { try data.write(to: Self.cacheURL, options: .atomic) }
                }
            } catch {
                pageLog.error("card runtime not fetched: \(error.logReason, privacy: .public)")
            }
        }
        loading = task
        await task.value
        loading = nil
    }
}

/// 画过的卡的高度（网页里的 CSS 像素），按条目 id 记在本机，最多 300 条。
@MainActor
final class PageHeights {
    static let shared = PageHeights()
    private let key = "page-card-heights"
    private var heights: [String: Double]

    private init() {
        heights = UserDefaults.standard.dictionary(forKey: key) as? [String: Double] ?? [:]
    }

    subscript(id: String) -> CGFloat? {
        get { heights[id].map { CGFloat($0) } }
        set {
            guard let newValue, heights[id] != Double(newValue) else { return }
            heights[id] = Double(newValue)
            if heights.count > 300 { heights.removeValue(forKey: heights.keys.first(where: { $0 != id }) ?? id) }
            UserDefaults.standard.set(heights, forKey: key)
        }
    }
}

/// 画好的卡拍下的那一帧：不在屏幕上的卡显示它，不开网页。内存里留几十张，磁盘上存在缓存目录。
@MainActor
final class PageSnapshots {
    static let shared = PageSnapshots()
    private let memory = NSCache<NSString, UIImage>()
    private let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "page-snapshots-v2")

    private init() {
        memory.countLimit = 40
        FileManager.default.makeDirectory(directory, log: pageLog)
    }

    /// 模板库换了版本，旧的那一帧就不用了（同一张卡会画得不一样）。
    /// 拍的时候的屏幕宽：换了设备方向、换了机型，那一帧的比例就不对了。
    static var screenWidth: Int {
        #if os(iOS)
        Int((UIApplication.shared.connectedScenes.first as? UIWindowScene)?.screen.bounds.width ?? 0)
        #else
        Int(NSScreen.main?.frame.width ?? 0)
        #endif
    }

    func image(for id: String, version: String, width: Int) -> UIImage? {
        let key = "\(id)-\(version)-\(width)"
        if let image = memory.object(forKey: key as NSString) { return image }
        #if os(iOS)
        guard let data = Data.readIfPresent(url(key), log: pageLog), let image = UIImage(data: data, scale: UITraitCollection.current.displayScale) else { return nil }
        #else
        guard let data = Data.readIfPresent(url(key), log: pageLog), let image = NSImage(data: data) else { return nil }
        #endif
        memory.setObject(image, forKey: key as NSString)
        return image
    }

    func store(_ image: UIImage, for id: String, version: String, width: Int) {
        let key = "\(id)-\(version)-\(width)"
        memory.setObject(image, forKey: key as NSString)
        let target = url(key)
        Task.detached(priority: .utility) {
            if let data = image.pngData() { pageLog.attempt("save card snapshot") { try data.write(to: target, options: .atomic) } }
        }
    }

    private func url(_ id: String) -> URL { directory.appending(path: "\(id).png") }

    /// 清空数据、删号：拍下的卡都是他的内容，一起扔掉。
    func removeAll() {
        memory.removeAllObjects()
        FileManager.default.removeIfPresent(directory, log: pageLog)
        FileManager.default.makeDirectory(directory, log: pageLog)
    }
}
