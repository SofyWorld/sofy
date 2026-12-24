import Foundation

/// store 改状态时只说「这是哪一种变化」，怎么动、震不震由界面层决定：store 里不写 SwiftUI 的动画，也不碰 UIKit 的触感。
///
/// 由 HomeStores 接上拆 store 之前写死在 HomeModel 里的那套动画和触感（`StoreMotion.live`，在 App 的 Sofy/CoreLive/StoreMotion+Live.swift）。
/// 以后可以换成在视图上 `.animation(_:value:)`、`.haptic(_:trigger:)`，那时这里对应的那一类就能删掉。测试用 `.none`：状态照改，不动、不震。
public struct StoreMotion {
    /// 一类变化。界面层按它挑曲线，store 不管具体怎么动。
    public enum Cue: CaseIterable {
        /// 对话里新来一条、一段新的短消息长出来、压着的卡片从下面滑进来。
        case arrival
        /// 撤掉一条、发失败收回。
        case removal
        /// 状态的出现和收起：正在输入停住、没回上来、在想、网络不好、连续语音开关。
        case status
        /// 回答过的那组选项收起。
        case choicesCollapse
        /// 气泡角上的表情。
        case reaction
        /// 输入框上方待发的照片、文件进出。
        case attachment
        /// 他收起一张卡、一期封面、一个兴趣。
        case dismissal
        /// 顶上胶囊展开说一句（用量快用完）、收回。
        case notice
        /// 提示条出来、收回。
        case toastIn, toastOut
        /// 按住说话：录音的样子出来、收起；手指滑进滑出取消区。
        case holdTalk, holdTalkCancel
        /// 慢一点、软一点地进来：故事里的一行话、离线演示打出来的话。
        case softArrival
        /// 故事里：世界的样子变了、进出一个世界；胶囊展开、收回。
        case worldUpdate, worldScene, activityIn, activityOut
        /// 插在看不见的上方，不带动画（往上翻取到的更早一页）。
        case silent
    }

    /// 一下触感。
    public enum Haptic: CaseIterable {
        /// 轻点：好看、不要这样、收起、点表情。
        case tap
        /// 按下开始录音。
        case press
        /// 手指滑进、滑出取消区。
        case tick
        /// 他拍了拍 Sofy。
        case knock
        /// Sofy 拍回来：轻震两下。
        case doubleTap
    }

    /// 在这一类动画里改状态。
    public var animate: @MainActor (_ cue: Cue, _ change: () -> Void) -> Void
    /// 震一下。
    public var feel: @MainActor (_ haptic: Haptic) -> Void

    public init(animate: @escaping @MainActor (_ cue: Cue, _ change: () -> Void) -> Void, feel: @escaping @MainActor (_ haptic: Haptic) -> Void) {
        self.animate = animate
        self.feel = feel
    }

    /// 状态照改，不动、不震（测试、离屏）。
    public static var none: StoreMotion {
        StoreMotion(animate: { _, change in change() }, feel: { _ in })
    }
}
