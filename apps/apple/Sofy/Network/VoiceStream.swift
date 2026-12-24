import Accelerate
import AudioToolbox
import AVFoundation
import Foundation
import os

/// 一小段解好的声音（VoiceStream.format：24kHz 单声道浮点）。存成样本数组，解码、合成那边做好以后能放心地交给播放那边；
/// AVAudioPCMBuffer 不是 Sendable，播放那边再按 makeBuffer() 做一份。多拷两遍，一段才几十 KB。
struct VoiceChunk: Sendable {
    let samples: [Float]

    /// 拷出解好的一段（这几条声音出来的都已经是单声道的 VoiceStream.format）。
    init(buffer: AVAudioPCMBuffer) {
        let count = Int(buffer.frameLength)
        if count > 0, let channel = buffer.floatChannelData?[0] {
            samples = Array(UnsafeBufferPointer(start: channel, count: count))
        } else {
            samples = []
        }
    }

    init(samples: UnsafePointer<Float>, count: Int) {
        self.samples = Array(UnsafeBufferPointer(start: samples, count: count))
    }

    var frameCount: AVAudioFrameCount { AVAudioFrameCount(samples.count) }

    /// 播放节点要的样子。
    func makeBuffer() -> AVAudioPCMBuffer? {
        guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: VoiceStream.format, frameCapacity: frameCount),
              let channel = buffer.floatChannelData?[0] else { return nil }
        samples.withUnsafeBufferPointer { source in
            guard let start = source.baseAddress else { return }
            channel.update(from: start, count: source.count)
        }
        buffer.frameLength = frameCount
        return buffer
    }
}

extension AVAudioConverter {
    /// 把 input 这一段交给转换器，转出来的写进 output。input 为 nil 表示没有后续了，把转换器里压着的倒出来。
    /// supplied 记着这一段交过没有：一段要分几次 convert 才转完时，第二次起只说「现在没有」。
    /// 系统把输入回调标成了 Sendable，其实它只在这一次 convert 里同步回调、不会跨线程，input 和 supplied 不用上锁；
    /// Swift 认不出这个回调是同步的，所以在这一处标 nonisolated(unsafe)（MP3 解码和系统声音的转格式共用这一处）。
    func convert(into output: AVAudioPCMBuffer, from input: AVAudioBuffer?, supplied: inout Bool, error: inout NSError?) -> AVAudioConverterOutputStatus {
        nonisolated(unsafe) let input = input
        nonisolated(unsafe) var given = supplied
        defer { supplied = given }
        return convert(to: output, error: &error) { _, inputStatus in
            if let input, !given {
                given = true
                inputStatus.pointee = .haveData
                return input
            }
            inputStatus.pointee = input == nil ? .endOfStream : .noDataNow
            return nil
        }
    }
}

/// 边收边播：原来每句等整段 mp3 下完才开始念。
/// 现在边下载边把 mp3 解成 PCM 交给播放，第一段声音一到就能出声；每段按开头的响度调到同一个音量。
enum VoiceStream {
    /// 解出来的声音统一成这个格式（TTS 本来就是 24kHz 单声道），播放节点接一次就不用再改。
    nonisolated static let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    /// 念得快一点，音调不变。
    nonisolated static let speechRate: Float = 1.12

    /// 要一段话的声音，边收边吐出 PCM。出错（连不上、不是 200、解不出来）就抛错结束。
    nonisolated static func chunks(for request: URLRequest) -> AsyncThrowingStream<VoiceChunk, Error> {
        AsyncThrowingStream { continuation in
            let task = Task.detached {
                do {
                    let decoder = try MP3StreamDecoder(output: format)
                    var leveler = LoudnessLeveler()
                    for try await data in download(request) {
                        for buffer in try decoder.decode(data) {
                            leveler.add(buffer).forEach { continuation.yield(VoiceChunk(buffer: $0)) }
                        }
                    }
                    for buffer in try decoder.finish() {
                        leveler.add(buffer).forEach { continuation.yield(VoiceChunk(buffer: $0)) }
                    }
                    leveler.flush().forEach { continuation.yield(VoiceChunk(buffer: $0)) }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// 下载时每收到一块就交出来（URLSession.bytes 是一个字节一个字节地给，拿不到"现在到了多少"）。
    private nonisolated static func download(_ request: URLRequest) -> AsyncThrowingStream<Data, Error> {
        AsyncThrowingStream { continuation in
            let receiver = DataReceiver(continuation)
            let task = URLSession.shared.dataTask(with: request)
            task.delegate = receiver
            continuation.onTermination = { _ in task.cancel() }
            task.resume()
        }
    }
}

enum VoiceStreamError: Error {
    case status(Int)
    case decoder(OSStatus)
    case noAudio
}

private final class DataReceiver: NSObject, URLSessionDataDelegate, Sendable {
    private let continuation: AsyncThrowingStream<Data, Error>.Continuation

    init(_ continuation: AsyncThrowingStream<Data, Error>.Continuation) {
        self.continuation = continuation
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse) async -> URLSession.ResponseDisposition {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            continuation.finish(throwing: VoiceStreamError.status(status))
            return .cancel
        }
        return .allow
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        continuation.yield(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error { continuation.finish(throwing: error) } else { continuation.finish() }
    }
}

/// 把一段段到达的 mp3 字节解成 PCM：AudioFileStream 切出 mp3 帧，AVAudioConverter 解码并转成输出格式。
private final class MP3StreamDecoder {
    private var parser: AudioFileStreamID?
    private let output: AVAudioFormat
    private var converter: AVAudioConverter?
    private var source: AVAudioFormat?
    private var decoded: [AVAudioPCMBuffer] = []
    private var failure: OSStatus = noErr

    init(output: AVAudioFormat) throws {
        self.output = output
        let status = AudioFileStreamOpen(Unmanaged.passUnretained(self).toOpaque(), Self.propertyListener, Self.packetsListener, kAudioFileMP3Type, &parser)
        guard status == noErr else { throw VoiceStreamError.decoder(status) }
    }

    deinit {
        if let parser { AudioFileStreamClose(parser) }
    }

    func decode(_ data: Data) throws -> [AVAudioPCMBuffer] {
        guard let parser else { return [] }
        let status = data.withUnsafeBytes { bytes in
            AudioFileStreamParseBytes(parser, UInt32(bytes.count), bytes.baseAddress, [])
        }
        guard status == noErr, failure == noErr else { throw VoiceStreamError.decoder(status == noErr ? failure : status) }
        return take()
    }

    /// 下载完了：解码器里还压着的最后一点也取出来。一帧都没解出来算没有声音。
    func finish() throws -> [AVAudioPCMBuffer] {
        guard let converter else { throw VoiceStreamError.noAudio }
        convert(with: converter, input: nil)
        return take()
    }

    private func take() -> [AVAudioPCMBuffer] {
        defer { decoded.removeAll() }
        return decoded
    }

    private func prepareConverter() {
        guard let parser, converter == nil else { return }
        var description = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        let status = AudioFileStreamGetProperty(parser, kAudioFileStreamProperty_DataFormat, &size, &description)
        guard status == noErr, let source = AVAudioFormat(streamDescription: &description) else {
            failure = status == noErr ? kAudioFileUnsupportedDataFormatError : status
            return
        }
        self.source = source
        converter = AVAudioConverter(from: source, to: output)
        if converter == nil { failure = kAudioFileUnsupportedDataFormatError }
    }

    private func received(bytes: UnsafeRawPointer, byteCount: UInt32, packetCount: UInt32, descriptions: UnsafeMutablePointer<AudioStreamPacketDescription>?) {
        guard let converter, let source, let descriptions, packetCount > 0 else { return }
        let packets = UnsafeBufferPointer(start: descriptions, count: Int(packetCount))
        let largest = packets.map(\.mDataByteSize).max() ?? 0
        let compressed = AVAudioCompressedBuffer(format: source, packetCapacity: packetCount, maximumPacketSize: Int(largest))
        compressed.data.copyMemory(from: bytes, byteCount: Int(byteCount))
        compressed.packetDescriptions?.update(from: descriptions, count: Int(packetCount))
        compressed.packetCount = packetCount
        compressed.byteLength = byteCount
        convert(with: converter, input: compressed)
    }

    /// 把一批 mp3 帧（nil 表示没有了，把解码器里剩的倒出来）解成输出格式，攒进 decoded。
    private func convert(with converter: AVAudioConverter, input: AVAudioCompressedBuffer?) {
        var supplied = false
        while true {
            // 一帧 mp3 是 1152 个采样，按采样率换算再留点余量。
            let frames = AVAudioFrameCount(Double(max(input?.packetCount ?? 4, 1) * 1152) * output.sampleRate / converter.inputFormat.sampleRate) + 1024
            guard let buffer = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: frames) else { return }
            var error: NSError?
            let status = converter.convert(into: buffer, from: input, supplied: &supplied, error: &error)
            // 解坏的一批跳过，已经解出来的照常念（和以前一样不中断）。
            if let error { Logger.voice.notice("mp3 frames not decoded: \(error.logReason, privacy: .public)") }
            if buffer.frameLength > 0 { decoded.append(buffer) }
            guard status == .haveData else { return }
        }
    }

    private static let propertyListener: AudioFileStream_PropertyListenerProc = { client, _, property, _ in
        guard property == kAudioFileStreamProperty_ReadyToProducePackets else { return }
        Unmanaged<MP3StreamDecoder>.fromOpaque(client).takeUnretainedValue().prepareConverter()
    }

    private static let packetsListener: AudioFileStream_PacketsProc = { client, byteCount, packetCount, bytes, descriptions in
        Unmanaged<MP3StreamDecoder>.fromOpaque(client).takeUnretainedValue()
            .received(bytes: bytes, byteCount: byteCount, packetCount: packetCount, descriptions: descriptions)
    }
}

/// 每段声音调到差不多的响度：千问一句一句合成，有的句子明显比别的轻或响。
/// 先攒开头约 0.4 秒量一下响度，定下这段的增益，之后整段都乘同一个数（不随时变，免得忽大忽小），超出的削掉。
private struct LoudnessLeveler {
    /// 目标响度：均方根约 -20 dBFS，人声听着清楚又不炸。
    private static let targetRMS: Float = 0.1
    private static let gainRange: ClosedRange<Float> = 0.5...3
    private static let measureFrames = AVAudioFrameCount(VoiceStream.format.sampleRate * 0.4)

    private var held: [AVAudioPCMBuffer] = []
    private var heldFrames: AVAudioFrameCount = 0
    private var gain: Float?

    /// 量好之前先攒着，量好以后来一段放一段。
    mutating func add(_ buffer: AVAudioPCMBuffer) -> [AVAudioPCMBuffer] {
        if let gain {
            Self.apply(gain, to: buffer)
            return [buffer]
        }
        held.append(buffer)
        heldFrames += buffer.frameLength
        return heldFrames >= Self.measureFrames ? flush() : []
    }

    /// 结束了（或攒够了）：按攒下的量定增益，全放出去。
    mutating func flush() -> [AVAudioPCMBuffer] {
        let gain = gain ?? Self.gain(for: held)
        self.gain = gain
        defer { held.removeAll() }
        held.forEach { Self.apply(gain, to: $0) }
        return held
    }

    /// 按 20 毫秒一小块量，只算有声音的块：句首的静音不算进去，不然量出来偏小、增益给过头。
    private static func gain(for buffers: [AVAudioPCMBuffer]) -> Float {
        let block = Int(VoiceStream.format.sampleRate * 0.02)
        let silence: Float = 0.01
        var energy: Float = 0
        var frames = 0
        for buffer in buffers {
            guard let samples = buffer.floatChannelData?[0] else { continue }
            var offset = 0
            while offset < Int(buffer.frameLength) {
                let count = min(block, Int(buffer.frameLength) - offset)
                var sumOfSquares: Float = 0
                vDSP_svesq(samples + offset, 1, &sumOfSquares, vDSP_Length(count))
                if (sumOfSquares / Float(count)).squareRoot() > silence {
                    energy += sumOfSquares
                    frames += count
                }
                offset += count
            }
        }
        guard frames > 0 else { return 1 }
        let rms = (energy / Float(frames)).squareRoot()
        return min(max(targetRMS / rms, gainRange.lowerBound), gainRange.upperBound)
    }

    private static func apply(_ gain: Float, to buffer: AVAudioPCMBuffer) {
        guard gain != 1, let samples = buffer.floatChannelData?[0] else { return }
        let count = vDSP_Length(buffer.frameLength)
        var gain = gain
        vDSP_vsmul(samples, 1, &gain, samples, 1, count)
        var low: Float = -1
        var high: Float = 1
        vDSP_vclip(samples, 1, &low, &high, samples, 1, count)
    }
}

/// 把一段边收边解的声音放进播放节点。
/// 网络时快时慢：先攒够一点再开口；播着播着攒的用完了（网络没跟上），就停下等攒够一秒再接着念，
/// 听到的是一次停顿，而不是一个字一个字地断。节点要已经按 VoiceStream.format 接好、引擎在跑；每段播完会 stop 节点。
@MainActor
final class StreamingPlayback {
    /// 开口前要攒多少秒；中途断了，攒多少秒再接着念。
    private static let startAhead = 0.5
    private static let resumeAhead = 1.0

    private let node: AVAudioPlayerNode
    /// 收到并排进去的采样数。
    private(set) var receivedFrames: AVAudioFramePosition = 0
    private(set) var finishedReceiving = false
    private var outstanding = 0
    private var waiting = true
    private var started = false
    private var drained: CheckedContinuation<Void, Never>?
    /// 停下等的时候念到的位置（暂停时节点给不出时间）。
    private var pausedAt: AVAudioFramePosition = 0

    init(node: AVAudioPlayerNode) {
        self.node = node
    }

    /// 已经念到第几个采样（停顿时不走）。
    var playedFrames: AVAudioFramePosition {
        guard started else { return 0 }
        guard !waiting else { return pausedAt }
        guard let renderTime = node.lastRenderTime, let playerTime = node.playerTime(forNodeTime: renderTime) else { return 0 }
        return min(max(0, playerTime.sampleTime), receivedFrames)
    }

    /// 播一段，返回时已经播完（或节点被 stop 掉）。第一次出声时调 onStart。返回有没有出声。
    func play(_ chunks: AsyncThrowingStream<VoiceChunk, Error>, onStart: () -> Void = {}) async throws -> Bool {
        defer { finishedReceiving = true }
        for try await chunk in chunks {
            guard !Task.isCancelled else { return started }
            guard let buffer = chunk.makeBuffer() else { continue }
            node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack, completionHandler: Self.bufferDone(self))
            outstanding += 1
            receivedFrames += AVAudioFramePosition(chunk.frameCount)
            if waiting, ahead >= (started ? Self.resumeAhead : Self.startAhead) { resume(onStart) }
        }
        finishedReceiving = true
        guard receivedFrames > 0, !Task.isCancelled else { return started }
        if waiting { resume(onStart) }
        if outstanding > 0 {
            await withCheckedContinuation { drained = $0 }
        }
        node.stop()
        return true
    }

    private var ahead: Double {
        Double(receivedFrames - playedFrames) / VoiceStream.format.sampleRate
    }

    private func resume(_ onStart: () -> Void) {
        node.play()
        waiting = false
        if !started {
            started = true
            onStart()
        }
    }

    private func finishedBuffer() {
        outstanding -= 1
        guard outstanding <= 0 else { return }
        if finishedReceiving {
            drained?.resume()
            drained = nil
        } else if !waiting {
            // 攒的念完了，后面的还没到：停下等。
            pausedAt = receivedFrames
            node.pause()
            waiting = true
        }
    }

    /// 播完的回调在音频线程上：闭包在 nonisolated 的地方建，否则 Swift 6 会当成主线程代码，在后台一调就终止 App。
    private nonisolated static func bufferDone(_ playback: StreamingPlayback) -> @Sendable (AVAudioPlayerNodeCompletionCallbackType) -> Void {
        { _ in Task { @MainActor in playback.finishedBuffer() } }
    }
}
