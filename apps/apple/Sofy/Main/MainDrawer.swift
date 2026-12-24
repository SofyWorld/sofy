import SwiftUI
import SofyCore

/// 首页右上角拉起的抽屉：今天、长期、回顾三段。
/// 三段是事的三种状态：今天是现在，长期是在追的，回顾是做到的。点任何一张卡都在这个抽屉里推进详情，不再叠抽屉。
/// 取代原来左上角的主控台（ModulesView）。
struct MainDrawer: View {
    let stores: HomeStores
    /// 停在哪一段：由打开它的一方管（首页从通知、小组件点进来时要指定停在长期或今天）。
    @Binding var tab: Tab
    @State private var path = NavigationPath()
    /// 收起抽屉（首页的 InstantDrawer 给的）；Mac 的侧栏里是 nil。
    @Environment(\.closeDrawer) private var closeDrawer
    @Environment(\.openURL) private var openURL

    enum Tab: CaseIterable, Hashable {
        case today, long, review

        var title: String {
            switch self {
            case .today: String(localized: "main.tab.today", defaultValue: "今天", comment: "首页抽屉顶上三段切换的第一段，越短越好（英文、西语最多 8 个字母）：现在要知道的事")
            case .long: String(localized: "main.tab.long", defaultValue: "长期", comment: "首页抽屉顶上三段切换的一段，越短越好（英文、西语最多 8 个字母）：在追的事")
            case .review: String(localized: "main.tab.review", defaultValue: "回顾", comment: "首页抽屉顶上三段切换的一段，越短越好（英文、西语最多 8 个字母）：做到的事、成就")
            }
        }
    }

    /// 抽屉里往里推的页：长期里一个话题、一张卡的详情，或者设置（刊头的头像点进来）。不叠抽屉，都在这一个导航里推。
    enum Page: Hashable {
        case folder(ThingTopic)
        case thing(OpenedThing)
        case settings
    }

    var body: some View {
        NavigationStack(path: $path) {
            VStack(alignment: .leading, spacing: 0) {
                #if os(macOS)
                // Mac：左栏顶上一条铺满的分段切换，头像和名字在左栏底下（MacAccountBar，点了进设置）。
                // 和 Mac 版一样。
                MacTabStrip(selection: $tab)
                    .padding(.horizontal, PageLayout.margin)
                    .padding(.vertical, Space.inline)
                #else
                // 线上主控台的标签：整宽的系统分段切换，宋体字，压在刊头下面（HubTabStrip.swift）。
                TabStrip(selection: $tab)
                    .padding(.top, Space.inline)
                    .padding(.horizontal, PageLayout.margin)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
                #endif
                // 新旧两页叠在一起淡入淡出，换段时页面高度不跳。
                ZStack(alignment: .top) {
                    Group {
                        switch tab {
                        case .today: TodayView(today: stores.today, open: open, act: { act($0, $1, from: .today) }, onStart: start,
                                              onDismiss: { card in if let key = card.dismissKey { stores.cards.dismissCard(key) } })
                        case .long: LongView(long: stores.long, openFolder: { topic in
                            FolderOpenTiming.tapped()
                            path.append(Page.folder(topic))
                        }, stores: stores, onStart: start)
                        case .review: ReviewView(review: stores.review, open: open)
                        }
                    }
                    .transition(.opacity)
                    .id(tab)
                }
                .frame(maxHeight: .infinity, alignment: .top)
                .modifier(HubTopFade())
            }
            .glassPage()
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                // 刊头：他的头像和名字放在导航栏左边，和右边的关闭按钮同一行（线上 Masthead）。点头像进设置。
                #if os(iOS)
                ToolbarItem(placement: .topBarLeading) {
                    Masthead { path.append(Page.settings) }
                }
                .hidesSharedBackground()
                ToolbarItem(placement: .topBarTrailing) {
                    Button { closeDrawer?() } label: { GlyphLabel(title: String(localized: "main.close", defaultValue: "收起", comment: "首页抽屉右上角：收起抽屉"), glyph: .close) }
                }
                #endif
            }
            .navigationDestination(for: Page.self) { page in
                switch page {
                // 文件夹点开照系统的推入，不用缩放转场：缩放转场开头几帧新页是半透明淡进来的（系统的交叉淡入，关不掉），
                // 30fps 录屏前 3 帧卡片叠在长期页上。推入的页整页实底滑进来。
                case .folder(let topic):
                    LongFolderPage(long: stores.long, topic: topic, open: { open($0, from: .long) }, act: { act($0, $1, from: .long) })
                        .macPageHeader(topic.title)
                case .thing(let opened):
                    ThingDetailView(card: opened.card, related: related(to: opened), stores: stores, open: open, leave: leave)
                        .macPageHeader(nil)
                case .settings:
                    SettingsPage(stores: stores, leave: leave)
                        .macPageHeader(String(localized: "设置"))
                }
            }

            .navigationDestination(for: SettingsSheet.Page.self) { page in
                SettingsDestination(page: page, stores: stores, leave: leave)
                    .macPageHeader(nil)
            }
        }
        .environment(\.cardReports, stores.cards.reportAccess)
        .environment(\.reportGoneMedia, { key, ids in stores.cards.mediaGone(key: key, ids: ids) })
        .onAppear {
            if let topic = LongFolderPage.launchTopic, path.isEmpty { path.append(Page.folder(topic)) }
        }
        // 小组件上点了一张卡：停在今天，推开这张卡的详情（卡已经不在今天里了就只停在今天）。
        .onChange(of: HubRoute.shared.pendingCard, initial: true) { _, id in
            guard let id else { return }
            HubRoute.shared.pendingCard = nil
            tab = .today
            guard let card = stores.today.cards.first(where: { $0.id == id }) else { return }
            path = NavigationPath()
            open(card, from: .today)
        }
        .task {
            // 等抽屉弹完再取：取回来的提醒、在追的事会让卡重排，落在弹出动画里就是那一下顿。
            do { try await Task.sleep(for: .seconds(Motion.sceneSeconds)) } catch { return }
            stores.today.requestUpcoming()
            stores.long.requestGoals()
            stores.long.requestTracked()
        }
    }

    private func open(_ card: ThingCard, from origin: Tab) {
        if case .card(_, let wire) = card.source, let key = wire.key { stores.cards.cardOpened(key) }
        path.append(Page.thing(OpenedThing(card: card, origin: origin)))
    }

    /// 卡右下角的按钮：和对话里同一套（ThingActionRoute）。回一句话、进故事先收起抽屉回到对话；加日历在详情里确认。
    private func act(_ card: ThingCard, _ action: ThingAction, from origin: Tab) -> Bool {
        let key: String? = if case .card(_, let wire) = card.source { wire.key } else { nil }
        return ThingActionRoute(reply: { text in leave { stores.chat.reply(text, card: key) } },
                                openDetail: { open(card, from: origin) },
                                openURL: { openURL($0) },
                                openWorld: { id in leave { stores.world.continueWorld(id) } }).perform(action)
    }

    /// 尾部的相关卡片：长期、回顾里是同一个话题的别的事；今天的不带。
    private func related(to opened: OpenedThing) -> [ThingCard] {
        switch opened.origin {
        case .today: []
        // 在追的事先挂它自己给过的卡（后端按线头认的），再接同一个夹子里的别的事。
        case .long: linkedCards(opened.card) + stores.long.related(to: opened.card)
        case .review: stores.review.related(to: opened.card)
        }
    }

    private func linkedCards(_ card: ThingCard) -> [ThingCard] {
        guard case .goal(let goal) = card.source else { return [] }
        return stores.today.cards(keys: goal.cards)
    }

    /// 空态的按钮：收起抽屉，对话的输入框里写好开头（不替他发）。
    private func start(_ prompt: String) {
        leave { stores.composer.startWith(prompt) }
    }

    /// 先收起抽屉，再做下一件事（回到对话里回一句）。
    private func leave(then next: @escaping @MainActor () -> Void) {
        closeDrawer?()
        // 被取消就不做了：抽屉还没收完，下一件事也不该发生。
        Task {
            try await Task.sleep(for: .milliseconds(380))
            next()
        }
    }
}

/// 推进去的那张卡。卡的数据不是 Hashable，按 id 认。
struct OpenedThing: Hashable {
    let card: ThingCard
    let origin: MainDrawer.Tab

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.card.id == rhs.card.id && lhs.origin == rhs.origin }
    func hash(into hasher: inout Hasher) {
        hasher.combine(card.id)
        hasher.combine(origin)
    }
}


extension View {
    /// Mac 左栏里推进去的页顶上那一行返回（SofyMac/MacChrome.swift）；iPhone 用系统导航栏，不加。
    @ViewBuilder
    func macPageHeader(_ title: String?) -> some View {
        #if os(macOS)
        modifier(MacPageHeader(title: title))
        #else
        self
        #endif
    }
}
