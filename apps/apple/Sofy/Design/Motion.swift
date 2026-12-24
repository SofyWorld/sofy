import SwiftUI

/// 动效只有这几种曲线。东西不凭空出现、不凭空消失：同一个东西变形过去。
/// 只动 transform、opacity（位移、缩放、旋转、透明），不动 frame、padding 这些排版尺寸，滚动和拖动时才不掉帧。
enum Motion {
    /// 按下：缩到 0.97，配一下轻触感。手指一碰就要有反应，所以只有 0.1 秒。
    static let press = Animation.easeOut(duration: 0.1)
    /// 小变化：一个开关、一个数、一个点换位置。
    static let small = Animation.snappy(duration: 0.2)
    /// 挪动：东西从这里到那里，换一页、展开收起。
    static let move = Animation.smooth(duration: 0.3)
    /// 落定：有分量的东西放下、拿起，冲过头 8% 左右再停稳。
    static let settle = Animation.spring(response: 0.42, dampingFraction: 0.78)
    /// 换场：颜色铺满一张卡、一张票飞进近期，慢进慢出。
    static let scene = Animation.easeInOut(duration: 0.52)
    static let sceneSeconds: Double = 0.52
    /// 一组东西依次动：每个晚 30ms。
    static let staggerSeconds: Double = 0.03
    /// 出现：淡入，往上浮 6。
    static let rise = Animation.easeOut(duration: 0.24)
    /// 同一个东西换形状：弹簧。
    static let morph = Animation.spring(duration: 0.46, bounce: 0.18)
    /// 快一点、带一点弹：一块东西展开收起、一个控件换样子（比 small 大一号的东西）。
    static let quick = Animation.snappy(duration: 0.3)
    /// 淡入淡出：字、提示、一层遮罩出现消失。
    static let fade = Animation.smooth(duration: 0.25)
    /// 离开：东西走掉时先慢后快，不拖泥带水。
    static let exit = Animation.easeIn(duration: 0.18)
    /// 弹一下：点了个表情、贴纸落下、小东西冒出来，冲过头再回来。
    static let pop = Animation.spring(response: 0.35, dampingFraction: 0.6)
    /// 整页换场：登录、引导、权限一页换一页，慢一点、稳一点。
    static let page = Animation.smooth(duration: 0.5)
    /// 有重量的大件挪到位：抽屉里的一张卡拉开、一摞换顺序。
    static let heavy = Animation.spring(duration: 0.5, bounce: 0.22)
    /// 首页拉起的整页抽屉（中控台、设置）弹上来、收下去：几乎不回弹的弹簧，和系统抽屉一样快。
    /// 用弹簧不用定长曲线：收到一半再点，从当前位置带着速度掉头，不用等收完（InstantDrawer）。
    static let drawer = Animation.spring(response: 0.38, dampingFraction: 0.9)
    /// 视频封面慢慢推近一点又退回去：告诉他这是一段能看的视频，不抢眼（八秒一来回，减弱动态效果时不动）。
    static let drift = Animation.easeInOut(duration: 8).repeatForever(autoreverses: true)
    /// 呼吸圈吸一口、呼一口：慢进慢出，时长就是这一口的秒数（卡片规范「呼吸圈」）。
    static func breath(seconds: Int) -> Animation { .easeInOut(duration: Double(seconds)) }
    /// 一直匀速走的一遍（循环视频底下那根线），走完从头再来。
    static func sweep(seconds: Double) -> Animation { .linear(duration: seconds).repeatForever(autoreverses: false) }
    /// 流式生成时，一个节点接一个节点出来的间隔。
    static let perNode: Duration = .milliseconds(170)
    static let perNodeSeconds: Double = 0.17
    /// 出现时往上浮多少。
    static let riseDistance: CGFloat = 6

    // 从界面里收进来的几条（数值照旧，界面里不再写曲线）。
    /// 平稳的半秒（系统默认的 smooth）：东西走掉、状态换、提示收起、滚到某一处。
    static let glide = Animation.smooth
    /// 利落的半秒（系统默认的 snappy）：附件、提示进来，一层收起。
    static let snap = Animation.snappy
    /// 结果换上来：拍照翻译的结果、故事里一段更新。
    static let reveal = Animation.smooth(duration: 0.4)
    /// 对话里不抢眼地长出一条（不是他在等的回话）。
    static let softArrival = Animation.smooth(duration: 0.38)
    /// 按住说话松手取消：比 small 再快一点收回去。
    static let letGo = Animation.snappy(duration: 0.18)
    /// 大件收走（实时活动那块退场），比 heavy 少一点弹。
    static let heavyOut = Animation.spring(duration: 0.45, bounce: 0.15)
    /// 一个两档的开关换边（原文 / 译文）。
    static let toggle = Animation.smooth(duration: 0.2)
    /// 一张卡在原地展开、收起（拍菜单翻译里点开一道菜）。
    static let expand = Animation.smooth(duration: 0.35)
    /// 拍照翻译：结果页出现、译文从上往下扫一遍、每块译文依次淡进来（各块自己加 delay）、识字时那道光来回扫。
    static let scanAppear = Animation.easeOut(duration: 0.3)
    static let scanSweepOnce = Animation.easeInOut(duration: 0.8)
    static let scanLabelIn = Animation.easeOut(duration: 0.25)
    static let scanSweep = Animation.easeInOut(duration: 1.4).repeatForever(autoreverses: false)

    /// 开屏的编排（LaunchSplash）：Sofy 掉下来、弹一下、站稳、眨眼，再跳进顶栏。只在这一处用。
    enum Splash {
        /// 关键帧：往下落（先慢后快）、往上弹和压扁拉长（先快后慢）、回到原样（慢进慢出）。
        static let fall = UnitCurve.easeIn
        static let lift = UnitCurve.easeOut
        static let settle = UnitCurve.easeInOut
        /// 底色和 Sofy 淡进来；减弱动态效果时字标也用这一条。
        static let appear = Animation.easeOut(duration: 0.3)
        /// 字标等 Sofy 落地再清晰起来（外面加 0.3 秒的 delay）。
        static let wordmarkIn = Animation.smooth(duration: 0.6)
        /// 起跳前蹲一下、跳起来时站直。
        static let crouch = Animation.easeOut(duration: 0.11)
        static let straighten = Animation.easeOut(duration: 0.3)
        /// 底色淡掉，露出首页。
        static let uncover = Animation.easeInOut(duration: 0.3)
        /// 落进顶栏那一下。
        static func land(seconds: Double) -> Animation { .easeOut(duration: seconds) }
    }
}

extension AnyTransition {
    /// 淡入，往上浮 6。
    static var rise: AnyTransition {
        .opacity.combined(with: .offset(y: Motion.riseDistance)).animation(Motion.rise)
    }
}

/// 一个接一个出来：第 index 个延后 index × 170ms 淡入、上浮 6。
struct StaggeredRise: ViewModifier {
    let index: Int
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown ? 0 : Motion.riseDistance)
            .onAppear {
                withAnimation(Motion.rise.delay(Double(index) * Motion.perNodeSeconds)) { shown = true }
            }
    }
}

extension View {
    /// 图里的节点一个接一个出来。
    func staggeredRise(_ index: Int) -> some View { modifier(StaggeredRise(index: index)) }
}
