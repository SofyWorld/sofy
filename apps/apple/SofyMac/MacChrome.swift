import SwiftUI
import SofyCore

/// Mac 主窗口的几样外壳：
/// 左栏顶上铺满的分段切换、左栏底下的头像栏、对话栏顶上的 Sofy 胶囊。

extension View {
    /// 浮在纯色底上的玻璃（Mac 的分段切换、标题胶囊、头像栏）：底下没有内容可折射时，系统玻璃在深浅色底上几乎看不见边，
    /// 补一圈细边和一层很淡的投影，把它从底上托起来。
    func floatingGlass<S: InsettableShape>(in shape: S) -> some View {
        glassSurface(in: shape, interactive: false)
            .overlay(shape.strokeBorder(Color.line, lineWidth: 1))
            .shadow(color: MacChrome.lift, radius: 10, y: 3)
    }
}

enum MacChrome {
    /// 浮起来的东西底下那层投影。
    static let lift = Color.black.opacity(0.07)
    /// 分段切换、头像栏的高。
    static let tabHeight: CGFloat = 28
    static let barHeight: CGFloat = 52
    /// 对话栏顶上那一条：玻璃胶囊 32 高，上下各留 6。
    static let chatHeader: CGFloat = 44
    static let chatPill: CGFloat = 32
}

/// 左栏顶上的分段切换：铺满一行，宋体字，选中那段是一块浮起来的卡片底胶囊，换段时滑过去。
/// 系统的分段在 Mac 上是灰色小控件、系统字。
struct MacTabStrip: View {
    @Binding var selection: MainDrawer.Tab
    @Namespace private var pill
    @State private var hovered: MainDrawer.Tab?

    var body: some View {
        HStack(spacing: 0) {
            ForEach(MainDrawer.Tab.allCases, id: \.self) { tab in
                let selected = tab == selection
                Button {
                    withAnimation(Motion.quick) { selection = tab }
                } label: {
                    Text(tab.title)
                        .font(.faceTitleSmall)
                        .foregroundStyle(selected ? Color.ink : hovered == tab ? Color.ink2 : Color.mute)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(maxWidth: .infinity)
                        .frame(height: MacChrome.tabHeight)
                        .background {
                            if selected {
                                Capsule()
                                    .fill(Color.card)
                                    .shadow(color: MacChrome.lift, radius: 2, y: 1)
                                    .matchedGeometryEffect(id: "pill", in: pill)
                            }
                        }
                        .contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .onHover { hovered = $0 ? tab : (hovered == tab ? nil : hovered) }
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Color.panel, in: .capsule)
        .floatingGlass(in: .capsule)
        .haptic(.select, trigger: selection)
    }
}

/// 左栏最下面：他的头像和名字，右边一个设置圆钮。点哪儿都进设置（主控台里推进去，和 iPhone 点头像一样）。
struct MacAccountBar: View {
    private let profile = UserAvatarStore.shared

    var body: some View {
        HStack(spacing: Space.row) {
            Button(action: openSettings) {
                HStack(spacing: Space.inline) {
                    UserAvatarView(size: 32)
                    Text(profile.name.isEmpty ? String(localized: "hub.masthead.you", defaultValue: "你", comment: "主控台左上角：他还没起名字时写在头像旁边的称呼") : profile.name)
                        .sofyText(.headline)
                        .lineLimit(1)
                }
                .contentShape(.rect)
            }
            .buttonStyle(PressableStyle())
            Spacer(minLength: 0)
            GlassCircleButton(symbol: "gearshape", label: String(localized: "设置", comment: "Mac 左栏右下角按钮的读屏名：打开设置"), size: 32, action: openSettings)
                .help(String(localized: "设置"))
        }
        .padding(.horizontal, Space.inline)
        .frame(height: MacChrome.barHeight)
        // 一整块浮起来的框：头像、名字、设置都装在里面，铺满左栏的宽。
        .background { CardBackground() }
    }

    private func openSettings() {
        HubRoute.shared.pendingSettings += 1
    }
}

/// 对话栏顶上：和 iPhone 顶栏中间那颗一样，Sofy 的小形象加宋体名字，放在玻璃胶囊里。
struct MacChatTitle: View {
    let mood: SofyMood
    let name: String

    var body: some View {
        HStack(spacing: Space.inline) {
            SofyView(mood: mood, style: .badge)
                .frame(width: 26, height: 21)
            Text(name)
                .font(.sofyWordmark)
                .foregroundStyle(Color.ink)
                .lineLimit(1)
        }
        .padding(.leading, Space.inline)
        .padding(.trailing, Space.row)
        .frame(height: MacChrome.chatPill)
        .floatingGlass(in: .capsule)
    }
}

/// 左栏里推进去的页（文件夹、卡片详情）：系统的返回键在透明标题栏里会挤到红黄绿旁边，页面标题也不显示。
/// Mac 上把系统的藏掉，页顶自己摆一行：左边返回，后面跟这一页的名字（没有名字就只有返回）。⌘[ 也能返回。
struct MacPageHeader: ViewModifier {
    let title: String?
    @Environment(\.dismiss) private var dismiss

    func body(content: Content) -> some View {
        content
            .navigationBarBackButtonHidden(true)
            .safeAreaInset(edge: .top, spacing: 0) {
                HStack(spacing: Space.inline) {
                    Button { dismiss() } label: {
                        Image(systemName: "chevron.left")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(Color.ink)
                            .frame(width: MacChrome.tabHeight, height: MacChrome.tabHeight)
                            .contentShape(.circle)
                    }
                    .buttonStyle(PressableStyle())
                    .keyboardShortcut("[", modifiers: .command)
                    .accessibilityLabel(String(localized: "返回"))
                    if let title {
                        Text(title)
                            .sofyText(.headline)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, PageLayout.margin - Space.pair)
                .padding(.vertical, Space.inline)
                .background(Color.panel)
            }
    }
}

