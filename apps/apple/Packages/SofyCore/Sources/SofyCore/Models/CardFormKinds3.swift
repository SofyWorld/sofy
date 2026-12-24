import Foundation

// 第三批样子的数据。字段名照 forms.json。

extension CardForm {
    /// 能拿照片做底的字样子（forms.json 里 media.photoBackground）：有照片时同一个版式铺照片、压暗、字全白，不换样子。
    /// 值是这种样子的默认底（style.default.background）：说了照片做底却没给照片，就用它。
    public static let photoBackground: [String: ThingGround] = [
        "2.1.1": .cadmium, "2.1.2": .ink, "2.1.4": .klein, "2.1.5": .cadmium, "2.1.6": .ink, "2.2.1": .paper, "2.2.2": .klein,
        // 卡片库合并纯文字样子时加的五种。
        "2.1.8": .paper, "2.2.3": .paper, "2.4.1": .paper, "4.2.3": .ink, "6.6.4": .paper,
    ]

    public struct Tick: Equatable, Sendable {
        public var at: Double
        public var text: String
        public init(at: Double, text: String) { self.at = at; self.text = text }
    }

    public struct Scale: Equatable, Sendable {
        public var value: Double
        public var min: Double
        public var max: Double
        public var ticks: [Tick]
        public var bandFrom: Double
        public var bandTo: Double
        public var bandText: String
        public init(value: Double, min: Double, max: Double, ticks: [Tick], bandFrom: Double, bandTo: Double, bandText: String) {
            self.value = value; self.min = min; self.max = max; self.ticks = ticks
            self.bandFrom = bandFrom; self.bandTo = bandTo; self.bandText = bandText
        }
        /// 一个数在色带上的位置（0...1）。
        public func position(_ number: Double) -> Double { max > min ? Swift.min(Swift.max((number - min) / (max - min), 0), 1) : 0 }
    }

    public struct Arc: Equatable, Sendable {
        /// 一天里第几分钟。
        public var start: Int
        public var end: Int
        public var now: Int
        public var endText: String
        public init(start: Int, end: Int, now: Int, endText: String) { self.start = start; self.end = end; self.now = now; self.endText = endText }
        public func position(_ minute: Int) -> Double { end > start ? Swift.min(Swift.max(Double(minute - start) / Double(end - start), 0), 1) : 0 }
    }

    public struct MoonNight: Equatable, Sendable {
        /// 0 新月、0.5 满月、1 又回到新月。
        public var phase: Double
        public var rise: String
        public var direction: String
        public var title: String?
        public var note: String?
        public init(phase: Double, rise: String, direction: String, title: String? = nil, note: String? = nil) {
            self.phase = phase; self.rise = rise; self.direction = direction; self.title = title; self.note = note
        }
    }

    public struct Moon: Equatable, Sendable {
        public var title: String
        public var tonight: MoonNight
        public var tomorrow: MoonNight?
        public init(title: String, tonight: MoonNight, tomorrow: MoonNight? = nil) { self.title = title; self.tonight = tonight; self.tomorrow = tomorrow }
    }

    public struct Radar: Equatable, Sendable {
        public var items: [Column]
        public var scaleMin: Double
        public var scaleMax: Double
        public var highlight: Int?
        public init(items: [Column], scaleMin: Double, scaleMax: Double, highlight: Int? = nil) {
            self.items = items; self.scaleMin = scaleMin; self.scaleMax = scaleMax; self.highlight = highlight
        }
    }

    public struct WorldClock: Equatable, Sendable {
        public var label: String
        public var timeZone: String
        public var isHome: Bool
        public init(label: String, timeZone: String, isHome: Bool = false) { self.label = label; self.timeZone = timeZone; self.isHome = isHome }
    }

    public struct Waterfall: Equatable, Sendable {
        public var start: Column
        public var steps: [Column]
        public var endLabel: String
        public var format: NumberFormat
        public init(start: Column, steps: [Column], endLabel: String, format: NumberFormat) {
            self.start = start; self.steps = steps; self.endLabel = endLabel; self.format = format
        }
        public var end: Double { start.value + steps.map(\.value).reduce(0, +) }
    }

    public struct RankLine: Equatable, Sendable {
        public var label: String
        /// 每一轮第几名（1 最好）。
        public var ranks: [Int]
        public var detail: String?
        public init(label: String, ranks: [Int], detail: String? = nil) { self.label = label; self.ranks = ranks; self.detail = detail }
    }

    public struct Ranks: Equatable, Sendable {
        public var items: [RankLine]
        public var focus: Int
        public init(items: [RankLine], focus: Int) { self.items = items; self.focus = focus }
    }

    public struct HundredGroup: Equatable, Sendable {
        public var count: Int
        public var heading: String
        public var detail: String
        public init(count: Int, heading: String, detail: String) { self.count = count; self.heading = heading; self.detail = detail }
    }

    public struct Hundred: Equatable, Sendable {
        public var whole: String
        public var groups: [HundredGroup]
        public init(whole: String, groups: [HundredGroup]) { self.whole = whole; self.groups = groups }
        /// 一百格里每一格属于第几组（多出来的格子算最后一组，不够的空着是 nil）。
        public var cells: [Int?] {
            var out: [Int?] = []
            for (index, group) in groups.enumerated() { out += Array(repeating: index, count: Swift.max(group.count, 0)) }
            return Array((out + Array(repeating: nil, count: 100)).prefix(100))
        }
    }

    public struct Section: Equatable, Sendable {
        public var title: String
        public var children: [String]
        public var current: Bool
        public var detail: String?
        public init(title: String, children: [String] = [], current: Bool = false, detail: String? = nil) {
            self.title = title; self.children = children; self.current = current; self.detail = detail
        }
    }

    public struct CompareColumn: Equatable, Sendable {
        public var short: String
        public var name: String
        public var summary: String
        public init(short: String, name: String, summary: String) { self.short = short; self.name = name; self.summary = summary }
    }

    public struct CompareRow: Equatable, Sendable {
        public var label: String
        public var values: [String]
        /// 哪一列好（序号）。
        public var better: Int?
        public init(label: String, values: [String], better: Int? = nil) { self.label = label; self.values = values; self.better = better }
    }

    public struct Compare: Equatable, Sendable {
        public var columns: [CompareColumn]
        public var rows: [CompareRow]
        public var recommended: Int?
        public init(columns: [CompareColumn], rows: [CompareRow], recommended: Int? = nil) { self.columns = columns; self.rows = rows; self.recommended = recommended }
    }

    public struct Option: Equatable, Sendable {
        public var price: String
        public var caption: String
        public init(price: String, caption: String) { self.price = price; self.caption = caption }
    }

    public struct Options: Equatable, Sendable {
        public var options: [Option]
        public var recommended: Int
        public var handoff: Handoff?
        public init(options: [Option], recommended: Int, handoff: Handoff? = nil) { self.options = options; self.recommended = recommended; self.handoff = handoff }
    }

    public struct ProsCons: Equatable, Sendable {
        public var pros: [String]
        public var cons: [String]
        public var proWins: String?
        public var conWins: String?
        public init(pros: [String], cons: [String], proWins: String? = nil, conWins: String? = nil) {
            self.pros = pros; self.cons = cons; self.proWins = proWins; self.conWins = conWins
        }
    }

    public struct FileItem: Equatable, Sendable {
        public var name: String
        public var type: String
        public var pages: Int?
        public var size: String?
        public var handoff: Handoff
        public init(name: String, type: String, pages: Int? = nil, size: String? = nil, handoff: Handoff) {
            self.name = name; self.type = type; self.pages = pages; self.size = size; self.handoff = handoff
        }
    }

    /// 2.1.5 竖排文字：两列短句从右往左读，作者竖排在左下；每列一句白话，点那列时放到左下角。
    public struct Vertical: Equatable, Sendable {
        public var lines: [String]
        public var author: String
        public var meanings: [String]
        public init(lines: [String], author: String, meanings: [String]) { self.lines = lines; self.author = author; self.meanings = meanings }
    }

    public struct Queue: Equatable, Sendable {
        public var heading: String?
        public var number: String
        public var ahead: Int
        public var aheadUnit: String
        public var waitMinutes: Int?
        public var remindAtAhead: Int?
        public init(heading: String? = nil, number: String, ahead: Int, aheadUnit: String, waitMinutes: Int? = nil, remindAtAhead: Int? = nil) {
            self.heading = heading; self.number = number; self.ahead = ahead; self.aheadUnit = aheadUnit
            self.waitMinutes = waitMinutes; self.remindAtAhead = remindAtAhead
        }
    }
}
