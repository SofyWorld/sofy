import Foundation

// 第八批：图文和声音类的样子（CardForm.More 里的 cornerTimer…karaoke），字段名照 forms.json。

extension CardForm {
    /// 一段声音：地址和时长（秒）。
    public struct Sound: Equatable, Sendable {
        public var url: String
        public var duration: Double
        public init(url: String, duration: Double) { self.url = url; self.duration = duration }
    }

    /// 一句带时间的话（字幕、语音分句）。
    public struct Timed: Equatable, Sendable {
        public var text: String
        public var start: Double
        public init(text: String, start: Double) { self.text = text; self.start = start }
    }

    /// 图上一点（百分比坐标）。
    public struct Pin: Equatable, Sendable {
        public var x: Double
        public var y: Double
        public var text: String
        public var more: String?
        public init(x: Double, y: Double, text: String, more: String? = nil) { self.x = x; self.y = y; self.text = text; self.more = more }
    }

    public struct CornerTimer: Equatable, Sendable {
        public var image: String
        public var seconds: Int
        public var unit: String
        public var rounds: Int
        public var cue: String
        public init(image: String, seconds: Int, unit: String, rounds: Int, cue: String) {
            self.image = image; self.seconds = seconds; self.unit = unit; self.rounds = rounds; self.cue = cue
        }
    }

    public struct Cue: Equatable, Sendable {
        /// 剩多少秒时换到这一句。
        public var at: Int
        public var point: Int
        public var text: String
        public init(at: Int, point: Int, text: String) { self.at = at; self.point = point; self.text = text }
    }

    public struct Hotspots: Equatable, Sendable {
        public var image: String
        public var points: [Pin]
        public var seconds: Int?
        public var cues: [Cue]
        public init(image: String, points: [Pin], seconds: Int? = nil, cues: [Cue] = []) { self.image = image; self.points = points; self.seconds = seconds; self.cues = cues }
        /// 还剩 left 秒时该在哪一句（cues 按 at 从大到小）。
        public func cue(left: Int) -> Cue? { cues.sorted { $0.at > $1.at }.last { $0.at >= left } }
    }

    public struct ZoomDetails: Equatable, Sendable {
        public var image: String
        public var details: [Pin]
        public init(image: String, details: [Pin]) { self.image = image; self.details = details }
    }

    public struct VersusItem: Equatable, Sendable {
        public var image: String
        public var tag: String
        public var specs: [String]
        public var why: String
        public init(image: String, tag: String, specs: [String], why: String) { self.image = image; self.tag = tag; self.specs = specs; self.why = why }
    }

    public struct Versus: Equatable, Sendable {
        public var items: [VersusItem]
        public var highlight: Int
        public init(items: [VersusItem], highlight: Int) { self.items = items; self.highlight = highlight }
    }

    public struct QuizOption: Equatable, Sendable {
        public var text: String
        public var correct: Bool
        public init(text: String, correct: Bool) { self.text = text; self.correct = correct }
    }

    public struct PhotoQuiz: Equatable, Sendable {
        public var options: [QuizOption]
        public var rightTitle: String
        public var rightLabel: String
        public var wrongHint: String
        public init(options: [QuizOption], rightTitle: String, rightLabel: String, wrongHint: String) {
            self.options = options; self.rightTitle = rightTitle; self.rightLabel = rightLabel; self.wrongHint = wrongHint
        }
    }

    public struct Stop: Equatable, Sendable {
        public var time: String
        public var image: String
        public var text: String
        public var next: String
        public var done: Bool
        public init(time: String, image: String, text: String, next: String, done: Bool) { self.time = time; self.image = image; self.text = text; self.next = next; self.done = done }
    }

    public struct Itinerary: Equatable, Sendable {
        public var stops: [Stop]
        public var allDone: String?
        public init(stops: [Stop], allDone: String? = nil) { self.stops = stops; self.allDone = allDone }
    }

    public struct FloorPlan: Equatable, Sendable {
        public var photo: String
        public var pins: [Pin]
        public var highlight: Int
        public init(photo: String, pins: [Pin], highlight: Int) { self.photo = photo; self.pins = pins; self.highlight = highlight }
    }

    public struct Post: Equatable, Sendable {
        public var avatar: String
        public var name: String
        public var ago: String
        public var text: String
        public var photos: [String]
        public var postId: String
        public init(avatar: String, name: String, ago: String, text: String, photos: [String], postId: String) {
            self.avatar = avatar; self.name = name; self.ago = ago; self.text = text; self.photos = photos; self.postId = postId
        }
    }

    public struct OrderStep: Equatable, Sendable {
        public var text: String
        public var place: String?
        public var done: Bool
        public init(text: String, place: String? = nil, done: Bool) { self.text = text; self.place = place; self.done = done }
    }

    public struct Order: Equatable, Sendable {
        public var image: String
        public var item: String
        public var detail: String
        public var status: String
        public var steps: [OrderStep]
        public init(image: String, item: String, detail: String, status: String, steps: [OrderStep]) {
            self.image = image; self.item = item; self.detail = detail; self.status = status; self.steps = steps
        }
    }

    public struct Ride: Equatable, Sendable {
        public var plate: String
        public var vehicle: String
        public var image: String?
        public var driver: String?
        public init(plate: String, vehicle: String, image: String? = nil, driver: String? = nil) { self.plate = plate; self.vehicle = vehicle; self.image = image; self.driver = driver }
    }

    public struct PriceTrend: Equatable, Sendable {
        public var image: String
        public var series: [Double]
        public var handoff: Handoff?
        public init(image: String, series: [Double], handoff: Handoff? = nil) { self.image = image; self.series = series; self.handoff = handoff }
    }

    public struct NowPlaying: Equatable, Sendable {
        public var cover: String
        public var position: String
        public var name: String
        public var remaining: String
        public var progress: Double
        public init(cover: String, position: String, name: String, remaining: String, progress: Double) {
            self.cover = cover; self.position = position; self.name = name; self.remaining = remaining; self.progress = progress
        }
    }

    public struct Speaker: Equatable, Sendable {
        public var avatar: String
        public var name: String
        public var quote: String
        public init(avatar: String, name: String, quote: String) { self.avatar = avatar; self.name = name; self.quote = quote }
    }

    public struct Speakers: Equatable, Sendable {
        public var speakers: [Speaker]
        public var speaking: Int
        public init(speakers: [Speaker], speaking: Int) { self.speakers = speakers; self.speaking = speaking }
    }

    public struct Translation: Equatable, Sendable {
        public var source: String
        public var target: String
        public var reading: String?
        public var lang: String
        public init(source: String, target: String, reading: String? = nil, lang: String) { self.source = source; self.target = target; self.reading = reading; self.lang = lang }
    }

    public struct ShortSound: Equatable, Sendable {
        public var word: String
        public var subline: String?
        public var audio: Sound
        public var waveform: [Double]
        public var syllables: [String]
        public init(word: String, subline: String? = nil, audio: Sound, waveform: [Double], syllables: [String] = []) {
            self.word = word; self.subline = subline; self.audio = audio; self.waveform = waveform; self.syllables = syllables
        }
    }

    public struct VoiceMemo: Equatable, Sendable {
        public var audio: Sound
        public var transcript: String
        public var segments: [Timed]
        public var waveform: [Double]
        public init(audio: Sound, transcript: String, segments: [Timed], waveform: [Double]) { self.audio = audio; self.transcript = transcript; self.segments = segments; self.waveform = waveform }
    }

    public struct Karaoke: Equatable, Sendable {
        public var lines: [Timed]
        public var current: Int
        public var audio: Sound
        public init(lines: [Timed], current: Int, audio: Sound) { self.lines = lines; self.current = current; self.audio = audio }
        /// 放到第几秒时是第几句。
        public func line(at second: Double) -> Int { lines.lastIndex { $0.start <= second } ?? 0 }
    }
}

extension Array where Element == Double {
    /// 波形没给时按一段声音的时长起一个稳定的高低（同一段每次一样，不随机闪）。
    public static func placeholderWave(count: Int, seed: Double) -> [Double] {
        (0..<count).map { index in 30 + 60 * abs(sin(Double(index) * 1.7 + seed)) }
    }
}
