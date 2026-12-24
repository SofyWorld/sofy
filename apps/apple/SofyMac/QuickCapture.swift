import AppKit
import Carbon.HIToolbox
import SwiftUI
import os
import SofyLog

private let quickLog = Logger.sofy("quick-capture")

/// 快捷键随手交代（Mac 上最先做的一件）：在哪个 App 里都能按 ⌥空格，屏幕上方弹出一条输入框，
/// 打一句回车就交给 Sofy，不用切到 Sofy 的窗口。Sofy 回的话和卡就出在这条框下面，卡上的按钮直接能点；Esc 收起。
/// 全局快捷键用 Carbon 的 RegisterEventHotKey：沙盒里能用，也不用申请"辅助功能"权限。
@MainActor
final class QuickCapture {
    static let shared = QuickCapture()

    private var panel: QuickPanel?
    private var hotKey: EventHotKeyRef?
    private(set) var shortcut = QuickCapture.optionSpace

    var isShown: Bool { panel?.isVisible ?? false }

    /// 先试 ⌥空格；被别的 App 占了（比如 ChatGPT 默认也用它）就退到 ⌃⌥空格。
    func registerHotKey() {
        guard hotKey == nil else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
            // Carbon 的热键回调是个 C 函数指针，系统在主线程的事件循环里调它，带不进 actor 的标注：这里告诉编译器在主线程上（不在会当场停下）。
            MainActor.assumeIsolated { QuickCapture.shared.toggle() }
            return noErr
        }, 1, &spec, nil, nil)
        let id = EventHotKeyID(signature: OSType(0x534F_4659), id: 1) // "SOFY"
        for (modifiers, label) in [(optionKey, Self.optionSpace), (controlKey | optionKey, Self.controlOptionSpace)] {
            var ref: EventHotKeyRef?
            if RegisterEventHotKey(UInt32(kVK_Space), UInt32(modifiers), id, GetApplicationEventTarget(), 0, &ref) == noErr, let ref {
                hotKey = ref
                shortcut = label
                return
            }
        }
        quickLog.notice("both quick capture hotkeys are taken")
    }

    /// 菜单栏里显示的快捷键：修饰键用符号，空格键按各语言系统里的叫法写。
    nonisolated private static let optionSpace = String(localized: "⌥ 空格", comment: "快捷键提示：Option 加空格键。「空格」是键名，按该语言 macOS 菜单里的写法（如 Space）")
    nonisolated private static let controlOptionSpace = String(localized: "⌃⌥ 空格", comment: "快捷键提示：Control+Option 加空格键。「空格」是键名，按该语言 macOS 菜单里的写法（如 Space）")

    func toggle() {
        if isShown { hide() } else { show() }
    }

    func show() {
        MacPresence.shared.resume()
        let panel = self.panel ?? makePanel()
        self.panel = panel
        panel.position()
        panel.makeKeyAndOrderFront(nil)
        NotificationCenter.default.post(name: .quickCaptureShown, object: nil)
    }

    func hide() {
        panel?.orderOut(nil)
    }

    #if DEBUG
    /// 调试用：`-quickCapture [一句话]` 启动几秒后弹出快捷框，给了话就直接交出去。没法模拟按键时靠它走查快捷框。
    func showIfRequested() {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-quickCapture") else { return }
        let line = arguments.dropFirst(index + 1).first.flatMap { $0.hasPrefix("-") ? nil : $0 }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            show()
            // 框里的视图刚挂上去，等它开始收通知再交。
            try? await Task.sleep(for: .seconds(1))
            if let line { NotificationCenter.default.post(name: .quickCaptureDemoLine, object: line) }
        }
    }
    #endif

    private func makePanel() -> QuickPanel {
        let panel = QuickPanel()
        let host = NSHostingView(rootView: QuickCaptureView(onClose: { [weak self] in self?.hide() }))
        host.sizingOptions = [.preferredContentSize]
        panel.contentView = host
        return panel
    }
}

extension Notification.Name {
    static let quickCaptureShown = Notification.Name("sofy.quickCaptureShown")
    static let quickCaptureDemoLine = Notification.Name("sofy.quickCaptureDemoLine")
}

/// 浮在所有窗口上面、不把 Sofy 整个叫到前台的面板：他还在原来的 App 里，按完回车接着干活。
final class QuickPanel: NSPanel {
    init() {
        super.init(contentRect: NSRect(x: 0, y: 0, width: 640, height: 80),
                   styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView],
                   backing: .buffered, defer: true)
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        isMovableByWindowBackground = true
        hidesOnDeactivate = false
        backgroundColor = .clear
        isOpaque = false
        hasShadow = true
    }

    override var canBecomeKey: Bool { true }

    /// 点到别处就收起，和聚焦搜索一样。
    override func resignKey() {
        super.resignKey()
        orderOut(nil)
    }

    override func cancelOperation(_ sender: Any?) { orderOut(nil) }

    /// 放在当前屏幕上方三分之一处，水平居中。
    func position() {
        guard let screen = NSScreen.main else { return }
        let visible = screen.visibleFrame
        let size = frame.size
        setFrameTopLeftPoint(NSPoint(x: visible.midX - size.width / 2, y: visible.maxY - visible.height / 4))
    }
}

/// 输入框本身，和它下面 Sofy 回的话。
private struct QuickCaptureView: View {
    let onClose: () -> Void

    @State private var text = ""
    /// 这次交出去的那一句在对话里的位置：它后面 Sofy 说的都摆在下面。
    @State private var sentAfter: String?
    @State private var sentText: String?
    @FocusState private var focused: Bool

    private var sofy: MacSofy { .shared }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HStack(spacing: Space.row) {
                SofySignature()
                    .frame(height: 20)
                TextField(sofy.stores == nil ? String(localized: "先打开 Sofy 登录") : String(localized: "交给 Sofy，比如：周五前把报销交了"), text: $text, axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(.title3)
                    .lineLimit(1...6)
                    .focused($focused)
                    .disabled(sofy.stores == nil)
                    .onSubmit(submit)
            }
            if let sentText {
                Text(sentText)
                    .font(.body15)
                    .foregroundStyle(Color.mute)
                    .lineLimit(2)
            }
            replies
        }
        .padding(Space.card)
        .frame(width: 640, alignment: .leading)
        .background(.regularMaterial, in: .rect(cornerRadius: Radius.card))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).stroke(Color.line, lineWidth: 0.5))
        .onAppear { focused = true }
        .onReceive(NotificationCenter.default.publisher(for: .quickCaptureShown)) { _ in focused = true }
        .onReceive(NotificationCenter.default.publisher(for: .quickCaptureDemoLine)) { note in
            guard let line = note.object as? String else { return }
            text = line
            submit()
        }
        .onExitCommand(perform: onClose)
    }

    /// 交出去以后 Sofy 回的：最多摆最近三条，卡片和按钮照对话里的样子，能直接点。
    @ViewBuilder private var replies: some View {
        if let stores = sofy.stores, let sentAfter {
            let items = Array(stores.chat.displayedFeed.drop { $0.id != sentAfter }.dropFirst().filter { $0.speaker == .sofy }.suffix(3))
            if items.isEmpty {
                TypingBubble(thinking: stores.chat.sofyThinking)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 3) {
                        ForEach(items) { item in
                            FeedRow(item: item, live: stores.chat.showsTyping && item.id == items.last?.id, onChoose: stores.chat.choose, onAcceptInvite: stores.world.acceptInvite,
                                    onEventAdded: stores.cards.eventAdded, onContinueWorld: stores.world.continueWorld,
                                    onReply: stores.chat.reply, onPageSignal: stores.cards.pageSignal, onReact: stores.chat.react, sofyName: "Sofy")
                        }
                    }
                }
                .frame(maxHeight: 420)
                .fixedSize(horizontal: false, vertical: true)
                Button("在 Sofy 里接着说") {
                    onClose()
                    sofy.showMainWindow()
                }
                .buttonStyle(.plain)
                .font(.small14)
                .foregroundStyle(Color.mute)
            }
        }
    }

    private func submit() {
        let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !line.isEmpty, let stores = sofy.stores else { return }
        let before = Set(stores.chat.displayedFeed.map(\.id))
        stores.chat.sayAside(line)
        sentText = line
        text = ""
        // 刚发的那一条：发之前没有、现在有、是他说的。
        sentAfter = stores.chat.displayedFeed.last { !before.contains($0.id) && $0.speaker == .user }?.id ?? stores.chat.displayedFeed.last?.id
    }
}
