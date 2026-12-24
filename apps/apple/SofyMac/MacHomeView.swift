import SwiftUI
import AppKit
import SofyCore
import SofyWire

/// Mac 的主窗口（iPhone 那份是 HomeView.swift 里的 HomeView，GatedRoot 登录以后都进这里）。
/// 不是把手机界面放大：左边一栏是主控台（今天、长期、回顾），右边是和 Sofy 的对话，两样同时摆着，
/// 读这一期的时候随手就能问。
///
/// 两栏自己排，不用 NavigationSplitView：系统侧栏按内容的理想高度排，主控台里推进一页（卡片详情、长期文件夹、设置），
/// 整个 NavigationStack 塌成 0 高，左栏只剩一个返回键。HSplitView 一样塌。
struct HomeView: View {
    @State private var stores: HomeStores
    @AppStorage("sofy-name") private var storedName = "Sofy"
    /// 左栏多宽：拖中间那条缝改，记住。
    @AppStorage("mac.hubWidth") private var hubWidth: Double = MacHubLayout.idealWidth
    /// 正在看的文件（点了对话里的文件卡）。
    @State private var readingFile: WireFile?
    /// 左栏停在今天、长期还是回顾。
    @State private var drawerTab: MainDrawer.Tab = DemoLaunch.hubTab ?? .today
    /// 设置开着没有（居中弹出的小窗，左栏底下的头像栏、菜单「设置…」打开）。
    @State private var settingsOpen = false

    init(stores: HomeStores) {
        _stores = State(initialValue: stores)
    }

    private var name: String {
        let trimmed = storedName.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? "Sofy" : trimmed
    }

    var body: some View {
        HStack(spacing: 0) {
            MacHubColumn(width: $hubWidth) {
                MainDrawer(stores: stores, tab: $drawerTab)
            }
            MacChatColumn(stores: stores, name: name)
                .frame(minWidth: 480)
        }
        // 标题栏透明（SofyMacApp 里 hiddenTitleBar）：左栏顶到窗口上沿，红黄绿三个按钮落在左栏里。
        .ignoresSafeArea(.container, edges: .top)
        .background(Color.canvas)
        .sheet(item: $readingFile) { file in
            FileReaderView(file: file)
                .macDefaults()
                .frame(minWidth: 640, idealWidth: 760, minHeight: 640, idealHeight: 820)
        }
        .environment(\.openFile, OpenFileAction { readingFile = $0 })
        .sheet(isPresented: $settingsOpen) {
            SettingsSheet(stores: stores)
                .environment(\.closeDrawer) { settingsOpen = false }
                .macDefaults()
                // 订阅页一屏要放下图、价格和底下那行扣款说明，比设置首页高。
                .frame(width: 520, height: 780)
        }
        .onChange(of: HubRoute.shared.pendingSettings) { settingsOpen = true }
        .overlay(alignment: .top) { ToastView(text: stores.toasts.message ?? (stores.connection.networkTrouble ? String(localized: "网络不太好，正在重连") : nil)) }
        // 菜单栏和快捷键框用的是同一个 stores。
        .onAppear { MacSofy.shared.attach(stores) }
        // 商店截图（packages/appstore 的 shots --mac）：回顾那屏要几件做成的事。
        .task {
            if ProcessInfo.processInfo.arguments.contains("-demoReview") { DemoLaunch.loadFinished(into: stores) }
        }
    }
}

enum MacHubLayout {
    static let idealWidth: Double = 380
    static let range: ClosedRange<Double> = 340...560
    /// 红黄绿三个按钮那一条的高度：左栏里的内容从它下面开始。
    static let titleBar: CGFloat = 30
    /// 拖宽窄时鼠标能抓住的宽度（以分隔线为中线）。
    static let grip: CGFloat = 8
}

/// 左栏：贴着窗口左边，底色是面板色，和右边对话的底只差一档，中间一条细线；右边沿能拖宽窄；底下是头像栏。
struct MacHubColumn<Content: View>: View {
    @Binding var width: Double
    @ViewBuilder let content: Content

    @State private var dragStart: Double?

    var body: some View {
        content
            // 主控台从红黄绿那一条下面开始，滚上去到这条线裁掉，不钻到红黄绿底下。
            .clipped()
            .padding(.top, MacHubLayout.titleBar)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                MacAccountBar()
                    .padding(Space.inline)
            }
            .frame(width: width)
            .frame(maxHeight: .infinity)
            .background(Color.panel)
            .overlay(alignment: .trailing) {
                Rectangle().fill(Color.line).frame(width: 1)
            }
            .overlay(alignment: .trailing) { handle }
    }

    /// 分隔线：鼠标放上去变成左右箭头，拖了改宽窄。
    private var handle: some View {
        Color.clear
            .frame(width: MacHubLayout.grip)
            .contentShape(.rect)
            .offset(x: MacHubLayout.grip / 2)
            .onHover { inside in
                if inside { NSCursor.columnResize.push() } else { NSCursor.pop() }
            }
            .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                .onChanged { drag in
                    let start = dragStart ?? width
                    dragStart = start
                    width = min(max(start + drag.translation.width, MacHubLayout.range.lowerBound), MacHubLayout.range.upperBound)
                }
                .onEnded { _ in dragStart = nil })
    }
}

/// 右边的对话：和手机上同一套对话行，输入框贴在底下。
private struct MacChatColumn: View {
    let stores: HomeStores
    let name: String

    @State private var position = ScrollPosition(edge: .bottom)
    @State private var nearTop = false

    private static let typingId = "typing"
    private static let retryId = "retry"

    private var showsRetry: Bool {
        guard stores.chat.replyFailed, !stores.chat.showsTyping,
              let last = stores.chat.displayedFeed.last(where: { if case .steps = $0.kind { false } else { true } }) else { return false }
        if case .user = last.kind { return true }
        return false
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 3) {
                let items = stores.chat.displayedFeed
                if stores.chat.olderAvailable {
                    OlderPageLoader(loading: stores.chat.loadingOlder)
                }
                if stores.chat.showsSkeleton {
                    FeedSkeleton()
                }
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    FeedRow(item: item, live: stores.chat.showsTyping && index == items.count - 1, onChoose: stores.chat.choose, onAcceptInvite: stores.world.acceptInvite,
                            onEventAdded: stores.cards.eventAdded, onContinueWorld: stores.world.continueWorld,
                            onReply: stores.chat.reply, onPageSignal: stores.cards.pageSignal, onReact: stores.chat.react, sofyName: name)
                        .padding(.top, feedGap(at: index, in: items))
                        .transition(item.speaker == .user ? .feedSend : .feedInsert)
                        .id(item.id)
                }
                if showsRetry {
                    RetryRow(action: stores.chat.retryReply)
                        .padding(.top, 6)
                        .id(Self.retryId)
                }
                if stores.chat.showsTyping {
                    TypingBubble(thinking: stores.chat.sofyThinking)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, stores.chat.typingFollowsSofy ? 5 : 21)
                        .transition(.feedInsert)
                        .id(Self.typingId)
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.vertical, Space.row)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .scrollPosition($position)
        .defaultScrollAnchor(.bottom)
        .onScrollGeometryChange(for: Bool.self) { geometry in
            geometry.contentOffset.y + geometry.contentInsets.top < geometry.containerSize.height * 2
        } action: { _, isNear in
            nearTop = isNear
            if isNear { stores.chat.loadOlder() }
        }
        .onChange(of: stores.chat.olderAvailable && !stores.chat.loadingOlder) { _, ready in
            if ready, nearTop { stores.chat.loadOlder() }
        }
        .onChange(of: stores.chat.landingTick, initial: true) {
            Task { @MainActor in
                for delay in [0, 120, 450] {
                    try? await Task.sleep(for: .milliseconds(delay))
                    position.scrollTo(edge: .bottom)
                }
            }
        }
        .onChange(of: stores.chat.displayedFeed.last?.id) {
            withAnimation(.feedSpring) { position.scrollTo(edge: .bottom) }
        }
        // 对话还空着时，中间是 Sofy 本体和一句问候（和手机首页冷启动一样），不留一片白。
        .overlay {
            if stores.chat.displayedFeed.isEmpty, !stores.chat.showsSkeleton {
                ColdStartGreeting(mood: SofyMood(stores.chat.mood))
                    .allowsHitTesting(false)
            }
        }
        // 对话从标题那一条下面开始，滚动区到这为止：Sofy 排的整页卡是网页视图，总画在 SwiftUI 的遮罩上面，滚进去会压住标题。
        .clipped()
        .padding(.top, MacChrome.chatHeader)
        .overlay(alignment: .top) {
            MacChatTitle(mood: SofyMood(stores.chat.mood), name: name)
                .padding(.top, (MacChrome.chatHeader - MacChrome.chatPill) / 2)
                .allowsHitTesting(false)
        }
        .safeAreaInset(edge: .bottom) {
            Composer(stores: stores, name: name)
                .padding(.horizontal, PageLayout.margin)
                .padding(.bottom, Space.row)
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
        }
        .background(Color.canvas)
    }
}
