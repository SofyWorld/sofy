import Foundation
@testable import SofyWire
import Testing

/// 运行时开关跟着 sync 一起到（后端 flags.ts）：认得出就收下，没发、坏了都当空的，不能连累整次同步。
struct ProtocolFlagsTests {
    private func decode(_ json: String) throws -> ServerMessage {
        try JSONDecoder().decode(ServerMessage.self, from: Data(json.utf8))
    }

    @Test func syncCarriesTheFlags() throws {
        let message = try decode(#"{"type":"sync","items":[],"state":{"mode":"reality"},"replace":true,"flags":{"stories":false,"new_cards":true}}"#)
        guard case .sync(let items, let replace, _, let flags) = message else { Issue.record("应该是 sync：\(message)"); return }
        #expect(items.isEmpty)
        #expect(replace)
        #expect(flags == ["stories": false, "new_cards": true])
    }

    @Test func olderBackendsSendNoFlags() throws {
        let message = try decode(#"{"type":"sync","items":[],"state":{"mode":"reality"}}"#)
        guard case .sync(_, _, _, let flags) = message else { Issue.record("应该是 sync：\(message)"); return }
        #expect(flags.isEmpty)
    }

    @Test func malformedFlagsDoNotDropTheSync() throws {
        let message = try decode(#"{"type":"sync","items":[],"state":{"mode":"reality"},"hasMore":true,"flags":{"stories":"yes"}}"#)
        guard case .sync(_, _, let hasMore, let flags) = message else { Issue.record("应该是 sync：\(message)"); return }
        #expect(hasMore)
        #expect(flags.isEmpty)
    }
}

/// iPhone 的 hello 里报这个包从哪来（后端据此认正式版用户）：测试跑的是调试编译，报 debug。
struct ProtocolChannelTests {
    @Test func clientInfoReportsTheBuildChannel() throws {
        let data = try JSONEncoder().encode(WireClientInfo.iPhone)
        let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        #expect(object?["platform"] as? String == "ios")
        #expect(object?["channel"] as? String == BuildChannel.debug.rawValue)
        #expect(BuildChannel.current == .debug)
    }
}
