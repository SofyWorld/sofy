import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let connectionLog = Logger.sofy("connection")

/// 现实那条长连接对 store 露出来的样子（RealityConnection 就是它）。测试换成记下发了什么、能手动推消息的假连接。
@MainActor
public protocol ServerTransport: AnyObject {
    var baseURL: URL { get }
    /// 这台设备现在的 token（登录、举报、删号时带上）。
    var currentToken: String? { get }
    var onMessage: (ServerMessage) -> Void { get set }
    /// 每一帧原样（解码前）：主控台的几种消息存进本机缓存。
    var onFrame: (Data) -> Void { get set }
    var onStatus: (ConnectionStatus) -> Void { get set }
    /// 登录过的号 token 不认了，连接已经停了。
    var onSessionEnded: () -> Void { get set }
    /// 重连时报给服务端的最后一条序号。
    var lastSeq: () -> Int { get set }
    func start()
    func stop()
    /// 回到前台：在等重连就马上连，还连着就确认一下是活的。
    func wake()
    /// 换上登录拿到的新 token，断开后用它重连。
    func switchAccount(token: String)
    func send(_ message: ClientMessage) async throws
}

extension SofyConnection: ServerTransport where Incoming == ServerMessage {}

/// 和后端的连接在 store 这一层的样子：连没连上、是不是连不上有一阵了；往后端发消息都从这里走。
/// 离线演示（`-offline`、测试包没配后端）时没有连接：isLive 为 false，send 抛 offline，post 什么都不做，
/// 各个 store 自己决定离线时摆什么（演示数据或者空着）。
/// 收到的消息、状态变化、登录失效由 HomeStores 接到 ServerMessageRouter 和 AccountController 上。
@MainActor
@Observable
public final class ConnectionController {
    /// 连接现在的状态。
    public private(set) var status: ConnectionStatus = .offline
    /// 连不上已经有一阵了（不是一断就算）：这时候才说网络不好，平常断了重连都是悄悄的。
    public private(set) var networkTrouble = false

    /// 收到的每一条服务端消息。
    @ObservationIgnored var onMessage: (ServerMessage) -> Void = { _ in }
    /// 每一帧原样（解码前）。
    @ObservationIgnored var onFrame: (Data) -> Void = { _ in }
    /// 状态变了，自己的 status、networkTrouble 已经改好：old 是变之前的。
    @ObservationIgnored var onStatusChange: (_ old: ConnectionStatus, _ new: ConnectionStatus) -> Void = { _, _ in }
    /// 登录过的号 token 不认了（连接已经停了）。
    @ObservationIgnored var onSessionEnded: () -> Void = {}
    /// 重连时报给服务端的最后一条序号，由对话那边给。
    @ObservationIgnored var lastSeq: () -> Int = { 0 }

    @ObservationIgnored private let transport: (any ServerTransport)?
    @ObservationIgnored private let motion: StoreMotion
    /// 连不上多久才说网络不好：握手超时是 8 秒，第一次重连再失败才算真的连不上。
    @ObservationIgnored private let troubleAfter: Duration
    @ObservationIgnored private var troubleWatch: Task<Void, Never>?

    public init(transport: (any ServerTransport)?, motion: StoreMotion, troubleAfter: Duration = .seconds(12)) {
        self.transport = transport
        self.motion = motion
        self.troubleAfter = troubleAfter
        guard let transport else { return }
        transport.onMessage = { [weak self] message in self?.onMessage(message) }
        transport.onFrame = { [weak self] frame in self?.onFrame(frame) }
        transport.onStatus = { [weak self] status in self?.apply(status) }
        transport.onSessionEnded = { [weak self] in self?.onSessionEnded() }
        transport.lastSeq = { [weak self] in self?.lastSeq() ?? 0 }
    }

    /// 连着后端（不是离线演示）。
    public var isLive: Bool { transport != nil }
    public var isOnline: Bool { status == .online }
    public var baseURL: URL? { transport?.baseURL }
    public var currentToken: String? { transport?.currentToken }

    /// 开始连。开连之前就开始计时：一直连不上，过一阵才说网络不好。
    public func start() {
        guard let transport else { return }
        watchTrouble()
        transport.start()
    }

    public func stop() { transport?.stop() }

    /// 停过以后接着连（清空数据没清成，连回去）。不重新计时网络不好。
    public func restart() { transport?.start() }

    public func wake() { transport?.wake() }

    /// Mac 上他离开一阵就断开（后端才知道他不在、该往手机推送了），回来再连上（SofyMac/MacPresence.swift）。
    public func pause() { transport?.stop() }

    public func resume() {
        transport?.start()
        transport?.wake()
    }

    /// 换上新 token 重新连。
    public func switchAccount(token: String) { transport?.switchAccount(token: token) }

    /// 发一条消息，发不出去（没连上、离线演示）就抛错，调用的一方自己决定怎么告诉他。
    public func send(_ message: ClientMessage) async throws {
        guard let transport else { throw RealityConnection.ConnectionError.offline }
        try await transport.send(message)
    }

    /// 发一条不用等结果的：离线演示时不发；没连上发不出去就算了，和拆 store 之前一样不重试。
    public func post(_ message: ClientMessage) {
        guard let transport else { return }
        Task {
            do {
                try await transport.send(message)
            } catch {
                // 没连上发不出去就算了，不重试；离线时会有一串，记成 debug。
                connectionLog.debug("post dropped: \(error.logReason, privacy: .public)")
            }
        }
    }

    /// 连接报来新状态。
    public func apply(_ next: ConnectionStatus) {
        let old = status
        // 不再一断就弹"断开了"：国内网络常掉线，多半几秒就连回来了。连不上有一阵了才说网络不好。
        if next == .offline, old == .online { watchTrouble() }
        if next == .online {
            troubleWatch?.cancel()
            troubleWatch = nil
            if networkTrouble { motion.animate(.status) { networkTrouble = false } }
        }
        status = next
        onStatusChange(old, next)
    }

    /// 从现在起一直没连上，等够了才算网络不好。连上就撤。
    private func watchTrouble() {
        guard troubleWatch == nil else { return }
        troubleWatch = Task { [weak self, troubleAfter] in
            try? await Task.sleep(for: troubleAfter)
            guard !Task.isCancelled, let self else { return }
            troubleWatch = nil
            if status != .online { motion.animate(.status) { networkTrouble = true } }
        }
    }
}
