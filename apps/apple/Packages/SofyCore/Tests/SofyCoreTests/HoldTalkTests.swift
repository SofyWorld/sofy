import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 按住说话：麦克风和识别是接进来的（VoiceController.Hardware），这里用假的录音机，不碰系统。
@MainActor
struct HoldTalkTests {
    private func take(seconds: TimeInterval, transcript: String) -> VoiceTake {
        VoiceTake(id: "clip-1", transcript: transcript, duration: seconds, file: URL(fileURLWithPath: "/tmp/sofy-tests-clip-1.m4a"))
    }

    @Test func aHeldLineIsSentWithItsClip() async throws {
        let fx = StoreFixture(voice: .recording(take(seconds: 3.4, transcript: "明天七点叫我")))
        fx.stores.voice.beginHoldTalk()
        #expect(fx.stores.voice.holdTalk != nil)
        #expect(fx.chat.mood == .listen)
        fx.stores.voice.endHoldTalk(send: true)
        #expect(fx.stores.voice.holdTalk == nil)
        #expect(await eventually { fx.transport.last("say")?["voiceSeconds"] as? Int == 3 })
        #expect(fx.chat.feed.last?.voice == VoiceClip(seconds: 3, clientId: "clip-1"))
    }

    @Test func aTooShortPressIsNotSent() async {
        let fx = StoreFixture(voice: .recording(take(seconds: 0.4, transcript: "嗯")))
        fx.stores.voice.beginHoldTalk()
        fx.stores.voice.endHoldTalk(send: true)
        #expect(await eventually { fx.stores.toasts.message == said(.holdTalkTooShort) })
        #expect(fx.transport.last("say") == nil)
    }

    @Test func noMicrophoneAsksFirstAndDoesNotRecord() async {
        let fx = StoreFixture()
        fx.stores.voice.beginHoldTalk()
        #expect(fx.stores.voice.holdTalk == nil)
        #expect(await eventually { fx.stores.toasts.message == said(.holdTalkNeedsPermission) })
    }
}
