import Foundation
import os
import SofyLog

private let pairLog = Logger.sofy("sign-in")

/// 用手机登录电脑（Mac 版）：电脑上出一个 6 位码和二维码，他在已经登录的手机上扫一下或在「登录电脑」里输码，
/// 电脑轮询拿到同一个号的 token。后端是 /auth/pair/start、/auth/pair/poll（见 apps/api/src/domains/accounts/pairing.ts），
/// 手机那边认领是 ComputerSignIn。
extension AccountSignIn {
    public struct PairTicket: Decodable, Sendable, Equatable {
        public let code: String
        /// 只有这台电脑知道，轮询时放在 Authorization 头里。
        public let secret: String
        public let pollIntervalSeconds: Double?

        /// 手机相机扫了会打开 Sofy 的那一页。
        public var link: URL? { URL(string: "https://app.example.com/pair/\(code)") }
    }

    public enum PairState: Sendable, Equatable {
        case pending
        case expired
        case signedIn(Issued)

        public static func == (lhs: PairState, rhs: PairState) -> Bool {
            switch (lhs, rhs) {
            case (.pending, .pending), (.expired, .expired): true
            case let (.signedIn(a), .signedIn(b)): a.token == b.token
            default: false
            }
        }
    }

    /// device：手机上「已经登进你的账号」那句里显示的设备名。
    public static func startPair(device: String, baseURL: URL) async throws(Failure) -> PairTicket {
        try await post(baseURL.appending(path: "auth/pair/start"), body: ["device": device], bearer: nil, as: PairTicket.self)
    }

    public static func pollPair(_ ticket: PairTicket, baseURL: URL) async throws(Failure) -> PairState {
        struct Reply: Decodable {
            let status: String
            let token: String?
        }
        var request = URLRequest(url: baseURL.appending(path: "auth/pair/poll"))
        request.setValue("Bearer \(ticket.secret)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = await pairLog.attempt("poll pair", { try await URLSession.shared.data(for: request) }) else { throw .network }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 404 { return .expired }
        guard status == 200, let reply = pairLog.attempt("decode pair poll", { try JSONDecoder().decode(Reply.self, from: data) }) else { throw .refused }
        switch (reply.status, reply.token) {
        case ("bound", let token?):
            // 手机上登着的是个老号：换号、不走引导。
            return .signedIn(Issued(token: token, switched: true, returning: true))
        case ("expired", _): return .expired
        default: return .pending
        }
    }
}
