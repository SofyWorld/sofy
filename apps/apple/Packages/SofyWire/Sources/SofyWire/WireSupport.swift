import Foundation
import os
import StoreKit
import Synchronization

// 和后端之间传的消息：类型都在 SofyProtocol.generated.swift，由 packages/protocol/scripts/swift.mjs 从 schema 生成（pnpm gen）。
// 这里是生成不了的那几样：解码要用的公共件、schema 写不出来的几处手写解法（x-swift 里的 decodeWith）、hello 里报的这台是什么。
// 给界面的便利写法（算出来的属性、第一版卡片的换算、映射成 FeedItem）不在包里，在 App 的 Sofy/Network/SofyProtocol.swift。
// 改协议改 schema，别在这里加字段。

private let protocolLog = Logger(subsystem: "com.example.sofy", category: "protocol")

// MARK: 解码的公共件

/// 服务端的时间用 `Date.toISOString()`，带毫秒；也接受不带毫秒的。
public func wireDate(_ text: String) -> Date? {
    parseWireDate(text)
}

/// wireDate 的本体（容器的扩展里有同名的方法，叫不到外面的 wireDate）。
private func parseWireDate(_ text: String) -> Date? {
    if let precise = parseDate(text, Date.ISO8601FormatStyle(includingFractionalSeconds: true)) { return precise }
    return parseDate(text, .iso8601)
}

private func parseDate(_ text: String, _ style: Date.ISO8601FormatStyle) -> Date? {
    do {
        return try Date(text, strategy: style)
    } catch {
        // 两种写法挨个试，前一种不对是常事，不记。
        return nil
    }
}

/// 编回去的时间和后端一样：ISO 8601，带毫秒，UTC（样本对照、存本机用）。
public func wireDateString(_ date: Date) -> String {
    date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
}

/// 解不出来就当没有：数组里一条坏了只跳过那一条（新版后端多了 App 还不认识的种类），别让整条消息丢掉。跳过的记一行日志。
struct Lenient<Value: Decodable>: Decodable {
    let value: Value?

    init(from decoder: Decoder) throws {
        do {
            value = try Value(from: decoder)
        } catch {
            protocolLog.notice("skipped an undecodable \(String(describing: Value.self), privacy: .public): \(Self.reason(error), privacy: .public)")
            value = nil
        }
    }

    /// 解不开的原因，只写哪个字段、什么毛病，不带内容。
    static func reason(_ error: Error) -> String {
        guard let error = error as? DecodingError else { return String(describing: type(of: error)) }
        let path: (DecodingError.Context) -> String = { $0.codingPath.map(\.stringValue).joined(separator: ".") }
        return switch error {
        case .keyNotFound(let key, let context): "missing \(path(context)).\(key.stringValue)"
        case .typeMismatch(_, let context): "type mismatch at \(path(context))"
        case .valueNotFound(_, let context): "null at \(path(context))"
        case .dataCorrupted(let context): "bad value at \(path(context)): \(context.debugDescription)"
        @unknown default: "decoding error"
        }
    }
}

extension KeyedDecodingContainer {
    /// 宽容地解一个字段：没有、是 null、样子不对都当没有（schema 里标了 lenient 的）。样子不对的记一行日志。
    func lenient<T: Decodable>(_ type: T.Type, forKey key: Key) -> T? {
        do {
            return try decodeIfPresent(type, forKey: key)
        } catch {
            protocolLog.notice("ignored field \(key.stringValue, privacy: .public): \(Lenient<T>.reason(error), privacy: .public)")
            return nil
        }
    }

    /// 必有的时间：不是时间就报错。
    func wireDate(forKey key: Key) throws -> Date {
        let text = try decode(String.self, forKey: key)
        guard let date = parseWireDate(text) else {
            throw DecodingError.dataCorruptedError(forKey: key, in: self, debugDescription: "看不懂的时间 \(text)")
        }
        return date
    }

    /// 可选的时间：没有、不是字符串、不是时间都当没有（和以前手写的一样宽容）。
    func wireDateIfPresent(forKey key: Key) -> Date? {
        lenient(String.self, forKey: key).flatMap(parseWireDate)
    }
}

/// 任意一段 JSON，原样存、原样编码回去。
public enum JSONValue: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        // 挨个试是哪种值：前几种不对是常事。
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else {
            self = .object(try container.decode([String: JSONValue].self))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        // 整数原样写回整数：序号、宽高这些按 Int 解码，写成 3.0 会解不回来。
        case .number(let value) where value == value.rounded() && abs(value) < 1e15: try container.encode(Int64(value))
        case .number(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }
}

// MARK: 手写的解法（schema 的 x-swift 里写着 decodeWith 的）

extension WireItem {
    static func decodeRaw(_ decoder: Decoder) throws -> JSONValue {
        try JSONValue(from: decoder)
    }
}

extension WireCard {
    /// 不给 shelf 时：第一版设了 keepUntil 的卡就是放在近期的。不认识的 shelf 当没有。
    static func decodeShelf(_ decoder: Decoder) throws -> Shelf? {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let shelf = c.lenient(String.self, forKey: .shelf).flatMap(Shelf.init(rawValue:)) { return shelf }
        return c.wireDateIfPresent(forKey: .keepUntil) != nil ? .now : nil
    }

    /// 名字不像物件表里的（小写英文）就当没配。
    static func decodeObject(_ decoder: Decoder) throws -> CardObject? {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let object = c.lenient(CardObject.self, forKey: .object), object.name.wholeMatch(of: /[a-z][a-z-]{1,23}/) != nil else { return nil }
        return object
    }

    /// compose 是 { layout, at }：layout 原样存着，画的时候再读成 ComposedLayout。
    static func decodeCompose(_ decoder: Decoder) throws -> JSONValue? {
        guard case .object(let fields)? = try composeFields(decoder) else { return nil }
        return fields["layout"]
    }

    static func decodeComposedAt(_ decoder: Decoder) throws -> Date? {
        guard case .object(let fields)? = try composeFields(decoder), case .string(let at)? = fields["at"] else { return nil }
        return wireDate(at)
    }

    private static func composeFields(_ decoder: Decoder) throws -> JSONValue? {
        try decoder.container(keyedBy: CodingKeys.self).lenient(JSONValue.self, forKey: .compose)
    }
}

extension WireMetric {
    /// 睡眠那一夜：几点睡、几点醒，各段分钟（schema 里 detail 是不定样子的对象，这几项是 App 认的）。
    public struct Sleep: Codable, Equatable, Sendable, Hashable {
        public var deep: Double?
        public var light: Double?
        public var rem: Double?
        public var awake: Double?
        public var bedtime: String?
        public var wake: String?

        public init(deep: Double? = nil, light: Double? = nil, rem: Double? = nil, awake: Double? = nil, bedtime: String? = nil, wake: String? = nil) {
            self.deep = deep
            self.light = light
            self.rem = rem
            self.awake = awake
            self.bedtime = bedtime
            self.wake = wake
        }
    }

    /// detail 只有睡眠那块才是分期。
    static func decodeSleep(_ decoder: Decoder) throws -> Sleep? {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard try c.decode(String.self, forKey: .id) == "sleep" else { return nil }
        return c.lenient(Sleep.self, forKey: .sleep)
    }

    /// 这一块的样子（compose.layout）原样存成 JSON，画的时候再读成 LongLayout。
    static func decodeComposeData(_ decoder: Decoder) throws -> Data? {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard case .object(let fields)? = c.lenient(JSONValue.self, forKey: .composeData), let layout = fields["layout"] else { return nil }
        do {
            return try JSONEncoder().encode(layout)
        } catch {
            protocolLog.error("metric compose layout could not be re-encoded: \(Lenient<JSONValue>.reason(error), privacy: .public)")
            return nil
        }
    }
}

extension ClientMessage {
    /// 一个人可以有手机和 Mac 两台，后端按他此刻在哪台前挑一台推（push-devices.ts）。
    static var platform: String {
        #if os(macOS)
        "macos"
        #else
        "ios"
        #endif
    }
}

// MARK: 后端请手机执行的工具

/// 后端请手机执行的一个工具。参数按工具解开：写日历是一个日程。
public struct DeviceCall: Equatable, Sendable {
    public let callId: String
    public let tool: String
    public let event: WireEvent?
    /// 写日历时到点响一下。
    public let alarm: Bool
    /// 删日程时那条的标识。
    public let eventId: String?

    /// 写日历这个工具的名字（参数是一个日程）。App 的 DeviceTools 用同一个。
    public static let addEventTool = "calendar.add_event"

    public init(callId: String, tool: String, event: WireEvent?, alarm: Bool, eventId: String?) {
        self.callId = callId
        self.tool = tool
        self.event = event
        self.alarm = alarm
        self.eventId = eventId
    }
}

extension ServerMessage {
    private enum StateKeys: String, CodingKey { case state }
    private struct State: Decodable {
        let thinking: Bool?
        let replying: Bool?
    }

    private static func state(_ decoder: Decoder) throws -> State? {
        try decoder.container(keyedBy: StateKeys.self).lenient(State.self, forKey: .state)
    }

    /// state 里的 thinking：这一轮在先想一想再回。老后端不发当没在想。
    static func decodeThinking(_ decoder: Decoder) throws -> Bool {
        try state(decoder)?.thinking ?? false
    }

    /// state 里的 replying：false 是排着的回话都回完了；老后端不发是 nil。
    static func decodeReplying(_ decoder: Decoder) throws -> Bool? {
        try state(decoder)?.replying
    }

    private enum DeviceCallKeys: String, CodingKey { case callId, tool, input }
    private struct DeviceCallExtras: Decodable {
        let alarm: Bool?
        let eventId: String?
    }

    /// device_call 的参数按工具解开。写日历却解不出日程的，整条消息解不开（不执行、不回结果）。
    static func decodeDeviceCall(_ decoder: Decoder) throws -> DeviceCall {
        let c = try decoder.container(keyedBy: DeviceCallKeys.self)
        let tool = try c.decode(String.self, forKey: .tool)
        let event = tool == DeviceCall.addEventTool ? try c.decode(WireEvent.self, forKey: .input) : nil
        let extras = c.lenient(DeviceCallExtras.self, forKey: .input)
        return DeviceCall(callId: try c.decode(String.self, forKey: .callId), tool: tool, event: event,
                          alarm: extras?.alarm ?? false, eventId: extras?.eventId)
    }
}

// MARK: App 报给后端的

extension WireClientInfo {
    /// 「0.1.0 (57)」：版本号加构建号，和 MetricKit 诊断、花费看板上写的一样。channel：这个包从哪来，认不出就不报。
    static var iPhone: WireClientInfo {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "0"
        let build = info?["CFBundleVersion"] as? String ?? "0"
        return WireClientInfo(platform: "ios", app: "\(version) (\(build))", channel: BuildChannel.current?.rawValue)
    }
}

/// 这个包从哪来（schema 的 ClientInfo.channel）。后端据此认正式版用户：一个号只要有一次从 App Store 正式版连上，
/// 管理口就永久不能看他的内容（apps/api/src/routes/admin.ts 开头的规矩）。
enum BuildChannel: String, Sendable {
    case debug
    case testflight
    case appstore

    private static let logger = Logger(subsystem: "com.example.sofy", category: "build-channel")
    private static let detected = Mutex<BuildChannel?>(nil)

    /// 第一次用 current 时在后台认一次：AppTransaction 要读本地缓存，没有缓存还要问 App Store。
    private static let detection = Task.detached(priority: .utility) {
        guard let channel = await fromAppTransaction() else { return }
        detected.withLock { $0 = channel }
    }

    /// hello 时用：AppTransaction 认出来了用它；还没认出来（刚启动）或者认不出，按收据猜；都认不出是 nil（不报）。
    /// 宁可不报也不乱报正式版：记成正式版用户是永久的。
    static var current: BuildChannel? {
        _ = detection
        return detected.withLock { $0 } ?? receiptGuess
    }

    /// AppTransaction 的 environment：xcode 是调试包，sandbox 是 TestFlight，production 是 App Store 正式版。
    private static func fromAppTransaction() async -> BuildChannel? {
        let verification: VerificationResult<AppTransaction>
        do {
            verification = try await AppTransaction.shared
        } catch {
            // 没联网又没有缓存：照收据猜（receiptGuess），下次启动再认。
            logger.notice("AppTransaction 取不到：\(error.localizedDescription, privacy: .public)")
            return nil
        }
        let environment: AppStore.Environment
        switch verification {
        case .verified(let transaction), .unverified(let transaction, _):
            environment = transaction.environment
        }
        if environment == .xcode { return .debug }
        if environment == .sandbox { return .testflight }
        if environment == .production { return .appstore }
        return nil
    }

    /// 兜底：调试编译是 debug；收据文件叫 sandboxReceipt（TestFlight、开发签名的包）是 testflight，叫 receipt 是 App Store 正式版，
    /// 别的认不出。appStoreReceiptURL 在 iOS 18 弃用了（让用 AppTransaction），只在认不出时兜底，按名字取，不为它多一条编译告警。
    private static var receiptGuess: BuildChannel? {
        #if DEBUG
        return .debug
        #else
        switch (Bundle.main.value(forKey: "appStoreReceiptURL") as? URL)?.lastPathComponent {
        case "sandboxReceipt": return .testflight
        case "receipt": return .appstore
        default: return nil
        }
        #endif
    }
}

extension ClientMessage {
    /// hello 里报这台是什么、App 哪一版：后端按版本算运行时开关（按 App 版本放的新功能，见 apps/api/src/flags.ts）。
    /// Mac 先不报，后端照旧当成 iPhone。
    static var helloClient: WireClientInfo? {
        #if os(iOS)
        .iPhone
        #else
        nil
        #endif
    }
}

// MARK: 包外要用的几个遵从

extension WireCatalogEntry: Identifiable {
    public var id: String { "\(genreId)/\(presetTitle ?? title)" }
}
