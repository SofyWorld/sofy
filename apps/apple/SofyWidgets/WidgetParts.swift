import SwiftUI
import WidgetKit

/// 小组件上反复用到的几样东西：Sofy 本人、落款、链接、底。卡面本身是 App 画好的图（WidgetCardImage）。

// MARK: Sofy

/// Sofy 本人：桌面上是 App 画好的那张黏土光影静止图（和顶栏里的她一模一样），锁屏和着色的主屏幕上画成一块实心墨，系统拿它的轮廓着色。
struct SofyMark: View {
    var mood: SofyMood = .idle
    @Environment(\.widgetRenderingMode) private var renderingMode
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let style = SofyView.Style.badge
        if renderingMode == .fullColor {
            if let image = WidgetStills.sofy(mood: mood.rawValue, dark: colorScheme == .dark) {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(style.viewBox.width / style.viewBox.height, contentMode: .fit)
                    .accessibilityLabel("Sofy")
            } else {
                SofyStill(companion: .sofy, mood: mood, style: .badge)
            }
        } else {
            Canvas { context, size in
                let frame = SofyRig(shape: .current, mood: mood).advance(to: 0, reduceMotion: true)
                SofyView.draw(frame, style: style, ink: .white, costume: nil, in: &context, size: size)
            }
            .aspectRatio(style.viewBox.width / style.viewBox.height, contentMode: .fit)
            .widgetAccentable()
        }
    }
}

/// Sofy 的落款：一笔实心墨画的小 Sofy（和 App 图标、导航图标同一种墨），在每块小组件顶行最前面。
/// 小组件上的内容是她留意到、替他记着的事，落款说明这是谁写的；颜色跟着这一块的字走（色场上是白或墨）。
struct SofySignature: View {
    var ink: Color = .ink

    var body: some View {
        let style = SofyView.Style.badge
        Canvas { context, size in
            let frame = SofyRig(shape: .current, mood: .idle).advance(to: 0, reduceMotion: true)
            SofyView.draw(frame, style: style, ink: ink, costume: nil, in: &context, size: size)
        }
        .aspectRatio(style.viewBox.width / style.viewBox.height, contentMode: .fit)
        .frame(height: 15)
        .widgetAccentable()
        .accessibilityHidden(true)
    }
}

/// 小组件里用的 Sofy 静止图：打包在小组件里（SofyWidgets/Stills），装上就有；包里没有的去 App Group 里找 App 画好的。
enum WidgetStills {
    static func sofy(mood: String, dark: Bool) -> UIImage? {
        bundled(sofyName(mood: mood, dark: dark)) ?? WidgetStore.sofyURL(mood: mood, dark: dark).flatMap { UIImage(contentsOfFile: $0.path) }
    }

    static func sofyName(mood: String, dark: Bool) -> String { "sofy-\(mood)-\(dark ? "dark" : "light")" }

    private static func bundled(_ name: String) -> UIImage? {
        Bundle.main.url(forResource: name, withExtension: "png").flatMap { UIImage(contentsOfFile: $0.path) }
    }
}

// MARK: 链接

enum WidgetLink {
    /// 回到对话看（不弹键盘）。
    static let chat = URL(string: "sofy://chat")!
    /// 回到对话、键盘弹起：只给明说了「跟 Sofy 说」的那颗键。
    static let talk = URL(string: "sofy://talk")!

    /// 点一张卡：打开今天，推进这张卡的详情。
    static func card(_ id: String) -> URL { URL(string: "sofy://card/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? id)") ?? chat }

    static let today = URL(string: "sofy://now")!
}

// MARK: 底

private struct WidgetLabKey: EnvironmentKey {
    static let defaultValue = false
}

private struct WidgetLabMarginKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

extension EnvironmentValues {
    /// 在 App 里画样张（调试用的小组件样张页），不在桌面上：底直接铺在后面，系统的 containerBackground 在 App 里不画。
    var widgetLab: Bool {
        get { self[WidgetLabKey.self] }
        set { self[WidgetLabKey.self] = newValue }
    }

    /// 样张页里模拟系统给小组件留的边（桌面上是 16）。
    var widgetLabMargin: CGFloat {
        get { self[WidgetLabMarginKey.self] }
        set { self[WidgetLabMarginKey.self] = newValue }
    }
}

private struct WidgetBackground<Background: View>: ViewModifier {
    @Environment(\.widgetLab) private var lab
    @Environment(\.widgetLabMargin) private var margin
    let background: Background

    func body(content: Content) -> some View {
        if lab {
            content.padding(margin).background { background }
        } else {
            content.containerBackground(for: .widget) { background }
        }
    }
}

extension View {
    /// 小组件的底：桌面上交给系统（StandBy、着色时系统会拿掉它），样张页里直接垫在后面。
    func widgetBackground<Background: View>(@ViewBuilder _ background: () -> Background) -> some View {
        modifier(WidgetBackground(background: background()))
    }
}
