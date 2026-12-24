#if DEBUG && os(iOS)
import ActivityKit
import SofyWire
import SwiftUI

/// 调试包的样张页（启动参数 `-screenActivityLab`）：不连后端，直接在灵动岛上放「交给 Sofy」的两个状态。
/// 先是在看，4 秒后换成办完了（取餐码，和后端推过来的一样），用来截图看岛上、锁屏上的样子。
struct ScreenActivityLab: View {
    @State private var status = "准备开始"

    private static let sampleReply = "13:20 前到前台取，到点前 5 分钟提醒你。"

    var body: some View {
        ScrollView {
            VStack(spacing: Space.group) {
                Text(verbatim: status).font(.chat)
                Button("再来一次") { Task { await run() } }
                // 模拟器截屏截不到灵动岛里的内容：把收起、展开、锁屏几块照岛的尺寸画在页面上看。
                ForEach(Array(Self.samples.enumerated()), id: \.offset) { _, state in
                    ScreenIslandMock(state: state)
                }
                // 在世界里时的岛（SofyLiveActivity），和上面同一套画法，放在一起对着看。
                ForEach(Array(Self.worldSamples.enumerated()), id: \.offset) { _, sample in
                    WorldIslandMock(attributes: sample.attributes, state: sample.state)
                }
            }
            .padding(Space.card)
        }
        .task { await run() }
    }

    private static let samples: [ScreenActivityAttributes.ContentState] = [
        .init(phase: .looking, reply: "", startedAt: .now),
        .init(phase: .answered, reply: "13:20 前到前台取，到点前 5 分钟提醒你。", scene: "pickup", headline: "取餐码", value: "A12", detail: "麦当劳三里屯店"),
        .init(phase: .answered, reply: "记进「花钱」了，这周吃饭花了 ¥214。", scene: "bill", headline: "记了一笔午饭", value: "¥38", detail: "美团外卖，吃饭"),
        .init(phase: .answered, reply: "这封邮件是房东说下周三上午来修热水器，问你在不在家。", scene: "translate", headline: "房东下周三来修热水器", detail: "英文邮件，要你回一句"),
    ]

    private static let worldSamples: [(attributes: SofyActivityAttributes, state: SofyActivityAttributes.ContentState)] = [
        (SofyActivityAttributes(companion: .liBai, worldName: "长安"),
         .init(mood: .speak, headline: "到西市了，胡姬酒肆就在前面，要不要进去坐坐？", symbol: "wineglass", place: "长安西市")),
        (SofyActivityAttributes(companion: .sofy, worldName: "长安"),
         .init(mood: .idle, headline: "我在城门口等你。", symbol: nil, place: nil)),
    ]

    private func run() async {
        status = "在看"
        guard let activity = await ScreenActivity.start() else {
            status = "实时活动没开"
            return
        }
        do {
            try await Task.sleep(for: .seconds(4))
        } catch {
            return
        }
        status = "回完了"
        let id = activity.id
        let reply = Self.sampleReply
        await Task.detached {
            let state = ScreenActivityAttributes.ContentState(phase: .answered, reply: reply, scene: "pickup", headline: "取餐码", value: "A12", detail: "麦当劳三里屯店")
            await Activity<ScreenActivityAttributes>.activities.first { $0.id == id }?
                .update(ActivityContent(state: state, staleDate: nil), alertConfiguration: AlertConfiguration(title: "取餐码", body: LocalizedStringResource(stringLiteral: "A12  麦当劳三里屯店"), sound: .default))
        }.value
    }
}
/// 照灵动岛的样子画：收起的胶囊（左右两格）、展开的圆角块、锁屏的卡。尺寸照 iPhone 17 Pro 的岛。
private struct ScreenIslandMock: View {
    let state: ScreenActivityAttributes.ContentState

    var body: some View {
        VStack(spacing: Space.row) {
            HStack {
                ScreenSceneBadge(state: state, size: ScreenActivityLayout.compactBadge)
                Spacer()
                ScreenCompactTrailing(state: state)
            }
            .padding(.horizontal, Space.inline + 2)
            .frame(width: 250, height: 37)
            .background(Color.black, in: .capsule)
            .environment(\.colorScheme, .dark)
            VStack(spacing: Space.row) {
                HStack(alignment: .top, spacing: Space.row) {
                    ScreenSceneBadge(state: state, size: ScreenActivityLayout.expandedBadge)
                    ScreenHeadline(state: state).frame(maxWidth: .infinity, alignment: .leading)
                    if let value = state.value, state.phase == .answered {
                        ScreenValue(value: value, font: .keyNumberIsland)
                    }
                }
                ScreenBottom(state: state)
            }
            .padding(Space.card + 4)
            .frame(width: 370)
            .background(Color.black, in: .rect(cornerRadius: 44, style: .continuous))
            .environment(\.colorScheme, .dark)
            ScreenActivityCard(state: state)
                .padding(Space.card)
                .frame(width: 370)
                .background(state.ground.color, in: .rect(cornerRadius: Radius.card, style: .continuous))
        }
    }
}
/// 照灵动岛的样子画在世界里时的岛：收起、展开、锁屏，和 ScreenIslandMock 同一个尺寸。
private struct WorldIslandMock: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState

    var body: some View {
        VStack(spacing: Space.row) {
            HStack {
                IslandAvatar(attributes: attributes, state: state)
                Spacer()
                IslandCompactTrailing(attributes: attributes, state: state)
            }
            .padding(.horizontal, Space.inline + 2)
            .frame(width: 250, height: 37)
            .background(Color.black, in: .capsule)
            .environment(\.colorScheme, .dark)
            VStack(spacing: Space.row) {
                HStack(alignment: .top, spacing: Space.row) {
                    IslandAvatar(attributes: attributes, state: state, style: .portrait, size: LiveActivityLayout.expandedPortrait)
                    IslandTitle(attributes: attributes, state: state).frame(maxWidth: .infinity, alignment: .leading)
                    IslandSymbol(attributes: attributes, state: state)
                }
                IslandHeadline(state: state, lines: LiveActivityLayout.islandHeadlineLines)
            }
            .padding(Space.card + 4)
            .frame(width: 370)
            .background(Color.black, in: .rect(cornerRadius: 44, style: .continuous))
            .environment(\.colorScheme, .dark)
            LiveActivityCard(attributes: attributes, state: state)
                .padding(Space.card)
                .frame(width: 370)
                .background(Color.card, in: .rect(cornerRadius: Radius.card, style: .continuous))
        }
    }
}
#endif
