import SwiftUI
import SofyCore

/// 没有导航栏：左右两个玻璃圆按钮，中间是"头像加一个词"的胶囊，内容从下面滚过。
/// 现实里是 Sofy 和它的名字；进了世界换成主持人。主持人有动态时（在想、剧情里发生了事、换了地方），
/// 胶囊像灵动岛一样往下展开说出来，几秒后收回。
struct TopBar: View {
    let name: String
    let mood: SofyMood
    var world: World?
    var activity: HostActivity?
    /// 左右两个圆按钮的图标。首页是主控台和故事（账号菜单挪进主控台）；故事里是回到 Sofy 和你在这里。
    /// 左上角没有按钮（nil）时那个位置空着：首页头像和设置收回抽屉的刊头里。
    var menuSymbol: String?
    var menuLabel: String
    var moreSymbol: String
    var moreLabel: String
    /// 给了就把右上角画成今天文件夹（首页的中控台入口）：和左边一样的玻璃圆钮，圆里一只小夹子插着今天最前面几张卡的缩略。
    var moreFolderCards: [ThingCard]?
    let onMenu: () -> Void
    let onSofy: () -> Void
    let onMore: () -> Void
    /// 双击中间的 Sofy 是拍一拍（和微信双击头像一样）。只在首页给，世界里没有。
    var onNudge: (() -> Void)?
    /// 被拍了（他拍她，或者她拍回他）就加一，头像晃一下。
    var nudgeTick = 0
    /// 给了就把左上角的按钮当成转场的起点：点开的页面从按钮里放大出来，关上时缩回去。
    var menuTransition: Namespace.ID?
    /// 快用完时中间 Sofy 的胶囊像灵动岛一样展开说一句（只说一次），点了去 Sofy Plus。只在首页给。
    var notice: String?
    var onNotice: (() -> Void)?

    /// 顶栏圆按钮和胶囊的高度：44，和系统导航栏的玻璃按钮一样大。
    /// 原来是 48，主控台改用系统导航栏后，里外两处按钮差了 4 点，进出时看得出来。
    static let buttonSize: CGFloat = 44

    /// 展开时的宽度，给左右两个圆按钮各留出一点空。
    private static let expandedWidth: CGFloat = 262

    private var expanded: Bool { (activity != nil && world != nil) || (notice != nil && world == nil) }

    var body: some View {
        ZStack(alignment: .top) {
            HStack {
                if let menuSymbol {
                    GlassCircleButton(symbol: menuSymbol, label: menuLabel, size: Self.buttonSize, action: onMenu)
                        .modifier(TransitionSource(namespace: menuTransition))
                } else {
                    Color.clear.frame(width: Self.buttonSize, height: Self.buttonSize)
                }
                Spacer()
                if let moreFolderCards {
                    Button(action: onMore) {
                        TodayFolderGlyph(cards: moreFolderCards)
                    }
                    .buttonStyle(PressableStyle())
                    .accessibilityLabel(moreLabel)
                    .accessibilityValue(String(localized: "\(moreFolderCards.count) 张", comment: "读屏：首页右上角今天有几张卡"))
                } else {
                    GlassCircleButton(symbol: moreSymbol, label: moreLabel, size: Self.buttonSize, action: onMore)
                }
            }
            island
        }
        .glassGroup()
        .padding(.horizontal, 14)
        .padding(.top, 6)
    }

    /// 进了世界，换了装的还是 Sofy；老后端没给装扮时才是主持人的名字。
    private var speakerName: String {
        guard let world, world.host.outfit == nil else { return name }
        return world.host.name
    }

    @ViewBuilder
    private var island: some View {
        if let onNudge {
            // 单击看 Sofy、双击拍一拍：单击要等一下确认不是双击，和微信点头像一样。
            islandLabel
                .glassSurface(in: .rect(cornerRadius: Radius.tile, style: .continuous))
                .onTapGesture(count: 2, perform: onNudge)
                .onTapGesture { if notice != nil, let onNotice { onNotice() } else { onSofy() } }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel(accessibilityText)
                .accessibilityHint("连点两下拍一拍")
                .accessibilityAction(named: "拍一拍", onNudge)
        } else {
            Button(action: onSofy) { islandLabel }
                .buttonStyle(PressableStyle())
                .glassSurface(in: .rect(cornerRadius: expanded ? 26 : 24, style: .continuous))
                .accessibilityLabel(accessibilityText)
        }
    }

    private var islandLabel: some View {
        HStack(spacing: expanded ? 10 : 8) {
            avatar
                .frame(width: expanded ? 46 : 34, height: expanded ? 40 : 28)
                .keyframeAnimator(initialValue: NudgeWobble(), trigger: nudgeTick) { content, wobble in
                    content
                        .rotationEffect(.degrees(wobble.angle), anchor: .bottom)
                        .scaleEffect(wobble.scale, anchor: .bottom)
                } keyframes: { _ in
                    KeyframeTrack(\.angle) {
                        SpringKeyframe(-14, duration: 0.12)
                        SpringKeyframe(11, duration: 0.14)
                        SpringKeyframe(-6, duration: 0.14)
                        SpringKeyframe(0, duration: 0.3)
                    }
                    KeyframeTrack(\.scale) {
                        SpringKeyframe(0.86, duration: 0.1)
                        SpringKeyframe(1.08, duration: 0.18)
                        SpringKeyframe(1, duration: 0.4)
                    }
                }
                .modifier(LaunchAvatarTarget(active: world == nil))
                .id(world?.id ?? "sofy")
                .transition(.scale(scale: 0.4).combined(with: .opacity))
            if let activity, world != nil {
                VStack(alignment: .leading, spacing: 2) {
                    Text(speakerName)
                        .font(.small14.weight(.medium))
                        .foregroundStyle(Color.mute)
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        if let symbol = activity.symbol {
                            Image(systemName: symbol).font(.small14)
                        }
                        Text(activity.text)
                            .font(.label15)
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(Color.ink)
                }
                .transition(.opacity.combined(with: .scale(scale: 0.9, anchor: .leading)))
                Spacer(minLength: 0)
            } else if let notice, world == nil {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .font(.small14.weight(.medium))
                        .foregroundStyle(Color.mute)
                    Text(notice)
                        .sofyText(.label)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .transition(.opacity.combined(with: .scale(scale: 0.9, anchor: .leading)))
                Spacer(minLength: 0)
            } else {
                Text(speakerName)
                    .font(.sofyWordmark)
                    .lineLimit(1)
                    .foregroundStyle(Color.ink)
                    .modifier(LaunchWordmarkTarget(active: world == nil))
                    .transition(.opacity)
            }
        }
        .padding(.leading, expanded ? 10 : 8)
        .padding(.trailing, expanded ? 16 : 18)
        .padding(.vertical, expanded ? 10 : 0)
        .frame(width: expanded ? Self.expandedWidth : nil)
        .frame(minHeight: Self.buttonSize)
        .contentShape(.rect(cornerRadius: Radius.tile, style: .continuous))
    }

    private var accessibilityText: String {
        if let notice, world == nil { return String(localized: "\(name)：\(notice)", comment: "顶栏胶囊展开说话时的读屏名：Sofy：说的那句") }
        guard let world else { return String(localized: "查看 \(name)", comment: "顶栏胶囊的读屏名，name 是 Sofy") }
        if let activity { return String(localized: "\(world.host.name)：\(activity.text)", comment: "世界里顶栏胶囊的读屏名：主持人：正在发生的事") }
        return String(localized: "\(world.host.name)，\(world.sceneLine)", comment: "世界里顶栏胶囊的读屏名：主持人，地点和时间")
    }

    @ViewBuilder
    private var avatar: some View {
        if let host = world?.character {
            WorldFigure(host: host, mood: mood, style: .badge)
        } else {
            SofyView(mood: mood, style: .badge)
        }
    }
}

struct GlassCircleButton: View {
    let symbol: String
    let label: String
    var size: CGFloat = 50
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            icon
                .foregroundStyle(Color.ink)
                .frame(width: size, height: size)
                .contentShape(.circle)
        }
        .buttonStyle(PressableStyle())
        .glassSurface(in: .circle)
        .accessibilityLabel(label)
    }

    /// 认得的名字换成 SofyGlyph；"person.crop.circle" 是他自己的头像（首页右上角进设置）；别的符号照旧。
    @ViewBuilder
    private var icon: some View {
        if symbol == "person.crop.circle" {
            UserAvatarView(size: size - 8)
        } else if let glyph = SofyGlyph(symbol: symbol) {
            // 骨架图标用 Sofy 自己那一套（见 SofyGlyph），44 的按钮里画 20。
            SofyGlyphView(glyph, size: (size * 0.455).rounded())
        } else {
            Image(systemName: symbol)
                .symbolRenderingMode(.monochrome)
                .font(.roundButtonGlyph(for: size))
        }
    }
}

/// 有命名空间时把视图标成缩放转场的起点。
private struct TransitionSource: ViewModifier {
    let namespace: Namespace.ID?

    func body(content: Content) -> some View {
        if let namespace {
            content.matchedTransitionSource(id: TopBar.menuTransitionId, in: namespace)
        } else {
            content
        }
    }
}

extension TopBar {
    static let menuTransitionId = "top-bar-menu"
}

/// 首页顶栏的头像是开屏里 Sofy 本体的落点，和名字一样：报位置，开屏收起前先藏着。
private struct LaunchAvatarTarget: ViewModifier {
    let active: Bool

    func body(content: Content) -> some View {
        if active {
            content
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: {
                    LaunchCoordinator.shared.avatarFrame = $0
                }
                .opacity(LaunchCoordinator.shared.isSplashing ? 0 : 1)
        } else {
            content
        }
    }
}

/// 首页顶栏的名字是开屏字标的落点：报出自己的位置，开屏没收起之前先藏着，等飞过来的字标落下再换成自己。
private struct LaunchWordmarkTarget: ViewModifier {
    let active: Bool

    func body(content: Content) -> some View {
        if active {
            content
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: {
                    LaunchCoordinator.shared.wordmarkFrame = $0
                }
                .opacity(LaunchCoordinator.shared.isSplashing ? 0 : 1)
        } else {
            content
        }
    }
}

/// 拍一拍时头像晃的那一下：往一边歪、弹回来，先缩一下再鼓一下，像被戳了。
private struct NudgeWobble {
    var angle = 0.0
    var scale = 1.0
}
