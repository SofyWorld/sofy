import AVFoundation
import Foundation
import NaturalLanguage
import Speech
import Synchronization

/// 手机自带的声音。
/// AVSpeechSynthesizer 把字合成成 PCM，转成 VoiceStream.format 交给同一条播放链路：跟读、"在念"胶囊、语音对话都不用改。
/// 不走网络、不花钱，离线也能念。
enum LocalVoice {
    /// 念这段字用的声音：跟着字本身的语言（SpeechLanguage.voiceLanguage），在这个语言里挑质量最好的那个——
    /// 他在系统设置里下过增强版、高级版就用那个，没有就用系统自带的。搞怪的声音（Bubbles 这类）不挑。
    static func voice(for text: String) -> AVSpeechSynthesisVoice? {
        let language = SpeechLanguage.voiceLanguage(for: text)
        let usable = AVSpeechSynthesisVoice.speechVoices().filter { !$0.voiceTraits.contains(.isNoveltyVoice) }
        let exact = usable.filter { $0.language == language }
        // 这个地区没有声音时退到同一种语言的别的地区（en-GB 没有就 en-US）；中文只在普通话里找，不落到粤语（zh-HK）。
        let code = String(language.prefix { $0 != "-" })
        let sameLanguage = code == "zh"
            ? usable.filter { ["zh-CN", "zh-TW"].contains($0.language) }
            : usable.filter { $0.language.hasPrefix(code + "-") || $0.language == code }
        let candidates = exact.isEmpty ? sameLanguage : exact
        return candidates.max { $0.quality.rawValue < $1.quality.rawValue } ?? AVSpeechSynthesisVoice(language: language)
    }

    /// 合成一段话，边合成边吐出 PCM。一点声音都没合成出来就抛错结束。
    nonisolated static func chunks(for text: String) -> AsyncThrowingStream<VoiceChunk, Error> {
        AsyncThrowingStream { continuation in
            let synthesis = LocalSynthesis(continuation: continuation)
            continuation.onTermination = { _ in synthesis.cancel() }
            synthesis.start(text)
        }
    }
}

/// 念和听用哪种语言：Sofy 念的声音跟着这段字的语言走，听他说话按界面语言识别。
/// LocalVoice、SofyVoice、按住说话、语音对话共用。
enum SpeechLanguage {
    /// 文字是哪种书写：念多快、回声怎么认都按它分。
    enum Script {
        /// 汉字为主（中文）。
        case han
        /// 带假名（日文）。
        case kana
        /// 韩文。
        case hangul
        /// 拉丁字母这类按空格分词的文字（英文、西语）。
        case alphabetic
    }

    /// 界面现在用的语言（App 里实际选中的那份翻译，比如 zh-Hans、zh-Hant、ja、en）。
    static var appLanguage: String {
        Bundle.main.preferredLocalizations.first ?? Locale.preferredLanguages.first ?? "zh-Hans"
    }

    /// 界面是不是繁体中文。
    static var appIsTraditionalChinese: Bool {
        isTraditionalChinese(appLanguage)
    }

    private static func isTraditionalChinese(_ identifier: String) -> Bool {
        let lowered = identifier.lowercased()
        return lowered.hasPrefix("zh-hant") || ["zh-tw", "zh-hk", "zh-mo"].contains { lowered.hasPrefix($0) }
    }

    /// 语言代码（zh、ja、en……）。
    private static func languageCode(_ identifier: String) -> String {
        Locale(identifier: identifier).language.languageCode?.identifier ?? String(identifier.prefix { $0 != "-" && $0 != "_" })
    }

    // MARK: 听

    /// 语音识别用的 locale：界面语言对应的、系统识别支持的那个（简体 zh-CN、繁体 zh-TW、日 ja-JP、韩 ko-KR、西 es-MX、英 en-US）。
    /// 英文、西语先看手机的地区有没有对应的识别（en-GB、es-ES），中文不看地区（zh-HK 是粤语）。
    static let recognitionLocale: Locale = {
        let supported = SFSpeechRecognizer.supportedLocales()
        let language = appLanguage
        let code = languageCode(language)
        let preferred: String = switch code {
        case "zh": isTraditionalChinese(language) ? "zh-TW" : "zh-CN"
        case "ja": "ja-JP"
        case "ko": "ko-KR"
        case "es": "es-MX"
        case "en": "en-US"
        default: "zh-CN"
        }
        var candidates: [String] = []
        if code == "en" || code == "es", let region = Locale.current.region?.identifier {
            candidates.append("\(code)-\(region)")
        }
        candidates.append(preferred)
        let normalized = { (identifier: String) in identifier.replacingOccurrences(of: "_", with: "-").lowercased() }
        let supportedIDs = Set(supported.map { normalized($0.identifier) })
        if let match = candidates.first(where: { supportedIDs.contains(normalized($0)) }) {
            return Locale(identifier: match)
        }
        // 都不在列表里：同一种语言随便哪个地区都行（中文只认普通话的两个）。
        let preferredCode = languageCode(preferred)
        let sameLanguage = supported.first { locale in
            let id = normalized(locale.identifier)
            return preferredCode == "zh" ? ["zh-cn", "zh-tw"].contains(id) : languageCode(locale.identifier) == preferredCode
        }
        return sameLanguage ?? Locale(identifier: preferred)
    }()

    // MARK: 念

    /// 这段字用哪种声音念（AVSpeechSynthesisVoice 的语言，比如 zh-CN、zh-TW、ja-JP、en-US）。
    /// 韩文、假名一看就知道；其余交给 NLLanguageRecognizer 认，认不准时按界面语言。繁体字念成台湾的声音。
    static func voiceLanguage(for text: String) -> String {
        switch script(of: text) {
        case .hangul: return "ko-KR"
        case .kana: return "ja-JP"
        case .han:
            // 简繁同形的字多，短句认不准：界面是繁体时，除非很像简体，都用台湾的声音。
            let hypotheses = NLLanguageRecognizer.hypotheses(for: text)
            let simplified = hypotheses[.simplifiedChinese] ?? 0
            let traditional = hypotheses[.traditionalChinese] ?? 0
            if appIsTraditionalChinese { return simplified > 0.9 ? "zh-CN" : "zh-TW" }
            return traditional > simplified ? "zh-TW" : "zh-CN"
        case .alphabetic:
            let recognizer = NLLanguageRecognizer()
            recognizer.processString(text)
            let top = recognizer.languageHypotheses(withMaximum: 1).first
            let code = languageCode(top.flatMap { $0.value >= 0.5 ? $0.key.rawValue : nil } ?? appLanguage)
            // 没有汉字、假名、韩文却认成（或界面是）中日韩：多半是"OK""iPhone"这种很短的英文，用英文的声音念。
            if ["zh", "ja", "ko"].contains(code) { return voiceLocale(forLanguageCode: "en") }
            return voiceLocale(forLanguageCode: code)
        }
    }

    /// 拉丁字母这类语言挑哪个地区的声音：手机的地区有这个语言的声音就用它（英国人听英音），没有按默认的（英文美国、西语墨西哥）。
    private static func voiceLocale(forLanguageCode code: String) -> String {
        if let region = Locale.current.region?.identifier {
            let local = "\(code)-\(region)"
            if AVSpeechSynthesisVoice.speechVoices().contains(where: { $0.language == local }) { return local }
        }
        switch code {
        case "en": return "en-US"
        case "es": return "es-MX"
        default: return code
        }
    }

    /// 这段字主要是哪种书写：有韩文按韩文，有假名按日文，汉字比字母多按中文，其余按字母文字。
    static func script(of text: String) -> Script {
        var han = 0, kana = 0, hangul = 0, other = 0
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x3040...0x30FF, 0x31F0...0x31FF, 0xFF66...0xFF9D: kana += 1
            case 0x1100...0x11FF, 0x3130...0x318F, 0xA960...0xA97F, 0xAC00...0xD7FF: hangul += 1
            case 0x3400...0x4DBF, 0x4E00...0x9FFF, 0xF900...0xFAFF, 0x20000...0x2FA1F: han += 1
            default: if scalar.properties.isAlphabetic { other += 1 }
            }
        }
        if hangul > 0, hangul >= kana { return .hangul }
        if kana > 0 { return .kana }
        if han > 0, han * 3 >= other { return .han }
        return .alphabetic
    }

    /// 一秒大约念几个字（跟读估进度用）：汉字一个字一个音节，假名、韩文字母密一些，拉丁字母一个字母远不到一个音节。
    static func charactersPerSecond(for text: String) -> Double {
        switch script(of: text) {
        case .han: 4.5
        case .kana, .hangul: 7
        case .alphabetic: 14
        }
    }
}

private extension NLLanguageRecognizer {
    /// 几种语言的可能性。
    static func hypotheses(for text: String) -> [NLLanguage: Double] {
        let recognizer = NLLanguageRecognizer()
        recognizer.languageConstraints = [.simplifiedChinese, .traditionalChinese]
        recognizer.processString(text)
        return recognizer.languageHypotheses(withMaximum: 2)
    }
}

/// 一次合成。合成器要一直留着到写完，所以由它自己拿着；write 的回调在系统的队列上一段段来，只在这里转格式、往外交。
/// 合成器在开始（调用的那边）和停下（流被取消时，随便哪条线程）两处用，转格式的状态只在回调里用：各上一把锁，彼此不嵌套。
private final class LocalSynthesis: Sendable {
    private let synthesizer = Mutex(AVSpeechSynthesizer())
    private let continuation: AsyncThrowingStream<VoiceChunk, Error>.Continuation
    private let conversion = Mutex(Conversion())

    private struct Conversion {
        var converter: AVAudioConverter?
        var producedFrames: AVAudioFrameCount = 0
    }

    init(continuation: AsyncThrowingStream<VoiceChunk, Error>.Continuation) {
        self.continuation = continuation
    }

    func start(_ text: String) {
        synthesizer.withLock { synthesizer in
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = LocalVoice.voice(for: text)
            utterance.rate = AVSpeechUtteranceDefaultSpeechRate
            synthesizer.write(utterance) { [self] buffer in
                guard let pcm = buffer as? AVAudioPCMBuffer else { return }
                // 最后一段是空的，表示写完了：把转换器里剩的倒出来再结束。
                if pcm.frameLength == 0 {
                    finish()
                } else {
                    conversion.withLock { convert(pcm, with: &$0) }
                }
            }
        }
    }

    func cancel() {
        // stopSpeaking 返回停没停下：没在念就是没停，两种都不用管。
        synthesizer.withLock { _ = $0.stopSpeaking(at: .immediate) }
    }

    private func convert(_ input: AVAudioPCMBuffer?, with state: inout Conversion) {
        if let input, state.converter?.inputFormat != input.format {
            state.converter = AVAudioConverter(from: input.format, to: VoiceStream.format)
        }
        guard let converter = state.converter else { return }
        let output = VoiceStream.format
        let inputFrames = input?.frameLength ?? 1024
        var supplied = false
        while true {
            let frames = AVAudioFrameCount(Double(max(inputFrames, 1)) * output.sampleRate / converter.inputFormat.sampleRate) + 1024
            guard let buffer = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: frames) else { return }
            var error: NSError?
            let status = converter.convert(into: buffer, from: input, supplied: &supplied, error: &error)
            if let error {
                continuation.finish(throwing: error)
                return
            }
            if buffer.frameLength > 0 {
                state.producedFrames += buffer.frameLength
                continuation.yield(VoiceChunk(buffer: buffer))
            }
            guard status == .haveData else { return }
        }
    }

    private func finish() {
        let producedFrames = conversion.withLock { state in
            convert(nil, with: &state)
            return state.producedFrames
        }
        if producedFrames == 0 {
            continuation.finish(throwing: LocalVoiceError.noAudio)
        } else {
            continuation.finish()
        }
    }
}

enum LocalVoiceError: Error {
    /// 系统没合成出声音（比如没有这种语言的声音）。
    case noAudio
}
