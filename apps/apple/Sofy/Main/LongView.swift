import SwiftUI
import os
import SofyCore
import SofyLog

private let longLog = Logger.sofy("long")

/// 点文件夹到话题页出来花了多久：`log stream --predicate 'subsystem == "com.example.sofy" AND category == "long"'`
/// 看「folder opened in N ms」。量的是点下去到话题页第一次出现在屏幕上，转场动画本身不算。
@MainActor
enum FolderOpenTiming {
    private static var tappedAt: ContinuousClock.Instant?

    static func tapped() { tappedAt = .now }

    static func appeared(_ topic: ThingTopic) {
        guard let tappedAt else { return }
        let elapsed = ContinuousClock.now - tappedAt
        self.tappedAt = nil
        let ms = Int(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000)
        longLog.notice("folder opened in \(ms, privacy: .public) ms (\(topic.rawValue, privacy: .public))")
    }
}

/// 长期：按话题分的文件夹。没有筛选栏；每个文件夹探出最多三张，前面一层玻璃只写话题名和件数（ShelfFolder）。
/// 点一个文件夹推进这个话题的一页（LongFolderPage），文件夹放大成那一页，左上角返回，和「照片」里点开相簿一样
/// 这一页只放在追的事；Sofy 照哪些兴趣找东西在设置的记忆里。
struct LongView: View {
    let long: LongTermStore
    /// 点文件夹：推进那个话题的一页。
    let openFolder: (ThingTopic) -> Void
    /// 空态要用：定计划去对话、连手表在抽屉里推进。
    let stores: HomeStores
    let onStart: (String) -> Void

    private let columns = [GridItem(.flexible(), spacing: ModuleGrid.gutter), GridItem(.flexible(), spacing: ModuleGrid.gutter)]

    var body: some View {
        let folders = long.folders
        ScrollView {
            if folders.isEmpty {
                if long.goals == nil {
                    SofyWorking().padding(.top, Space.page)
                } else {
                    LongEmpty(stores: stores, onStart: onStart)
                }
            } else {
                LazyVGrid(columns: columns, spacing: Space.group) {
                    ForEach(folders) { folder in
                        Button { openFolder(folder.topic) } label: {
                            ShelfFolder(title: folder.topic.title, count: folder.things.count, tone: folder.topic.tone, peek: folder.peek)
                        }
                        .buttonStyle(PressableStyle())
                        .accessibilityHint(String(localized: "打开这个话题里在追的事", comment: "读屏提示：点长期里的一个文件夹，进去看这个话题下的事"))
                    }
                }
            }
        }
        .contentMargins(.horizontal, PageLayout.margin, for: .scrollContent)
        .contentMargins(.top, Space.card, for: .scrollContent)
        .contentMargins(.bottom, Space.page, for: .scrollContent)
        .scrollIndicators(.hidden)
    }

    static func count(_ number: Int) -> String {
        String(localized: "long.count", defaultValue: "\(number) 件", comment: "长期文件夹上写的件数：这个话题里有几件在追的事")
    }
}

/// 一个话题推进来的一页：导航栏写话题名，下面是这个话题里一件件事的方卡，点卡再往里推详情。
/// 跟着 store 走：事做完、挪走了这页当场少一张；一件都不剩时写一句，左上角照样返回。
struct LongFolderPage: View {
    let long: LongTermStore
    let topic: ThingTopic
    let open: (ThingCard) -> Void
    /// 卡右下角的按钮（和对话里同一套）。
    let act: (ThingCard, ThingAction) -> Bool

    var body: some View {
        let things = long.folders.first { $0.topic == topic }?.things ?? []
        ScrollView {
            // 件数只写在文件夹上，进来不再写一遍。
            VStack(alignment: .leading, spacing: Space.row) {
                if things.isEmpty {
                    Text(String(localized: "这个话题里的事都做完了", comment: "长期里点开一个话题，里面已经没有在追的事"))
                        .sofyText(.body)
                        .padding(.horizontal, PageLayout.outsideInset)
                } else if things.count == 1, let only = things.first {
                    // 只有一件：一张大卡居中，不排成两列留出右边一整列空格（同日：理财只有一张卡靠左，右边空着）。
                    ThingCardView(card: only, scale: .large, onAction: { act(only, $0) })
                        .aspectRatio(1, contentMode: .fit)
                        .opensThing { open(only) }
                        .frame(maxWidth: .infinity)
                    .padding(.top, Space.row)
                } else {
                    ThingGrid(cards: things, onOpen: open, onAction: act)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentMargins(.horizontal, PageLayout.margin, for: .scrollContent)
        .contentMargins(.top, Space.inline, for: .scrollContent)
        .contentMargins(.bottom, Space.page, for: .scrollContent)
        .scrollIndicators(.hidden)
        // 实底，和详情页一样（ThingDetailView）：文件夹放大成这一页的缩放转场里，底下那页（长期的标签、文件夹）一直在，
        // 页面是透的就从卡缝里透出来。底色给导航容器（solidPage），第一帧就实。
        .solidPage()
        .navigationTitle(topic.title)
        .onAppear { FolderOpenTiming.appeared(topic) }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.large)
        #endif
    }

    /// -demoLongFolder <话题>（study、health、money……）：一打开抽屉就推进那个话题，截长期卡用（常和 -demoHub long 一起）。
    static var launchTopic: ThingTopic? {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoLongFolder"), index + 1 < arguments.count else { return nil }
        return ThingTopic(rawValue: arguments[index + 1])
        #else
        nil
        #endif
    }
}
