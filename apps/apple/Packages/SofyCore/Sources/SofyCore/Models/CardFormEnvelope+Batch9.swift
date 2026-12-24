import Foundation
import SofyWire

// 第九批（视频、直播、地图、长音频）样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch9Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "3.5.1":
            guard let lat = data["area"]?["lat"]?.number, let lng = data["area"]?["lng"]?.number else { return nil }
            let photos = data["photos"]?.array?.compactMap { item -> CardForm.GeoPhoto? in
                guard let image = item["image"]?.string, let place = coordinate(item["place"]), let note = item["note"]?.string else { return nil }
                return .init(image: image, place: place, note: note)
            } ?? []
            guard (1...5).contains(photos.count) else { return nil }
            return .photoMap(.init(center: .init(lat: lat, lng: lng), photos: photos, highlight: min(max(data["highlight"]?.int ?? 0, 0), photos.count - 1)))
        case "4.1.1":
            guard let media = sound(data["media"]), let poster = data["poster"]?.string else { return nil }
            return .loop(.init(media: media, poster: poster, followSeconds: min(seconds(data["followSeconds"]) ?? 30, 999)))
        case "4.1.3":
            guard let poster = data["poster"]?.string, let url = data["liveUrl"]?.string else { return nil }
            return .liveMatch(.init(poster: poster, score: data["score"]?.string, elapsed: data["elapsed"]?.int, elapsedMax: data["elapsedMax"]?.int ?? 90,
                                    handoff: .init(kind: .open, text: "", url: url), headline: title?["text"]?.string?.trimmed.nonEmpty))
        case "4.2.1":
            guard let media = sound(data["media"]), let poster = data["poster"]?.string, let lead = title?["text"]?.string?.split(separator: "\n").first.map(String.init) else { return nil }
            let chapters = data["chapters"]?.array?.compactMap { item -> CardForm.Chapter? in
                guard let name = item["name"]?.string else { return nil }
                return .init(name: name, start: item["start"]?.number ?? 0, progress: min(max((item["progress"]?.number ?? 0) / 100, 0), 1))
            } ?? []
            guard (2...6).contains(chapters.count) else { return nil }
            return .course(.init(media: media, poster: poster, chapters: chapters, current: min(max(data["current"]?.int ?? 0, 0), chapters.count - 1), lead: lead))
        case "4.2.2":
            let clips = data["clips"]?.array?.compactMap { item -> CardForm.VideoClip? in
                guard let media = sound(item["media"]), let thumb = item["thumb"]?.string, let note = item["note"]?.string else { return nil }
                return .init(media: media, thumb: thumb, note: note)
            } ?? []
            guard (2...5).contains(clips.count) else { return nil }
            return .clips(clips)
        case "4.2.3":
            guard let total = data["total"]?.int, total > 0, let current = data["current"]?.int, (1...total).contains(current), let url = data["resumeUrl"]?.string else { return nil }
            return .series(.init(total: min(total, 30), current: current, handoff: .init(kind: .open, text: "", url: url, doneLabel: data["doneLabel"]?.string)))
        case "4.3.1":
            guard let reference = sound(data["reference"]), let referencePoster = data["referencePoster"]?.string, let mine = sound(data["mine"]),
                  let minePoster = data["minePoster"]?.string else { return nil }
            let marks = data["mark"]?.array?.compactMap { item in item["at"]?.number.flatMap { at in item["text"]?.string.map { CardForm.TimeMark(at: at, text: $0) } } } ?? []
            return .dualVideo(.init(reference: reference, referencePoster: referencePoster, mine: mine, minePoster: minePoster,
                                    referenceTag: data["referenceTag"]?.string, mineTag: data["mineTag"]?.string, marks: marks))
        case "5.1.3":
            guard let photo = data["photo"]?.string, let score = data["scoreText"]?.string, let started = data["startedAt"]?.string.flatMap({ date($0, calendar: calendar) }),
                  let stream = data["streamUrl"]?.string else { return nil }
            return .liveAudio(.init(photo: photo, scoreText: score, liveText: data["liveText"]?.string, startedAt: started, maxMinutes: data["maxMinutes"]?.int, stream: stream))
        case "5.1.4":
            guard let sound = data["sound"]?.string else { return nil }
            let options = data["timerOptions"]?.numbers?.map { Int($0) }.filter { $0 > 0 } ?? []
            return .ambient(.init(sound: sound, photo: data["photo"]?.string, timerOptions: options.isEmpty ? [45, 60, 15, 30] : options, timerNote: data["timerNote"]?.string))
        case "5.2.1":
            let tracks = data["tracks"]?.array?.compactMap { item in item["bpm"]?.int.map { CardForm.Track(bpm: $0, level: item["level"]?.number ?? 50) } } ?? []
            guard (3...16).contains(tracks.count), let url = data["playlistUrl"]?.string else { return nil }
            return .playlist(.init(tracks: tracks, phases: data["phases"]?.array?.compactMap(\.string) ?? [], handoff: .init(kind: .open, text: "", url: url)))
        case "5.2.2":
            guard let count = data["chapterCount"]?.int, (2...40).contains(count), let done = data["doneCount"]?.int, let current = data["current"]?.int,
                  (1...count).contains(current), let audio = sound(data["audio"]) else { return nil }
            return .audiobook(.init(chapterCount: count, doneCount: min(done, count), current: current, currentProgress: min(max((data["currentProgress"]?.number ?? 0) / 100, 0), 1),
                                    remainingSec: seconds(data["remainingSec"]), audio: audio))
        case "5.3.1":
            guard let reference = sound(data["reference"]), let user = data["userWave"]?.numbers, user.count >= 4,
                  let range = data["mismatch"]?.numbers, range.count == 2 else { return nil }
            let low = min(max(Int(range[0]), 0), user.count - 1), high = min(max(Int(range[1]), low), user.count - 1)
            return .pronounce(.init(reference: reference, referenceWave: data["referenceWave"]?.numbers ?? .placeholderWave(count: user.count, seed: 1),
                                    userWave: user, mismatch: low...high, rowLabels: data["rowLabels"]?.array?.compactMap(\.string) ?? []))
        case "6.3.1":
            guard let mover = pair(data["moverPos"]), let distance = data["distanceText"]?.string else { return nil }
            return .tracker(.init(route: route(data["map"]?["route"]), dest: pair(data["map"]?["dest"]), mover: mover, distanceText: distance))
        case "6.3.2":
            guard let weekday = data["weekday"]?.string, let day = data["day"]?.int, let event = data["event"]?.string, let range = data["timeRange"]?.string,
                  let dest = pair(data["map"]?["dest"]), let place = data["place"]?.string else { return nil }
            return .appointment(.init(weekday: weekday, day: day, event: event, timeRange: range, route: route(data["map"]?["route"]), dest: dest, place: place))
        case "6.3.3":
            guard let place = data["place"]?.string, let dest = pair(data["map"]?["dest"]) else { return nil }
            let modes = data["modes"]?.array?.compactMap { item -> CardForm.TravelMode? in
                guard let kind = item["mode"]?.string.flatMap(CardForm.TravelMode.Kind.init), let minutes = item["minutes"]?.int else { return nil }
                return .init(kind: kind, minutes: minutes, route: route(item["route"]))
            } ?? []
            guard !modes.isEmpty else { return nil }
            return .locate(.init(place: place, dest: dest, modes: modes))
        case "6.3.4":
            let path = route(data["route"])
            let stats = data["stats"]?.array?.compactMap { item in item["value"]?.string.flatMap { value in item["unit"]?.string.map { CardForm.Fact(label: $0, value: value) } } } ?? []
            let segments = data["segments"]?.array?.compactMap { item in item["name"]?.string.flatMap { name in item["value"]?.string.map { CardForm.Fact(label: name, value: $0) } } } ?? []
            guard path.count >= 2, !stats.isEmpty else { return nil }
            return .workout(.init(route: path, stats: Array(stats.prefix(3)), segments: segments))
        case "6.5.1":
            guard let video = sound(data["video"]), let name = data["segmentName"]?.string else { return nil }
            let points = data["points"]?.array?.compactMap { item in item["value"]?.number.flatMap { value in item["text"]?.string.map { CardForm.Pin(x: 0, y: value, text: $0) } } } ?? []
            guard points.count >= 2 else { return nil }
            return .videoCurve(.init(video: video, points: points, segmentName: name, start: min(max(data["start"]?.int ?? points.count - 1, 0), points.count - 1)))
        case "6.5.2":
            let steps = data["steps"]?.array?.compactMap { item -> CardForm.VideoStep? in
                guard let video = sound(item["video"]), let name = item["name"]?.string, let tip = item["tip"]?.string else { return nil }
                return .init(video: video, name: name, tip: tip)
            } ?? []
            guard (2...4).contains(steps.count) else { return nil }
            return .videoSteps(.init(steps: steps, highlight: min(max(data["highlight"]?.int ?? 0, 0), steps.count - 1)))
        default:
            return nil
        }
    }

    /// [lat, lng] 一对数。
    static func pair(_ value: JSONValue?) -> CardForm.Coordinate? {
        if let numbers = value?.numbers, numbers.count == 2 { return .init(lat: numbers[0], lng: numbers[1]) }
        return coordinate(value)
    }

    static func route(_ value: JSONValue?) -> [CardForm.Coordinate] { value?.array?.compactMap(pair) ?? [] }
}
