import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let toolkitLog = Logger.sofy("toolkit")

/// Sofy 能用的东西和这台手机替她做的事：能力目录（插件、要登录账号的连接器）、他的技能，
/// 后端请这台手机执行的工具（写日历这类），和交给 Sofy 的手机此刻的情况（device_context）。
@MainActor
@Observable
public final class ToolkitStore {
    /// 主控台工具页的能力目录，打开时取。
    public private(set) var connectors: [WireConnector]?
    /// 工具页「技能」：他自己定的做法，没取到之前是 nil。
    public private(set) var skills: [WireSkill]?
    /// 工具页「技能」下面摆的：还没用过的高频模板。
    public private(set) var skillStarters: [WireSkillStarter] = []

    /// 这台手机上的几件事：跑后端请的工具、读手机此刻的情况、登录账号插件。正式跑用 `.live`。
    public struct Device {
        /// 后端请这台手机执行一个工具，执行完的结果。
        public var run: @MainActor (DeviceCall) async -> DeviceOutcome
        /// 手机此刻的情况（电量、低电量模式，给过权限时带上大致位置、日程），发给 Sofy 的那条消息。
        public var context: @MainActor () async -> ClientMessage
        /// 交完 device_context 之后：健康数据走 /v1/health/ingest，和手表同一条路。
        public var afterContext: @MainActor () async -> Void
        /// 开屏还盖着时先等它收起（读日历、健康这类重活别挡开屏动画）。
        public var afterSplash: @MainActor () async -> Void
        /// 用系统登录窗口打开账号插件的授权页。
        public var openAccountLink: @MainActor (URL) async -> AccountLinkOutcome

        public init(run: @escaping @MainActor (DeviceCall) async -> DeviceOutcome, context: @escaping @MainActor () async -> ClientMessage,
                    afterContext: @escaping @MainActor () async -> Void, afterSplash: @escaping @MainActor () async -> Void,
                    openAccountLink: @escaping @MainActor (URL) async -> AccountLinkOutcome) {
            self.run = run
            self.context = context
            self.afterContext = afterContext
            self.afterSplash = afterSplash
            self.openAccountLink = openAccountLink
        }
    }

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let toast: ToastCenter
    @ObservationIgnored private let device: Device
    /// 离线演示摆的能力目录、技能。
    @ObservationIgnored private let demo: OfflineDemo

    public init(connection: ConnectionController, toast: ToastCenter, device: Device, demo: OfflineDemo = OfflineDemo()) {
        self.connection = connection
        self.toast = toast
        self.device = device
        self.demo = demo
    }

    // MARK: 能力目录

    /// 打开主控台的工具页时取能力目录。离线演示摆演示的。
    public func requestConnectors() {
        guard connection.isLive else {
            if connectors == nil { connectors = demo.connectors }
            return
        }
        connection.post(.listTools)
    }

    /// 添加或移除一项能力。先在本地改掉，按钮马上有反应；后端存好会回一份完整的目录。
    public func setConnector(_ id: String, enabled: Bool) {
        // 要登录账号的，连上要等他在对方那里登录完，不先改成已连接。
        if let index = connectors?.firstIndex(where: { $0.id == id }), !(enabled && connectors?[index].via == "account") {
            connectors?[index].status = enabled ? .on : .off
        }
        connection.post(.setTool(id: id, enabled: enabled))
    }

    // MARK: 技能

    /// 打开主控台的工具页时取他的技能。
    public func requestSkills() {
        guard connection.isLive else {
            if skills == nil { skills = demo.skills }
            if skillStarters.isEmpty { skillStarters = demo.skillStarters }
            return
        }
        connection.post(.listSkills)
    }

    /// 新建（id 为 nil）或改一个技能。后端存好会回一份完整的列表。
    public func saveSkill(id: String?, name: String, when: String, steps: String, enabled: Bool) {
        if let id, let index = skills?.firstIndex(where: { $0.id == id }) {
            // 只改三格：到点的时间、账本照旧，等后端回来再刷。
            skills?[index].name = name
            skills?[index].when = when
            skills?[index].steps = steps
            skills?[index].enabled = enabled
        }
        guard connection.isLive else {
            if id == nil { skills?.insert(WireSkill(id: UUID().uuidString, name: name, when: when, steps: steps, enabled: enabled), at: 0) }
            return
        }
        connection.post(.setSkill(id: id, name: name, when: when, steps: steps, enabled: enabled))
    }

    public func setSkillEnabled(_ id: String, _ enabled: Bool) {
        if let index = skills?.firstIndex(where: { $0.id == id }) { skills?[index].enabled = enabled }
        connection.post(.toggleSkill(id: id, enabled: enabled))
    }

    public func removeSkill(_ id: String) {
        skills?.removeAll { $0.id == id }
        connection.post(.removeSkill(id: id))
    }

    /// 账本里记错的一笔，长按删掉。
    public func removeSkillNote(skillId: String, noteId: Int) {
        if let index = skills?.firstIndex(where: { $0.id == skillId }) { skills?[index].notes?.removeAll { $0.id == noteId } }
        connection.post(.removeSkillNote(skillId: skillId, noteId: noteId))
    }

    // MARK: 这台手机替 Sofy 做的

    /// 手机此刻的情况交给 Sofy：电量、低电量模式，给过定位权限时带上大致位置（device_context，见 PhoneLocation）。
    public func sendDeviceContext() {
        guard connection.isOnline else { return }
        Task {
            // 冷启动时连上往往还在开屏：等开屏收了再读日历、健康。
            await device.afterSplash()
            let context = await device.context()
            await toolkitLog.attempt("send device context") { try await connection.send(context) }
            await device.afterContext()
        }
    }

    // MARK: 服务端来的（ServerMessageRouter 调）

    // 本机缓存先摆过一份（HubCache），服务端的新一份一样就不动。
    public func applyToolkit(_ list: [WireConnector]) { if connectors != list { connectors = list } }

    public func applySkills(_ list: [WireSkill], starters: [WireSkillStarter]) {
        if skills != list { skills = list }
        if skillStarters != starters { skillStarters = starters }
    }

    /// 后端请这台手机执行一个工具（写日历这类），执行完把结果交回去，Sofy 按真实结果说话。
    public func runDeviceCall(_ call: DeviceCall) {
        guard connection.isLive else { return }
        Task {
            let outcome = await device.run(call)
            // 交不回去（刚好断了）后端那边会等到超时，按没做成说。
            await toolkitLog.attempt("send device result") {
                try await connection.send(.deviceResult(callId: call.callId, ok: outcome.ok, error: outcome.error, detail: outcome.detail))
            }
        }
    }

    /// 要登录账号的插件：后端给了对方的授权页，用系统登录窗口打开；登录完跳回 sofy://connected，后端连上后会推新的目录。
    /// 他关了窗口就当没连，目录退回原样。
    public func linkAccount(_ id: String, url: URL?, error: String?) {
        let title = connectors?.first { $0.id == id }?.title ?? id
        guard let url else {
            if let error { toast.show(error) }
            requestConnectors()
            return
        }
        Task {
            let outcome = await device.openAccountLink(url)
            switch outcome {
            case .connected: toast.show(.accountLinked(title))
            case .failed: toast.show(.accountLinkFailed(title))
            case .canceled: break
            }
            requestConnectors()
        }
    }

    // MARK: 换号

    /// 离开首页、换号时清掉（技能模板照原样留着，和拆 store 之前一样）。
    public func clear() {
        connectors = nil
        skills = nil
    }
}

/// 后端请这台手机执行的一个工具，执行完的结果（交回去的 device_result）。
public struct DeviceOutcome: Sendable {
    public let ok: Bool
    /// 没做成的原因：permission_denied、unsupported、failed。
    public let error: String?
    /// 做成时交回去的东西，比如日程的标识。
    public var detail: String?

    public init(ok: Bool, error: String?, detail: String? = nil) {
        self.ok = ok
        self.error = error
        self.detail = detail
    }

    public static let done = DeviceOutcome(ok: true, error: nil)
    public static func failed(_ reason: String) -> DeviceOutcome { DeviceOutcome(ok: false, error: reason) }
}

/// 用系统登录窗口登一个账号插件的结果。
public enum AccountLinkOutcome: Sendable { case connected, failed, canceled }

