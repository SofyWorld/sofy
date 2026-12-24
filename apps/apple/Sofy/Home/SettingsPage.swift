#if os(iOS)
import SafariServices
#endif
import StoreKit
import SwiftUI
import UserNotifications
import os
import SofyCore
import SofyLog

private let settingsLog = Logger.sofy("settings")

/// 首页右上角打开的设置。
/// 和主控台一样从下面弹上来、满屏贴底、厚磨砂；账号和数据、Sofy Plus、登录电脑都在这一个抽屉里往里推。
struct SettingsSheet: View {
    let stores: HomeStores
    /// 打开时直接推进去的页（比如额度快用完时点了 Sofy 那句话，直接进 Sofy Plus）。
    var start: [Page] = []
    @State private var path: [Page] = []
    /// 收起设置（首页的 InstantDrawer 给的）。
    @Environment(\.closeDrawer) private var closeDrawer

    /// 设置里往里走的页面，都在这一个抽屉里推进去，不叠抽屉。
    enum Page: Hashable {
        /// 账号和数据（AccountPage）。
        case account
        /// Sofy Plus：订阅、用量、加量包（PlusPage）。
        case plus
        /// 登录电脑：自己输码（nil），或者用相机扫了电脑上的码、带着码进来（ComputerSignInPage）。
        case computer(String?)
        /// Sofy 的声音（VoicePage）。
        case voice
        /// 界面语言（LanguagePage）。
        case language
        /// Sofy 了解的你：记忆（MemoryTab）。
        case memory
        /// Sofy 学会的做法：技能，能看能改能删（SkillShelf）。
        case skills
        /// 连接：日历、健康、账号插件和手机权限，一个个开关（ConnectionsPage）。
        case connections
    }

    var body: some View {
        NavigationStack(path: $path) {
            SettingsPage(stores: stores, leave: leave)
                .toolbar {
                    #if os(iOS)
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { closeDrawer?() } label: { GlyphLabel(title: String(localized: "settings.close", defaultValue: "收起", comment: "设置页右上角：收起这一页"), glyph: .close) }
                    }
                    #endif
                }
                #if os(macOS)
                // 系统在弹窗顶上也摆一条导航栏写「设置」，和下面这行重了。
                .toolbarVisibility(.hidden, for: .windowToolbar)
                // Mac 上设置是居中弹出的小窗：顶上一行「设置」，右上角一个关闭（Esc 也关）。系统工具栏会把按钮放到窗底。
                .safeAreaInset(edge: .top, spacing: 0) {
                    HStack {
                        Text("设置").sofyText(.headline)
                        Spacer(minLength: 0)
                        GlassCircleButton(symbol: "xmark", label: String(localized: "settings.close", defaultValue: "收起", comment: "设置页右上角：收起这一页"), size: 32) { closeDrawer?() }
                            .keyboardShortcut(.cancelAction)
                    }
                    .padding(.horizontal, PageLayout.margin)
                    .padding(.vertical, Space.row)
                }
                #endif
                .navigationDestination(for: SettingsSheet.Page.self) { page in
                    SettingsDestination(page: page, stores: stores, leave: leave)
                        .macPageHeader(nil)
                }
        }
        .onAppear { if path.isEmpty { path = start } }
    }

    /// 先收起，再做事（退出登录、删号之后回到首页）。
    private func leave(then next: @escaping @MainActor () -> Void) {
        closeDrawer?()
        Task {
            try? await Task.sleep(for: .milliseconds(380))
            next()
        }
    }
}

/// 设置里往里走的一页：首页弹的设置和抽屉里推进的设置共用。
struct SettingsDestination: View {
    let page: SettingsSheet.Page
    let stores: HomeStores
    let leave: (@escaping @MainActor () -> Void) -> Void

    var body: some View {
        switch page {
        case .account:
            AccountPage(stores: stores, leave: leave)
        case .plus:
            PlusPage()
        case .computer(let scanned):
            ComputerSignInPage(scanned: scanned)
        case .voice:
            VoicePage()
        case .connections:
            ConnectionsPage(stores: stores)
        case .language:
            LanguagePage()
        case .memory:
            SettingsSubpage(title: SettingsEntry.memory) {
                MemoryTab(stores: stores) { prompt in leave { stores.composer.startWith(prompt) } }
            }
        case .skills:
            SettingsSubpage(title: SettingsEntry.skills) {
                SkillShelf(stores: stores)
            }
        }
    }
}

/// 设置里三样的名字，一律两个字：设置页的行和推进去那一页的标题共用。
enum SettingsEntry {
    static let skills = String(localized: "settings.entry.skills", defaultValue: "技能", comment: "设置里的一行和那一页的标题：他教给 Sofy 的做事方式，能看能改能删。越短越好")
    static let memory = String(localized: "settings.entry.memory", defaultValue: "记忆", comment: "设置里的一行和那一页的标题：Sofy 记得的关于他的事和偏好。越短越好")
    static let connections = String(localized: "settings.connections", defaultValue: "连接", comment: "设置里的一行和那一页的标题：日历、健康、手表、账号这些 Sofy 能连上的东西，一个个开关")
}

/// 设置里推进去的一页：滚动、页边、玻璃底、标题，和设置本身一样。
private struct SettingsSubpage<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            content
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, Space.card)
                .padding(.bottom, Space.page)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle(title)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }
}

/// 设置。
/// 从上到下：会员卡（点了推进 Sofy Plus）、技能、记忆、连接，这台设备（通知、声音、语言、操作按钮、登录电脑），帮助和条款，最底下是账号（账号和数据、退出登录、删除账号）和版本号。
/// 一天推几次、几点不推不做成开关，跟 Sofy 说一句就改。
struct SettingsPage: View {
    let stores: HomeStores
    /// 退出登录之前先收起主控台。
    let leave: (@escaping @MainActor () -> Void) -> Void

    @State private var billing = Billing.shared
    /// 系统设置里给没给 Sofy 发通知的权限。
    @State private var systemNotifications: UNAuthorizationStatus?
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                plus
                capabilities
                device
                help
                SettingsAccountSection(stores: stores, leave: leave, wallet: billing.wallet)
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle("设置")
        .navigationBarTitleDisplayMode(.inline)
        .task { await billing.refreshWallet() }
        .task(id: scenePhase) {
            // 从系统设置里开了通知再回来，这一行跟着变。
            if scenePhase == .active { systemNotifications = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }
        }
    }

    /// 会员卡：这一页唯一大声的东西，卡上的大字和进度条就是额度（试用还剩几成、这个月还剩几成、加量包还够多久）。
    /// 没订阅时右下角一个「订阅」胶囊（订过又停了是「续订」），订阅了是箭头。整张卡点了都推进 Sofy Plus。
    /// 不限量的号也能点进去：审核号是不限量的，审核员要能从这里找到订阅、试着买（App Store 2.1）。
    private var plus: some View {
        NavigationLink(value: SettingsSheet.Page.plus) {
            PlusCard(wallet: billing.wallet, accessory: plusAccessory)
        }
        .buttonStyle(PressableStyle())
    }

    private var plusAccessory: PlusCard.Accessory {
        switch billing.wallet?.tier ?? "" {
        case "plus", "exempt": .chevron
        default: .chip(billing.wallet?.lapsed == true ? String(localized: "续订", comment: "设置页会员卡右下角的胶囊：订过又停了") : String(localized: "订阅", comment: "设置页会员卡右下角的胶囊：还没订阅"))
        }
    }

    /// Sofy 身上的三样：技能、记忆、连接。名字一律两个字，说明一行大白话。
    private var capabilities: some View {
        HubListCard {
            NavigationLink(value: SettingsSheet.Page.skills) {
                SofyRow(glyph: .object(.pencil), title: SettingsEntry.skills,
                        detail: String(localized: "settings.skills.line", defaultValue: "你教过它的做法和格式", comment: "设置页「技能」那行的说明：他教给 Sofy 的做事方式"))
            }
            .buttonStyle(PressableStyle())
            NavigationLink(value: SettingsSheet.Page.memory) {
                SofyRow(glyph: .object(.bulb), title: SettingsEntry.memory,
                        detail: String(localized: "settings.memory.line", defaultValue: "它记得的你的事和喜好", comment: "设置页「记忆」那行的说明：Sofy 记得的关于他的事和偏好"))
            }
            .buttonStyle(PressableStyle())
            NavigationLink(value: SettingsSheet.Page.connections) {
                SofyRow(glyph: .object(.calendar), title: SettingsEntry.connections,
                        detail: String(localized: "日历、健康、账号", comment: "设置页「连接」那行的说明：这页里能连的几样"))
            }
            .buttonStyle(PressableStyle())
        }
    }

    /// 这台设备：Sofy 的通知开关（原来没有，要关只能去系统设置）、Sofy 的声音（下载更自然的声音），
    /// 界面语言，和帮电脑登录（网页版、Windows 版扫码登录）。
    private var device: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "这台设备", comment: "设置页的组名：通知开关、登录电脑"))
            HubListCard {
                SofyRow(glyph: .object(.bell), title: String(localized: "通知", comment: "设置页：Sofy 的通知开关"), detail: notificationsDetail) {
                    Toggle(String(localized: "通知", comment: "设置页：Sofy 的通知开关"), isOn: Binding(get: { stores.account.notificationsOn }, set: { setNotifications($0) }))
                        .labelsHidden()
                        .tint(Color.switchOn)
                }
                if LocalNeuralVoice.isSupported {
                    NavigationLink(value: SettingsSheet.Page.voice) {
                        SofyRow(glyph: .object(.headphones), title: String(localized: "voice.title", defaultValue: "Sofy 的声音", comment: "设置里选 Sofy 用什么声音的那一页的标题"), detail: voiceDetail)
                    }
                    .buttonStyle(PressableStyle())
                }
                NavigationLink(value: SettingsSheet.Page.language) {
                    SofyRow(glyph: .object(.globe), title: String(localized: "language.title", defaultValue: "语言", comment: "设置里切换界面语言那一页的标题"), detail: languageDetail)
                }
                .buttonStyle(PressableStyle())
                #if os(iOS)
                // 操作按钮一按就把这一屏交给 Sofy：点了装好快捷指令（截屏 + 交给 Sofy），再去系统设置里把它放上操作按钮。
                Link(destination: ScreenHandoffSetup.shortcutURL) {
                    SofyRow(glyph: .object(.phone), title: String(localized: "操作按钮交给 Sofy", comment: "设置页：装上「交给 Sofy」快捷指令，放到操作按钮上"),
                           detail: String(localized: "按一下，把这一屏交给 Sofy", comment: "设置页操作按钮那行的说明"))
                }
                .buttonStyle(PressableStyle())
                // 登录电脑是手机帮电脑登录，Mac 自己就是电脑，不放这一行。
                NavigationLink(value: SettingsSheet.Page.computer(nil)) {
                    SofyRow(glyph: .object(.laptop), title: String(localized: "登录电脑", comment: "设置页：用手机帮网页版、Windows 版登录"),
                           detail: String(localized: "扫一下电脑上的码，登进这个账号", comment: "设置页登录电脑那行的说明"))
                }
                .buttonStyle(PressableStyle())
                #endif
            }
        }
    }

    /// 语言那行的灰字：挑了哪种（跟随手机时写跟随手机，后面括号是现在显示的这种）。
    private var languageDetail: String {
        if AppLanguage.pending {
            return String(localized: "language.restart", defaultValue: "重启 Sofy 后生效", comment: "切换语言后弹出的提示框标题，用新挑的语言显示")
        }
        if let chosen = AppLanguage.chosen { return chosen.nativeName }
        #if os(macOS)
        return String(localized: "跟随系统（\(AppLanguage.running.nativeName)）", comment: "Mac 设置页语言那行：跟随这台电脑的系统语言，括号里是现在显示的语言，用它自己的写法")
        #else
        return String(localized: "跟随手机（\(AppLanguage.running.nativeName)）", comment: "设置页语言那行：跟随手机，括号里是现在显示的语言，用它自己的写法")
        #endif
    }

    /// 声音那行的灰字：现在用的是哪种。
    private var voiceDetail: String {
        let natural = NaturalVoice.shared
        if natural.isActive { return natural.speaker.name }
        if case .downloading(let fraction) = natural.phase {
            return String(localized: "更自然的声音下载中 \(Int(fraction * 100))%", comment: "设置页声音那行：在下载更自然的声音")
        }
        return String(localized: "手机自带", comment: "设置页声音那行：用的是手机自带的声音")
    }

    private var systemBlocksNotifications: Bool { systemNotifications == .denied }

    private var notificationsDetail: String {
        if !stores.account.notificationsOn { return String(localized: "关着，消息和提醒都不弹", comment: "设置页通知那行：关了") }
        #if os(macOS)
        if systemBlocksNotifications { return String(localized: "Mac 的系统设置里没开", comment: "Mac 设置页通知那行：系统设置里不让 Sofy 发通知") }
        #else
        if systemBlocksNotifications { return String(localized: "iPhone 设置里没开", comment: "设置页通知那行：系统设置里不让 Sofy 发通知") }
        #endif
        return String(localized: "消息和提醒都会弹出来", comment: "设置页通知那行：开着")
    }

    /// 打开时：系统还没问过就问一下；系统设置里关着就带他去打开。
    private func setNotifications(_ on: Bool) {
        stores.account.setNotifications(on)
        guard on else { return }
        Task {
            let center = UNUserNotificationCenter.current()
            switch await center.notificationSettings().authorizationStatus {
            case .notDetermined:
                await settingsLog.attempt("request notification permission") { try await center.requestAuthorization(options: [.alert, .sound, .badge]) }
                await PushRegistration.shared.registerIfAuthorized()
            case .denied:
                #if os(iOS)
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                #endif
            default:
                await PushRegistration.shared.registerIfAuthorized()
            }
            systemNotifications = await center.notificationSettings().authorizationStatus
        }
    }

    /// 帮助和条款：一行一件黏土物件，名字一看就懂，不再配解释的灰字。iOS 26 起在 App 里的浏览器打开。
    private var help: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "帮助和条款"))
            HubListCard {
                linkRow(.envelope, title: String(localized: "联系我们"), url: LegalLinks.support)
                linkRow(.document, title: String(localized: "隐私政策"), url: LegalLinks.privacy)
                linkRow(.checklist, title: String(localized: "使用条款"), url: LegalLinks.terms)
            }
        }
    }

    private func linkRow(_ object: ClayObject, title: String, url: URL) -> some View {
        Button { openURL.inApp(url) } label: {
            SofyRow(glyph: .object(object), title: title)
        }
        .buttonStyle(PressableStyle())
    }
}

/// 账号和数据：怎么登录的、账号 ID、登录测试号，以及清空数据这件收不回来的事（删除账号 挪到设置页最底下，见 SettingsAccountSection）。
/// 清空数据要他亲手打「清空」两个字。
struct AccountPage: View {
    let stores: HomeStores
    /// 清空、换测试号之前先收起主控台。
    let leave: (@escaping @MainActor () -> Void) -> Void

    @State private var confirmsEverywhere = false
    @State private var confirmsWipe = false
    @State private var wipeWord = ""
    @State private var asksTestCode = false
    @State private var testCode = ""
    @State private var copied = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                signIn
                data
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle("账号和数据")
        .navigationBarTitleDisplayMode(.inline)
        .alert("退出所有设备？", isPresented: $confirmsEverywhere) {
            Button(String(localized: "退出", comment: "退出所有设备确认框里的按钮")) { stores.account.signOutEverywhere() }
            Button("取消", role: .cancel) {}
        } message: {
            Text("别的手机、电脑上的登录都会退出，要重新登录；连着的手表要重新配对。这台照常用，对话和 Sofy 记得的事都在。")
        }
        .alert("清空所有数据？", isPresented: $confirmsWipe) {
            TextField(Self.wipeWord, text: $wipeWord)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(String(localized: "清空", comment: "清空数据确认框里的红色按钮"), role: .destructive) { leave { stores.account.wipeData() } }
                .disabled(wipeWord.trimmingCharacters(in: .whitespaces).localizedCaseInsensitiveCompare(Self.wipeWord) != .orderedSame)
            Button("取消", role: .cancel) {}
        } message: {
            Text("和 Sofy 的对话、它记得的事、卡片和计划、健康数据、游戏里的世界都会删掉，找不回来。账号和登录方式留着，清完从头认识一遍。确认的话输入「\(Self.wipeWord)」。")
        }
        .alert("登录测试号", isPresented: $asksTestCode) {
            TextField(String(localized: "暗号", comment: "登录测试号时输入的口令，输入框的占位字"), text: $testCode)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(String(localized: "登录", comment: "登录测试号框里的确认按钮")) {
                let code = testCode
                leave { stores.account.signInTestAccount(code: code) }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("测试号是你和开发者共用的一个号，用来一起复现问题。")
        }
    }

    /// 要他亲手打的确认词，跟着语言走（英文里是一个好打的词），比的时候不分大小写。
    private static let wipeWord = String(localized: "settings.wipe.confirmWord", defaultValue: "清空", comment: "清空数据时要亲手输入的确认词，选一个好打的短词")

    private var signIn: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "settings.group.signIn", defaultValue: "登录", comment: "账号和数据页的分组名：登录方式这一组"))
            HubListCard(separatorInset: Space.card) {
                SofyRow(text: String(localized: "登录方式"), end: SofyAccount.signInMethod)
                // 手机丢了、在别人电脑上登过：一下全退掉，这台接着用。
                Button { confirmsEverywhere = true } label: {
                    SofyRow(text: String(localized: "退出所有设备", comment: "账号和数据页：让别的设备、手表的登录都作废"))
                }
                .buttonStyle(PressableStyle())
                if let accountId = SofyAccount.currentId {
                    // 联系我们时附上它，我们才找得到是哪个号。右边一个复制的图标说明点了做什么，复制完换成「已复制」。
                    Button { copy(accountId) } label: {
                        HStack(spacing: Space.inline) {
                            Text("账号 ID").font(.subheadline.weight(.medium)).foregroundStyle(Color.ink)
                            Spacer(minLength: Space.inline)
                            Text(copied ? String(localized: "已复制") : String(accountId.prefix(8)).uppercased())
                                .font(.small14)
                                .monospacedDigit()
                                .foregroundStyle(Color.mute)
                            Image(systemName: copied ? "checkmark" : "doc.on.doc")
                                .font(.glyph(.small))
                                .foregroundStyle(Color.mute)
                                .frame(width: 16)
                        }
                        .padding(.horizontal, Space.card)
                        .frame(height: HubRowMetrics.compact)
                        .contentShape(.rect)
                    }
                    .buttonStyle(PressableStyle())
                    .accessibilityLabel(copied ? String(localized: "账号 ID 已复制") : String(localized: "复制账号 ID"))
                }
            }
            // 测试号的入口是给开发者和一起测的朋友的，不和正经的行排在一起；已经是测试号就不再给，提审的正式包没有（2.5.19）。
            if SofyAccount.kind != "test", AccountSignIn.testEntryEnabled {
                Button("登录测试号") { testCode = ""; asksTestCode = true }
                    .sofyText(.caption)
                    .buttonStyle(.plain)
                    .frame(minHeight: Control.button)
                    .padding(.horizontal, PageLayout.outsideInset)
            }
        }
    }

    private var data: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "数据", comment: "账号和数据页的分组名：清空数据"))
            HubListCard(separatorInset: Space.card) {
                Button { wipeWord = ""; confirmsWipe = true } label: {
                    SofyRow(danger: String(localized: "清空数据"), detail: String(localized: "对话和 Sofy 记得的事全删掉，账号留着"))
                }
                .buttonStyle(PressableStyle())
            }
        }
    }

    private func copy(_ accountId: String) {
        UIPasteboard.general.string = accountId
        Haptics.play(.success)
        withAnimation(Motion.small) { copied = true }
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            withAnimation(Motion.small) { copied = false }
        }
    }
}


extension SofyAccount {
    /// 设置页名字下面那一行：怎么登录的。
    static var signInLine: String {
        switch kind ?? "" {
        case "apple": String(localized: "用苹果账号登录")
        case "google": String(localized: "用谷歌账号登录")
        case "phone": String(localized: "用手机号登录")
        case "email": String(localized: "用邮箱登录")
        case "test": String(localized: "测试号，开发者也看得到这里的对话")
        default: String(localized: "这台设备上的临时账号")
        }
    }

    /// 账号和数据页「登录方式」那一行。
    static var signInMethod: String {
        switch kind ?? "" {
        case "apple": String(localized: "苹果账号")
        case "google": String(localized: "谷歌账号")
        case "phone": String(localized: "手机号")
        case "email": String(localized: "邮箱", comment: "登录方式：用邮箱登录的")
        case "test": String(localized: "测试号")
        default: String(localized: "临时账号")
        }
    }
}

extension OpenURLAction {
    /// 帮助、条款、隐私：在 App 里用系统的浏览器打开，看完点完成就回来，不跳去 Safari。
    @MainActor func inApp(_ url: URL) {
        if !UIApplication.shared.presentBrowser(url) { self(url) }
    }
}

#if os(iOS)
extension UIApplication {
    /// 网页在 App 里用系统的浏览器打开（设置里的条款、卡上的出处都走这里），看完点完成就回来，不跳去 Safari。
    /// 只接 http 和 https，别的链接（电话、地图、别的 App）返回 false，由调用的地方交给系统。
    /// 不用 iOS 26 的 openURL(_:prefersInApp:)：它从根视图往上弹，主控台这个抽屉开着时弹不出来，点了什么都不发生（模拟器里试的）。
    @MainActor @discardableResult
    func presentBrowser(_ url: URL) -> Bool {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let top = topmostController else { return false }
        let browser = SFSafariViewController(url: url)
        browser.preferredControlTintColor = UIColor(Color.ink)
        top.present(browser, animated: true)
        return true
    }

    /// 最上面那一层：抽屉开着时是抽屉，不是根视图。
    private var topmostController: UIViewController? {
        let scene = connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }
}
#endif
