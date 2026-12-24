#if os(iOS)
import SwiftUI

/// 在世界里时实时活动的各块（SofyLiveActivity 拼起来）。成和「交给 Sofy」的岛（ScreenActivityViews.swift）同一套画法：
/// 字、间距、颜色全从 token 取；岛上一律按深色画（岛是黑底），锁屏是白卡跟系统深浅走；主持人说了新的一句，那一句和小图标从下面推上来（ScreenIslandMotion）。
enum LiveActivityLayout {
    /// 他那一句最多几行：岛上两行，锁屏多一行。
    static let islandHeadlineLines = 2
    static let cardHeadlineLines = 3
    /// 主持人本人（portrait 画法是 5:4 的横幅）：展开的岛左上角、锁屏卡左边。
    static let expandedPortrait = CGSize(width: 58, height: 46)
    static let cardPortrait = CGSize(width: 70, height: 56)
    /// 收起时左边那格和收成一个点时的小头像（badge 画法）。
    static let compactPortrait = CGSize(width: 26, height: 22)
}

/// 主持人本人。
struct IslandAvatar: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState
    var style: SofyView.Style = .badge
    var size: CGSize = LiveActivityLayout.compactPortrait

    var body: some View {
        SofyStill(companion: attributes.companion, mood: state.mood, style: style)
            .frame(width: size.width, height: size.height)
            .accessibilityLabel(attributes.companion.name)
    }
}

/// 收起时右边那格：有剧情动态时是那个小图标（换图标时从下面推上来），平时是角色的名字。
struct IslandCompactTrailing: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState

    var body: some View {
        if let symbol = state.symbol {
            Image(systemName: symbol)
                .font(.glyph(.small))
                .foregroundStyle(attributes.companion.ink)
                .id(symbol)
                .transition(ScreenIslandMotion.reveal)
        } else {
            Text(verbatim: attributes.companion.name)
                .font(.eyebrow)
                .foregroundStyle(Color.ink)
                .lineLimit(1)
                .transition(.opacity)
        }
    }
}

/// 展开时中间、锁屏卡顶上：角色的名字，下面一行灰字是在哪（没有地点时是这次去的世界）。
struct IslandTitle: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: Space.pair) {
            Text(verbatim: attributes.companion.name)
                .font(.faceTitle)
                .foregroundStyle(Color.ink)
                .lineLimit(1)
            Text(verbatim: state.place ?? attributes.worldName)
                .font(.eyebrow)
                .foregroundStyle(Color.mute)
                .lineLimit(1)
                .id(state.place)
                .transition(ScreenIslandMotion.reveal)
        }
    }
}

/// 剧情动态的小图标，展开的岛右上角、锁屏卡右边。
struct IslandSymbol: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState

    var body: some View {
        if let symbol = state.symbol {
            Image(systemName: symbol)
                .font(.glyph(.large))
                .foregroundStyle(attributes.companion.ink)
                .id(symbol)
                .transition(ScreenIslandMotion.reveal)
        }
    }
}

/// 他此刻在做什么、刚说了什么。换了一句就从下面推上来。
struct IslandHeadline: View {
    let state: SofyActivityAttributes.ContentState
    let lines: Int

    var body: some View {
        Text(verbatim: state.headline)
            .font(.chat)
            .foregroundStyle(Color.ink)
            .lineLimit(lines)
            .frame(maxWidth: .infinity, alignment: .leading)
            .id(state.headline)
            .transition(ScreenIslandMotion.reveal)
    }
}

/// 锁屏上的一张卡：左边主持人，中间名字和地点、他那一句，右边小图标。和「交给 Sofy」的锁屏卡同一个排法。
struct LiveActivityCard: View {
    let attributes: SofyActivityAttributes
    let state: SofyActivityAttributes.ContentState

    var body: some View {
        HStack(alignment: .top, spacing: Space.row) {
            IslandAvatar(attributes: attributes, state: state, style: .portrait, size: LiveActivityLayout.cardPortrait)
            VStack(alignment: .leading, spacing: Space.pair) {
                HStack(alignment: .firstTextBaseline) {
                    IslandTitle(attributes: attributes, state: state)
                    Spacer(minLength: Space.inline)
                    IslandSymbol(attributes: attributes, state: state)
                }
                IslandHeadline(state: state, lines: LiveActivityLayout.cardHeadlineLines)
            }
        }
    }
}
#endif
