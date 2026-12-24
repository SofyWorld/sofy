import Foundation
import Testing
import SofyCore

/// App 这边接给 SofyCore 的东西（Sofy/CoreLive/，ScreenInbox 这些本机存的）。store 自己的测试在 SofyCore 包里（SofyCoreTests）。
@MainActor
struct CoreLiveTests {
    @Test func everyMotionCueKeepsItsCurve() {
        // 拆 store 之前写死在 HomeModel 里的那几种动画，一类都不能丢；只有往上翻取更早一页不带动画。
        for cue in StoreMotion.Cue.allCases {
            #expect((cue.animation == nil) == (cue == .silent), "\(cue)")
        }
    }

    @Test func everyMoodHasAFace() {
        for cue in MoodCue.allCases {
            #expect(SofyMood(cue).rawValue == cue.rawValue)
        }
    }

    @Test func inboxReadsSizeFromFileName() {
        #expect(ScreenInbox.dimensions(in: "1730790000000-590x1280.jpg")! == (590, 1280))
        #expect(ScreenInbox.dimensions(in: "1730790000000-0x1280.jpg") == nil)
        #expect(ScreenInbox.dimensions(in: "broken.jpg") == nil)
        // 现在的名字中间多一段随机的（同一毫秒按两下也不撞），宽高照样从最后一段读。
        #expect(ScreenInbox.dimensions(in: "1730790000000-3f9a2c1b-590x1280.jpg")! == (590, 1280))
    }
}
