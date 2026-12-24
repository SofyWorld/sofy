import SwiftUI
import SofyCore

/// 登录后、"认识一下"之前的一步（App Store 5.1.1(i)、5.1.2(i)）：Sofy 的回话和计划由 DeepSeek 的模型生成，
/// 把他的话交出去之前，在这一页上讲清交什么、交给谁、在哪处理、存在哪，他点了「同意并继续」才往下；不同意就退出登录。
/// 同意记在后端（跟着账号走），这台设备也记一份。说明改了就换 version，所有人重新确认一次。
/// 曾改成欢迎页按钮下一行小字就算同意、细节收进「了解更多」；iPhone 1.0.1 因此被拒
/// （审核说没有明确说明发什么、发给谁、先征得同意），改回登录后单独一页，说明直接摆在页上。
struct ConsentPage: View {
    let baseURL: URL

    /// 这一版说明的日期。改了说明就改这里，后端只认格式。
    /// 补上照片、文件也交给模型，DeepSeek 在国内处理。
    /// 和 @sofy/protocol 的 CONSENT_VERSION 保持一样：网页、安卓、Windows 读那个，在哪台上同意过都算。
    static let version = "2026-10-28"

    @Environment(\.openURL) private var openURL
    @State private var busy = false
    @State private var error: String?

    private struct Item {
        let object: ClayObject
        let title: String
        let detail: String
    }

    private let items = [
        Item(object: .envelope, title: String(localized: "你说的话和你在追的事"),
             detail: String(localized: "发给 DeepSeek（深度求索）的模型，由它生成 Sofy 的回话和每天的安排。")),
        Item(object: .photos, title: String(localized: "你发的照片和文件", comment: "数据说明的一项：照片和文件也交给模型"),
             detail: String(localized: "最近两轮对话里的照片原图、文件里的文字，也一起发给这个模型，它才看得懂。", comment: "数据说明：照片和文件交给模型的范围")),
        Item(object: .heart, title: String(localized: "你打开了的健康、日历、位置"),
             detail: String(localized: "只发一段摘要给同一个模型，比如昨晚睡了几个小时、明早有什么安排。不用来做广告，也不卖给谁。")),
        Item(object: .globe, title: String(localized: "在哪处理", comment: "数据说明的一项：模型在哪个国家处理数据"),
             detail: String(localized: "DeepSeek 是一家中国公司，这些内容在中国境内的服务器上处理。", comment: "数据说明：DeepSeek 在中国处理数据")),
        Item(object: .folder, title: String(localized: "存在哪", comment: "数据说明页的一项：数据存在什么地方"),
             detail: String(localized: "对话和 Sofy 记得的事存在 Sofy 的服务器上（Cloudflare）。删号就全部删掉。")),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                OnboardingHeading(title: String(localized: "你的数据会去哪"),
                                  detail: String(localized: "Sofy 要把下面这些交给别的公司的模型处理，才能回你的话、替你安排。"))
                    .padding(.top, Space.group)
                VStack(spacing: Space.inline) {
                    ForEach(items, id: \.title, content: row)
                }
                .padding(.top, Space.group)
                HStack(spacing: Space.group) {
                    Button("隐私政策") { openURL(LegalLinks.privacy) }
                    Button("使用条款") { openURL(LegalLinks.terms) }
                }
                .sofyText(.item)
                .padding(.top, Space.group)
                .padding(.bottom, Space.card)
            }
            .padding(.horizontal, PageLayout.margin)
        }
        .scrollIndicators(.hidden)
        // 往上滚时字别从状态栏底下透出来：状态栏那一条铺上页面底色。
        .safeAreaInset(edge: .top, spacing: 0) {
            Color.clear.frame(height: 0).background(Color.canvas.ignoresSafeArea(edges: .top))
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: Space.pair) {
                InlineError(message: error)
                PrimaryCapsule(title: String(localized: "同意并继续"), busy: busy, action: agree)
                // 不同意就用不了 Sofy：退出登录，什么都没发出去。
                Button("不同意，退出登录") { AccountGate.shared.signedOut() }
                    .font(.subheadline)
                    .foregroundStyle(Color.mute)
                    .frame(maxWidth: .infinity)
                    .frame(height: Control.button)
                    .disabled(busy)
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.vertical, Space.inline)
            .background(Color.canvas.ignoresSafeArea())
        }
        .background(Color.canvas.ignoresSafeArea())
    }

    /// 一样一行：贴在页面上的白卡，左边是黏土物件。
    private func row(_ item: Item) -> some View {
        HStack(alignment: .top, spacing: Space.row) {
            ClayObjectView(object: item.object, size: 40)
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(item.title)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.ink)
                Text(item.detail)
                    .sofyText(.caption)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(Space.card)
        .background { SurfaceBackground(cornerRadius: Radius.field) }
    }

    private func agree() {
        guard let token = SofyAccount.currentToken else { return AccountGate.shared.signedOut() }
        busy = true
        error = nil
        Task {
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.recordConsent(version: Self.version, baseURL: baseURL, token: token)
                AccountGate.shared.consented()
            } catch {
                self.error = error.message ?? String(localized: "没记上，再点一次")
            }
            busy = false
        }
    }
}

/// 隐私政策、使用条款、联系我们：网页挂在 example.com，由后端那个 Worker 直接出（apps/api/src/legal.ts）。
/// 带上 ?lang=App 当前的语言：App 单独设了语言、和系统不一样时，网页也跟 App 一致。
enum LegalLinks {
    static var privacy: URL { page("privacy") }
    static var terms: URL { page("terms") }
    static var support: URL { page("support") }
    static let supportEmail = "hello@example.com"

    private static func page(_ path: String) -> URL {
        URL(string: "https://example.com/\(path)")!.appending(queryItems: [URLQueryItem(name: "lang", value: language)])
    }

    /// 网页认的六个代码：zh-Hans、zh-Hant、en、ja、ko、es。App 的语言是这六种之一（别的语言显示英文）。
    private static var language: String {
        let code = Bundle.main.preferredLocalizations.first ?? "en"
        if code.hasPrefix("zh") { return code.contains("Hant") || code.contains("TW") || code.contains("HK") ? "zh-Hant" : "zh-Hans" }
        let base = String(code.prefix(2))
        return ["en", "ja", "ko", "es"].contains(base) ? base : "en"
    }
}

#Preview {
    ConsentPage(baseURL: URL(string: "http://127.0.0.1:8795")!)
}
