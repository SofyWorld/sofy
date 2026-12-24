import ActivityKit
import SwiftUI
import WidgetKit

/// 在世界里时，主持人住在灵动岛上：收起时左边是他本人，右边是剧情的小图标（平时是名字）；展开是名字和地点、他那一句。
/// 锁屏上是同样内容的一张卡。和「交给 Sofy」的岛（ScreenLiveActivity）统一画法：
/// 岛上一律按深色画、内边距和展开区的排法一样，主持人说了新的一句时那一句从下面推上来（各块在 LiveActivityViews.swift）。
struct SofyLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: SofyActivityAttributes.self) { context in
            LiveActivityCard(attributes: context.attributes, state: context.state)
                .padding(Space.card)
                .activityBackgroundTint(Color.card)
                .activitySystemActionForegroundColor(Color.ink)
        } dynamicIsland: { context in
            let attributes = context.attributes
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    IslandAvatar(attributes: attributes, state: state, style: .portrait, size: LiveActivityLayout.expandedPortrait)
                        .padding(.leading, Space.pair)
                        .padding(.top, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.center) {
                    IslandTitle(attributes: attributes, state: state)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    IslandSymbol(attributes: attributes, state: state)
                        .padding(.trailing, Space.pair)
                        .padding(.top, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    IslandHeadline(state: state, lines: LiveActivityLayout.islandHeadlineLines)
                        .padding(.horizontal, Space.pair)
                        .padding(.bottom, Space.pair)
                        .environment(\.colorScheme, .dark)
                }
            } compactLeading: {
                IslandAvatar(attributes: attributes, state: state).environment(\.colorScheme, .dark)
            } compactTrailing: {
                IslandCompactTrailing(attributes: attributes, state: state).environment(\.colorScheme, .dark)
            } minimal: {
                IslandAvatar(attributes: attributes, state: state).environment(\.colorScheme, .dark)
            }
            .keylineTint(attributes.companion.ink)
        }
    }
}
