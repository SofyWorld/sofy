import Foundation
import os
import SofyLog

private let signInLog = Logger.sofy("sign-in")

/// 登录和账号的几个请求：苹果账号、谷歌账号、邮箱和手机号验证码，或者带暗号登录测试号；删号、清空、退出所有设备。
/// 登录只是换一个 token：一个身份第一次来时，后端把这台设备现在的匿名账号直接接上去，对话和记忆都不丢；
/// 在别的手机上登过同一个身份，就回到那个账号原来的对话。
/// 这里只有和后端之间的请求；弹系统的苹果、谷歌登录窗口，读包里的暗号，在 App 那边（AccountSignIn+Authorization.swift）。
@MainActor
public enum AccountSignIn {
    public struct Issued: Decodable, Sendable {
        public let token: String
        /// 换到了另一个账号（这个身份以前接过别的号），这台设备上的对话要重新同步。
        public let switched: Bool?
        /// 这个身份以前登录过：老用户，不用再走一遍引导。
        public let returning: Bool?

        public init(token: String, switched: Bool?, returning: Bool?) {
            self.token = token
            self.switched = switched
            self.returning = returning
        }
    }

    /// 验证码发到哪：手机号还是邮箱。rawValue 就是后端的 channel。
    public enum CodeChannel: String, Sendable {
        case phone, email
    }

    public enum Failure: Error, Equatable, Sendable {
        case canceled
        /// 后端拒了，带着能直接给人看的话。
        case rejected(String)
        /// 后端拒了，没说为什么。
        case refused
        case network
    }

    public static func testAccount(code: String, baseURL: URL) async throws(Failure) -> Issued {
        try await exchange(baseURL.appending(path: "auth/test"), body: ["code": code], bearer: nil)
    }

    /// 给手机号或邮箱发验证码。后端拒了（格式不对、发得太勤）带着能直接给人看的话抛出来。
    public static func sendCode(_ channel: CodeChannel, to address: String, baseURL: URL) async throws(Failure) {
        _ = try await post(baseURL.appending(path: "auth/code"), body: ["channel": channel.rawValue, "address": address], bearer: nil, as: Acknowledged.self)
    }

    public static func verifyCode(_ code: String, channel: CodeChannel, address: String, baseURL: URL, currentToken: String?) async throws(Failure) -> Issued {
        try await exchange(baseURL.appending(path: "auth/verify"), body: ["channel": channel.rawValue, "address": address, "code": code], bearer: currentToken)
    }

    /// 删号：解绑所有登录方式，Sofy 记得的都清掉。
    public static func deleteAccount(baseURL: URL, token: String) async throws(Failure) {
        _ = try await post(baseURL.appending(path: "auth/delete"), body: [String: String](), bearer: token, as: Acknowledged.self)
    }

    /// 退出所有设备（后端 /auth/logout-all，回 {userId, token}）：之前发出的 token 全部作废，别的设备、手表几秒后断开；
    /// 回这台设备接着用的新 token（还是这个号，switched 为空）。
    public static func signOutEverywhere(baseURL: URL, token: String) async throws(Failure) -> Issued {
        try await post(baseURL.appending(path: "auth/logout-all"), body: [String: String](), bearer: token, as: Issued.self)
    }

    /// 清空数据，账号留着：Sofy 记得的、对话、卡片、世界、健康数据都清掉，登录方式不变。后端清完才回。
    public static func wipeData(baseURL: URL, token: String) async throws(Failure) {
        _ = try await post(baseURL.appending(path: "me/wipe"), body: [String: String](), bearer: token, as: Acknowledged.self)
    }

    /// 把数据交给第三方 AI 的同意（App Store 5.1.2(i)）：记下他同意了哪一版说明。
    public static func recordConsent(version: String, baseURL: URL, token: String) async throws(Failure) {
        _ = try await post(baseURL.appending(path: "me/consent"), body: ["version": version], bearer: token, as: Acknowledged.self)
    }

    /// 拿一个身份（苹果、谷歌的 identity token、验证码、暗号）换 Sofy 的 token。
    public static func exchange(_ url: URL, body: [String: String], bearer: String?) async throws(Failure) -> Issued {
        try await post(url, body: body, bearer: bearer, as: Issued.self)
    }

    /// 只要后端回一句 {ok: true} 的请求。
    public struct Acknowledged: Decodable, Sendable { let ok: Bool }
    /// 后端出错时的回应：{ "error": "给人看的话" }。
    private struct ErrorReply: Decodable { let error: String }

    public static func post<Body: Encodable, Reply: Decodable>(_ url: URL, body: Body, bearer: String?, as reply: Reply.Type) async throws(Failure) -> Reply {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let bearer { request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization") }
        request.httpBody = signInLog.attempt("encode sign-in request") { try JSONEncoder().encode(body) }
        guard let (data, response) = await signInLog.attempt("send sign-in request", { try await URLSession.shared.data(for: request) }) else { throw .network }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let decoded = signInLog.attempt("decode sign-in reply", { try JSONDecoder().decode(Reply.self, from: data) }) else {
            let reason = signInLog.attempt("decode sign-in error") { try JSONDecoder().decode(ErrorReply.self, from: data) }?.error
            throw reason.map(Failure.rejected) ?? .refused
        }
        return decoded
    }
}
