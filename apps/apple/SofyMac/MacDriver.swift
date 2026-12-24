#if DEBUG
import AppKit
import os
import SofyLog

private let driverLog = Logger.sofy("mac-drive")

/// 调试包里的遥控，给自动化测试 Mac 版用。启动后听一个分布式通知，命令放在 object 里（沙盒里的 App 收不到 userInfo），
/// 结果写到容器的 tmp/drive.txt。命令见 run：tree、press、click、type、key、scroll、window、menus、pick、resize 等。
/// 点和按键都是往窗口里直接送 NSEvent，不经过系统，所以不要权限，也不会动到别的 App。
@MainActor
enum MacDriver {
    static let notificationName = Notification.Name("com.example.sofy.drive")

    static func start() {
        DistributedNotificationCenter.default().addObserver(forName: notificationName, object: nil, queue: .main) { note in
            let command = note.object as? String ?? ""
            Task { @MainActor in run(command) }
        }
    }

    private static var output: URL { URL(fileURLWithPath: NSTemporaryDirectory()).appending(path: "drive.txt") }

    private static func run(_ command: String) {
        let trimmed = command.trimmingCharacters(in: .whitespaces)
        let verb = trimmed.prefix { $0 != " " }
        let rest = trimmed.dropFirst(verb.count).trimmingCharacters(in: .whitespaces)
        let numbers = rest.split(separator: " ").compactMap { Double($0) }
        let reply: String
        switch verb {
        case "tree": reply = tree()
        case "press": reply = press(rest)
        case "click" where numbers.count == 2: reply = click(at: NSPoint(x: numbers[0], y: numbers[1]), in: targetWindow)
        case "type": reply = insert(rest)
        case "key": reply = key(rest)
        case "scroll" where numbers.count == 3: reply = scroll(at: NSPoint(x: numbers[0], y: numbers[1]), by: numbers[2])
        case "window":
            reply = NSApp.windows.filter(\.isVisible).map { window in
                let bar = window.frame.height - window.contentLayoutRect.height
                let hit = window.contentView?.superview?.hitTest(NSPoint(x: 70, y: window.frame.height - 58))
                return "\(Swift.type(of: window)) \(Int(window.frame.width))x\(Int(window.frame.height)) 标题栏+工具栏 \(Int(bar)) hit(70,58)=\(hit.map { String(describing: Swift.type(of: $0)) } ?? "-")"
            }.joined(separator: "\n") + "\nactive=\(NSApp.isActive) key=\(NSApp.keyWindow.map { String(describing: Swift.type(of: $0)) } ?? "-") firstResponder=\(NSApp.keyWindow?.firstResponder.map { String(describing: Swift.type(of: $0)) } ?? "-")"
        case "resize" where numbers.count == 2:
            guard let window = MacSofy.shared.mainWindow else { reply = "没有主窗口"; break }
            var frame = window.frame
            frame.origin.y += frame.height - numbers[1]
            frame.size = NSSize(width: numbers[0], height: numbers[1])
            window.setFrame(frame, display: true)
            reply = "resized \(Int(window.frame.width))x\(Int(window.frame.height))"
        case "menus":
            let verbose = rest == "-v"
            reply = (NSApp.mainMenu?.items ?? []).map { item in
                "\(item.title)：" + (item.submenu?.items.filter { !$0.isSeparatorItem }.map { "\($0.title)\($0.keyEquivalent.isEmpty ? "" : " ⌘\($0.keyEquivalent)")\(verbose ? " [\($0.action.map(NSStringFromSelector) ?? "-") \($0.isEnabled ? "on" : "off")]" : "")" }.joined(separator: "、") ?? "")
            }.joined(separator: "\n")
        case "pick":
            // pick 显示 长期：按菜单里那一项（和点菜单一样走它的动作）。
            let names = rest.split(separator: " ").map(String.init)
            // 应用菜单在 mainMenu 里的标题是空的，按第一个认；菜单项按开头认（「设置」认得出「设置…」）。
            let menus = NSApp.mainMenu?.items ?? []
            let match = names.count == 2 ? (menus.first { $0.title == names[0] } ?? (names[0] == "Sofy" ? menus.first : nil)) : nil
            if let menu = match?.submenu, let index = menu.items.firstIndex(where: { $0.title.hasPrefix(names[1]) }) {
                menu.performActionForItem(at: index)
                reply = "picked \(rest)"
            } else {
                reply = "没找到菜单项：\(rest)"
            }
        case "menubar":
            let button = NSApp.windows.lazy.filter { $0.className == "NSStatusBarWindow" }.compactMap { $0.contentView.flatMap(statusButton) }.first
            button?.performClick(nil)
            reply = button == nil ? "没找到菜单栏图标" : "ok"
        case "signout":
            // 退出登录（设置弹窗里滚不到底时用；和设置里点「退出登录」一样只清这台）。
            AccountGate.shared.signedOut()
            reply = "signed out"
        case "quick":
            QuickCapture.shared.show()
            reply = "ok"
        default: reply = "不认识的命令：\(command)"
        }
        do {
            try (reply + "\n").write(to: output, atomically: true, encoding: .utf8)
        } catch {
            driverLog.error("write drive reply failed: \(error.logReason, privacy: .public)")
        }
    }

    /// 快捷框开着就对它；主窗口上弹着 sheet（设置）就对 sheet；否则对主窗口。
    private static var targetWindow: NSWindow? {
        NSApp.windows.first { $0 is NSPanel && $0.isVisible && $0.frame.height > 40 }
            ?? MacSofy.shared.mainWindow?.attachedSheet
            ?? MacSofy.shared.mainWindow
    }

    private static func statusButton(in view: NSView) -> NSButton? {
        if let button = view as? NSButton { return button }
        return view.subviews.lazy.compactMap(statusButton).first
    }

    // MARK: 树

    private static func tree() -> String {
        NSApp.windows.filter(\.isVisible).map { window in
            "== \(Swift.type(of: window)) \(Int(window.frame.width))x\(Int(window.frame.height)) key=\(window.isKeyWindow)\n" + dump(window.contentView as Any, in: window, depth: 0)
        }.joined(separator: "\n")
    }

    private static func dump(_ element: Any, in window: NSWindow, depth: Int) -> String {
        guard depth < 60, let node = element as? NSAccessibilityProtocol else { return "" }
        var children: [Any] = node.accessibilityChildren() ?? []
        // SwiftUI 的宿主 view 自己被忽略，子元素要从它的 subviews 里拿。
        if children.isEmpty, let view = node as? NSView { children = view.subviews }
        var line = ""
        let text = describe(node)
        if !text.isEmpty || depth == 0 {
            let frame = local(node.accessibilityFrame(), in: window)
            line = "\(String(repeating: " ", count: depth))\(node.accessibilityRole()?.rawValue ?? "?") \(text) @\(Int(frame.midX)),\(Int(frame.midY)) \(Int(frame.width))x\(Int(frame.height))\n"
        }
        for child in children { line += dump(child, in: window, depth: text.isEmpty ? depth : depth + 1) }
        return line
    }

    private static func describe(_ node: NSAccessibilityProtocol) -> String {
        var parts: [String] = []
        if let label = node.accessibilityLabel(), !label.isEmpty { parts.append(label) }
        if let title = node.accessibilityTitle(), !title.isEmpty, !parts.contains(title) { parts.append(title) }
        if let value = node.accessibilityValue() as? String, !value.isEmpty { parts.append("「\(value.prefix(80))」") }
        return parts.joined(separator: " | ")
    }

    /// 辅助功能的坐标是屏幕坐标、左下角起，换成窗口里左上角起。
    private static func local(_ screenRect: NSRect, in window: NSWindow) -> NSRect {
        let inWindow = window.convertFromScreen(screenRect)
        let height = window.contentView?.superview?.bounds.height ?? window.frame.height
        return NSRect(x: inWindow.minX, y: height - inWindow.maxY, width: inWindow.width, height: inWindow.height)
    }

    // MARK: 点

    private static func press(_ needle: String) -> String {
        for window in NSApp.windows where window.isVisible {
            guard let (node, label) = find(needle, under: window.contentView as Any) else { continue }
            let frame = local(node.accessibilityFrame(), in: window)
            // SwiftUI 的按钮大多认 press；不认的（手势、点整张卡）按中心点一下。
            if node.accessibilityPerformPress() { return "pressed \(label)" }
            return click(at: NSPoint(x: frame.midX, y: frame.midY), in: window) + " (\(label))"
        }
        return "没找到：\(needle)"
    }

    private static func find(_ needle: String, under element: Any) -> (NSAccessibilityProtocol, String)? {
        guard let node = element as? NSAccessibilityProtocol else { return nil }
        let text = describe(node)
        let role = node.accessibilityRole()
        if text.contains(needle), role == .button || role == .link || role == .menuItem || role == .radioButton || role == .checkBox || role == .cell {
            return (node, text)
        }
        var children: [Any] = node.accessibilityChildren() ?? []
        if children.isEmpty, let view = node as? NSView { children = view.subviews }
        for child in children {
            if let hit = find(needle, under: child) { return hit }
        }
        // 没有按钮角色的（比如一行字带 onTapGesture）退而求其次，按字找。
        if text.contains(needle), role != .window { return (node, text) }
        return nil
    }

    private static func click(at point: NSPoint, in window: NSWindow?) -> String {
        guard let window, let content = window.contentView?.superview else { return "没有窗口" }
        let location = NSPoint(x: point.x, y: content.bounds.height - point.y)
        window.makeKeyAndOrderFront(nil)
        func event(_ type: NSEvent.EventType) -> NSEvent? {
            NSEvent.mouseEvent(with: type, location: location, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                               windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseDown ? 1 : 0)
        }
        guard let down = event(.leftMouseDown), let up = event(.leftMouseUp) else { return "建不了点击事件" }
        // 按钮、输入框按下后自己跑一个循环等抬起：抬起先排进队列，不然它一直等、主线程就卡住了。
        NSApp.postEvent(up, atStart: false)
        window.sendEvent(down)
        return "clicked \(Int(point.x)),\(Int(point.y))"
    }

    private static func scroll(at point: NSPoint, by delta: Double) -> String {
        guard let window = targetWindow, let content = window.contentView?.superview else { return "没有窗口" }
        let screen = window.convertPoint(toScreen: NSPoint(x: point.x, y: content.bounds.height - point.y))
        let height = NSScreen.screens.first?.frame.height ?? 0
        guard let cgEvent = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: Int32(delta), wheel2: 0, wheel3: 0) else { return "建不了滚动事件" }
        cgEvent.location = CGPoint(x: screen.x, y: height - screen.y)
        guard let event = NSEvent(cgEvent: cgEvent) else { return "建不了滚动事件" }
        window.sendEvent(event)
        return "scrolled \(Int(delta))"
    }

    // MARK: 键盘

    private static func insert(_ text: String) -> String {
        guard let window = targetWindow, let responder = window.firstResponder as? NSTextInputClient else {
            return "没有光标所在的输入框（firstResponder=\(String(describing: targetWindow?.firstResponder))）"
        }
        responder.insertText(text, replacementRange: NSRange(location: NSNotFound, length: 0))
        return "typed \(text)"
    }

    private static func key(_ name: String) -> String {
        let keys: [String: (code: UInt16, chars: String)] = [
            "return": (36, "\r"), "escape": (53, "\u{1b}"), "tab": (48, "\t"), "space": (49, " "),
            "up": (126, "\u{F700}"), "down": (125, "\u{F701}"), "delete": (51, "\u{7f}"),
        ]
        guard let window = targetWindow, let key = keys[name] else { return "不认识的键：\(name)" }
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                               windowNumber: window.windowNumber, context: nil, characters: key.chars,
                                               charactersIgnoringModifiers: key.chars, isARepeat: false, keyCode: key.code) else { continue }
            window.sendEvent(event)
        }
        return "key \(name)"
    }
}
#endif
