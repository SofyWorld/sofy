import Foundation

// 第五批：图表类的样子（CardForm.More 里的 candles…cycle），字段名照 forms.json。

extension CardForm {
    public struct Candle: Equatable, Sendable {
        public var date: Date
        public var open: Double
        public var high: Double
        public var low: Double
        public var close: Double
        public init(date: Date, open: Double, high: Double, low: Double, close: Double) {
            self.date = date; self.open = open; self.high = high; self.low = low; self.close = close
        }
    }

    public struct Candles: Equatable, Sendable {
        public var candles: [Candle]
        public var prevClose: Double
        public var alertLine: Double?
        public init(candles: [Candle], prevClose: Double, alertLine: Double? = nil) { self.candles = candles; self.prevClose = prevClose; self.alertLine = alertLine }
        /// 第 i 根比前一天涨跌几个点。
        public func change(_ index: Int) -> Double {
            let before = index == 0 ? prevClose : candles[index - 1].close
            return before == 0 ? 0 : (candles[index].close - before) / before * 100
        }
    }

    public struct LinePair: Equatable, Sendable {
        public var mine: [Double]
        public var reference: [Double]
        public var mineName: String
        public var referenceName: String
        public var pointName: String
        public var unit: String?
        public init(mine: [Double], reference: [Double], mineName: String, referenceName: String, pointName: String, unit: String? = nil) {
            self.mine = mine; self.reference = reference; self.mineName = mineName; self.referenceName = referenceName; self.pointName = pointName; self.unit = unit
        }
    }

    public struct Layer: Equatable, Sendable {
        public var label: String
        public var values: [Double]
        public var detail: String?
        public init(label: String, values: [Double], detail: String? = nil) { self.label = label; self.values = values; self.detail = detail }
    }

    public struct Layers: Equatable, Sendable {
        public var layers: [Layer]
        public var focus: Int
        public init(layers: [Layer], focus: Int) { self.layers = layers; self.focus = focus }
    }

    public struct Span: Equatable, Sendable {
        public var label: String
        public var start: Double
        public var end: Double
        public var detail: String?
        /// 甘特条那一行的起止日子（没给说明时 App 写「从哪天到哪天」）。
        public var dates: ClosedRange<Date>?
        public init(label: String, start: Double, end: Double, detail: String? = nil, dates: ClosedRange<Date>? = nil) {
            self.label = label; self.start = start; self.end = end; self.detail = detail; self.dates = dates
        }
    }

    /// 1.3.11 甘特条：start、end 是在整条时间轴上的位置（0...1）。
    public struct Gantt: Equatable, Sendable {
        public var items: [Span]
        /// 今天在时间轴上的位置（0...1），不在轴上是 nil。
        public var today: Double?
        public var focus: Int
        public init(items: [Span], today: Double?, focus: Int) { self.items = items; self.today = today; self.focus = focus }
    }

    /// 1.3.12 日程块：start、end 是一天里第几分钟。
    public struct Agenda: Equatable, Sendable {
        public var dayStart: Int
        public var items: [Span]
        public var focus: Int
        public init(dayStart: Int, items: [Span], focus: Int) { self.dayStart = dayStart; self.items = items; self.focus = focus }
    }

    public struct StackDay: Equatable, Sendable {
        public var label: String
        public var values: [Double]
        public init(label: String, values: [Double]) { self.label = label; self.values = values }
    }

    public struct StackDays: Equatable, Sendable {
        public var categories: [String]
        public var days: [StackDay]
        /// hours、minutes 或别的单位名。
        public var unit: String
        public var highlight: Int
        public init(categories: [String], days: [StackDay], unit: String, highlight: Int) { self.categories = categories; self.days = days; self.unit = unit; self.highlight = highlight }
    }

    public struct Stairs: Equatable, Sendable {
        public struct Level: Equatable, Sendable {
            public var key: String
            public var name: String
            public init(key: String, name: String) { self.key = key; self.name = name }
        }
        public struct Step: Equatable, Sendable {
            public var level: Int
            /// 从开始算第几分钟。
            public var at: Int
            public init(level: Int, at: Int) { self.level = level; self.at = at }
        }
        /// 一天里第几分钟开始；length 是一共多少分钟（可以跨过零点）。
        public var start: Int
        public var length: Int
        public var levels: [Level]
        public var steps: [Step]
        public var subline: String
        public init(start: Int, length: Int, levels: [Level], steps: [Step], subline: String) {
            self.start = start; self.length = length; self.levels = levels; self.steps = steps; self.subline = subline
        }
        /// 第几分钟在哪一档。
        public func level(at minute: Int) -> Int { steps.last { $0.at <= minute }?.level ?? steps.first?.level ?? 0 }
    }

    public struct Range: Equatable, Sendable {
        public var label: String
        public var low: Double
        public var high: Double
        public init(label: String, low: Double, high: Double) { self.label = label; self.low = low; self.high = high }
    }

    public struct Ranges: Equatable, Sendable {
        public var items: [Range]
        public var axisLabels: [String]
        public var highlight: Int?
        public var highlightTag: String?
        public init(items: [Range], axisLabels: [String], highlight: Int? = nil, highlightTag: String? = nil) {
            self.items = items; self.axisLabels = axisLabels; self.highlight = highlight; self.highlightTag = highlightTag
        }
    }

    public struct Bands: Equatable, Sendable {
        public var items: [Range]
        public var unit: String
        public init(items: [Range], unit: String) { self.items = items; self.unit = unit }
    }

    public struct DualPoint: Equatable, Sendable {
        public var label: String
        public var bar: Double
        public var line: Double
        public init(label: String, bar: Double, line: Double) { self.label = label; self.bar = bar; self.line = line }
    }

    public struct Dual: Equatable, Sendable {
        public var items: [DualPoint]
        public var barName: String
        public var lineName: String
        public var barUnit: String
        public var lineUnit: String
        public var highlight: Int
        public init(items: [DualPoint], barName: String, lineName: String, barUnit: String, lineUnit: String, highlight: Int) {
            self.items = items; self.barName = barName; self.lineName = lineName; self.barUnit = barUnit; self.lineUnit = lineUnit; self.highlight = highlight
        }
    }

    public struct Bin: Equatable, Sendable {
        public var low: Double
        public var high: Double
        public var count: Int
        public init(low: Double, high: Double, count: Int) { self.low = low; self.high = high; self.count = count }
    }

    public struct Histogram: Equatable, Sendable {
        public var bins: [Bin]
        public var unit: String
        public var countUnit: String
        public var markerBin: Int
        public var markerText: String
        public var markerDetail: String?
        public init(bins: [Bin], unit: String, countUnit: String, markerBin: Int, markerText: String, markerDetail: String? = nil) {
            self.bins = bins; self.unit = unit; self.countUnit = countUnit; self.markerBin = markerBin; self.markerText = markerText; self.markerDetail = markerDetail
        }
    }

    public struct SleepBar: Equatable, Sendable {
        public enum Level: String, Equatable, Sendable { case low, mid, high, mark }
        public struct Segment: Equatable, Sendable {
            public var level: Level
            public var minutes: Int
            public init(level: Level, minutes: Int) { self.level = level; self.minutes = minutes }
        }
        public var start: Int
        public var end: Int
        public var segments: [Segment]
        public var levelNames: [Level: String]
        public var markName: String?
        public init(start: Int, end: Int, segments: [Segment], levelNames: [Level: String], markName: String? = nil) {
            self.start = start; self.end = end; self.segments = segments; self.levelNames = levelNames; self.markName = markName
        }
        public var length: Int { max(segments.map(\.minutes).reduce(0, +), 1) }
    }

    public struct Tile: Equatable, Sendable {
        public var label: String
        public var share: Double
        public var change: Double
        public var changeText: String?
        public var detail: String
        public init(label: String, share: Double, change: Double, changeText: String? = nil, detail: String) {
            self.label = label; self.share = share; self.change = change; self.changeText = changeText; self.detail = detail
        }
    }

    public struct Venn: Equatable, Sendable {
        public var leftName: String
        public var rightName: String
        public var bothCount: Int
        public var leftDetail: String
        public var rightDetail: String
        public var bothDetail: String
        public init(leftName: String, rightName: String, bothCount: Int, leftDetail: String, rightDetail: String, bothDetail: String) {
            self.leftName = leftName; self.rightName = rightName; self.bothCount = bothCount
            self.leftDetail = leftDetail; self.rightDetail = rightDetail; self.bothDetail = bothDetail
        }
    }

    public struct Heatmap: Equatable, Sendable {
        /// 最近 25 周，从最早那周的周日排起，一列一周；最后一列到今天为止，今天以后是 nil。
        public var weeks: [[Double?]]
        public var dates: [[Date?]]
        public var unit: String
        public var verb: String
        public var caption: String?
        public init(weeks: [[Double?]], dates: [[Date?]], unit: String, verb: String, caption: String? = nil) {
            self.weeks = weeks; self.dates = dates; self.unit = unit; self.verb = verb; self.caption = caption
        }
        public var top: Double { max(weeks.flatMap { $0.compactMap { $0 } }.max() ?? 1, 1) }
    }

    public struct Dot: Equatable, Sendable {
        public var x: Double
        public var y: Double
        public var highlight: Bool
        public var detail: String
        public init(x: Double, y: Double, highlight: Bool = false, detail: String) { self.x = x; self.y = y; self.highlight = highlight; self.detail = detail }
    }

    public struct Scatter: Equatable, Sendable {
        public var points: [Dot]
        public var trend: Bool
        public init(points: [Dot], trend: Bool = true) { self.points = points; self.trend = trend }
    }

    public struct Quadrant: Equatable, Sendable {
        public var cornerLabel: String
        public var items: [Dot]
        public init(cornerLabel: String, items: [Dot]) { self.cornerLabel = cornerLabel; self.items = items }
    }

    public struct Phase: Equatable, Sendable {
        public var label: String
        public var startDay: Int
        public var endDay: Int
        public var red: Bool
        public var detail: String
        public init(label: String, startDay: Int, endDay: Int, red: Bool, detail: String) {
            self.label = label; self.startDay = startDay; self.endDay = endDay; self.red = red; self.detail = detail
        }
    }

    public struct Cycle: Equatable, Sendable {
        public var length: Int
        public var today: Int
        public var todayDetail: String?
        public var phases: [Phase]
        public init(length: Int, today: Int, todayDetail: String? = nil, phases: [Phase]) { self.length = length; self.today = today; self.todayDetail = todayDetail; self.phases = phases }
    }
}
