import AuthenticationServices
import SofyCore
#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// 账号插件的登录（Notion）：系统登录窗口打开对方的授权页，后端换好令牌后跳回
/// sofy://connected?connector=<id>&ok=1|0，窗口认这个地址收起。令牌只在后端，App 只管开窗口、看结果。
@MainActor
enum AccountLink {
    static func open(_ url: URL) async -> AccountLinkOutcome {
        let presenter = Presenter()
        let callback: URL? = await withCheckedContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme("sofy")) { url, _ in
                continuation.resume(returning: url)
            }
            session.presentationContextProvider = presenter
            // 用 Safari 里已经登录的 Notion，不用再输一遍密码。
            session.prefersEphemeralWebBrowserSession = false
            if !session.start() { continuation.resume(returning: nil) }
        }
        _ = presenter
        guard let callback else { return .canceled }
        let ok = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "ok" }?.value
        return ok == "1" ? .connected : .failed
    }

    private final class Presenter: NSObject, ASWebAuthenticationPresentationContextProviding {
        func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
            AuthPresentation.anchor()
        }
    }
}
