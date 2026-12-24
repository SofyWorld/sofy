import SwiftUI

@main
struct SofyMacApp: App {
    @NSApplicationDelegateAdaptor(MacAppDelegate.self) private var appDelegate

    var body: some Scene {
        // 主窗口只有一个（Sofy 只有一个），关了从菜单栏、Dock、快捷键框里再打开。
        Window(Text(verbatim: "Sofy"), id: "main") {
            GatedRoot()
                .macDefaults()
                .frame(minWidth: 860, minHeight: 600)
                .modifier(MainWindowOpener())
        }
        .defaultSize(width: 1280, height: 860)
        // 内容顶到窗口上沿，标题栏只剩红黄绿三个按钮（左栏自己让开那一条，见 MacHubColumn）。
        .windowStyle(.hiddenTitleBar)
        // 有了菜单栏常驻，系统按上次退出时"没有窗口"恢复，打开 Sofy 会什么都看不到：启动时总是开主窗口。
        .defaultLaunchBehavior(.presented)
        .commands {
            CommandGroup(replacing: .appSettings) {
                // 设置在主控台里推进去（和 iPhone 点头像一样），不另开设置窗口。没登录时主控台不在，按了没反应。
                Button(String(localized: "设置…", comment: "Mac 菜单栏「Sofy」菜单里的设置，快捷键 ⌘,")) {
                    MacSofy.shared.showMainWindow()
                    HubRoute.shared.pendingSettings += 1
                }
                .keyboardShortcut(",", modifiers: [.command])
            }
            CommandGroup(after: .newItem) {
                Button("交给 Sofy…") { QuickCapture.shared.show() }
                    .keyboardShortcut("k", modifiers: [.command])
            }
        }

        // 菜单栏常驻：关了主窗口 Sofy 也还在，快捷键也还在。
        MenuBarExtra {
            MenuBarPanel()
        } label: {
            Image(nsImage: MenuBarGlyph.image)
        }
        .menuBarExtraStyle(.window)
    }
}

/// 把 SwiftUI 的 openWindow 交给 MacSofy：主窗口关掉以后，菜单栏、快捷键框里点「打开 Sofy」能重新开一个。
private struct MainWindowOpener: ViewModifier {
    @Environment(\.openWindow) private var openWindow

    func body(content: Content) -> some View {
        content.onAppear {
            MacSofy.shared.openMainWindow = { openWindow(id: "main") }
        }
    }
}

/// 菜单栏上的小 Sofy：和小组件落款同一个画法（SofySignature），画成模板图，跟着菜单栏的深浅色走。
@MainActor
enum MenuBarGlyph {
    private static var cached: NSImage?

    static var image: NSImage {
        if let cached { return cached }
        let renderer = ImageRenderer(content: SofySignature(ink: .black).frame(height: 15))
        renderer.scale = 2
        let image = renderer.nsImage ?? NSImage(systemSymbolName: "circle", accessibilityDescription: "Sofy")!
        image.isTemplate = true
        image.accessibilityDescription = "Sofy"
        cached = image
        return image
    }
}

extension View {
    /// 共用代码是照 iPhone 写的：没写样式的字、输入框、按钮在 iPhone 上本来就是 Sofy 要的样子，
    /// 到 Mac 上分别变成 13 号字、带灰框的输入框、灰底的系统按钮（记忆页搜索框里套了个灰框）。在根上统一接回来。
    func macDefaults() -> some View {
        font(.body)
            .textFieldStyle(.plain)
            .buttonStyle(.plain)
            // Mac 的 Toggle 默认是勾选框，设置页的开关接回 iPhone 那样的拨动开关。
            .toggleStyle(.switch)
    }
}
