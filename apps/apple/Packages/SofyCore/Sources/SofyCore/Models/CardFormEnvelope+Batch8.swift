import Foundation
import SofyWire

// 第八批（图文和声音）样子的字段（forms.json 的 fields）。

extension CardFormEnvelope {
    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func batch8Body(id: String, data: JSONValue, title: JSONValue?, now: Date, calendar: Calendar) -> CardForm.More? {
        switch id {
        case "3.1.2":
            guard let image = data["image"]?.string, let secs = seconds(data["seconds"]), (1...999).contains(secs), let unit = data["unit"]?.string,
                  let rounds = data["rounds"]?.int, (1...9).contains(rounds), let cue = data["cue"]?.string else { return nil }
            return .cornerTimer(.init(image: image, seconds: secs, unit: unit, rounds: rounds, cue: cue))
        case "3.4.1":
            guard let image = data["image"]?.string else { return nil }
            let points = pins(data["points"], text: "name")
            guard !points.isEmpty else { return nil }
            let cues = data["cues"]?.array?.compactMap { item -> CardForm.Cue? in
                guard let at = seconds(item["at"]), let point = item["point"]?.int, points.indices.contains(point), let text = item["text"]?.string else { return nil }
                return .init(at: at, point: point, text: text)
            } ?? []
            let total = seconds(data["seconds"])
            guard total == nil || !cues.isEmpty else { return nil }
            return .hotspots(.init(image: image, points: points, seconds: total, cues: cues))
        case "3.4.2":
            guard let image = data["image"]?.string else { return nil }
            let details = pins(data["details"], text: "note")
            guard (1...4).contains(details.count) else { return nil }
            return .zoomDetails(.init(image: image, details: details))
        case "6.1.4":
            let items = data["items"]?.array?.compactMap { item -> CardForm.VersusItem? in
                guard let image = item["image"]?.string, let tag = item["tag"]?.string, let specs = item["specs"]?.array?.compactMap(\.string), let why = item["why"]?.string else { return nil }
                return .init(image: image, tag: tag, specs: Array(specs.prefix(2)), why: why)
            } ?? []
            guard items.count == 2 else { return nil }
            return .versus(.init(items: items, highlight: min(max(data["highlight"]?.int ?? 0, 0), 1)))
        case "6.1.5":
            let options = data["options"]?.array?.compactMap { item in item["text"]?.string.map { CardForm.QuizOption(text: $0, correct: item["correct"]?.bool ?? false) } } ?? []
            guard (2...4).contains(options.count), options.filter(\.correct).count == 1, let right = data["rightTitle"]?.string,
                  let label = data["rightLabel"]?.string, let hint = data["wrongHint"]?.string else { return nil }
            return .photoQuiz(.init(options: options, rightTitle: right, rightLabel: label, wrongHint: hint))
        case "6.1.6":
            let items = data["items"]?.array?.compactMap { item in item["image"]?.string.flatMap { image in item["why"]?.string.map { CardForm.Snap(image: image, note: $0) } } } ?? []
            guard items.count == 3 else { return nil }
            return .podium(items)
        case "6.1.7":
            let stops = data["stops"]?.array?.compactMap { item -> CardForm.Stop? in
                guard let time = item["time"]?.string, let image = item["image"]?.string, let text = item["text"]?.string, let next = item["next"]?.string else { return nil }
                return .init(time: time, image: image, text: text, next: next, done: item["done"]?.bool ?? false)
            } ?? []
            guard (2...4).contains(stops.count) else { return nil }
            return .itinerary(.init(stops: stops, allDone: data["allDone"]?.string))
        case "6.1.8":
            guard let photo = data["photo"]?.string else { return nil }
            let pins = pins(data["pins"], text: "text")
            guard (1...4).contains(pins.count) else { return nil }
            return .floorPlan(.init(photo: photo, pins: pins, highlight: min(max(data["highlight"]?.int ?? 0, 0), pins.count - 1)))
        case "6.1.15":
            guard let avatar = data["avatar"]?.string, let name = data["name"]?.string, let ago = data["ago"]?.string, let text = data["text"]?.string,
                  let post = data["postId"]?.string else { return nil }
            return .post(.init(avatar: avatar, name: name, ago: ago, text: text, photos: Array((data["photos"]?.array?.compactMap(\.string) ?? []).prefix(3)), postId: post))
        case "6.1.16":
            guard let image = data["image"]?.string, let item = data["item"]?.string, let detail = data["detail"]?.string, let status = data["status"]?.string else { return nil }
            let steps = data["steps"]?.array?.compactMap { step in step["text"]?.string.map { CardForm.OrderStep(text: $0, place: step["where"]?.string, done: step["done"]?.bool ?? false) } } ?? []
            guard (2...4).contains(steps.count) else { return nil }
            return .order(.init(image: image, item: item, detail: detail, status: status, steps: steps))
        case "6.1.17":
            guard let plate = data["plate"]?.string, let vehicle = data["vehicle"]?.string else { return nil }
            return .ride(.init(plate: plate, vehicle: vehicle, image: data["image"]?.string, driver: data["driver"]?.string))
        case "6.4.1":
            guard let image = data["image"]?.string, let series = data["series"]?.numbers, series.count >= 2 else { return nil }
            return .priceTrend(.init(image: image, series: series, handoff: data["url"]?.string.map { .init(kind: .open, text: "", url: $0, doneLabel: data["doneLabel"]?.string) }))
        case "6.6.1":
            guard let cover = data["cover"]?.string, let position = data["position"]?.string, let name = data["name"]?.string, let remaining = data["remaining"]?.string,
                  let progress = data["progress"]?.number else { return nil }
            return .nowPlaying(.init(cover: cover, position: position, name: name, remaining: remaining, progress: min(max(progress / 100, 0), 1)))
        case "6.6.2":
            let speakers = data["speakers"]?.array?.compactMap { item -> CardForm.Speaker? in
                guard let avatar = item["avatar"]?.string, let name = item["name"]?.string, let quote = item["quote"]?.string else { return nil }
                return .init(avatar: avatar, name: name, quote: quote)
            } ?? []
            guard (2...3).contains(speakers.count) else { return nil }
            return .speakers(.init(speakers: speakers, speaking: min(max(data["speaking"]?.int ?? 0, 0), speakers.count - 1)))
        case "6.6.3":
            guard let source = data["source"]?.string, let target = data["target"]?.string, let lang = data["lang"]?.string else { return nil }
            return .translation(.init(source: source, target: target, reading: data["reading"]?.string, lang: lang))
        case "5.1.1":
            guard let word = data["word"]?.string, let audio = sound(data["audio"]) else { return nil }
            let wave = data["waveform"]?.numbers ?? .placeholderWave(count: 24, seed: audio.duration)
            return .shortSound(.init(word: word, subline: data["subline"]?.string, audio: audio, waveform: wave, syllables: data["syllables"]?.array?.compactMap(\.string) ?? []))
        case "5.1.5":
            guard let audio = sound(data["audio"]), let transcript = data["transcript"]?.string else { return nil }
            return .voiceMemo(.init(audio: audio, transcript: transcript, segments: timed(data["segments"]),
                                    waveform: data["waveform"]?.numbers ?? .placeholderWave(count: 28, seed: audio.duration)))
        case "5.2.3":
            let lines = timed(data["lines"])
            guard (2...5).contains(lines.count), let audio = sound(data["audio"]) else { return nil }
            return .karaoke(.init(lines: lines, current: min(max(data["current"]?.int ?? 0, 0), lines.count - 1), audio: audio))
        default:
            return batch9Body(id: id, data: data, title: title, now: now, calendar: calendar)
        }
    }

    static func pins(_ value: JSONValue?, text key: String) -> [CardForm.Pin] {
        value?.array?.compactMap { item in
            guard let x = item["x"]?.number, let y = item["y"]?.number, let text = item[key]?.string else { return nil }
            return CardForm.Pin(x: min(max(x / 100, 0), 1), y: min(max(y / 100, 0), 1), text: text, more: item["more"]?.string)
        } ?? []
    }

    static func sound(_ value: JSONValue?) -> CardForm.Sound? {
        guard let url = value?["url"]?.string else { return nil }
        return .init(url: url, duration: value?["durationSec"]?.number ?? value?["duration"]?.number ?? 0)
    }

    static func timed(_ value: JSONValue?) -> [CardForm.Timed] {
        value?.array?.compactMap { item in item["text"]?.string.map { CardForm.Timed(text: $0, start: item["startSec"]?.number ?? 0) } } ?? []
    }
}
