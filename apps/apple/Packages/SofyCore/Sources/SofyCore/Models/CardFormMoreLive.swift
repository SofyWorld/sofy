import Foundation

// 第九批（最后一批）：视频、直播、地图和长音频类的样子（CardForm.More 里的 photoMap…videoSteps），字段名照 forms.json。

extension CardForm {
    public struct GeoPhoto: Equatable, Sendable {
        public var image: String
        public var place: Coordinate
        public var note: String
        public init(image: String, place: Coordinate, note: String) { self.image = image; self.place = place; self.note = note }
    }

    public struct PhotoMap: Equatable, Sendable {
        public var center: Coordinate
        public var photos: [GeoPhoto]
        public var highlight: Int
        public init(center: Coordinate, photos: [GeoPhoto], highlight: Int) { self.center = center; self.photos = photos; self.highlight = highlight }
    }

    public struct Loop: Equatable, Sendable {
        public var media: Sound
        public var poster: String
        public var followSeconds: Int
        public init(media: Sound, poster: String, followSeconds: Int) { self.media = media; self.poster = poster; self.followSeconds = followSeconds }
    }

    public struct LiveMatch: Equatable, Sendable {
        public var poster: String
        public var score: String?
        public var elapsed: Int?
        public var elapsedMax: Int
        public var handoff: Handoff
        /// 压在大比分下面的一行（title.text）。
        public var headline: String?
        public init(poster: String, score: String? = nil, elapsed: Int? = nil, elapsedMax: Int = 90, handoff: Handoff, headline: String? = nil) {
            self.headline = headline; self.poster = poster; self.score = score; self.elapsed = elapsed; self.elapsedMax = elapsedMax; self.handoff = handoff
        }
    }

    public struct Chapter: Equatable, Sendable {
        public var name: String
        public var start: Double
        /// 0...1。
        public var progress: Double
        public init(name: String, start: Double, progress: Double) { self.name = name; self.start = start; self.progress = progress }
    }

    public struct Course: Equatable, Sendable {
        public var media: Sound
        public var poster: String
        public var chapters: [Chapter]
        public var current: Int
        public var lead: String
        public init(media: Sound, poster: String, chapters: [Chapter], current: Int, lead: String) {
            self.media = media; self.poster = poster; self.chapters = chapters; self.current = current; self.lead = lead
        }
        /// 第 i 章的结束（下一章的开始，最后一章到总时长）。
        public func end(_ index: Int) -> Double { index + 1 < chapters.count ? chapters[index + 1].start : media.duration }
        /// 上次看到的地方：当前章开始加看过的那部分。
        public var resume: Double {
            guard chapters.indices.contains(current) else { return 0 }
            let chapter = chapters[current]
            return chapter.start + (end(current) - chapter.start) * chapter.progress
        }
        public func chapter(at second: Double) -> Int { chapters.lastIndex { $0.start <= second } ?? 0 }
    }

    public struct VideoClip: Equatable, Sendable {
        public var media: Sound
        public var thumb: String
        public var note: String
        public init(media: Sound, thumb: String, note: String) { self.media = media; self.thumb = thumb; self.note = note }
    }

    public struct Series: Equatable, Sendable {
        public var total: Int
        public var current: Int
        public var handoff: Handoff
        public init(total: Int, current: Int, handoff: Handoff) { self.total = total; self.current = current; self.handoff = handoff }
    }

    public struct TimeMark: Equatable, Sendable {
        public var at: Double
        public var text: String
        public init(at: Double, text: String) { self.at = at; self.text = text }
    }

    public struct DualVideo: Equatable, Sendable {
        public var reference: Sound
        public var referencePoster: String
        public var mine: Sound
        public var minePoster: String
        public var referenceTag: String?
        public var mineTag: String?
        public var marks: [TimeMark]
        public init(reference: Sound, referencePoster: String, mine: Sound, minePoster: String, referenceTag: String? = nil, mineTag: String? = nil, marks: [TimeMark]) {
            self.reference = reference; self.referencePoster = referencePoster; self.mine = mine; self.minePoster = minePoster
            self.referenceTag = referenceTag; self.mineTag = mineTag; self.marks = marks
        }
    }

    public struct LiveAudio: Equatable, Sendable {
        public var photo: String
        public var scoreText: String
        public var liveText: String?
        public var startedAt: Date
        public var maxMinutes: Int?
        public var stream: String
        public init(photo: String, scoreText: String, liveText: String? = nil, startedAt: Date, maxMinutes: Int? = nil, stream: String) {
            self.photo = photo; self.scoreText = scoreText; self.liveText = liveText; self.startedAt = startedAt; self.maxMinutes = maxMinutes; self.stream = stream
        }
        /// 现在是第几分钟（按真实时间走，封顶）。
        public func minute(at now: Date) -> Int {
            let elapsed = max(Int(now.timeIntervalSince(startedAt) / 60) + 1, 1)
            return maxMinutes.map { min(elapsed, $0) } ?? elapsed
        }
    }

    public struct Ambient: Equatable, Sendable {
        public var sound: String
        public var photo: String?
        public var timerOptions: [Int]
        public var timerNote: String?
        public init(sound: String, photo: String? = nil, timerOptions: [Int], timerNote: String? = nil) { self.sound = sound; self.photo = photo; self.timerOptions = timerOptions; self.timerNote = timerNote }
    }

    public struct Track: Equatable, Sendable {
        public var bpm: Int
        public var level: Double
        public init(bpm: Int, level: Double) { self.bpm = bpm; self.level = level }
    }

    public struct Playlist: Equatable, Sendable {
        public var tracks: [Track]
        public var phases: [String]
        public var handoff: Handoff
        public init(tracks: [Track], phases: [String], handoff: Handoff) { self.tracks = tracks; self.phases = phases; self.handoff = handoff }
    }

    public struct Audiobook: Equatable, Sendable {
        public var chapterCount: Int
        public var doneCount: Int
        public var current: Int
        public var currentProgress: Double
        public var remainingSec: Int?
        public var audio: Sound
        public init(chapterCount: Int, doneCount: Int, current: Int, currentProgress: Double, remainingSec: Int? = nil, audio: Sound) {
            self.chapterCount = chapterCount; self.doneCount = doneCount; self.current = current; self.currentProgress = currentProgress; self.remainingSec = remainingSec; self.audio = audio
        }
    }

    public struct Pronounce: Equatable, Sendable {
        public var reference: Sound
        public var referenceWave: [Double]
        public var userWave: [Double]
        public var mismatch: ClosedRange<Int>
        public var rowLabels: [String]
        public init(reference: Sound, referenceWave: [Double], userWave: [Double], mismatch: ClosedRange<Int>, rowLabels: [String]) {
            self.reference = reference; self.referenceWave = referenceWave; self.userWave = userWave; self.mismatch = mismatch; self.rowLabels = rowLabels
        }
    }

    public struct Tracker: Equatable, Sendable {
        public var route: [Coordinate]
        public var dest: Coordinate?
        public var mover: Coordinate
        public var distanceText: String
        public init(route: [Coordinate], dest: Coordinate?, mover: Coordinate, distanceText: String) { self.route = route; self.dest = dest; self.mover = mover; self.distanceText = distanceText }
    }

    public struct Appointment: Equatable, Sendable {
        public var weekday: String
        public var day: Int
        public var event: String
        public var timeRange: String
        public var route: [Coordinate]
        public var dest: Coordinate
        public var place: String
        public init(weekday: String, day: Int, event: String, timeRange: String, route: [Coordinate], dest: Coordinate, place: String) {
            self.weekday = weekday; self.day = day; self.event = event; self.timeRange = timeRange; self.route = route; self.dest = dest; self.place = place
        }
    }

    public struct TravelMode: Equatable, Sendable {
        public enum Kind: String, Equatable, Sendable { case walk, bike, taxi }
        public var kind: Kind
        public var minutes: Int
        public var route: [Coordinate]
        public init(kind: Kind, minutes: Int, route: [Coordinate]) { self.kind = kind; self.minutes = minutes; self.route = route }
    }

    public struct Locate: Equatable, Sendable {
        public var place: String
        public var dest: Coordinate
        public var modes: [TravelMode]
        public init(place: String, dest: Coordinate, modes: [TravelMode]) { self.place = place; self.dest = dest; self.modes = modes }
    }

    public struct Workout: Equatable, Sendable {
        public var route: [Coordinate]
        public var stats: [Fact]
        public var segments: [Fact]
        public init(route: [Coordinate], stats: [Fact], segments: [Fact]) { self.route = route; self.stats = stats; self.segments = segments }
    }

    public struct VideoCurve: Equatable, Sendable {
        public var video: Sound
        public var points: [Pin]
        public var segmentName: String
        public var start: Int
        public init(video: Sound, points: [Pin], segmentName: String, start: Int) { self.video = video; self.points = points; self.segmentName = segmentName; self.start = start }
    }

    public struct VideoStep: Equatable, Sendable {
        public var video: Sound
        public var name: String
        public var tip: String
        public init(video: Sound, name: String, tip: String) { self.video = video; self.name = name; self.tip = tip }
    }

    public struct VideoSteps: Equatable, Sendable {
        public var steps: [VideoStep]
        public var highlight: Int
        public init(steps: [VideoStep], highlight: Int) { self.steps = steps; self.highlight = highlight }
    }
}
