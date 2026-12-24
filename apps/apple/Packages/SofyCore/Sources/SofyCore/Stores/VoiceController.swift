import Foundation
import Observation
import os
import SofyLog

private let voiceLog = Logger.sofy("voice")

/// 说话的两种方式：连续语音（听 → 想 → 说 → 再听，随时可以打断）和按住说话（按着录，松手发，上滑取消）。麦克风、识别、念字由 Hardware 接进来。
/// 说出来的话交给 chat 发；Sofy 回话时 chat 把出的字交过来念（replyDelta），一句回完告诉这里（replyFinished）。
@MainActor
@Observable
public final class VoiceController {
    public enum Phase { case listening, thinking, speaking }

    /// 按着说话时的样子：从什么时候开始、手指是不是滑到了取消、转出来的字。
    public struct HoldTalk: Equatable {
        public let started: Date
        public var cancelling: Bool
        public var transcript: String

        public init(started: Date, cancelling: Bool = false, transcript: String = "") {
            self.started = started
            self.cancelling = cancelling
            self.transcript = transcript
        }
    }

    /// 非空表示正在连续语音对话。
    public private(set) var phase: Phase?
    /// 连续语音里正在听到的字。
    public private(set) var caption = ""
    /// 按住说话的样子，nil 是没在按。调界面时可以直接摆一个。
    public var holdTalk: HoldTalk?

    /// 开着连续语音。
    public var isActive: Bool { phase != nil }

    /// 故事。只有连着的世界收按住说的语音。
    @ObservationIgnored weak var world: WorldStore?

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let chat: ChatStore
    @ObservationIgnored private let toast: ToastCenter
    @ObservationIgnored private let motion: StoreMotion
    @ObservationIgnored private let hardware: Hardware
    /// 正在进行的连续语音对话。
    @ObservationIgnored private var session: (any VoiceConversation)?
    @ObservationIgnored private var holdRecorder: (any HoldTalkRecording)?
    @ObservationIgnored private var holdLimit: Task<Void, Never>?

    public init(connection: ConnectionController, chat: ChatStore, toast: ToastCenter, motion: StoreMotion, hardware: Hardware) {
        self.connection = connection
        self.chat = chat
        self.toast = toast
        self.motion = motion
        self.hardware = hardware
    }

    // MARK: 连续语音

    public func startVoice() {
        chat.dismissDeck()
        guard connection.isLive, world?.isInWorld != true else {
            toast.show(.voiceNeedsConnection)
            return
        }
        let session = hardware.conversation()
        session.onPartial = { [weak self] text in
            guard let self else { return }
            if phase != .listening { setPhase(.listening, mood: .listen) }
            caption = text
        }
        session.onUtterance = { [weak self] text in
            guard let self, phase != nil else { return }
            // 发出去了：识别的字已经变成对话里他的那条，上方的字幕清掉。
            caption = ""
            setPhase(.thinking, mood: .think)
            chat.composer.draft = text
            chat.send()
        }
        session.onSpeakingDone = { [weak self] in
            guard let self, phase != nil else { return }
            setPhase(.listening, mood: .listen)
            caption = ""
        }
        session.onSpeakingStopped = { [weak self] in
            // 在气泡那里点了停：和点声波打断一样，不念了、也不接着写了，回到听。
            self?.interruptVoice()
        }
        session.onProblem = { [weak self] message in
            self?.toast.show(message)
            self?.endVoice()
        }
        self.session = session
        motion.animate(.status) { phase = .listening }
        caption = ""
        Task { await session.start() }
    }

    public func endVoice() {
        session?.stop()
        session = nil
        motion.animate(.status) {
            phase = nil
            caption = ""
        }
        chat.mood = .idle
    }

    /// 听的时候不等停顿，现在就把这句发出去。
    public func sendVoiceNow() {
        guard phase == .listening else { return }
        session?.sendNow()
    }

    /// 在 Sofy 想或说的时候点一下，就打断它回到听。
    public func interruptVoice() {
        guard let phase, phase != .listening else { return }
        session?.stopSpeaking()
        if chat.canStop { chat.stop() }
        setPhase(.listening, mood: .listen)
        caption = ""
    }

    /// Sofy 回话出了一段字：开着连续语音时一边出字一边念。
    public func replyDelta(_ text: String, itemId: String) {
        guard let session, phase != nil else { return }
        session.speak(text, itemID: itemId)
        if phase != .speaking { setPhase(.speaking, mood: .speak) }
    }

    /// 一句回完了。
    public func replyFinished() {
        session?.finishReply()
    }

    private func setPhase(_ next: Phase, mood: MoodCue) {
        phase = next
        chat.mood = mood
    }

    // MARK: 按住说话：按着录，松手发，上滑取消

    /// 手指按住黑圆按钮够久了：开始录。没问过权限就先问，这一下不录，允许了再按。
    public func beginHoldTalk() {
        guard holdRecorder == nil, phase == nil else { return }
        guard hardware.recorderAuthorized() else {
            Task {
                if await hardware.requestRecorderAuthorization() {
                    toast.show(.holdTalkReady)
                } else {
                    toast.show(.holdTalkNeedsPermission)
                }
            }
            return
        }
        // 手指一按下就震、就出录音的样子，和微信一样；开引擎放到下一帧，不让界面等它。
        let recorder = hardware.recorder()
        recorder.onPartial = { [weak self] text in self?.holdTalk?.transcript = text }
        recorder.markPressed()
        holdRecorder = recorder
        motion.feel(.press)
        holdTalk = HoldTalk(started: .now)
        chat.dismissDeck()
        chat.mood = .listen
        let failed: @MainActor (String) -> Void = { [weak self] message in
            guard let self, holdRecorder === recorder else { return }
            recorder.cancel()
            holdRecorder = nil
            holdLimit?.cancel()
            motion.animate(.holdTalk) { holdTalk = nil }
            toast.show(message)
        }
        // 录音界面先画出来（下一帧），再建识别、开引擎：不能挡在手指和界面之间。
        Task {
            try? await Task.sleep(for: .milliseconds(30))
            guard holdRecorder === recorder else { return }
            do {
                try recorder.start(onFailure: failed)
            } catch {
                failed(error.localizedDescription)
            }
        }
        Task.detached(priority: .utility) { [prune = hardware.pruneNotes] in prune() }
        // 一分钟到了自动发出，和微信一样。
        holdLimit = Task { [weak self, longest = hardware.longest] in
            try? await Task.sleep(for: .seconds(longest))
            guard !Task.isCancelled else { return }
            self?.endHoldTalk(send: true)
        }
    }

    /// 手指滑进、滑出取消区。
    public func setHoldTalkCancelling(_ cancelling: Bool) {
        guard var next = holdTalk, next.cancelling != cancelling else { return }
        next.cancelling = cancelling
        motion.feel(.tick)
        motion.animate(.holdTalkCancel) { holdTalk = next }
    }

    /// 松手：send 为 false 是上滑取消。
    public func endHoldTalk(send: Bool) {
        holdLimit?.cancel()
        holdLimit = nil
        guard let recorder = holdRecorder else { return }
        holdRecorder = nil
        motion.animate(.holdTalk) { holdTalk = nil }
        chat.mood = chat.composer.hasContent ? .listen : .idle
        guard send else {
            recorder.cancel()
            return
        }
        Task {
            guard let take = await recorder.finish() else { return }
            guard take.duration >= hardware.shortest else {
                FileManager.default.removeIfPresent(take.file, log: voiceLog)
                toast.show(.holdTalkTooShort)
                return
            }
            guard !take.transcript.isEmpty else {
                FileManager.default.removeIfPresent(take.file, log: voiceLog)
                toast.show(.holdTalkUnheard)
                return
            }
            sendVoiceNote(take)
        }
    }

    private func sendVoiceNote(_ take: VoiceTake) {
        let clip = VoiceClip(seconds: max(1, Int(take.duration.rounded())), clientId: take.id)
        if let world, world.takeVoiceNote(take.transcript, clip: clip) { return }
        if world?.isInWorld != true, connection.isLive {
            chat.say(take.transcript, voice: clip)
        } else {
            chat.composer.draft = take.transcript
            chat.send()
        }
    }

    // MARK: 换号

    /// 离开首页、换号时停掉连续语音（按住说话照原样，和拆 store 之前一样）。
    public func clear() {
        session?.stop()
        session = nil
        phase = nil
        caption = ""
    }
}
