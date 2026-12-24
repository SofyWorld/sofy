import Foundation
import Synchronization
import os
import SofyWire
import SofyLog

private let connectionLog = Logger.sofy("connection")

/// 匿名账号的 token 在钥匙串里的条目名。现实和世界的连接共用同一个账号。
private let anonymousTokenAccount = "anonymous-token"

/// POST /auth/anonymous 的回应。
private struct IssuedToken: Decodable { let token: String }

/// 和后端之间的一条长连接：连到这个用户的 SofyAgent（现实），或者某个 WorldAgent（世界）。
/// 首次使用时领一个匿名账号，token 存钥匙串；断线后按 1、2、4…最多 15 秒的间隔重连，
/// 重连时报上手里最后一条的序号，服务端补发后面缺的。
/// 国内网络连 Cloudflare 常丢包、长连接会被悄悄掐断：握手超过几秒就放弃重来，连上后定时 ping，
/// 回到前台先确认连接还活着，断了马上重连，不等退避。
@MainActor
public final class SofyConnection<Incoming: Decodable & Sendable> {
    public let baseURL: URL
    /// 相对 baseURL 的 WebSocket 路径：现实是 "connect"，世界是 "worlds/<id>/connect"。
    public let path: String
    /// 收到的每一条服务端消息。
    public var onMessage: (Incoming) -> Void = { _ in }
    /// 每一帧原样交出去（解码前）：主控台的几种消息原样存在本机，下次打开先摆出来（HubCache）。
    public var onFrame: (Data) -> Void = { _ in }
    public var onStatus: (ConnectionStatus) -> Void = { _ in }
    /// 重连时要报给服务端的最后一条序号，由持有对话流的一方提供。
    public var lastSeq: () -> Int = { 0 }
    /// 登录过的号 token 不认了（一年没打开过，或者服务端换了密钥）。连接已经停了，交给持有它的一方回登录页。
    public var onSessionEnded: () -> Void = {}

    private var socket: URLSessionWebSocketTask?
    private var loop: Task<Void, Never>?
    /// 断线后等着重连的那一下；回到前台时取消它，马上重连。
    private var nap: Task<Void, Never>?
    private var delay: Duration = .seconds(1)
    /// 下一次重连不等退避（回到前台发现连接死了）。
    private var hurry = false
    /// 最近一次收到后端的东西（一帧或者 pong）：回到前台时据此判断连接还活着没有。
    private var lastHeard: ContinuousClock.Instant = .now
    /// 连上后多久 ping 一次。
    /// （泛型类型里不能有存着的 static，写成算的。）
    private static var keepAliveEvery: Duration { .seconds(20) }
    private let session = URLSession(configuration: .default)
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()

    /// 这台设备会执行的工具（device_call），hello 里报给后端。世界那条不用报。
    private let deviceTools: [String]

    public init(baseURL: URL, path: String = "connect", deviceTools: [String] = []) {
        self.baseURL = baseURL
        self.path = path
        self.deviceTools = deviceTools
    }

    public func start() {
        guard loop == nil else { return }
        loop = Task { await run() }
    }

    /// App 回到前台：在等重连就马上连。还连着的话，看最近一次收到后端的东西是多久以前：
    /// 比保活的间隔还久（App 在后台被挂起过，保活的 ping 没发出去），这条十有八九已经死了，不再 ping 了干等，直接断开马上重连；
    /// 刚刚还有来往的才 ping 一下确认。
    public func wake() {
        delay = .seconds(1)
        guard let socket else {
            nap?.cancel()
            return
        }
        if ContinuousClock.now - lastHeard > Self.keepAliveEvery + .seconds(10) {
            reconnectNow(socket)
            return
        }
        Task {
            if await Self.ping(socket, within: .seconds(2)) {
                lastHeard = .now
            } else {
                reconnectNow(socket)
            }
        }
    }

    /// 断开这一条，不等退避马上连新的。
    private func reconnectNow(_ dead: URLSessionWebSocketTask) {
        guard socket === dead else { return }
        hurry = true
        dead.cancel(with: .goingAway, reason: nil)
    }

    public func stop() {
        loop?.cancel()
        loop = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
    }

    /// 登录后换成新 token，断开后用它重新连。
    public func switchAccount(token: String) {
        stop()
        Keychain.write(token, for: anonymousTokenAccount)
        start()
    }

    /// 这台设备现在的 token，登录时带给后端，好把这个号接到苹果账号上。
    public var currentToken: String? { Keychain.read(anonymousTokenAccount) }

    public func send(_ message: ClientMessage) async throws {
        guard let socket else { throw ConnectionError.offline }
        let data = try encoder.encode(message)
        try await socket.send(.string(String(decoding: data, as: UTF8.self)))
    }

    public enum ConnectionError: Error {
        case offline
        case badResponse(Int)
    }

    // MARK: 连接循环

    private func run() async {
        delay = .seconds(1)
        while !Task.isCancelled {
            onStatus(.connecting)
            do {
                let token = try await token()
                try await runSession(token: token)
                delay = .seconds(1)
            } catch ConnectionError.badResponse(401) {
                // token 不认了。登录过的号不能悄悄换成一个空的临时号（他会以为东西全没了）：停下来请他重新登录，登回来数据都在。
                // 临时号本来就找不回，扔掉重新领一个。
                let signedIn = SofyAccount.isSignedIn
                Keychain.delete(anonymousTokenAccount)
                if signedIn {
                    socket = nil
                    loop = nil
                    onStatus(.offline)
                    onSessionEnded()
                    return
                }
            } catch {
                if Task.isCancelled { return }
            }
            socket = nil
            onStatus(.offline)
            if hurry {
                hurry = false
                continue
            }
            let wait = delay
            delay = min(delay * 2, .seconds(15))
            let nap = Task { _ = try? await Task.sleep(for: wait) }
            self.nap = nap
            await nap.value
            self.nap = nil
        }
    }

    /// 连上之后一直收消息，直到断开。正常断开和出错都从这里返回或抛出。
    private func runSession(token: String) async throws {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.url = request.url.flatMap(Self.webSocketURL)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let socket = session.webSocketTask(with: request)
        self.socket = socket
        socket.resume()
        // 握手卡住（国内丢包时常见）就别干等系统的 60 秒，8 秒没连上就断开重来。
        let handshakeTimeout = Task {
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { socket.cancel(with: .goingAway, reason: nil) }
        }
        defer { handshakeTimeout.cancel() }
        do {
            try await send(.hello(lastSeq: lastSeq(), timezone: TimeZone.current.identifier,
                                  locale: Locale.current.identifier(.bcp47), tools: deviceTools))
            handshakeTimeout.cancel()
        } catch {
            if let status = (socket.response as? HTTPURLResponse)?.statusCode, status != 101 {
                throw ConnectionError.badResponse(status)
            }
            throw error
        }
        onStatus(.online)
        lastHeard = .now
        // 每 20 秒 ping 一次：一来让中间的网络设备别把空闲连接掐了，二来连接其实已经死了能早点发现。
        let keepAlive = Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.keepAliveEvery)
                if Task.isCancelled { return }
                guard await Self.ping(socket, within: .seconds(6)) else {
                    socket.cancel(with: .goingAway, reason: nil)
                    return
                }
                lastHeard = .now
            }
        }
        defer { keepAlive.cancel() }
        while !Task.isCancelled {
            let frame = try await socket.receive()
            lastHeard = .now
            let data: Data = switch frame {
            case .string(let text): Data(text.utf8)
            case .data(let data): data
            @unknown default: Data()
            }
            onFrame(data)
            do {
                onMessage(try decoder.decode(Incoming.self, from: data))
            } catch {
                // 解不开的一帧（样子坏了；认不出的种类已经解成 unknown 了）跳过，别断开连接。
                connectionLog.notice("skipped an undecodable frame: \(error.logReason, privacy: .public)")
            }
        }
    }

    /// 发一个 ping，限定时间内收到 pong 算活着。
    private static func ping(_ socket: URLSessionWebSocketTask, within limit: Duration) async -> Bool {
        await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let once = Once(continuation)
            socket.sendPing { error in once.resume(error == nil) }
            Task {
                try? await Task.sleep(for: limit)
                once.resume(false)
            }
        }
    }

    private func token() async throws -> String {
        if let saved = Keychain.read(anonymousTokenAccount) {
            guard SofyAccount.needsRenewal else { return saved }
            return await renewed(saved) ?? saved
        }
        var request = URLRequest(url: baseURL.appending(path: "auth/anonymous"))
        request.httpMethod = "POST"
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw ConnectionError.badResponse(status) }
        let token = try decoder.decode(IssuedToken.self, from: data).token
        Keychain.write(token, for: anonymousTokenAccount)
        return token
    }

    /// 发出满一周的 token 换一张新的（滑动续期，后端 /auth/renew）：常用的人永远不会因为到期掉线。
    /// 换不成（断网、超时）就先用旧的，下次连的时候再换；旧的不认了照常走上面的 401。
    private func renewed(_ token: String) async -> String? {
        var request = URLRequest(url: baseURL.appending(path: "auth/renew"), timeoutInterval: 6)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = await connectionLog.attempt("renew token", { try await session.data(for: request) }),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let fresh = connectionLog.attempt("decode renewed token", { try decoder.decode(IssuedToken.self, from: data).token })
        else { return nil }
        // 换的这几秒里他可能退出或换了号：钥匙串里已经不是这张了就不写。
        guard Keychain.read(anonymousTokenAccount) == token else { return Keychain.read(anonymousTokenAccount) }
        Keychain.write(fresh, for: anonymousTokenAccount)
        return fresh
    }

    private static func webSocketURL(_ url: URL) -> URL? {
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        components?.scheme = url.scheme == "https" ? "wss" : "ws"
        return components?.url
    }
}

public enum ConnectionStatus: Equatable { case connecting, online, offline }

/// 这台设备现在用的账号。
public enum SofyAccount {
    /// 账号 ID（token 里的 sub）。他把它发给开发者，开发者只看这一个账号的对话来排查问题。
    public static var currentId: String? { claims?["sub"] as? String }

    /// 账号的来历：anonymous、apple、phone、email、test。
    public static var kind: String? { claims?["kind"] as? String }

    /// 登录过（不是首次打开时领的临时账号）。
    public static var isSignedIn: Bool { kind.map { $0 != "anonymous" } ?? false }

    /// token 发出满几天就换新的，和后端 auth.ts 的 RENEW_AFTER_DAYS 一样。
    public static let renewAfterDays: Double = 7

    /// 这台设备上的 token 该换新的了（发出满 renewAfterDays 天）。看不出发出时间的不换。
    public static var needsRenewal: Bool {
        guard let issued = claims?["iat"] as? Double else { return false }
        return Date.now.timeIntervalSince1970 - issued >= renewAfterDays * 86_400
    }

    /// 这台设备现在的 token：登录时带给后端，把临时账号接到登录的身份上。
    public static var currentToken: String? { Keychain.read(anonymousTokenAccount) }

    /// 登录拿到的 token 存起来，之后的连接都用它。
    public static func adopt(token: String) { Keychain.write(token, for: anonymousTokenAccount) }

    /// 退出登录：扔掉这台设备上的 token。
    public static func forget() { Keychain.delete(anonymousTokenAccount) }

    private static var claims: [String: Any]? {
        guard let token = Keychain.read(anonymousTokenAccount) else { return nil }
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return nil }
        var payload = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while payload.count % 4 != 0 { payload += "=" }
        guard let data = Data(base64Encoded: payload),
              let claims = connectionLog.attempt("read token claims", { try JSONSerialization.jsonObject(with: data) }) as? [String: Any]
        else { return nil }
        return claims
    }
}

/// 现实那条连接。
public typealias RealityConnection = SofyConnection<ServerMessage>
/// 某个世界的连接。
typealias WorldConnection = SofyConnection<WorldServerMessage>

extension SofyConnection where Incoming == WorldServerMessage {
    /// 连到某个世界，和现实那条连接用同一个后端地址和账号。
    static func world(_ worldId: String, baseURL: URL) -> WorldConnection {
        WorldConnection(baseURL: baseURL, path: "worlds/\(worldId)/connect")
    }
}

/// 只放行第一次 resume，ping 的回调和超时谁先到算谁的。
private final class Once: Sendable {
    private let continuation: Mutex<CheckedContinuation<Bool, Never>?>
    init(_ continuation: CheckedContinuation<Bool, Never>) { self.continuation = Mutex(continuation) }
    func resume(_ value: Bool) {
        let pending = continuation.withLock { pending in
            defer { pending = nil }
            return pending
        }
        pending?.resume(returning: value)
    }
}
