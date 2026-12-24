import Foundation

// 说话要用的麦克风、语音识别和念字都在 App 那边（VoiceSession、HoldToTalk，用 AVFoundation 和 Speech）。
// VoiceController 只认下面这两样，App 把真的接进来（VoiceController.Hardware.live），测试里换成假的。

/// 连续语音：听 → 想 → 说 → 再听，随时可以打断。
@MainActor
public protocol VoiceConversation: AnyObject {
    /// 他正在说的话（还没说完）。
    var onPartial: (String) -> Void { get set }
    /// 他说完了一句，交给 Sofy。
    var onUtterance: (String) -> Void { get set }
    /// Sofy 这一轮的话念完了，回到听。
    var onSpeakingDone: () -> Void { get set }
    /// 他在气泡那里点了停。
    var onSpeakingStopped: () -> Void { get set }
    /// 没权限、没法识别之类，说一声（字已经是给人看的）。
    var onProblem: (String) -> Void { get set }

    func start() async
    func stop()
    /// 不等停顿，现在就把这句发出去。
    func sendNow()
    /// Sofy 回话出了一段字，接着念。
    func speak(_ delta: String, itemID: String)
    func finishReply()
    func stopSpeaking()
}

/// 按住说话：按着录、一边在本机转字，松手交出录好的一条。
@MainActor
public protocol HoldTalkRecording: AnyObject {
    /// 他正在说的话（转出来的字）。
    var onPartial: (String) -> Void { get set }
    /// 手指刚按下：从这一刻算时长（引擎晚一帧才开）。
    func markPressed()
    func start(onFailure: @escaping @MainActor (String) -> Void) throws
    /// 松手：等识别给完最后的字，交出这一条；什么都没录到是 nil。
    func finish() async -> VoiceTake?
    func cancel()
}

/// 按住说话录好的一条。录音只存在这台手机上，按 id 找。
public struct VoiceTake: Sendable {
    public let id: String
    public let transcript: String
    public let duration: TimeInterval
    public let file: URL

    public init(id: String, transcript: String, duration: TimeInterval, file: URL) {
        self.id = id
        self.transcript = transcript
        self.duration = duration
        self.file = file
    }
}

extension VoiceController {
    /// 这台设备上说话用的东西。正式跑用 `.live`（App 里）。
    public struct Hardware {
        /// 开一次连续语音。
        public var conversation: @MainActor () -> any VoiceConversation
        /// 按住说话的录音机，按一次一个。
        public var recorder: @MainActor () -> any HoldTalkRecording
        /// 麦克风和语音识别都允许过了。
        public var recorderAuthorized: @MainActor () -> Bool
        /// 问一遍权限，被拒了是 false。
        public var requestRecorderAuthorization: @MainActor () async -> Bool
        /// 清掉太旧的本机录音（在后台跑）。
        public var pruneNotes: @Sendable () -> Void
        /// 短于 shortest 当手滑；到了 longest 自动发出。
        public var shortest: TimeInterval
        public var longest: TimeInterval

        public init(conversation: @escaping @MainActor () -> any VoiceConversation, recorder: @escaping @MainActor () -> any HoldTalkRecording,
                    recorderAuthorized: @escaping @MainActor () -> Bool, requestRecorderAuthorization: @escaping @MainActor () async -> Bool,
                    pruneNotes: @escaping @Sendable () -> Void, shortest: TimeInterval, longest: TimeInterval) {
            self.conversation = conversation
            self.recorder = recorder
            self.recorderAuthorized = recorderAuthorized
            self.requestRecorderAuthorization = requestRecorderAuthorization
            self.pruneNotes = pruneNotes
            self.shortest = shortest
            self.longest = longest
        }
    }
}
