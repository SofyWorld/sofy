import AppKit
import Observation
import SofyCore

/// Mac 上各处要用到的那一个 Sofy：主窗口登录以后把首页那一套 store（HomeStores）交到这里，菜单栏和快捷键输入框都从这里拿。
/// 还没登录时 stores 是空的，它们只给一个「打开 Sofy」。
@MainActor @Observable
final class MacSofy {
    static let shared = MacSofy()

    private(set) var stores: HomeStores?

    func attach(_ stores: HomeStores) {
        guard self.stores !== stores else { return }
        self.stores = stores
        MacPresence.shared.start()
    }

    /// 把主窗口叫到最前面。窗口关了就重新开：有 openWindow 用它，没有（启动时一个窗口都还没开过）就按「窗口」菜单里的 Sofy。
    func showMainWindow() {
        NSApp.activate()
        if let window = mainWindow {
            window.makeKeyAndOrderFront(nil)
        } else if let openMainWindow {
            openMainWindow()
        } else if let item = NSApp.mainMenu?.items.first(where: { $0.submenu === NSApp.windowsMenu })?.submenu?.items.first(where: { $0.title == "Sofy" }),
                  let action = item.action {
            NSApp.sendAction(action, to: item.target, from: item)
        }
    }

    /// 主窗口（菜单栏那块小窗、快捷键框都不算）。
    var mainWindow: NSWindow? {
        NSApp.windows.first { $0.canBecomeMain && !($0 is NSPanel) && $0.frame.height > 100 }
    }

    /// SwiftUI 的 openWindow，App 启动时交进来。
    var openMainWindow: (() -> Void)?
}

/// 他在不在 Mac 前：Mac 版一直开着，连接一直连着的话，后端会一直以为他"开着 App"，
/// Sofy 主动找他时既不推手机也不推 Mac。所以 Sofy 不在最前面、快捷键框也没开着，过两分钟就断开；
/// 他回来（点开窗口、按快捷键、点菜单栏）马上连上，连上时会交推送 token，后端记下 Mac 刚在用（push-devices.ts）。
@MainActor
final class MacPresence {
    static let shared = MacPresence()

    private static let idleBeforePause: Duration = .seconds(120)
    private var pending: Task<Void, Never>?
    private var started = false
    private var paused = false

    func start() {
        guard !started else { return }
        started = true
        let center = NotificationCenter.default
        center.observeOnMain(NSApplication.didResignActiveNotification) { MacPresence.shared.schedulePause() }
        center.observeOnMain(NSApplication.didBecomeActiveNotification) { MacPresence.shared.resume() }
    }

    func resume() {
        pending?.cancel()
        pending = nil
        guard paused else { return }
        paused = false
        MacSofy.shared.stores?.connection.resume()
    }

    private func schedulePause() {
        pending?.cancel()
        pending = Task { @MainActor in
            try? await Task.sleep(for: Self.idleBeforePause)
            guard !Task.isCancelled, !NSApp.isActive, !QuickCapture.shared.isShown else { return }
            paused = true
            MacSofy.shared.stores?.connection.pause()
        }
    }
}
