import Foundation

// 第二批样子的数据（CardForm.Body 里后加的那几种）。字段名照 forms.json，通用不带场景词。

extension CardForm {
    /// 有图的样子（照片、封面、物件、地图、短片、节目）：图是主角，卡面只放图和一句话，内容在详情里。
    public var isVisual: Bool {
        switch body {
        case .photo, .entry, .cutout, .places, .clip, .episode: true
        default: false
        }
    }

    /// 样子自己就画图（照片、封面、拼贴、短片、对阵的标志）：卡上的图已经在里面，不再拿去做底。
    public var usesOwnImage: Bool {
        switch body {
        case .photo, .entry, .clip, .places: true
        case .more(let more):
            switch more {
            case .collage, .faceoff: true
            default: false
            }
        default: false
        }
    }

    public struct Line: Equatable, Sendable {
        public var series: [Double]
        public var unit: String
        /// 每一期的名字（拖到那一点时左下角说）。
        public var labels: [String]
        /// 1.3.1 的目标线（一个数）。
        public var target: Double?
        /// 1.3.2 的计划线（和 series 一样长）。
        public var plan: [Double]
        public init(series: [Double], unit: String, labels: [String], target: Double? = nil, plan: [Double] = []) {
            self.series = series
            self.unit = unit
            self.labels = labels
            self.target = target
            self.plan = plan
        }
    }

    public struct Meter: Equatable, Sendable {
        public var label: String
        public var value: Double
        /// 子弹图的上限、环的目标、哑铃的「之前」（after 是 value）。
        public var reference: Double
        public var unit: String?
        public var detail: String?
        public init(label: String, value: Double, reference: Double, unit: String? = nil, detail: String? = nil) {
            self.label = label
            self.value = value
            self.reference = reference
            self.unit = unit
            self.detail = detail
        }
    }

    public struct Meters: Equatable, Sendable {
        public var items: [Meter]
        public var highlight: Int?
        /// 哑铃两端的名字（「去年」「今年」）。
        public var beforeLabel: String?
        public var afterLabel: String?
        public init(items: [Meter], highlight: Int? = nil, beforeLabel: String? = nil, afterLabel: String? = nil) {
            self.items = items
            self.highlight = highlight
            self.beforeLabel = beforeLabel
            self.afterLabel = afterLabel
        }
    }

    public struct Slice: Equatable, Sendable {
        public var label: String
        /// 占比，加起来 100。
        public var share: Double
        public var valueText: String
        public var detail: String?
        public init(label: String, share: Double, valueText: String, detail: String? = nil) {
            self.label = label
            self.share = share
            self.valueText = valueText
            self.detail = detail
        }
    }

    public struct Donut: Equatable, Sendable {
        public var totalText: String
        public var slices: [Slice]
        public init(totalText: String, slices: [Slice]) {
            self.totalText = totalText
            self.slices = slices
        }
    }

    public struct Tag: Equatable, Sendable {
        public var text: String
        /// 排名的分数；关键词没有。
        public var score: String?
        public var detail: String
        public init(text: String, score: String? = nil, detail: String) {
            self.text = text
            self.score = score
            self.detail = detail
        }
    }

    public struct Tags: Equatable, Sendable {
        public var items: [Tag]
        public var highlight: Int?
        public init(items: [Tag], highlight: Int? = nil) {
            self.items = items
            self.highlight = highlight
        }
    }

    public struct Stage: Equatable, Sendable {
        public enum State: String, Equatable, Sendable { case done, now, todo }
        public var name: String
        public var state: State
        public var detail: String?
        public init(name: String, state: State, detail: String? = nil) {
            self.name = name
            self.state = state
            self.detail = detail
        }
    }

    public struct ItemGroup: Equatable, Sendable {
        public var name: String
        public var items: [TodoItem]
        public init(name: String, items: [TodoItem]) {
            self.name = name
            self.items = items
        }
    }

    public struct Choice: Equatable, Sendable {
        public var options: [String]
        public var answer: Int
        public var rightText: String?
        public var wrongText: String?
        public init(options: [String], answer: Int, rightText: String? = nil, wrongText: String? = nil) {
            self.options = options
            self.answer = answer
            self.rightText = rightText
            self.wrongText = wrongText
        }
    }

    public struct Countdown: Equatable, Sendable {
        public var target: Date
        public var backTitle: String
        public var backNote: String?
        public var dateText: String?
        public init(target: Date, backTitle: String, backNote: String? = nil, dateText: String? = nil) {
            self.target = target
            self.backTitle = backTitle
            self.backNote = backNote
            self.dateText = dateText
        }

        /// 离那天还有几天（按日历日算，当天是 0）。
        public func days(from now: Date, calendar: Calendar = .current) -> Int {
            calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: target)).day ?? 0
        }
    }

    public struct Sky: Equatable, Sendable {
        public enum Icon: String, Equatable, Sendable { case sun, cloud, rain, snow, wind, fog, moon }
        public var value: String
        public var icon: Icon
        public var text: String
        public var range: String?
        public init(value: String, icon: Icon, text: String, range: String? = nil) {
            self.value = value
            self.icon = icon
            self.text = text
            self.range = range
        }
    }

    public struct Weather: Equatable, Sendable {
        public var today: Sky
        public var tomorrow: Sky?
        public init(today: Sky, tomorrow: Sky? = nil) {
            self.today = today
            self.tomorrow = tomorrow
        }
    }

    public struct Cell: Equatable, Sendable {
        public var glyph: String
        public var detail: String?
        public init(glyph: String, detail: String? = nil) {
            self.glyph = glyph
            self.detail = detail
        }
    }

    public struct Table: Equatable, Sendable {
        public var columns: [String]
        public var rows: [[Cell]]
        public var rowNames: [String]
        public var highlightColumn: Int?
        public init(columns: [String], rows: [[Cell]], rowNames: [String] = [], highlightColumn: Int? = nil) {
            self.columns = columns
            self.rows = rows
            self.rowNames = rowNames
            self.highlightColumn = highlightColumn
        }
    }

    public struct Mini: Equatable, Sendable {
        public var label: String
        /// 1.2.4 的小走势；1.2.7 没有。
        public var series: [Double]
        /// 右边的数（1.2.7 的价钱）。
        public var value: String?
        /// 变化（「+4.2%」）；1.2.7 点了换成另一种写法（涨跌额）。
        public var change: String
        public var alternate: String?
        public var detail: String?
        public init(label: String, series: [Double] = [], value: String? = nil, change: String, alternate: String? = nil, detail: String? = nil) {
            self.label = label
            self.series = series
            self.value = value
            self.change = change
            self.alternate = alternate
            self.detail = detail
        }

        /// 涨还是跌：看变化是不是负的。
        public var falling: Bool { change.trimmingCharacters(in: .whitespaces).hasPrefix("-") || change.hasPrefix("−") }
    }

    public struct Minis: Equatable, Sendable {
        public var items: [Mini]
        public var highlight: Int?
        /// 1.2.7 切到涨跌额时左下角那句。
        public var alternateNote: String?
        public init(items: [Mini], highlight: Int? = nil, alternateNote: String? = nil) {
            self.items = items
            self.highlight = highlight
            self.alternateNote = alternateNote
        }
    }
}
