import SofyLog
#if DEBUG
import AppKit
import os

private let snapshotLog = Logger.sofy("snapshot")

/// 调试用：`-snapshot <png 路径> [秒]` 启动后等几秒，把主窗口画成一张图存下来（不用屏幕录制权限）。
/// 看 Mac 界面改得对不对时用，和 iPhone 那边的 -widgetLab 一样只在调试包里有。
@MainActor
enum MacSnapshot {
    static func scheduleIfRequested() {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-snapshot"), index + 1 < arguments.count else { return }
        let path = arguments[index + 1]
        let delay = arguments.dropFirst(index + 2).first.flatMap(Double.init) ?? 6
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(delay))
            guard let view = NSApp.windows.filter({ $0.isVisible && $0.contentView != nil }).max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height })?.contentView?.superview,
                  let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
                snapshotLog.error("no window to snapshot")
                return
            }
            view.cacheDisplay(in: view.bounds, to: bitmap)
            // 自己画（cacheDisplay）画不出 SwiftUI 的滚动区；按图层树再拍一张，存成 -layers.png。
            if let layer = view.layer, let layered = layerImage(layer, size: view.bounds.size, scale: view.window?.backingScaleFactor ?? 2) {
                snapshotLog.attempt("write layered snapshot") { try layered.write(to: URL(fileURLWithPath: path.replacingOccurrences(of: ".png", with: "-layers.png"))) }
            }
            // 画不出来的部分（毛玻璃、侧栏）看辅助功能树：哪些字、按钮真的摆出来了。
            let listing = NSApp.windows.map { "\(type(of: $0)) visible=\($0.isVisible) \(Int($0.frame.width))x\(Int($0.frame.height)) \($0.identifier?.rawValue ?? "-")" }.joined(separator: "\n")
            let menus = (NSApp.mainMenu?.items ?? []).map { item in
                "\(item.title): " + (item.submenu?.items.map(\.title).joined(separator: ", ") ?? "")
            }.joined(separator: "\n")
            let tree = listing + "\n\n" + menus + "\n\n" + dump(view.window as Any, depth: 0)
            snapshotLog.attempt("write accessibility tree") { try tree.write(toFile: path.replacingOccurrences(of: ".png", with: ".txt"), atomically: true, encoding: .utf8) }
            do {
                try bitmap.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
                snapshotLog.notice("snapshot saved to \(path, privacy: .public)")
            } catch {
                snapshotLog.error("snapshot not saved: \(error.logReason, privacy: .public)")
            }
        }
    }

    private static func layerImage(_ layer: CALayer, size: CGSize, scale: CGFloat) -> Data? {
        let width = Int(size.width * scale), height = Int(size.height * scale)
        guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        context.scaleBy(x: scale, y: scale)
        if !layer.isGeometryFlipped {
            context.translateBy(x: 0, y: size.height)
            context.scaleBy(x: 1, y: -1)
        }
        layer.presentation()?.render(in: context) ?? layer.render(in: context)
        guard let image = context.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    }

    private static func dump(_ element: Any, depth: Int) -> String {
        guard depth < 40, let node = element as? NSAccessibilityProtocol else { return "" }
        let role: String = node.accessibilityRole()?.rawValue ?? "?"
        var parts: [String] = []
        let label: String? = node.accessibilityLabel()
        let title: String? = node.accessibilityTitle()
        let value: Any? = node.accessibilityValue()
        if let label, !label.isEmpty { parts.append(label) }
        if let title, !title.isEmpty { parts.append(title) }
        if let value { parts.append(String(describing: value)) }
        let frame: NSRect = node.accessibilityFrame()
        let indent = String(repeating: "  ", count: depth)
        var line = "\(indent)\(role) \(parts.joined(separator: " | ")) \(Int(frame.minX)),\(Int(frame.minY)) \(Int(frame.width))x\(Int(frame.height))\n"
        let children: [Any] = node.accessibilityChildren() ?? []
        for child in children { line += dump(child, depth: depth + 1) }
        return line
    }
}
#endif
