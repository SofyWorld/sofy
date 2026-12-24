import SwiftUI
import SofyCore

/// 冷启动：系统启动图是一块和首页同色的底，接着 Sofy 本体（App 图标上那个）浮出来，
/// 下面的"Sofy"字标从模糊变清晰；这段时间里账号、长连接、第一次同步、头像和字体都已经在后台准备，
/// 等它们好了（或者等够了），本体和字标一起飞进顶部胶囊，变成头像和名字，首页已经是填好的样子。
/// 本机存着上一页对话时不等网络，动画放完就收；没存过才等服务端的第一页。
/// 最少 0.9 秒（动画要放完、停一下），最多 2.5 秒（连不上也不干等，对话区先摆占位气泡，悄悄接着连）。
/// 只在进程启动时出现一次：从后台回来不再放。
@MainActor
@Observable
final class LaunchCoordinator {
    static let shared = LaunchCoordinator()

    /// 开屏还盖在上面。结束后顶栏的名字才显示出来，接住飞过去的字标。
    private(set) var isSplashing: Bool
    /// 顶栏胶囊里名字的位置（全局坐标），字标往这里飞。
    @ObservationIgnored var wordmarkFrame: CGRect = .zero
    /// 顶栏胶囊里头像的位置，Sofy 本体往这里飞。
    @ObservationIgnored var avatarFrame: CGRect = .zero

    /// 首页的数据和连接。原来在 HomeView 里随视图创建，现在提到启动时就建好，开屏期间就去连、去同步；
    /// 离开首页（退出登录）就扔掉，下次进首页再建新的，和原来跟着视图走的生命周期一样。
    @ObservationIgnored private var home: HomeStores?
    @ObservationIgnored private var prepared = false
    @ObservationIgnored private var splashWaiters: [CheckedContinuation<Void, Never>] = []

    private init() {
        #if DEBUG
        // 截图、调界面用：-noSplash 跳过开屏。
        isSplashing = !ProcessInfo.processInfo.arguments.contains("-noSplash")
        #else
        isSplashing = true
        #endif
    }

    /// 启动时就开始准备：账号状态、首页的连接、头像、衬线字。几样同时进行，谁也不等谁。
    func prepare(for stage: AccountGate.Stage) {
        guard !prepared else { return }
        prepared = true
        // 开屏是把 Sofy 交到首页顶栏上的。去登录、引导页时没有落点，开屏只能原地淡掉，
        // 底下那页的 Sofy 早就落好了，两只换个位置大小接上很割裂。这些情况不放开屏，
        // 系统启动图过后直接是那一页，由它自己的出场（欢迎页的掉落）开场。
        if stage != .home { isSplashing = false }
        if stage == .home { _ = homeStores() }
        _ = UserAvatarStore.shared
        Task.detached(priority: .userInitiated) {
            // 衬线字第一次用到时要解析字体回退链，先在后台解析一次，首页第一帧不卡。
            SofySerifFace.warmUp()
        }
    }

    func homeStores() -> HomeStores {
        if let home { return home }
        let created = HomeStores.inApp()
        home = created
        return created
    }

    /// 已经建好的首页数据，开屏用它判断准备好了没有。
    var preparedHome: HomeStores? { home }

    func releaseHomeStores() {
        home = nil
    }

    func finishSplash() {
        isSplashing = false
        splashWaiters.forEach { $0.resume() }
        splashWaiters = []
    }

    /// 等开屏收起。读日历、健康这类重活放到这之后：开屏期间主线程要留给动画，不然 Sofy 落下来、跳进顶栏都会卡。
    func afterSplash() async {
        guard isSplashing else { return }
        await withCheckedContinuation { splashWaiters.append($0) }
    }
}

/// 开屏本身：首页的底色，中间一个字标。不加光晕、渐变，和首页一样只有黑白（试过字标后面垫一圈淡光，浅色下看得出圆边，去掉了）。
struct LaunchSplash: View {
    let stage: AccountGate.Stage
    /// 首页的数据，nil 表示要去的不是首页（登录、引导页不用等网络）。
    let home: HomeStores?
    /// 首页顶栏上显示的名字：是"Sofy"时字标飞过去接上，改过名就原地淡出。
    let homeName: String

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var revealed = false
    /// 字标比本体晚一拍清晰。
    @State private var wordmarkRevealed = false
    @State private var leaving = false
    /// 底色淡出，首页露出来。飞的时候比字标晚一点开始，不然字标从 Sofy 和问候上面穿过去，叠在一起很乱。
    @State private var uncovered = false
    /// 已经决定收场，防止同步完成和超时前后脚各收一次。
    @State private var handingOff = false
    @State private var minimumPlayed = false
    @State private var timedOut = false
    /// 连接试过一次但失败了（离线、后端没起）：不用等满 2.5 秒。
    @State private var connectFailed = false
    @State private var wordmarkFrame: CGRect = .zero
    @State private var logoFrame: CGRect = .zero
    /// 字标飞到顶栏要走的位移和缩放；nil 表示原地淡出。
    @State private var flight: Flight?
    /// 本体飞到头像位置。
    @State private var logoFlight: Flight?
    /// 起跳前蹲一下。
    @State private var crouching = false
    /// 本体飞行的横、竖位移分开走不同的曲线：竖着先走得快、横着后走，连起来是一道往上的弧，像跳过去的。
    @State private var logoX: CGFloat = 0
    @State private var logoY: CGFloat = 0
    @State private var logoScale: CGFloat = 1
    @State private var blinkTick = 0

    private struct Flight {
        var offset: CGSize
        var scale: CGFloat

        /// 从 source 飞到 target：中心对齐，按高度缩放。没有落点就是 nil。
        init?(from source: CGRect, to target: CGRect) {
            guard source.height > 0, target.height > 0 else { return nil }
            offset = CGSize(width: target.midX - source.midX, height: target.midY - source.midY)
            scale = min(target.height / source.height, target.width / source.width)
        }
    }

    private static let minimum: Duration = .milliseconds(900)
    private static let maximum: Duration = .milliseconds(2500)
    /// 起跳前蹲多久、飞多久。飞行用定长的曲线，不用弹簧：弹簧的尾巴比标称时长长，到点换成顶栏时还差一点，最后会跳一下。
    private static let crouch: Duration = .milliseconds(110)
    private static let flightDuration: TimeInterval = 0.5
    /// 落到顶栏后，开屏这份和顶栏那份交叉淡换。两份字的渲染不完全一样，硬切会闪。
    private static let landing: TimeInterval = 0.16

    /// 落下来的那一下：从上面掉下来，触地压扁、回弹、站稳。时长 0.62 秒。
    private struct Drop {
        var y: CGFloat = -64
        var scaleX: CGFloat = 0.94
        var scaleY: CGFloat = 1.08
        var opacity: Double = 0

        static let settled = Drop(y: 0, scaleX: 1, scaleY: 1, opacity: 1)
    }

    private var dataReady: Bool {
        guard stage == .home, let home, home.connection.isLive else { return true }
        return home.chat.synced || home.chat.restored || connectFailed
    }

    var body: some View {
        ZStack {
            Color.canvas
                .opacity(uncovered ? 0 : 1)
            VStack(spacing: 16) {
                logo
                wordmark
            }
            // 视觉中心比几何中心略高一点，放在正中会显得往下坠。
            .padding(.bottom, 40)
        }
        .ignoresSafeArea()
        .task { await run() }
        .onChange(of: dataReady) { finishIfReady() }
        .onChange(of: home?.connection.status) { old, new in
            if old == .connecting, new == .offline { connectFailed = true }
        }
        .accessibilityElement()
        .accessibilityLabel("Sofy")
    }

    /// Sofy 本体，和 App 图标、顶栏头像出自同一份几何；用顶栏头像的画法，飞过去落下时粗细对得上。
    /// 开屏期间它会眨眼，是活的。
    private var logo: some View {
        // keyframeAnimator 的内容闭包可能不在主线程上跑：先把要用的两个值取出来，闭包里不读 View 的属性。
        // 换个名字：同名遮蔽时编译器还是当成读 View 的属性，报跨线程。
        let still = reduceMotion
        let shown = revealed
        return SofyView(mood: .idle, style: .badge)
            .blinking(on: blinkTick)
            .frame(width: 92)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { logoFrame = $0 }
            .keyframeAnimator(initialValue: still ? Drop.settled : Drop(), trigger: still ? false : shown) { content, drop in
                content
                    .scaleEffect(x: drop.scaleX, y: drop.scaleY, anchor: .bottom)
                    .offset(y: drop.y)
                    .opacity(still ? (shown ? 1 : 0) : drop.opacity)
            } keyframes: { _ in
                KeyframeTrack(\.y) {
                    LinearKeyframe(0, duration: 0.3, timingCurve: Motion.Splash.fall)
                    LinearKeyframe(-10, duration: 0.15, timingCurve: Motion.Splash.lift)
                    LinearKeyframe(0, duration: 0.17, timingCurve: Motion.Splash.fall)
                }
                KeyframeTrack(\.scaleY) {
                    LinearKeyframe(1.06, duration: 0.28)
                    LinearKeyframe(0.84, duration: 0.07, timingCurve: Motion.Splash.lift)
                    LinearKeyframe(1.05, duration: 0.14, timingCurve: Motion.Splash.lift)
                    LinearKeyframe(1, duration: 0.13, timingCurve: Motion.Splash.settle)
                }
                KeyframeTrack(\.scaleX) {
                    LinearKeyframe(0.95, duration: 0.28)
                    LinearKeyframe(1.13, duration: 0.07, timingCurve: Motion.Splash.lift)
                    LinearKeyframe(0.97, duration: 0.14, timingCurve: Motion.Splash.lift)
                    LinearKeyframe(1, duration: 0.13, timingCurve: Motion.Splash.settle)
                }
                KeyframeTrack(\.opacity) {
                    LinearKeyframe(1, duration: 0.14)
                }
            }
            // 起跳前蹲一下，跳起来时身子拉长一点再落回原样。
            .scaleEffect(x: crouching ? 1.08 : 1, y: crouching ? 0.88 : 1, anchor: .bottom)
            .opacity(logoFlight != nil || !leaving ? 1 : 0)
            .scaleEffect(logoFlight == nil ? (leaving && !reduceMotion ? 1.04 : 1) : logoScale)
            .offset(x: logoX, y: logoY)
    }

    private var wordmark: some View {
        Text("Sofy")
            .font(.splashWordmark)
            .foregroundStyle(Color.ink)
            .fixedSize()
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { wordmarkFrame = $0 }
            .opacity(wordmarkRevealed && (flight != nil || !leaving) ? 1 : 0)
            .blur(radius: wordmarkRevealed ? 0 : (reduceMotion ? 0 : 8))
            .scaleEffect(wordmarkRevealed ? 1 : (reduceMotion ? 1 : 0.94))
            // 有落点就飞过去；没有就原地轻轻放大一点再淡掉，像退到镜头后面。
            .scaleEffect(leaving ? (flight?.scale ?? (reduceMotion ? 1 : 1.04)) : 1)
            .offset(leaving ? (flight?.offset ?? .zero) : .zero)
    }

    private func run() async {
        // .task 在第一帧上屏之前就开始了：这时候改状态会并进初始那一帧，动画没放就算"放完了"。
        // 等屏幕真的刷过两帧再开始淡入，最短时间也从这一刻算，不然字标还没清晰就飞走了。
        await DisplayFrames.wait(2)
        withAnimation(Motion.Splash.appear) { revealed = true }
        // 字标等 Sofy 落地那一下再清晰起来。
        withAnimation(reduceMotion ? Motion.Splash.appear : Motion.Splash.wordmarkIn.delay(0.3)) {
            wordmarkRevealed = true
        }
        // 站稳了眨一下眼，告诉你它是活的。
        if !reduceMotion {
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(680))
                blinkTick += 1
            }
        }
        // 放完再停一小会儿，让人看清字标。
        try? await Task.sleep(for: reduceMotion ? .milliseconds(450) : Self.minimum)
        minimumPlayed = true
        finishIfReady()
        try? await Task.sleep(for: Self.maximum - Self.minimum)
        timedOut = true
        finishIfReady()
    }

    private func finishIfReady() {
        guard minimumPlayed, dataReady || timedOut, !handingOff else { return }
        handingOff = true
        if stage == .home, !reduceMotion {
            if homeName == "Sofy" { flight = Flight(from: wordmarkFrame, to: LaunchCoordinator.shared.wordmarkFrame) }
            logoFlight = Flight(from: logoFrame, to: LaunchCoordinator.shared.avatarFrame)
        }
        Task { @MainActor in
            if let logoFlight {
                // 蹲一下，再沿着弧线跳进顶栏的头像位置。
                withAnimation(Motion.Splash.crouch) { crouching = true }
                try? await Task.sleep(for: Self.crouch)
                let duration = Self.flightDuration
                withAnimation(.timingCurve(0.45, 0, 0.2, 1, duration: duration)) {
                    logoX = logoFlight.offset.width
                    logoScale = logoFlight.scale
                    leaving = true
                }
                withAnimation(.timingCurve(0.25, 0, 0.1, 1, duration: duration)) { logoY = logoFlight.offset.height }
                withAnimation(Motion.Splash.straighten) { crouching = false }
            } else {
                withAnimation(.timingCurve(0.45, 0, 0.2, 1, duration: Self.flightDuration)) { leaving = true }
            }
            // 底色等快落地了再淡：早淡的话，字标从首页的对话上面穿过去，字叠着字很乱。
            withAnimation(Motion.Splash.uncover.delay(flight == nil && logoFlight == nil ? 0 : 0.3)) { uncovered = true }
            try? await Task.sleep(for: .seconds(Self.flightDuration))
            withAnimation(Motion.Splash.land(seconds: Self.landing)) { LaunchCoordinator.shared.finishSplash() }
        }
    }
}

/// 等屏幕刷新几帧（CADisplayLink），确认画面真的上屏了。
@MainActor
private final class DisplayFrames: NSObject {
    private var remaining: Int
    private var continuation: CheckedContinuation<Void, Never>?
    private var link: CADisplayLink?

    private init(_ count: Int) {
        remaining = count
    }

    static func wait(_ count: Int) async {
        let frames = DisplayFrames(count)
        await withCheckedContinuation { continuation in
            frames.continuation = continuation
            #if os(iOS)
            let link = CADisplayLink(target: frames, selector: #selector(tick))
            #else
            guard let link = NSScreen.main?.displayLink(target: frames, selector: #selector(tick)) else {
                continuation.resume()
                frames.continuation = nil
                return
            }
            #endif
            frames.link = link
            link.add(to: .main, forMode: .common)
        }
    }

    @objc private func tick() {
        remaining -= 1
        guard remaining <= 0 else { return }
        // CADisplayLink 强引用 target，这里 invalidate 掉才放得开。
        link?.invalidate()
        link = nil
        continuation?.resume()
        continuation = nil
    }
}
