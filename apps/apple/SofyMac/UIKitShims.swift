import AppKit
import SwiftUI
import WidgetKit

// 共用的 iPhone 代码里用到的几个 UIKit 名字，在 Mac 上接到 AppKit。
// 这样 Sofy/ 下面的文件基本不用为 Mac 改写（几个会话同时在改那些文件，改动越少越不容易撞），
// 真正两边不一样的地方（输入框、窗口、手势）才在原文件里用 #if os(macOS) 分开。

typealias UIImage = NSImage
typealias UIColor = NSColor
typealias UIFont = NSFont

extension NSImage {
    convenience init(cgImage: CGImage) {
        self.init(cgImage: cgImage, size: NSSize(width: cgImage.width, height: cgImage.height))
    }

    var cgImage: CGImage? { cgImage(forProposedRect: nil, context: nil, hints: nil) }

    func pngData() -> Data? {
        guard let cgImage else { return nil }
        return NSBitmapImageRep(cgImage: cgImage).representation(using: .png, properties: [:])
    }

    func jpegData(compressionQuality: CGFloat) -> Data? {
        guard let cgImage else { return nil }
        return NSBitmapImageRep(cgImage: cgImage).representation(using: .jpeg, properties: [.compressionFactor: compressionQuality])
    }
}

extension Image {
    init(uiImage: NSImage) { self.init(nsImage: uiImage) }
}

extension Color {
    init(uiColor: NSColor) { self.init(nsColor: uiColor) }
}

/// 触感反馈：Mac 没有，按了什么都不做。
@MainActor
final class UIImpactFeedbackGenerator {
    enum FeedbackStyle { case light, medium, heavy, soft, rigid }
    init(style: FeedbackStyle = .medium) {}
    func prepare() {}
    func impactOccurred() {}
    func impactOccurred(intensity: CGFloat) {}
}

@MainActor
final class UISelectionFeedbackGenerator {
    func prepare() {}
    func selectionChanged() {}
}

@MainActor
final class UINotificationFeedbackGenerator {
    enum FeedbackType { case success, warning, error }
    func prepare() {}
    func notificationOccurred(_ type: FeedbackType) {}
}

/// 复制到剪贴板。
@MainActor
enum UIPasteboard {
    static let general = Board()

    final class Board {
        var string: String? {
            get { NSPasteboard.general.string(forType: .string) }
            set {
                NSPasteboard.general.clearContents()
                if let newValue { NSPasteboard.general.setString(newValue, forType: .string) }
            }
        }
    }
}

extension NSImage {
    enum Orientation { case up }
    enum RenderingMode { case automatic, alwaysOriginal, alwaysTemplate }

    convenience init(cgImage: CGImage, scale: CGFloat, orientation: Orientation) {
        self.init(cgImage: cgImage, size: NSSize(width: CGFloat(cgImage.width) / scale, height: CGFloat(cgImage.height) / scale))
    }

    /// Mac 上的 NSImage 不分渲染模式，SwiftUI 里按原色画。
    func withRenderingMode(_ mode: RenderingMode) -> NSImage { self }
}

extension ImageRenderer {
    @MainActor var uiImage: NSImage? { nsImage }
}

/// 缩图用：按给定像素大小画一张位图。
final class UIGraphicsImageRendererFormat {
    var scale: CGFloat = 1
    var opaque = false
    static func `default`() -> UIGraphicsImageRendererFormat { UIGraphicsImageRendererFormat() }
}

final class UIGraphicsImageRenderer {
    struct Context { let cgContext: CGContext }

    private let size: CGSize
    private let format: UIGraphicsImageRendererFormat

    init(size: CGSize, format: UIGraphicsImageRendererFormat = .default()) {
        self.size = size
        self.format = format
    }

    func image(actions: (Context) -> Void) -> NSImage {
        let scale = max(format.scale, 1)
        let image = NSImage(size: size)
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * scale), pixelsHigh: Int(size.height * scale),
                                            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let context = NSGraphicsContext(bitmapImageRep: bitmap) else { return image }
        bitmap.size = size
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        actions(Context(cgContext: context.cgContext))
        NSGraphicsContext.restoreGraphicsState()
        image.addRepresentation(bitmap)
        return image
    }
}

/// 跟着系统深浅色变的颜色（iPhone 上是 UIColor 的 dynamicProvider）。
struct UITraitCollection {
    enum Style { case unspecified, light, dark }
    var userInterfaceStyle: Style

    /// 主窗口现在是深色还是浅色：NSApp 只能在主线程上读。
    @MainActor static var current: UITraitCollection {
        UITraitCollection(userInterfaceStyle: NSApp?.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? .dark : .light)
    }
}

extension NSColor {
    convenience init(dynamicProvider: @escaping @Sendable (UITraitCollection) -> NSColor) {
        self.init(name: nil) { appearance in
            dynamicProvider(UITraitCollection(userInterfaceStyle: appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? .dark : .light))
        }
    }
}

struct UIFontMetrics {
    init(forTextStyle style: NSFont.TextStyle) {}
    /// Mac 没有"动态字体"，字号就是给的字号。
    func scaledFont(for font: NSFont) -> NSFont { font }
    func scaledValue(for value: CGFloat) -> CGFloat { value }
}

enum UIAccessibility {
    @MainActor static var isReduceMotionEnabled: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
}

/// 电量：Mac 上不报（台式机没有电池，笔记本一直插着电的居多，对 Sofy 没什么用）。
@MainActor
final class UIDevice {
    enum BatteryState { case unknown, unplugged, charging, full }
    static let current = UIDevice()
    var isBatteryMonitoringEnabled = false
    let batteryLevel: Float = -1
    let batteryState: BatteryState = .unknown
}

/// 手机键盘的种类、自动大写：Mac 用实体键盘，这些都不起作用。
enum MacKeyboardType { case `default`, asciiCapable, numberPad, phonePad, emailAddress, URL }
enum MacAutocapitalization { case never, words, sentences, characters }

extension View {
    func keyboardType(_ type: MacKeyboardType) -> some View { self }
    func textInputAutocapitalization(_ style: MacAutocapitalization?) -> some View { self }
}

enum MacTitleDisplayMode { case automatic, inline, large }

extension View {
    func navigationBarTitleDisplayMode(_ mode: MacTitleDisplayMode) -> some View { self }
}

extension ToolbarItemPlacement {
    static var topBarLeading: ToolbarItemPlacement { .navigation }
    static var topBarTrailing: ToolbarItemPlacement { .primaryAction }
}

extension ContentShapeKinds {
    static var contextMenuPreview: ContentShapeKinds { .interaction }
}

/// Mac 没有锁屏小组件。共用的小组件代码里按尺寸分支时提到锁屏那几种，在 Mac 上指向一个不会出现的尺寸，分支永远走不到。
extension WidgetFamily {
    static var accessoryRectangular: WidgetFamily { .systemExtraLarge }
    static var accessoryCircular: WidgetFamily { .systemExtraLarge }
    static var accessoryInline: WidgetFamily { .systemExtraLarge }
}

/// 共用代码里包一个 UIKit 视图的写法（makeUIView/updateUIView）在 Mac 上接到 NSViewRepresentable。
/// 包的那个视图本身两边都有（WKWebView、PDFView），只是生命周期方法的名字不一样。
@MainActor
protocol UIViewRepresentable: NSViewRepresentable where NSViewType == UIViewType {
    associatedtype UIViewType: NSView
    func makeUIView(context: Context) -> UIViewType
    func updateUIView(_ view: UIViewType, context: Context)
}

extension UIViewRepresentable {
    func makeNSView(context: Context) -> UIViewType { makeUIView(context: context) }
    func updateNSView(_ view: UIViewType, context: Context) { updateUIView(view, context: context) }
}

extension ToolbarPlacement {
    /// Mac 的窗口没有导航栏，藏导航栏就是藏窗口工具栏。
    static var navigationBar: ToolbarPlacement { .windowToolbar }
}

/// 打开链接、回到前台这些在 Mac 上对应 NSWorkspace 和 NSApplication。
@MainActor
final class UIApplication {
    static let shared = UIApplication()
    static let didBecomeActiveNotification = NSApplication.didBecomeActiveNotification
    /// Mac 上"退到后台"最接近的是不再是最前面的 App。
    static let didEnterBackgroundNotification = NSApplication.didResignActiveNotification
    static let willEnterForegroundNotification = NSApplication.willBecomeActiveNotification
    /// 系统设置里 Sofy 的隐私页。
    static let openSettingsURLString = "x-apple.systempreferences:com.apple.preference.security?Privacy"

    @discardableResult
    func open(_ url: URL) async -> Bool { NSWorkspace.shared.open(url) }

    func open(_ url: URL, options: [AnyHashable: Any] = [:], completionHandler: ((Bool) -> Void)? = nil) {
        completionHandler?(NSWorkspace.shared.open(url))
    }

    func canOpenURL(_ url: URL) -> Bool { NSWorkspace.shared.urlForApplication(toOpen: url) != nil }

    /// 在 App 里开网页：Mac 上没有 App 里的浏览器，返回 false，调用的地方交给默认浏览器。
    @discardableResult
    func presentBrowser(_ url: URL) -> Bool { false }
}

extension NSView {
    func layoutIfNeeded() { layoutSubtreeIfNeeded() }
}

extension ContainerBackgroundPlacement {
    /// 推进去的页面清掉导航容器的实底：Mac 上对应整个窗口的底。
    static var navigation: ContainerBackgroundPlacement { .window }
}

typealias UIResponder = NSResponder

extension UIApplication {
    /// iPhone 上用来收起键盘（让当前输入框放下焦点）；Mac 上就是让窗口里的输入框放下焦点。
    @discardableResult
    func sendAction(_ action: Selector, to target: Any?, from sender: Any?, for event: Any?) -> Bool {
        NSApp.keyWindow?.makeFirstResponder(nil) ?? false
    }
}

extension View {
    /// 管理订阅：Mac 上没有系统的订阅管理页，打开 App Store 里的「订阅」。
    func manageSubscriptionsSheet(isPresented: Binding<Bool>) -> some View {
        onChange(of: isPresented.wrappedValue) { _, wanted in
            guard wanted else { return }
            isPresented.wrappedValue = false
            if let url = URL(string: "macappstores://apps.apple.com/account/subscriptions") { NSWorkspace.shared.open(url) }
        }
    }
}
