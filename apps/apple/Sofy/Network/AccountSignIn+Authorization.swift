import AuthenticationServices
import CryptoKit
import Foundation
import os
import SofyCore
import SofyLog

private let signInLog = Logger.sofy("sign-in")

/// 登录里要碰系统和包的那一半：弹系统的苹果、谷歌登录窗口，读包里的谷歌客户端 ID 和测试号暗号。和后端之间的请求在 SofyCore 的 AccountSignIn。
extension AccountSignIn {
    /// 弹出系统的苹果登录，拿到 identity token 后交给后端换 Sofy 的 token。
    static func withApple(baseURL: URL, currentToken: String?) async throws(Failure) -> Issued {
        let identityToken = try await AppleAuthorization().request()
        return try await exchange(baseURL.appending(path: "auth/apple"), body: ["identityToken": identityToken], bearer: currentToken)
    }

    /// Google Cloud 里给这个 App 建的 iOS OAuth 客户端 ID，打包时从 SOFY_GOOGLE_CLIENT_ID 写进 Info.plist。没配就是 nil。
    static var googleClientID: String? {
        guard let id = Bundle.main.object(forInfoDictionaryKey: "GoogleClientID") as? String, id.hasSuffix(".apps.googleusercontent.com") else { return nil }
        return id
    }

    /// 谷歌登录：系统的网页登录窗口走一遍谷歌授权（PKCE，iOS 客户端没有密钥），拿到 id token 交给后端换 Sofy 的 token。
    static func withGoogle(baseURL: URL, currentToken: String?) async throws(Failure) -> Issued {
        guard let clientID = googleClientID else { throw .rejected(String(localized: "谷歌登录还没开通")) }
        let idToken = try await GoogleAuthorization(clientID: clientID).request()
        return try await exchange(baseURL.appending(path: "auth/google"), body: ["idToken": idToken], bearer: currentToken)
    }

    /// 测试包里带的测试号暗号。有就一点直接进测试号，没有（调试包、以后的正式包）才让人输。
    static var bundledTestCode: String? {
        guard let code = Bundle.main.object(forInfoDictionaryKey: "TestLoginCode") as? String,
              !code.isEmpty, !code.hasPrefix("$(") else { return nil }
        return code
    }

    /// 测试号入口在不在：只有调试包，和打包时填了测试口令的包才有，正式包不出现。
    static var testEntryEnabled: Bool {
        #if DEBUG
        true
        #else
        bundledTestCode != nil
        #endif
    }

    /// 引导页的回答，交给 Sofy 记住。
    static func saveIntro(_ answers: IntroAnswers, baseURL: URL, token: String) async throws(Failure) {
        _ = try await post(baseURL.appending(path: "me/intro"), body: answers, bearer: token, as: Acknowledged.self)
    }
}

/// 系统的"通过 Apple 登录"弹窗，包成一次 async 调用。
@MainActor
private final class AppleAuthorization: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuation: CheckedContinuation<String, Error>?

    func request() async throws(AccountSignIn.Failure) -> String {
        let provider = ASAuthorizationAppleIDProvider()
        let request = provider.createRequest()
        // 要名字：主控台的标题写他的名字。苹果只在第一次授权时给。
        request.requestedScopes = [.fullName]
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        do {
            return try await withCheckedThrowingContinuation { continuation in
                self.continuation = continuation
                controller.performRequests()
            }
        } catch let error as ASAuthorizationError where error.code == .canceled {
            throw .canceled
        } catch {
            throw .rejected(String(localized: "苹果登录没成功"))
        }
    }

    // 这几个代理协议在 SDK 里都标了主线程（NS_SWIFT_UI_ACTOR），回调直接在主线程上。
    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        let credential = authorization.credential as? ASAuthorizationAppleIDCredential
        let token = credential?.identityToken.flatMap { String(data: $0, encoding: .utf8) }
        if let givenName = credential?.fullName.map({ PersonNameComponentsFormatter.localizedString(from: $0, style: .short) }) {
            UserAvatarStore.shared.adoptAppleName(givenName)
        }
        if let token { continuation?.resume(returning: token) } else { continuation?.resume(throwing: ASAuthorizationError(.failed)) }
        continuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        continuation?.resume(throwing: error)
        continuation = nil
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        AuthPresentation.anchor()
    }
}

/// 苹果、谷歌登录页和账号授权页从哪个窗口弹出来：前台那个窗口，找不到就给一个空的。
@MainActor
enum AuthPresentation {
    static func anchor() -> ASPresentationAnchor {
        #if os(iOS)
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        #else
        NSApp.keyWindow ?? NSApp.windows.first ?? ASPresentationAnchor()
        #endif
    }
}

/// 谷歌登录的授权码流程（不用谷歌的 SDK）：ASWebAuthenticationSession 打开谷歌的登录页，回调到反写的客户端 ID，
/// 再用 code_verifier 把授权码换成 id token。谷歌在大陆要翻墙才打得开，打不开时按网络失败处理。
@MainActor
private final class GoogleAuthorization: NSObject, ASWebAuthenticationPresentationContextProviding {
    private let clientID: String
    /// 谷歌给 iOS 客户端的回调 scheme：客户端 ID 反过来写。
    private var callbackScheme: String {
        "com.googleusercontent.apps." + clientID.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
    }
    private var redirectURI: String { "\(callbackScheme):/oauth2redirect" }

    init(clientID: String) {
        self.clientID = clientID
    }

    func request() async throws(AccountSignIn.Failure) -> String {
        let verifier = Self.randomURLSafe(bytes: 32)
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URLEncoded
        let state = Self.randomURLSafe(bytes: 16)
        var authorize = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        authorize.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid profile"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "prompt", value: "select_account"),
        ]

        let callback: URL
        do {
            callback = try await withCheckedThrowingContinuation { continuation in
                let session = ASWebAuthenticationSession(url: authorize.url!, callback: .customScheme(callbackScheme)) { url, error in
                    if let url { continuation.resume(returning: url) } else { continuation.resume(throwing: error ?? ASWebAuthenticationSessionError(.canceledLogin)) }
                }
                session.presentationContextProvider = self
                session.start()
            }
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            throw .canceled
        } catch {
            throw .rejected(String(localized: "谷歌登录没打开，检查一下网络"))
        }

        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard items.first(where: { $0.name == "state" })?.value == state,
              let code = items.first(where: { $0.name == "code" })?.value
        else { throw .rejected(String(localized: "谷歌登录没成功")) }
        return try await idToken(code: code, verifier: verifier)
    }

    private func idToken(code: String, verifier: String) async throws(AccountSignIn.Failure) -> String {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "code_verifier", value: verifier),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
        ]
        request.httpBody = form.percentEncodedQuery?.data(using: .utf8)
        struct TokenReply: Decodable { let id_token: String }
        guard let (data, _) = await signInLog.attempt("exchange Google code", { try await URLSession.shared.data(for: request) }) else { throw .network }
        guard let reply = signInLog.attempt("decode Google token", { try JSONDecoder().decode(TokenReply.self, from: data) }) else {
            throw .rejected(String(localized: "谷歌登录没成功"))
        }
        return reply.id_token
    }

    private static func randomURLSafe(bytes count: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: count)
        _ = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        return Data(bytes).base64URLEncoded
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        AuthPresentation.anchor()
    }
}

private extension Data {
    var base64URLEncoded: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
