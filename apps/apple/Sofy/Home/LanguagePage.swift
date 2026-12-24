import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Sofy 的界面语言。
/// 默认跟随手机：手机是这六种之一就用它（台湾、香港的手机是繁体，日本是日文……），六种以外显示英文（各 Info.plist 的 CFBundleDevelopmentRegion 写死 en）。
/// 挑了就写进这个 App 自己的 AppleLanguages，和 iPhone「设置 → Sofy → 语言」是同一个东西：系统读界面字、Locale.current、
/// 发给后端的 locale（SofyConnection 的 hello）都跟着变。界面字是 App 启动时定的，要重新启动才换（系统那边换语言也是直接重开 App）。
/// 为了不让他去多任务里划掉：挑了和启动时不一样的语言，Sofy 一退到后台就自己结束，回桌面再点开就是新语言
enum AppLanguage: String, CaseIterable, Identifiable {
    case zhHans = "zh-Hans"
    case zhHant = "zh-Hant"
    case en
    case ja
    case ko
    case es

    var id: String { rawValue }

    /// 每种语言用它自己的写法，不翻译：看不懂当前界面的人也找得到自己的语言。
    var nativeName: String {
        switch self {
        case .zhHans: "简体中文"
        case .zhHant: "繁體中文"
        case .en: "English"
        case .ja: "日本語"
        case .ko: "한국어"
        case .es: "Español"
        }
    }

    private static let key = "AppleLanguages"

    /// 他在 Sofy 里挑的；nil 是跟随手机。只看这个 App 自己存的那份（全局的是手机的语言列表）。
    static var chosen: AppLanguage? {
        guard let domain = Bundle.main.bundleIdentifier,
              let list = UserDefaults.standard.persistentDomain(forName: domain)?[key] as? [String],
              let first = list.first else { return nil }
        return AppLanguage(rawValue: first)
    }

    /// 现在界面用的是哪种（这次启动时系统定下来的）。
    static var running: AppLanguage {
        Bundle.main.preferredLocalizations.first.flatMap(AppLanguage.init(rawValue:)) ?? .en
    }

    /// 这次启动时挑的是哪种（nil 是跟随手机）。只有这个页面会改它，第一次打开这页时记下的就是启动时的。
    static let atLaunch: AppLanguage? = chosen

    /// 挑一种，nil 是跟随手机。下次启动生效；和启动时不一样，就等退到后台时结束自己。
    @MainActor
    static func choose(_ language: AppLanguage?) {
        _ = atLaunch
        if let language {
            UserDefaults.standard.set([language.rawValue], forKey: key)
        } else {
            UserDefaults.standard.removeObject(forKey: key)
        }
        restartWhenBackgrounded()
    }

    /// 挑的和启动时不一样（要重新启动才生效）。
    static var pending: Bool { chosen != atLaunch }

    /// 新语言最后会是哪种：挑了的就是它；挑回跟随手机就是启动时系统算的（启动时也是跟随手机）或者说不准（nil）。
    static var upcoming: AppLanguage? { chosen ?? (atLaunch == nil ? running : nil) }

    /// 这种语言里的一句话（新语言的提示用它写，挑了一种看不懂现在界面的语言也看得懂下一步）。
    func localized(_ key: String) -> String {
        guard let path = Bundle.main.path(forResource: rawValue, ofType: "lproj"), let bundle = Bundle(path: path) else { return key }
        return bundle.localizedString(forKey: key, value: key, table: nil)
    }

    #if canImport(UIKit)
    /// 立即重启：先像按了主屏幕键一样退回桌面（看着就是回到桌面，不是闪退），退到后台后照常结束自己。
    @MainActor
    static func restartNow() {
        restartWhenBackgrounded()
        UIControl().sendAction(#selector(URLSessionTask.suspend), to: UIApplication.shared, for: nil)
    }

    @MainActor private static var watching: NSObjectProtocol?

    /// 退到后台时还在等换语言，就结束自己：iPhone 上 Sofy 没开后台音频，退到后台声音本来就停了；留一秒半把手上的写完。
    @MainActor
    private static func restartWhenBackgrounded() {
        guard watching == nil else { return }
        watching = NotificationCenter.default.observeOnMain(UIApplication.didEnterBackgroundNotification) {
            guard pending else { return }
            let task = UIApplication.shared.beginBackgroundTask(withName: "language-restart")
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                // 这一秒半里他又回来了，就不结束，等下次退到后台。
                guard pending, UIApplication.shared.applicationState == .background else {
                    UIApplication.shared.endBackgroundTask(task)
                    return
                }
                exit(0)
            }
        }
    }
    #else
    static func restartNow() {}
    private static func restartWhenBackgrounded() {}
    #endif
}

/// 设置里的「语言」：跟随手机，或者六种里挑一种。挑了和启动时不一样的，弹一个提示：立即重启，或者稍后。
struct LanguagePage: View {
    @State private var chosen = AppLanguage.chosen
    @State private var asksRestart = false

    /// 重启提示里的几句，整个提示用新挑的语言写。
    /// 这里照常用 String(localized:) 写一遍中文原文，Xcode 才会抽进字表；显示时去新语言的字表里取。
    private enum Line: String {
        case title = "language.restart"
        case how = "language.restart.how"
        case now = "language.restart.now"
        case later = "language.restart.later"

        var source: String {
            switch self {
            case .title: String(localized: "language.restart", defaultValue: "重启 Sofy 后生效", comment: "切换语言后弹出的提示框标题，用新挑的语言显示")
            case .how: String(localized: "language.restart.how", defaultValue: "Sofy 会回到桌面，再点开就是新的语言", comment: "切换语言后提示框里的说明：重启是怎么回事")
            case .now: String(localized: "language.restart.now", defaultValue: "立即重启", comment: "切换语言后提示框的按钮：Sofy 回到桌面，再点开就是新语言")
            case .later: String(localized: "language.restart.later", defaultValue: "稍后", comment: "切换语言后提示框的按钮：先不重启")
            }
        }
    }

    /// 用新挑的语言说；挑回跟随手机、说不准是哪种，或者新语言的字表里查不到（查回来还是键名），用现在界面的语言。
    private static func text(_ line: Line) -> String {
        if let upcoming = AppLanguage.upcoming {
            let localized = upcoming.localized(line.rawValue)
            if localized != line.rawValue { return localized }
        }
        return line.source
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.row) {
                HubListCard(separatorInset: Space.card) {
                    #if os(macOS)
                    LanguageOption(
                        title: String(localized: "跟随系统", comment: "Mac 设置里的语言：界面跟着这台电脑的系统语言"),
                        detail: String(localized: "系统的语言不在下面这几种里，就用 English", comment: "Mac 设置里的语言：跟随系统那行的说明，English 不翻译"),
                        selected: chosen == nil
                    ) { pick(nil) }
                    #else
                    LanguageOption(
                        title: String(localized: "跟随手机", comment: "设置里的语言：界面跟着 iPhone 的语言"),
                        detail: String(localized: "手机的语言不在下面这几种里，就用 English", comment: "设置里的语言：跟随手机那行的说明，English 不翻译"),
                        selected: chosen == nil
                    ) { pick(nil) }
                    #endif
                    ForEach(AppLanguage.allCases) { language in
                        LanguageOption(title: language.nativeName, detail: nil, selected: chosen == language) { pick(language) }
                    }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle(String(localized: "language.title", defaultValue: "语言", comment: "设置里切换界面语言那一页的标题"))
        // 切了语言马上说清楚：重启 Sofy 才生效。
        // 两个选项。iOS 不让 App 自己重新启动：立即重启是 Sofy 自己回到桌面、结束运行，他再点开就是新语言；
        // 稍后就等他下次退到后台（AppLanguage.restartWhenBackgrounded）。
        .alert(Self.text(.title), isPresented: $asksRestart) {
            Button(Self.text(.now)) { AppLanguage.restartNow() }
            Button(Self.text(.later), role: .cancel) {}
        } message: {
            Text(Self.text(.how))
        }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    /// 挑的和这次启动时的不一样：要重新启动才生效（chosen 在这里，界面跟着它刷新）。
    private var pending: Bool { chosen != AppLanguage.atLaunch }

    private func pick(_ language: AppLanguage?) {
        guard language != chosen else { return }
        AppLanguage.choose(language)
        chosen = language
        // 挑回启动时那种就不用重启，不弹。
        asksRestart = pending
    }
}

/// 一行：名字、可能有一行灰字，右边选中的勾。整行点了就是选它。
private struct LanguageOption: View {
    let title: String
    let detail: String?
    let selected: Bool
    let onSelect: () -> Void

    var body: some View {
        Button(action: onSelect) {
            HStack(spacing: Space.row) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).sofyText(.name).lineLimit(1)
                    if let detail { Text(detail).sofyText(.caption).lineLimit(2) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Group {
                    if selected {
                        HubCheck().accessibilityLabel(String(localized: "language.selected", defaultValue: "正在用", comment: "读屏：选中的这种语言"))
                    } else {
                        Circle().stroke(Color.ink.opacity(Fill.regular), lineWidth: 1.5)
                    }
                }
                .frame(width: 24, height: 24)
            }
            .frame(minHeight: HubRowMetrics.manage)
            .padding(.horizontal, Space.card)
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
