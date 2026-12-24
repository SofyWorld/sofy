import Foundation
import SofyWire

// 卡的底色按用途定。纯函数，ThingGroundTests 测。
// 单张：今天要做、有时间的事红；学习和外面来的消息蓝；Sofy 自己的观察黑；其余白。后端的 paper 给了更明确的信号（剧和电影的黑卡）时听后端。
// 一屏：红最多一张，多的降成白；三张以上全是一个颜色时，挑没照片的一张换成黑或蓝，保证混排。

extension ThingGround {
    /// 一张卡的用途，从后端排版（compose.layout 的 job、kind、paper）和卡本身（钟点、是不是后台自己写的）读出来。
    public struct Purpose: Equatable, Sendable {
        /// 后端排版的用途：do、decide、track、keep、know；旧的排版没有。
        public var job: String?
        /// 后端排版的类型：study、move、rest、life、done。
        public var kind: String?
        /// 后端排版的纸：field、white、ink。
        public var paper: String?
        /// 卡上的钟点落在今天。
        public var timedToday: Bool
        /// Sofy 在后台自己写的卡（hubOnly）。
        public var proactive: Bool
        /// 讲外面消息的卡：带来源、网页图或新闻那类的积木（job 缺的时候用）。
        public var external: Bool

        public init(job: String? = nil, kind: String? = nil, paper: String? = nil, timedToday: Bool = false, proactive: Bool = false, external: Bool = false) {
            self.job = job
            self.kind = kind
            self.paper = paper
            self.timedToday = timedToday
            self.proactive = proactive
            self.external = external
        }
    }

    /// 一张卡自己的底色。
    public static func pick(_ purpose: Purpose) -> ThingGround {
        // 剧、电影的黑卡是后端看了封面定的，比用途更明确。
        if purpose.paper == "ink", purpose.job != "do" { return .ink }
        if purpose.timedToday, purpose.job == nil || purpose.job == "do" { return .cadmium }
        if purpose.kind == "study" || purpose.job == "know" { return .klein }
        if purpose.job == nil, purpose.external { return .klein }
        if purpose.proactive, purpose.job == nil || purpose.job == "track" || purpose.job == "keep" { return .ink }
        // 后端说这张要上实心色（自己的走势、方块卡），按类型给蓝或黑：黄、红不整张铺。
        if purpose.paper == "field" { return purpose.kind == "life" || purpose.kind == "rest" ? .ink : .klein }
        return .paper
    }

    /// 一屏的底色：红最多一张（第一张留着），三张以上全是一个色时把没照片的第二张换掉，保证混排。
    /// photo 标着哪几张铺了照片（照片盖住底色，不参与换色）。
    public static func balance(_ grounds: [ThingGround], photo: [Bool] = []) -> [ThingGround] {
        var out = grounds
        var redSeen = false
        for index in out.indices where out[index] == .cadmium {
            if redSeen { out[index] = .paper } else { redSeen = true }
        }
        let painted = out.indices.filter { !(photo.indices.contains($0) && photo[$0]) }
        if painted.count >= 3, let first = painted.first, painted.allSatisfy({ out[$0] == out[first] }) {
            out[painted[1]] = out[first] == .paper ? .ink : .paper
            if painted.count >= 5 { out[painted[3]] = out[first] == .klein ? .ink : .klein }
        }
        return separated(out, photo: photo)
    }

    /// 同色不挨着：两列排，一张的左右（前一张）和上面（前两张）是邻居。和邻居撞色的深底换成邻居都没用的那一色；
    /// 白纸撞白纸不换（白是底子，一屏白多是常态），红不动（一屏只有一张，换了就丢了到点的意思）。
    static func separated(_ grounds: [ThingGround], photo: [Bool]) -> [ThingGround] {
        var out = grounds
        let isPhoto = { (index: Int) in photo.indices.contains(index) && photo[index] }
        for index in out.indices where !isPhoto(index) && out[index] != .paper && out[index] != .cadmium {
            let neighbours = [index - 1, index - 2].filter { $0 >= 0 && !isPhoto($0) }.map { out[$0] }
            guard neighbours.contains(out[index]) else { continue }
            let after = index + 1 < out.count && !isPhoto(index + 1) ? out[index + 1] : nil
            if let swap = [ThingGround.ink, .klein, .paper].first(where: { !neighbours.contains($0) && $0 != after }) { out[index] = swap }
        }
        return out
    }
}

extension ThingGround.Purpose {
    /// 对话或后台来的一张卡的用途。
    public init(card: WireCard, now: Date = .now, calendar: Calendar = .current) {
        let layout = card.compose?["layout"] ?? card.compose
        let blocks = layout?["blocks"]?.array ?? []
        let when = card.event?.start ?? card.remind?.at
        let assets = layout?["assets"]?.array ?? []
        let external = blocks.contains { $0["type"]?.string == "source" }
            || assets.contains { ["page", "video", "news"].contains(($0["key"]?.string ?? "").split(separator: "|").first.map(String.init) ?? "") }
        self.init(job: layout?["job"]?.string, kind: layout?["kind"]?.string, paper: layout?["paper"]?.string,
                  timedToday: when.map { $0 > now && calendar.isDate($0, inSameDayAs: now) } ?? false,
                  proactive: card.hubOnly, external: external)
    }
}
