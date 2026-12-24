import Foundation
import SwiftUI
import os
import SofyLog

private let widgetLog = Logger.sofy("widget")

/// App 和小组件之间只传这一份摘要：今天页最前面那几张卡。
/// 卡面不在小组件里重画一遍：今天页的卡（ThingCardView，167 种样子、照片、图表、黏土物件）由 App 原样画成图，浅色、深色各一张，
/// 放进 App Group（WidgetCardRenderer），小组件只摆图，和今天页长得一模一样。小组件不自己连后端，也不认卡的样子（App 要薄，小组件更薄）。
struct WidgetSnapshot: Codable, Equatable, Sendable {
    /// 今天页的一张卡。
    struct Card: Codable, Equatable, Sendable, Identifiable {
        /// ThingCard.id：点进去打开的就是今天页里这张。
        var id: String
        /// 后端的卡 key（提醒、在追的事没有）：他在小组件上看了多久、点没点，按它告诉 Sofy。
        var key: String?
        var title: String
        /// 卡左下角那句（为什么今天给你看，或者话题、替谁）：锁屏上写在标题下面，读屏也读它。
        var label: String?
        /// 画好的卡面在 App Group 里的文件名。
        var light: String
        var dark: String
        /// 卡的底色：卡四角露出来的那一点铺它，和卡连成一片。
        var ground: CardGroundColor
    }

    var writtenAt: Date
    /// 今天页从前往后（置顶的在前），最多 WidgetSnapshot.limit 张。
    var cards: [Card]
    /// 这台设备上和 Sofy 说过话：没说过的新用户，空着的地方写邀请，而不是"今天没安排"。
    var hasTalked: Bool

    /// 小组件最多用到这么多张：大号一页四张，轮两页。
    static let limit = 8

    static let empty = WidgetSnapshot(writtenAt: .distantPast, cards: [], hasTalked: false)
}

extension TaskTone: Codable {}

/// 事卡的四种底（卡片设计规范「底」：黑 #111114、白、蓝 #002FA7、红 #D63A16）加照片，照片按黑卡算。
/// 小组件、灵动岛不认 SofyCore 的 ThingGround，用这一份；颜色和 App 的 ThingGround.fill 是同一组值。
enum CardGroundColor: String, Codable, Sendable {
    case ink, paper, klein, cadmium, photo

    var color: Color {
        switch self {
        case .ink, .photo: Color.inkOnWhite
        case .paper: Color.card
        case .klein: TaskTone.study.color
        case .cadmium: TaskTone.sport.color
        }
    }

    /// 红卡、蓝卡：颜色本身就是卡上那一下（按钮反过来用底色）。
    var isLoud: Bool { self == .klein || self == .cadmium }

    /// 底上的字：白卡上是墨色，别的是白字。
    var onColor: Color { self == .paper ? Color.ink : .white }

    /// 卡上那一处红：底已经是红的，就用底上的字色（一张卡只许一处红）；蓝底上红看不清，也用字色。
    var accent: Color {
        switch self {
        case .ink, .paper, .photo: TaskTone.sport.color
        case .klein, .cadmium: onColor
        }
    }
}

/// App Group 里的存取。两边都只经过这里，文件格式只有这一处知道。
enum WidgetStore {
    static let appGroup = "group.com.example.sofy"
    /// 小组件的 kind，App 刷新时按它点名。
    enum Kind {
        /// 唯一那块小组件。kind 沿用原来「近期」的，已经放在桌面上的不用重加。
        static let now = "SofyNow"
    }

    private static var folder: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
    }
    private static var objectsFolder: URL? { folder?.appendingPathComponent("objects", isDirectory: true) }
    /// 画好的卡面。换了一份摘要，不再用到的图一起删掉（WidgetStore.write）。
    private static var cardsFolder: URL? { folder?.appendingPathComponent("cards", isDirectory: true) }
    /// 文件名换了：老格式（things、metrics）的摘要读不出来，当作还没写过。
    private static var snapshotURL: URL? { folder?.appendingPathComponent("widget-cards.json") }
    /// 老版本写的摘要和小组件上做完的记录，读不到了，升级后删掉。
    private static var legacyURLs: [URL] {
        ["widget-snapshot.json", "widget-done.json"].compactMap { folder?.appendingPathComponent($0) }
    }

    private static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .secondsSince1970
        return encoder
    }()
    private static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .secondsSince1970
        return decoder
    }()

    static func read() -> WidgetSnapshot? {
        guard let url = snapshotURL, let bytes = Data.readIfPresent(url, log: widgetLog) else { return nil }
        do {
            return try decoder.decode(WidgetSnapshot.self, from: bytes)
        } catch {
            // 旧版本 App 写的格式对不上：当作还没写过，等 App 下次打开重写。
            widgetLog.notice("widget snapshot unreadable: \(error.logReason, privacy: .public)")
            return nil
        }
    }

    /// 返回这次写的和上次是不是不一样：一样就不用叫小组件重画。写完把不再用到的卡面图删掉。
    @discardableResult
    static func write(_ snapshot: WidgetSnapshot) -> Bool {
        guard let url = snapshotURL else { return false }
        var comparable = snapshot
        if var previous = read() {
            previous.writtenAt = snapshot.writtenAt
            comparable.writtenAt = snapshot.writtenAt
            if previous == comparable { return false }
        }
        do {
            try encoder.encode(snapshot).write(to: url, options: .atomic)
        } catch {
            widgetLog.error("widget snapshot not written: \(error.logReason, privacy: .public)")
            assertionFailure("小组件摘要写不进 App Group：\(error)")
            return false
        }
        for legacy in legacyURLs { FileManager.default.removeIfPresent(legacy, log: widgetLog) }
        return true
    }

    /// 清空数据、删号：摘要、卡面、观看记录都删掉，小组件回到没聊过的样子。Sofy 本人的图不是他的东西，留着。
    static func erase() {
        for url in ([snapshotURL, attentionURL, cardsFolder] + legacyURLs).compactMap({ $0 }) {
            FileManager.default.removeIfPresent(url, log: widgetLog)
        }
    }

    // MARK: 卡面

    static func cardURL(_ name: String) -> URL? { cardsFolder?.appendingPathComponent(name) }

    /// 写一张画好的卡面，返回写成功没有。
    static func writeCard(_ png: Data, name: String) -> Bool {
        guard let folder = cardsFolder else { return false }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try png.write(to: folder.appendingPathComponent(name), options: .atomic)
            return true
        } catch {
            widgetLog.error("widget card image not written: \(error.logReason, privacy: .public)")
            return false
        }
    }

    /// 摘要里不再用到的卡面图删掉（App 写完一份新摘要后调）。
    static func pruneCards(keeping names: Set<String>) {
        guard let folder = cardsFolder,
              let files = widgetLog.attempt("list widget card images", { try FileManager.default.contentsOfDirectory(atPath: folder.path) }) else { return }
        for file in files where !names.contains(file) {
            FileManager.default.removeIfPresent(folder.appendingPathComponent(file), log: widgetLog)
        }
    }

    // MARK: Sofy 本人的图

    /// Sofy 本人的静止图：和 App 里同一层黏土光影（SofyClayFrame），App 画好放这里。小组件里的 ImageRenderer
    /// 跑不了那层光影的 shader，自己画出来是扁平的旧样子。
    /// 名字带版本号：Sofy 的画法改了就加一，旧图自然不再用。
    static func sofyURL(mood: String, dark: Bool) -> URL? {
        objectsFolder?.appendingPathComponent("sofy-v1-\(mood)-\(dark ? "dark" : "light").png")
    }

    static func writeImage(_ png: Data, to url: URL) {
        guard let folder = objectsFolder else { return }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try png.write(to: url, options: .atomic)
        } catch {
            widgetLog.error("widget object image not written: \(error.logReason, privacy: .public)")
            assertionFailure("Sofy 的图写不进 App Group：\(error)")
        }
    }
}
