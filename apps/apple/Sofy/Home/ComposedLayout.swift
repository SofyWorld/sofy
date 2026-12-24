import SwiftUI
import os
import SofyWire
import SofyLog

private let composeLog = Logger.sofy("cards")

/// 一张近期卡的排版描述（后端 apps/api/src/cards/arrange.ts 按信息块排好的）：纸、大小、从上到下的积木、最多两张贴纸。
/// 底子归这里：字体、字号层级、白边、影子、颜色值；描述里只有放哪样、写什么。认不出的积木跳过，一块都画不出来就交给规则卡面。
struct ComposedLayout: Decodable {
    /// 只有五种类型色和黑白：field 实心类型色、white 白纸、ink 黑卡。认不出的（早先的米黄、报纸）当白纸。
    enum Paper: String, Decodable {
        case field, white, ink

        init(from decoder: Decoder) throws {
            self = Paper(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .white
        }
    }

    struct Item: Decodable {
        var label: String?
        var note: String?
        var v: String?
        var n: Double?
        /// 清单、步骤里这一条配的图（这张卡取到的图里的序号）。
        var image: Int?
    }

    struct Side: Decodable {
        var name: String?
        var num: String?
        var note: String?
        /// 这一方的标志或照片在这张卡取到的图里的序号。
        var image: Int?
    }

    struct Block: Decodable {
        var type: String
        var text: String?
        var face: String?
        var items: [Item]?
        var lead: Int?
        var done: Int?
        var total: Int?
        var value: Double?
        var a: Side?
        var b: Side?
        var mid: String?
        var pick: Int?
        var image: Int?
        var role: String?
        /// title 用：标题里用马克笔划的那几个字。
        var mark: String?
        /// images 积木：一排几张图的序号。
        var list: [Int]?
        /// media 积木：点了去看的网址（视频原文）。
        var url: String?
        /// media 积木里 B 站视频的号：服务器取不到封面（被 B 站风控），手机上按它取。
        var bvid: String?
    }

    struct Sticker: Decodable {
        var type: String
        var text: String?
        var top: String?
        var bottom: String?
        var big: String?
        var small: String?
    }

    var size: String
    var kind: String
    var paper: Paper
    var blocks: [Block]
    var stickers: [Sticker]?
    /// 排的时候新取了图：这张卡面用的整份图（卡原来的图在前、新取的接在后面），image 积木按它的序号取。没有就用卡上的。
    var assets: [Asset]?

    struct Asset: Decodable {
        var src: String
        var name: String?
        /// 宽高比（后端取图时量的），横的照片能当主角图铺满，竖的封面留在字旁边。
        var ratio: Double?
        /// 取图时的条目：「video|<原文网址>」是一段视频的封面，「org|…」是机构的标志。
        var key: String?

        /// 这张图是一段视频的封面：点了在 App 里打开原文看。
        var videoURL: URL? {
            guard let key, key.hasPrefix("video|") else { return nil }
            return URL(string: String(key.dropFirst("video|".count)))
        }
    }

    var wide: Bool { size != "square" }
    /// 同一类的横卡叠成一摞时，这一摞叫什么（类型色），同一个值的摆在一起横着翻。
    var stack: String?
    var tone: TaskTone { kind == "move" ? .sport : TaskTone(rawValue: kind) ?? .life }
}

extension WireCard {
    /// 排好的卡面，排完以后卡没再改过才算数（改过就过期，先画规则卡面，等后端重排）。
    var composedLayout: ComposedLayout? {
        guard let compose, let composedAt, composedAt >= (updatedAt ?? .distantPast).addingTimeInterval(-1) else { return nil }
        // 画的时候每次都会解：新版后端的排版这一版认不出是常事，记成 debug，画规则卡面。
        return composeLog.attempt("decode composed layout", level: .debug) { try JSONDecoder().decode(ComposedLayout.self, from: JSONEncoder().encode(compose)) }
    }

    /// 这张卡的卡面，哪儿画都用它：后端排好的，没排或排过期了按数据的形状规则排一份（RuleLayout）。
    /// 排一次要把排版 JSON 来回编解一遍、再跑一遍规则，抽屉弹起、首页重画时每张卡都要重排一遍，主线程顿一下
    ///（中控台点开卡 300ms）。同一张卡没变、还是同一天，就用上次排好的（FaceCache）。
    @MainActor var face: ComposedLayout { FaceCache.face(for: self) }
}

/// 卡面缓存：按 key（没有 key 用标题）存上次的卡和排好的卡面，卡一变（==）或者过了一天就重排。
@MainActor
private enum FaceCache {
    private struct Entry {
        let card: WireCard
        let day: Date
        let layout: ComposedLayout
    }
    private static var entries: [String: Entry] = [:]
    /// 对话很长时也就几百张，超过就整个清掉重来。
    private static let limit = 400

    static func face(for card: WireCard) -> ComposedLayout {
        let id = card.key ?? card.title
        let day = Calendar.current.startOfDay(for: .now)
        if let hit = entries[id], hit.day == day, hit.card == card { return hit.layout }
        let layout = (card.composedLayout ?? RuleLayout(card).layout).weatherized(title: card.title, detail: card.detail)
        if entries.count >= limit { entries.removeAll(keepingCapacity: true) }
        entries[id] = Entry(card: card, day: day, layout: layout)
        return layout
    }
}

extension ComposedLayout {
    /// 讲天气的卡不画城市地图：地图换成一块天空（sky 积木），气温写大，说明里只是把气温再说一遍的那句去掉。
    /// 后端排卡面时还会给天气卡一张地图（arrange.ts 见到地点就给），App 这边先认出来换掉。
    func weatherized(title: String, detail: String?) -> ComposedLayout {
        guard let mapIndex = blocks.firstIndex(where: { $0.type == "map" }) else { return self }
        let bodies = blocks.filter { $0.type == "body" }.compactMap(\.text)
        let text = ([title, detail] + bodies).compactMap { $0 }.joined(separator: "，")
        guard let sky = Sky.read(title, detail), let temperature = WeatherNow.temperature(in: text) else { return self }
        var layout = self
        let place = blocks[mapIndex].text.map { $0.split(whereSeparator: { "，,".contains($0) }).first.map(String.init) ?? $0 }
        let line = (bodies + [detail].compactMap { $0 }).lazy.compactMap { WeatherNow.temperature(in: $0) != nil ? WeatherNow.remainder(of: $0) : nil }.first
        layout.blocks[mapIndex] = Block(type: "sky", text: place, items: [Item(label: line, v: temperature)], role: sky.symbol)
        // 说明只是气温加降水：天空那块已经写了，不再说一遍（一件事只说一次）。
        layout.blocks.removeAll { $0.type == "body" && ($0.text.map { WeatherNow.temperature(in: $0) != nil } ?? false) }
        return layout
    }
}
