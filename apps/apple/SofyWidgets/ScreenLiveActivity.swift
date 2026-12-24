import ActivityKit
import AppIntents
import SofyWire
import SwiftUI
import WidgetKit

/// 「交给 Sofy」在灵动岛和锁屏上的样子（见 ScreenActivityViews.swift）
/// 岛就是结果本身，不用打开 App：按下去，岛上是 Sofy 和一圈自己在走的进度；办完了，左边换成这一屏的场景图标（账单、取餐、翻译……），
/// 右边是一眼要看的那个大字，展开是一句标题、一行补充和她的话，底下「好」收起、「打开」进对话。
/// 每个样子只有一个在走的进度：收起时在右边那格，展开时在底下，收成一个点、锁屏卡上绕在落款外面。
/// 办完的那一下，图标、大字、标题、按钮从下面推上来（ScreenIslandMotion），同一个状态里换数字是滚动；状态由后端推送换。
/// 灵动岛是黑底，岛上一律按深色画，颜色在左边那块小卡上；锁屏整张铺卡的底色。
struct ScreenLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ScreenActivityAttributes.self) { context in
            ScreenActivityCard(state: context.state)
                .padding(Space.card)
                .activityBackgroundTint(context.state.ground.color)
                .activitySystemActionForegroundColor(context.state.ground.onColor)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    ScreenSceneBadge(state: state, size: ScreenActivityLayout.expandedBadge)
                        .padding(.leading, Space.pair)
                        .padding(.top, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.center) {
                    ScreenHeadline(state: state)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let value = state.value, state.phase == .answered {
                        ScreenValue(value: value, font: .keyNumberIsland)
                            .transition(ScreenIslandMotion.reveal)
                            .padding(.trailing, Space.pair)
                            .padding(.top, Space.pair)
                            .environment(\.colorScheme, .dark)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    ScreenBottom(state: state)
                        .padding(.horizontal, Space.pair)
                        .padding(.bottom, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
            } compactLeading: {
                ScreenSceneBadge(state: state, size: ScreenActivityLayout.compactBadge).environment(\.colorScheme, .dark)
            } compactTrailing: {
                ScreenCompactTrailing(state: state).environment(\.colorScheme, .dark)
            } minimal: {
                // 收起成一个点时只有这一格，进度绕在落款外面。
                ScreenSceneBadge(state: state, size: ScreenActivityLayout.compactBadge, ringsWhileLooking: true).environment(\.colorScheme, .dark)
            }
            .keylineTint(state.ground == .ink ? Color.white : state.ground.color)
            .widgetURL(WidgetLink.chat)
        }
    }
}

#Preview("灵动岛展开", as: .dynamicIsland(.expanded), using: ScreenActivityAttributes()) {
    ScreenLiveActivity()
} contentStates: {
    ScreenActivityAttributes.ContentState(phase: .looking, reply: "", startedAt: .now)
    ScreenActivityAttributes.ContentState(phase: .answered, reply: "13:20 前到前台取，到点前 5 分钟提醒你。", scene: "pickup", headline: "取餐码", value: "A12", detail: "麦当劳三里屯店")
    ScreenActivityAttributes.ContentState(phase: .answered, reply: "记进「花钱」了，这周吃饭花了 ¥214。", scene: "bill", headline: "记了一笔午饭", value: "¥38", detail: "美团外卖，吃饭")
}
