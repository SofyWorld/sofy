import Foundation
import os
import SofyCore
import SofyLog

private let pairLog = Logger.sofy("pairing")

/// 用手机帮电脑登录（后端 pairing.ts）：网页版、Windows 版不开匿名号，屏幕上出一个码，
/// 码里是 https://app.example.com/pair/<6 位码>。他用系统相机一扫，通用链接打开 Sofy，点一下就登进同一个号；
/// 扫不了就在设置里「登录电脑」输那 6 位。
@MainActor
enum ComputerSignIn {
    enum Failure: Error {
        case offline
        case rejected(String)

        var message: String {
            switch self {
            case .offline: String(localized: "连不上 Sofy，等会儿再试")
            case .rejected(let reason): reason
            }
        }
    }

    static let codeLength = 6
    /// 和后端 PAIR_ALPHABET 一样：去掉了 0、O、1、I、L 这些容易看错的。
    private static let alphabet = Set("ABCDEFGHJKMNPQRSTUVWXYZ23456789")

    /// 他输的、扫到的码整理成后端认的样子：大写，去掉空格和横杠，只留码里会有的字。
    static func clean(_ raw: String) -> String {
        String(raw.uppercased().filter { alphabet.contains($0) }.prefix(codeLength))
    }

    /// 电脑上那个码打开的链接：https://app.example.com/pair/ABC234。别的链接是 nil。
    static func code(in url: URL) -> String? {
        guard url.scheme == "https", url.host() == "app.example.com" else { return nil }
        let path = url.pathComponents.filter { $0 != "/" }
        guard path.count == 2, path[0] == "pair" else { return nil }
        let code = clean(path[1])
        return code.count == codeLength ? code : nil
    }

    /// 替电脑要一个同一个号的 token，挂到码上等电脑来取。返回电脑报的设备名（「Windows 电脑」「Chrome」）。
    static func claim(code: String) async throws(Failure) -> String {
        guard let baseURL = AccountGate.shared.baseURL, let token = SofyAccount.currentToken else { throw .offline }
        var request = URLRequest(url: baseURL.appending(path: "auth/pair/claim"))
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = pairLog.attempt("encode pairing code") { try JSONEncoder().encode(["code": code]) }
        guard let (data, response) = await pairLog.attempt("claim pairing code", { try await URLSession.shared.data(for: request) }) else { throw .offline }
        struct Claimed: Decodable { let device: String }
        struct ErrorReply: Decodable { let error: String }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let claimed = pairLog.attempt("decode pairing reply", { try JSONDecoder().decode(Claimed.self, from: data) }) else {
            let reason = pairLog.attempt("decode pairing error") { try JSONDecoder().decode(ErrorReply.self, from: data) }?.error
            throw .rejected(reason ?? String(localized: "没成功，等会儿再试"))
        }
        return claimed.device
    }
}
