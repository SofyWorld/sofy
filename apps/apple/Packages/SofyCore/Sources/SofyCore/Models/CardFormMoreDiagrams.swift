import Foundation

// 第六批：关系、结构和会动的样子（CardForm.More 里的 wave…breath），字段名照 forms.json。

extension CardForm {
    public struct Wave: Equatable, Sendable {
        public var samples: [Double]
        public var reading: Double
        public var readingText: String
        public var playbackReadings: [Double]
        public init(samples: [Double], reading: Double, readingText: String, playbackReadings: [Double] = []) {
            self.samples = samples; self.reading = reading; self.readingText = readingText; self.playbackReadings = playbackReadings
        }
    }

    public struct StandingRow: Equatable, Sendable {
        public var rank: Int
        public var name: String
        public var value: Double
        public var isMe: Bool
        public var detail: String
        public init(rank: Int, name: String, value: Double, isMe: Bool, detail: String) { self.rank = rank; self.name = name; self.value = value; self.isMe = isMe; self.detail = detail }
    }

    public struct RangeSpan: Equatable, Sendable {
        public var caption: String
        public var low: Double
        public var high: Double
        public var lowText: String
        public var highText: String
        public var note: String
        public init(caption: String, low: Double, high: Double, lowText: String, highText: String, note: String) {
            self.caption = caption; self.low = low; self.high = high; self.lowText = lowText; self.highText = highText; self.note = note
        }
    }

    public struct RangeBar: Equatable, Sendable {
        public var name: String
        public var current: String
        public var value: Double
        public var ranges: [RangeSpan]
        public init(name: String, current: String, value: Double, ranges: [RangeSpan]) { self.name = name; self.current = current; self.value = value; self.ranges = ranges }
        /// 当前值在第 i 个时段里的位置（0...1）。
        public func position(_ index: Int) -> Double {
            let span = ranges[index]
            return span.high > span.low ? min(max((value - span.low) / (span.high - span.low), 0), 1) : 0
        }
    }

    public struct Node: Equatable, Sendable {
        public var key: String
        public var label: String
        public var detail: String
        public var highlight: Bool
        public init(key: String = "", label: String, detail: String, highlight: Bool = false) { self.key = key; self.label = label; self.detail = detail; self.highlight = highlight }
    }

    public struct Tree: Equatable, Sendable {
        public var root: Node
        public var children: [Node]
        public var expand: Int
        public var grandchildren: [Node]
        public init(root: Node, children: [Node], expand: Int, grandchildren: [Node]) { self.root = root; self.children = children; self.expand = expand; self.grandchildren = grandchildren }
    }

    public struct Semi: Equatable, Sendable {
        public var top: String
        public var bottom: String
        public var topWins: Bool
        public var detail: String
        public init(top: String, bottom: String, topWins: Bool, detail: String) { self.top = top; self.bottom = bottom; self.topWins = topWins; self.detail = detail }
        public var winner: String { topWins ? top : bottom }
    }

    public struct Bracket: Equatable, Sendable {
        public var semis: [Semi]
        public var finalistDetails: [String]
        public var score: String
        public var scoreDetail: String
        public init(semis: [Semi], finalistDetails: [String], score: String, scoreDetail: String) {
            self.semis = semis; self.finalistDetails = finalistDetails; self.score = score; self.scoreDetail = scoreDetail
        }
    }

    public struct Portion: Equatable, Sendable {
        public var key: String
        public var group: String
        public var label: String
        public var share: Double
        public var detail: String
        public var highlight: Bool
        public init(key: String = "", group: String = "", label: String, share: Double, detail: String, highlight: Bool = false) {
            self.key = key; self.group = group; self.label = label; self.share = share; self.detail = detail; self.highlight = highlight
        }
    }

    public struct Sunburst: Equatable, Sendable {
        public var groups: [Portion]
        public var parts: [Portion]
        public var legend: [String]
        public init(groups: [Portion], parts: [Portion], legend: [String]) { self.groups = groups; self.parts = parts; self.legend = legend }
    }

    public struct Link: Equatable, Sendable {
        public var from: String
        public var to: String
        public var hot: Bool
        public init(from: String, to: String, hot: Bool = false) { self.from = from; self.to = to; self.hot = hot }
    }

    public struct Network: Equatable, Sendable {
        public var center: Node
        public var nodes: [Node]
        public var links: [Link]
        public init(center: Node, nodes: [Node], links: [Link]) { self.center = center; self.nodes = nodes; self.links = links }
    }

    public struct Chain: Equatable, Sendable {
        public var steps: [Node]
        public var loop: Bool
        public init(steps: [Node], loop: Bool = true) { self.steps = steps; self.loop = loop }
    }

    public struct Flow: Equatable, Sendable {
        public var from: String
        public var to: String
        public var value: Double
        public init(from: String, to: String, value: Double) { self.from = from; self.to = to; self.value = value }
    }

    public struct Sankey: Equatable, Sendable {
        public var sources: [Portion]
        public var targets: [Portion]
        public var flows: [Flow]
        public init(sources: [Portion], targets: [Portion], flows: [Flow]) { self.sources = sources; self.targets = targets; self.flows = flows }
    }

    public struct District: Equatable, Sendable {
        public var row: Int
        public var col: Int
        public var label: String
        public var value: Double
        public var detail: String
        public var highlight: Bool
        public init(row: Int, col: Int, label: String, value: Double, detail: String, highlight: Bool = false) {
            self.row = row; self.col = col; self.label = label; self.value = value; self.detail = detail; self.highlight = highlight
        }
    }

    public struct Route: Equatable, Sendable {
        public var subline: String
        public var leaveAt: String
        public var handoff: Handoff
        public init(subline: String, leaveAt: String, handoff: Handoff) { self.subline = subline; self.leaveAt = leaveAt; self.handoff = handoff }
    }

    public struct DayView: Equatable, Sendable {
        public var title: String
        /// 一天里第几分钟。
        public var start: Int
        public var end: Int
        public var note: String
        public init(title: String, start: Int, end: Int, note: String) { self.title = title; self.start = start; self.end = end; self.note = note }
    }

    public struct DayClock: Equatable, Sendable {
        public var startLabel: String
        public var endLabel: String
        public var views: [DayView]
        public init(startLabel: String, endLabel: String, views: [DayView]) { self.startLabel = startLabel; self.endLabel = endLabel; self.views = views }
    }

    public struct Utterance: Equatable, Sendable {
        public var mine: Bool
        public var text: String
        public var audio: String?
        public init(mine: Bool, text: String, audio: String? = nil) { self.mine = mine; self.text = text; self.audio = audio }
    }

    public struct Dialogue: Equatable, Sendable {
        public var lines: [Utterance]
        public var audio: String?
        public init(lines: [Utterance], audio: String? = nil) { self.lines = lines; self.audio = audio }
    }

    public struct Mindmap: Equatable, Sendable {
        public var center: String
        public var branches: [Node]
        public init(center: String, branches: [Node]) { self.center = center; self.branches = branches }
    }

    public struct Direction: Equatable, Sendable {
        public var toward: String
        public var minutes: Int
        public init(toward: String, minutes: Int) { self.toward = toward; self.minutes = minutes }
    }

    public struct LineStrip: Equatable, Sendable {
        public var line: String
        public var lineSuffix: String
        public var directions: [Direction]
        public var stations: [String]
        public var here: Int
        public init(line: String, lineSuffix: String, directions: [Direction], stations: [String], here: Int) {
            self.line = line; self.lineSuffix = lineSuffix; self.directions = directions; self.stations = stations; self.here = here
        }
    }

    public struct HourWeather: Equatable, Sendable {
        public var hour: Int
        public var icon: String
        public var value: Double
        public var mark: Bool
        public init(hour: Int, icon: String, value: Double, mark: Bool = false) { self.hour = hour; self.icon = icon; self.value = value; self.mark = mark }
    }

    public struct WeatherStrip: Equatable, Sendable {
        public var hours: [HourWeather]
        public var valueUnit: String
        public var handoff: Handoff?
        public init(hours: [HourWeather], valueUnit: String = "°", handoff: Handoff? = nil) { self.hours = hours; self.valueUnit = valueUnit; self.handoff = handoff }
    }

    public struct Goal: Equatable, Sendable {
        /// 在时间轴上的位置（0...1）。
        public var at: Double
        public var text: String
        public var home: Bool
        public init(at: Double, text: String, home: Bool) { self.at = at; self.text = text; self.home = home }
    }

    public struct Score: Equatable, Sendable {
        public var home: String
        public var away: String
        public var homeScore: Int
        public var awayScore: Int
        public var clock: String
        public var progress: Double
        public var events: [Goal]
        public var handoff: Handoff?
        public init(home: String, away: String, homeScore: Int, awayScore: Int, clock: String, progress: Double, events: [Goal], handoff: Handoff? = nil) {
            self.home = home; self.away = away; self.homeScore = homeScore; self.awayScore = awayScore
            self.clock = clock; self.progress = progress; self.events = events; self.handoff = handoff
        }
    }

    public struct Breath: Equatable, Sendable {
        public var rounds: Int
        public var inhale: Int
        public var hold: Int
        public var exhale: Int
        public var idleText: String
        public init(rounds: Int, inhale: Int, hold: Int, exhale: Int, idleText: String) {
            self.rounds = rounds; self.inhale = inhale; self.hold = hold; self.exhale = exhale; self.idleText = idleText
        }
        public var roundSeconds: Int { inhale + hold + exhale }
    }
}
