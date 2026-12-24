import Foundation
@testable import SofyWire
import Testing

/// 样本库的 Swift 一半（TypeScript 一半是 packages/protocol/scripts/samples.test.mjs）。
/// samples/server、world、tolerance 里的帧（多数是从沙盒后端录的），App 解一遍再编回去，要跟 pnpm gen 按 schema 推出来的
/// samples/expected 一样；App 发出去的每种消息，编出来要跟 samples/client 里的一样（那边对着 schema 验过）。
struct ProtocolSamplesTests {
    private static let samplesFolder = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // Tests/SofyWireTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // Packages/SofyWire
        .deletingLastPathComponent() // Packages
        .deletingLastPathComponent() // apps/apple
        .deletingLastPathComponent() // apps
        .deletingLastPathComponent() // 仓库根目录
        .appending(path: "packages/protocol/samples")

    private static func sampleFiles(_ kind: String) throws -> [URL] {
        try FileManager.default
            .contentsOfDirectory(at: samplesFolder.appending(path: kind), includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// 两边都过一遍 JSONSerialization、排好键再比：键的顺序和缩进不算，true 和 1 算不一样。
    private static func canonical(_ json: Data) throws -> String {
        let object = try JSONSerialization.jsonObject(with: json, options: [.fragmentsAllowed])
        let sorted = try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys, .withoutEscapingSlashes, .fragmentsAllowed])
        return String(decoding: sorted, as: UTF8.self)
    }

    private func expectDecodesLikeTheSchema<Message: Codable>(_ kind: String, as type: Message.Type) throws {
        let files = try Self.sampleFiles(kind)
        #expect(!files.isEmpty, "samples/\(kind) 里没有样本")
        for file in files {
            let label = "samples/\(kind)/\(file.lastPathComponent)"
            let message: Message
            do {
                message = try JSONDecoder().decode(Message.self, from: Data(contentsOf: file))
            } catch {
                Issue.record("\(label) App 解不开：\(error)")
                continue
            }
            let decoded = try Self.canonical(JSONEncoder().encode(message))
            let expected = try Self.canonical(Data(contentsOf: Self.samplesFolder.appending(path: "expected/\(kind)/\(file.lastPathComponent)")))
            #expect(decoded == expected, "\(label) App 解出来的跟 schema 推的不一样")
        }
    }

    @Test func serverFramesDecodeLikeTheSchema() throws {
        try expectDecodesLikeTheSchema("server", as: ServerMessage.self)
    }

    /// 不合 schema 的帧（新后端多出来的种类、坏掉的字段）：认得的留下，认不得的跳过，整条不能丢。
    @Test func damagedFramesDecodeLikeTheSchema() throws {
        try expectDecodesLikeTheSchema("tolerance", as: ServerMessage.self)
    }

    @Test func worldFramesDecodeLikeTheSchema() throws {
        try expectDecodesLikeTheSchema("world", as: WorldServerMessage.self)
    }

    /// 灵动岛实时活动推送里的 content-state：后端推的，App 的 ScreenActivityAttributes.ContentState 要解得开，不然岛停在「正在看」。
    @Test func screenActivityStatesDecodeLikeTheSchema() throws {
        try expectDecodesLikeTheSchema("activity", as: ScreenActivityState.self)
    }

    /// 文件名（不带 .json）对应的那条消息。测试跑在 Mac 上：hello 不带 client，push_token 的 platform 是 macos。
    private static let clientMessages: [String: ClientMessage] = [
        "hello": .hello(lastSeq: 7, timezone: "Asia/Shanghai", locale: "zh-Hans-CN", tools: ["calendar.add", "location.here"]),
        "say": .say(text: "看这张", clientId: "c-1", images: [OutgoingImage(data: "AAAA", width: 2, height: 1)], files: ["f-1"], card: "plan-move", voiceSeconds: 4),
        "say-plain": .say(text: "你好", clientId: "c-2", images: [], files: [], card: nil),
        "choose": .choose(choiceId: "ch-1"),
        "list-worlds": .listWorlds,
        "open-world": .openWorld(requestId: "req-1", request: OpenWorldRequest(genreId: "gufeng", presetTitle: "上元夜")),
        "accept-invite": .acceptInvite(inviteId: "inv-1", requestId: "req-2"),
        "returned": .returned(worldId: "w-1"),
        "event-added": .eventAdded(itemId: "it-1"),
        "push-token": .pushToken(token: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", environment: "sandbox"),
        "stop": .stop,
        "retry": .retry,
        "list-upcoming": .listUpcoming,
        "list-memories": .listMemories,
        "device-result": .deviceResult(callId: "call-1", ok: false, error: "permission_denied", detail: nil),
        "list-tools": .listTools,
        "set-tool": .setTool(id: "calendar", enabled: true),
        "history": .history(beforeSeq: 10),
        "page-signal": .pageSignal(itemId: "it-2", signal: "like", distilled: .object(["t": .string("trip")])),
        "list-learned": .listLearned,
        "edit-learned": .editLearned(id: "p1", action: "rewrite", text: "先给结论"),
        "edit-memory": .editMemory(id: 3, action: "remove", text: nil),
        "set-learning": .setLearning(paused: true, reset: false),
        "set-learning-reset": .setLearning(paused: nil, reset: true),
        "list-skills": .listSkills,
        "set-skill": .setSkill(id: "sk-1", name: "记账", when: "我说花了钱", steps: "记一笔", enabled: true),
        "set-skill-new": .setSkill(id: nil, name: "早报", when: "每天早上", steps: "看天气", enabled: false),
        "toggle-skill": .toggleSkill(id: "sk-1", enabled: false),
        "remove-skill": .removeSkill(id: "sk-1"),
        "remove-skill-note": .removeSkillNote(skillId: "sk-1", noteId: 2),
        "list-tracked": .listTracked,
        "list-goals": .listGoals,
        "edit-goal": .editGoal(id: "cf9877a8", action: "update", title: "录第一期读书会", deadline: "", rhythm: nil, nextStep: nil, nextAt: "2026-11-08T10:00"),
        "edit-goal-remove": .editGoal(id: "cf9877a8", action: "remove", title: nil, deadline: nil, rhythm: nil, nextStep: nil, nextAt: nil),
        "edit-metric": .editMetric(id: "c_spending", action: "rename", name: "花销", below: nil, above: nil, request: nil),
        "edit-metric-alert": .editMetric(id: "sleep", action: "alert", name: nil, below: 360, above: nil, request: nil),
        "react": .react(itemId: "it-3", emoji: "👍"),
        "react-cancel": .react(itemId: "it-3", emoji: nil),
        "dismiss-card": .dismissCard(key: "plan-move"),
        "media-gone": .mediaGone(key: "n-feishu-bitable-budget", ids: ["BV1u6w9eAEGA"]),
        "nudge": .nudge,
        "card-attention": .cardAttention(widget: true, cards: [
            WireCardAttention(key: "plan-move", title: "这周动起来", shownMinutes: 12, taps: 1, flips: 2,
                              lastTapAt: Date(timeIntervalSince1970: 1_793_865_600), after: "chatted", leading: true),
            WireCardAttention(key: "news-1", title: "新上映", shownMinutes: 3, taps: 0, flips: 0, leading: false),
        ]),
        "device-context": .deviceContext(
            battery: 0.5, charging: false, lowPower: false,
            place: WirePlace(lat: 31.2, lon: 121.5, city: "上海", country: "CN", at: "2026-11-05T08:00:00Z"),
            calendar: [WireCalendarEvent(title: "站会", start: "2026-11-05T01:00:00Z", end: "2026-11-05T01:15:00Z", allDay: false, location: "三楼")]),
        "device-context-bare": .deviceContext(battery: nil, charging: nil, lowPower: true, place: nil, calendar: nil),
        "open-card": .openCard(key: "plan-move"),
        "read-card": .readCard(key: "news-1"),
        "edition-seen": .editionSeen(id: "2026-11-05-morning"),
        "drop-interest": .dropInterest(id: "i-1"),
        "notifications": .notifications(on: false, token: "0123456789abcdef"),
        "set-profile": .setProfile(name: "小林", sofyName: nil, avatar: OutgoingAvatar(preset: "animal-5")),
    ]

    @Test func clientMessagesEncodeLikeTheSamples() throws {
        let files = try Self.sampleFiles("client")
        let names = Set(files.map { $0.deletingPathExtension().lastPathComponent })
        #expect(names == Set(Self.clientMessages.keys), "samples/client 的文件和这里的表要一一对上")
        for file in files {
            let name = file.deletingPathExtension().lastPathComponent
            guard let message = Self.clientMessages[name] else { continue }
            let encoded = try Self.canonical(JSONEncoder().encode(message))
            let sample = try Self.canonical(Data(contentsOf: file))
            #expect(encoded == sample, "samples/client/\(name).json 跟 App 编出来的不一样")
        }
    }
}
