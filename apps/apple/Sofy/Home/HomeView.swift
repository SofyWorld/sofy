import SwiftUI
import os
import SofyWire
import SofyCore
import SofyLog

private let homeViewLog = Logger.sofy("home")

// Mac 的首页是另一套外壳（SofyMac/MacHomeView.swift），下面这些对话里的小部件两边共用。
#if os(iOS)
struct HomeView: View {
    /// 由 GatedRoot 在启动时建好传进来（LaunchCoordinator），开屏期间就已经在连、在同步。
    @State private var stores: HomeStores
    @State private var showsProfile = false
    /// 打开 Sofy 名字那页时原来的名字，收起时比一下改没改。
    @State private var sofyNameBefore = ""
    /// 右上角拉起的抽屉（今天、长期、回顾）；drawerTab 是打开时停在哪一段。
    @State private var showsDrawer = false
    @State private var drawerTab: MainDrawer.Tab = .today
    /// 抽屉盖着首页：从拉起那一刻到收完。收的动画里 Sofy 还停着，收完才接着动。
    @State private var drawerCovers = false
    /// 正在全屏读的文件（点了对话里的文件卡）。
    @State private var readingFile: WireFile?
    @AppStorage("sofy-name") private var storedName = "Sofy"
    @State private var keyboardUp = false
    /// 底栏（牌加输入框）的上沿和冷启动问候的下沿，在屏幕上的位置。牌一顶到问候，问候就让开。
    @State private var bottomBarTop: CGFloat = .infinity
    @State private var greetingBottom: CGFloat = 0
    /// 对话区可见部分的高度（去掉上下浮层），对话不满一屏时用它把内容撑满。
    @State private var viewportHeight: CGFloat = 0
    @State private var scrollPosition = ScrollPosition(edge: .bottom)
    /// 对话停在最底下。翻上去了就显示"回到底部"。
    @State private var atBottom = true
    /// 翻到离对话顶部不远了，该取更早的一页。
    @State private var nearTop = false
    /// 右上角的设置；settingsStart 是打开时直接推进去的页（额度快用完时点了 Sofy 那句话，直接进 Sofy Plus）。
    @State private var showsSettings = false
    @State private var settingsStart: [SettingsSheet.Page] = []

    private func openSettings(atPlus: Bool) {
        settingsStart = atPlus ? [.plus] : []
        showsSettings = true
    }

    private func openDrawer(at tab: MainDrawer.Tab) {
        drawerTab = tab
        // 收到一半也直接拉起：抽屉是首页上的一层（InstantDrawer），从当前位置弹回来，不等收完。
        showsDrawer = true
    }

    #if DEBUG
    /// 截图用的几种开场（-demoSettings、-demoHub、-demoWorld……），挪出 body：写在 body 里编译器推不动类型。
    private func playDemo() async {
        // 截图用：-demoWorld rehearsal 自动点"先演练一下"；-demoWorld changan 让 Sofy 邀请你去长安。
        // 进去之后再替你说一句话，让剧情事件也走一遍。
        let arguments = ProcessInfo.processInfo.arguments
        // -demoSettings [plus]：一打开就进设置（带 plus 直接推进 Sofy Plus）。
        if let index = arguments.firstIndex(of: "-demoSettings") {
            try? await Task.sleep(for: Self.demoDelay)
            let atPlus: Bool = arguments.dropFirst(index + 1).first == "plus"
            openSettings(atPlus: atPlus)
            return
        }
        // -demoSpeak <话>：一打开就用设置里选的声音念这句（量本机合成多久出声，日志在 voice 这一类）。
        if let index = arguments.firstIndex(of: "-demoSpeak"), index + 1 < arguments.count {
            try? await Task.sleep(for: .seconds(1))
            SofyVoice.shared.speak(arguments[index + 1])
            return
        }
        // -demoReview：摆上几件结束了的事，回顾页有东西可看；常和 -demoHub review 一起用。商店截图也用它（packages/appstore 的 review 那屏），字进字表、各语言按当地换。
        if arguments.contains("-demoReview") { DemoLaunch.loadFinished(into: stores) }
        // -demoDrawerCycle：开关抽屉六遍，配 -hitchProbe 量开、关两个方向掉多少帧。
        if arguments.contains("-demoDrawerCycle") {
            do { try await Task.sleep(for: Self.demoDelay) } catch { return }
            for round in 1...6 {
                HitchProbe.shared.mark("open \(round)")
                openDrawer(at: .today)
                do { try await Task.sleep(for: .milliseconds(1_500)) } catch { return }
                HitchProbe.shared.mark("close \(round)")
                showsDrawer = false
                do { try await Task.sleep(for: .milliseconds(1_500)) } catch { return }
            }
            HitchProbe.shared.mark("done")
            return
        }
        // -demoDrawerRapid：收的动画还没走完就再点中控台，二十遍，每遍记下拉没拉起来（中控台有时点不开）。
        if arguments.contains("-demoDrawerRapid") {
            do { try await Task.sleep(for: Self.demoDelay) } catch { return }
            var opened = 0
            for round in 1...20 {
                HitchProbe.shared.mark("rapid open \(round)")
                openDrawer(at: .today)
                do { try await Task.sleep(for: .milliseconds(700)) } catch { return }
                showsDrawer = false
                do { try await Task.sleep(for: .milliseconds(120)) } catch { return }
                openDrawer(at: .today)
                do { try await Task.sleep(for: .milliseconds(1_200)) } catch { return }
                if showsDrawer { opened += 1 }
                HitchProbe.shared.mark("rapid reopened \(round) shows=\(showsDrawer) total=\(opened)")
                showsDrawer = false
                do { try await Task.sleep(for: .milliseconds(900)) } catch { return }
            }
            HitchProbe.shared.mark("rapid done \(opened)/20")
            return
        }
        // -demoHub today|long|review：一打开就拉起抽屉，停在那一段。
        if let index = arguments.firstIndex(of: "-demoHub") {
            try? await Task.sleep(for: Self.demoDelay)
            let tab: MainDrawer.Tab = switch arguments.dropFirst(index + 1).first {
            case "long": .long
            case "review": .review
            default: .today
            }
            openDrawer(at: tab)
            return
        }
        // -demoPaywall trial|quota|offer：一打开就整页弹 Sofy Plus，和试用用完、这个月的用量用完、Sofy 第一次主动找过他以后一样。
        if let index = arguments.firstIndex(of: "-demoPaywall"), index + 1 < arguments.count {
            try? await Task.sleep(for: Self.demoDelay)
            stores.plus.paywall = switch arguments[index + 1] {
            case "quota": .quotaOut
            case "offer": .offer
            default: .trialOver
            }
            return
        }
        // -demoScan <图片路径>：一打开就用这张图走一遍拍一张（模拟器没有相机）。
        if Self.demoScanImage != nil {
            try? await Task.sleep(for: .seconds(1.5))
            stores.composer.scanOpen = true
            return
        }
        // -demoRead <本机路径>：一打开就全屏读这个文件，不经过后端（看各种格式的排版）。
        if let index = arguments.firstIndex(of: "-demoRead"), index + 1 < arguments.count {
            try? await Task.sleep(for: .seconds(1))
            readingFile = homeViewLog.attempt("open demo file") { try FileTransfer.demoFile(at: URL(fileURLWithPath: arguments[index + 1])) }
            return
        }
        // -demoAttach <本机路径>：连上后端后把这个文件放进输入框上方、传上去；再带 -demoSay 就等传完一起发。
        if let index = arguments.firstIndex(of: "-demoAttach"), index + 1 < arguments.count {
            try? await Task.sleep(for: .seconds(2))
            stores.composer.addFile(at: URL(fileURLWithPath: arguments[index + 1]))
            while stores.composer.files.contains(where: { $0.uploaded == nil && $0.state == .uploading }) {
                try? await Task.sleep(for: .milliseconds(300))
            }
        }
        // -demoDraft <话>：只填进输入框不发，用来看长段文字时输入框的样子。
        if let index = arguments.firstIndex(of: "-demoDraft"), index + 1 < arguments.count {
            try? await Task.sleep(for: .seconds(1))
            stores.composer.draft = arguments[index + 1]
            return
        }
        // -demoSay <话>：连上后端后替你说一句，用来测真实回复。
        if let index = arguments.firstIndex(of: "-demoSay"), index + 1 < arguments.count {
            try? await Task.sleep(for: .seconds(2))
            stores.composer.draft = arguments[index + 1]
            stores.chat.send()
            return
        }
        guard let index = arguments.firstIndex(of: "-demoWorld") else { return }
        try? await Task.sleep(for: .seconds(0.8))
        if arguments.dropFirst(index + 1).first == "changan" {
            stores.world.travel(to: .changan())
            try? await Task.sleep(for: .seconds(12))
            stores.composer.draft = "好，你带路！"
        } else {
            stores.chat.choose(FeedItem.Choice(id: "rehearse", title: "先演练一下", emphasis: .primary))
            try? await Task.sleep(for: .seconds(13))
            stores.composer.draft = "涨一成太多了，周边同户型都没涨这么多。"
        }
        stores.chat.send()
    }
    #endif

    /// 冷启动：对话里只有服务端那句开场白时，中间换成 Sofy 本体和一句问候，那条气泡先不显示，两样叠在一起会花。
    private var showsColdStart: Bool { stores.chat.showsDeck && stores.chat.feed.count <= 1 }
    private var showsRetry: Bool {
        // 查资料那一条不算：查完没答上来，重试照样跟在后面。
        guard stores.chat.replyFailed, !stores.chat.showsTyping,
              let last = stores.chat.displayedFeed.last(where: { if case .steps = $0.kind { false } else { true } }) else { return false }
        if case .user = last.kind { return true }
        return false
    }

    init(stores: HomeStores) {
        _stores = State(initialValue: stores)
    }

    private var name: String {
        let trimmed = storedName.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? "Sofy" : trimmed
    }

    /// 冷启动问候要不要让开：键盘起来了，或者底栏的上沿已经够到问候。
    private var greetingMakesWay: Bool { keyboardUp || bottomBarTop < greetingBottom + Space.card }

    /// 对话里推进去的那张卡。卡片数据不能做 Hashable，按它在对话流里的那一条认。
    struct OpenedCard: Hashable {
        let card: WireCard
        let itemId: String?

        static func == (lhs: Self, rhs: Self) -> Bool { lhs.card == rhs.card && lhs.itemId == rhs.itemId }
        func hash(into hasher: inout Hasher) {
            hasher.combine(card.key ?? card.title)
            hasher.combine(itemId)
        }
    }

    /// 推进去的卡片详情（对话里点开一张卡）。
    @State private var cardPath: [OpenedCard] = []

    var body: some View {
        // 对话是首页这一层；点开卡往里推一页详情，左滑或返回回到对话（原来是整页弹出的抽屉，
        // 读长内容一拉就关，也和主控台里推进的不一样）。首页自己的顶栏、底栏只在这一层，推进去的页面用系统的导航栏。
        NavigationStack(path: $cardPath) {
            chat
                #if os(iOS)
                .toolbar(.hidden, for: .navigationBar)
                #endif
                .navigationDestination(for: OpenedCard.self) { cardPage($0) }
                .environment(\.openCard, OpenCardAction { card, itemId in
                    if let key = card.key { stores.cards.cardOpened(key) }
                    cardPath.append(OpenedCard(card: card, itemId: itemId))
                })
        }
        // 小组件上的卡在这里先摆一下、取好图再画（看不见，WidgetCardStage）。
        .background { WidgetCardStageView() }
        // 中控台和设置的抽屉挂在首页的导航外面：挂在里面就成了导航套导航，抽屉自己的导航栏（刊头、收起）、
        // 往里推的详情页、返回都被外面那层接走（刊头没了、详情只剩卡面、返回没反应）。
        .instantDrawer(isPresented: $showsDrawer, onClosed: { drawerCovers = false }) {
            MainDrawer(stores: stores, tab: $drawerTab)
        }
        .instantDrawer(isPresented: $showsSettings) {
            SettingsSheet(stores: stores, start: settingsStart)
        }
    }

    /// 卡片详情页（和主控台里推进的是同一页）。回话先退回对话再发；进世界也先退回来。
    private func cardPage(_ opened: OpenedCard) -> some View {
        CardDetailView(card: opened.card, onReply: { text in
            cardPath.removeAll()
            stores.chat.reply(text, card: opened.card.key)
        }, onEventAdded: {
            if let itemId = opened.itemId { stores.cards.eventAdded(itemId) }
        }, onOpenWorld: { id in
            cardPath.removeAll()
            stores.world.continueWorld(id)
        })
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .background(Color.canvas.ignoresSafeArea())
        .environment(\.cardReports, stores.cards.reportAccess)
        .environment(\.reportGoneMedia, { key, ids in stores.cards.mediaGone(key: key, ids: ids) })
    }

    private var chat: some View {
        ScrollView {
            VStack(spacing: 0) {
                // 内容不满一屏时，空白放在上面，对话贴着输入框排。
                Spacer(minLength: 0)
                // 不用 LazyVStack：Sofy 的长回话一条几屏高，懒加载只能估高度，贴底滚动会落进估错的空白里，
                // 整屏一片白（长对话里复现）。只排最近 120 条，全部实排，高度准，滚到底就是底。
                VStack(spacing: 3) {
                    // 冷启动只拿最近一页，再早的往上翻到顶才取，所以这里拿到多少排多少。
                    let items = showsColdStart ? [] : stores.chat.displayedFeed
                    if stores.chat.olderAvailable, !showsColdStart {
                        OlderPageLoader(loading: stores.chat.loadingOlder)
                    }
                    if stores.chat.showsSkeleton {
                        FeedSkeleton()
                            .transition(.opacity)
                    }
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        FeedRow(item: item, live: stores.chat.showsTyping && index == items.count - 1, onChoose: stores.chat.choose, onAcceptInvite: stores.world.acceptInvite,
                                onEventAdded: stores.cards.eventAdded, onContinueWorld: stores.world.continueWorld,
                                onReply: stores.chat.reply, onPageSignal: stores.cards.pageSignal, onReact: stores.chat.react, onReport: stores.chat.askReport, sofyName: name)
                            .padding(.top, feedGap(at: index, in: items))
                            .environment(\.cardReports, stores.cards.reportAccess)
                            .environment(\.reportGoneMedia, { key, ids in stores.cards.mediaGone(key: key, ids: ids) })
                            .transition(item.speaker == .user ? .feedSend : .feedInsert)
                            .id(item.id)
                    }
                    if showsRetry {
                        RetryRow(action: stores.chat.retryReply)
                            .padding(.top, 6)
                            .transition(.opacity)
                            .id(Self.retryId)
                    }
                    if stores.chat.showsTyping, !showsColdStart {
                        TypingBubble(thinking: stores.chat.sofyThinking)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, stores.chat.typingFollowsSofy ? 5 : 21)
                            .transition(.feedInsert)
                            .id(Self.typingId)
                    }
                }
                .padding(.horizontal, PageLayout.margin)
                .padding(.vertical, Space.row)
                .frame(maxWidth: 700)
                .frame(maxWidth: .infinity)
            }
            // 对话不满一屏时也把内容撑满可见区域、贴底排：滚到底永远是同一个位置。
            // 不然内容比屏幕短的时候，底下的牌收起、键盘起落都会让第一句话落到输入框下面。
            .frame(minHeight: viewportHeight)
            }
            .defaultScrollAnchor(.bottom)
            // 翻到离顶还有两屏就去要更早的一页，翻到顶时已经排好了，看不到转圈；取回来还在顶上（内容不满一屏）就接着要。
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top < geometry.containerSize.height * 2
            } action: { _, isNear in
                nearTop = isNear
                if isNear { stores.chat.loadOlder() }
            }
            .onChange(of: stores.chat.olderAvailable && !stores.chat.loadingOlder) { _, ready in
                if ready, nearTop { stores.chat.loadOlder() }
            }
            .onScrollGeometryChange(for: CGFloat.self) { geometry in
                geometry.containerSize.height - geometry.contentInsets.top - geometry.contentInsets.bottom
            } action: { _, height in
                viewportHeight = max(0, height)
            }
            // 回到底部的按钮浮在对话区右下角（安全区已经让出了底栏），不放进底栏：放进去底栏一变高，可见区域变矮，
            // "在不在底部"跟着变，按钮又收回去，来回无限重排，整个 App 卡死。
            .overlay(alignment: .bottomTrailing) {
                if !atBottom, !showsColdStart {
                    JumpToBottomButton { withAnimation(.feedSpring) { scrollPosition.scrollTo(edge: .bottom) } }
                        .padding(.trailing, 18)
                        .padding(.bottom, 10)
                }
            }
            .animation(Motion.small, value: atBottom)
            .modifier(ChatScrolling(position: $scrollPosition, nearBottom: $atBottom,
                                    endId: stores.chat.showsTyping ? Self.typingId : showsRetry ? Self.retryId : stores.chat.displayedFeed.last?.id,
                                    endIsMine: stores.chat.displayedFeed.last?.speaker == .user, growTick: stores.chat.revealTick))
            // 刚打开时整页摆上：直接落到最新一条。内容是一下子长出来的，贴底的判断跟不上，
            // 长消息、卡片、照片排完高度还会变，所以排完再落一次。
            .onChange(of: stores.chat.landingTick, initial: true) {
                Task { @MainActor in
                    for delay in [0, 120, 450] {
                        try? await Task.sleep(for: .milliseconds(delay))
                        scrollPosition.scrollTo(edge: .bottom)
                    }
                    atBottom = true
                }
            }
            // 冷启动收起时开场白那条气泡才放进列表；底下那手牌同时收起，可滚动的高度跟着变。
            // 等牌收完（0.45 秒的动画）再滚到底一次，不然第一句话落在屏幕外面。
            .onChange(of: stores.chat.showsDeck) {
                guard !stores.chat.showsDeck else { return }
                Task { @MainActor in
                    for delay in [0, 500] {
                        try? await Task.sleep(for: .milliseconds(delay))
                        withAnimation(.feedSpring) { scrollPosition.scrollTo(edge: .bottom) }
                    }
                }
            }
        .background(Color.canvas.ignoresSafeArea())
        .floatingBar(edge: .top) {
            TopBar(
                name: name,
                mood: SofyMood(stores.chat.mood),
                // 左上角照线上：两条横线的圆钮，点了进设置。
                menuSymbol: "line.2.horizontal",
                menuLabel: String(localized: "设置", comment: "首页左上角按钮的读屏名：打开设置"),
                // 右上角是中控台的入口：收着今天那几张卡的小文件夹（露出最前面几张的缩略），前片上写今天有几件，点了拉起今天、长期、回顾的抽屉。
                // 首页不放头像：头像和名字在中控台的刊头里，点了也进设置。
                moreSymbol: "folder",
                moreLabel: String(localized: "main.open", defaultValue: "今天", comment: "首页右上角文件夹按钮的读屏名：拉起今天、长期、回顾的抽屉"),
                moreFolderCards: stores.today.cards,
                onMenu: { openSettings(atPlus: false) },
                onSofy: {
                    sofyNameBefore = UserAvatarStore.shared.sofyName
                    showsProfile = true
                },
                onMore: { openDrawer(at: .today) },
                onNudge: stores.chat.nudge,
                nudgeTick: stores.chat.nudgeTick,
                notice: stores.plus.notice?.text,
                onNotice: {
                    withAnimation(Motion.settle) { stores.plus.notice = nil }
                    openSettings(atPlus: true)
                }
            )
            // 抽屉、设置整页盖住首页时 Sofy 停住，不和弹出动画抢帧。
            .environment(\.sofyAnimationPaused, drawerCovers || showsSettings)
        }
        .floatingBar(edge: .bottom) {
            VStack(spacing: 18) {
                if stores.chat.showsDeck {
                    StarterHand(cards: starters)
                        .padding(.horizontal, 8)
                        .transition(.offset(y: 60).combined(with: .opacity))
                }
                VStack(spacing: Space.inline) {
                    // 在追的事今天那一步，贴着输入框（TodayDock）：冷启动那手牌在、键盘起来、在故事里时让开。
                    TodayDock(hub: stores.today, chat: stores.chat,
                              hidden: stores.chat.showsDeck || keyboardUp || stores.world.world != nil)
                        .padding(.horizontal, Space.row)
                    Composer(stores: stores, name: name)
                }
            }
            .animation(Motion.page, value: stores.chat.showsDeck)
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { bottomBarTop = $0 }
        }
        .overlay(alignment: .top) {
            // 冷启动：对话还空着时，中间是 Sofy 本体和一句问候，代替空白。
            if showsColdStart {
                ColdStartGreeting(mood: SofyMood(stores.chat.mood))
                    .padding(.top, 190)
                    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).maxY } action: { greetingBottom = $0 }
                    // 键盘弹起来时牌被顶上去，会压住问候：问候先让开，键盘收起再回来。
                    .opacity(greetingMakesWay ? 0 : 1)
                    // 让开不带动画，当场消失：键盘弹起时整页跟着键盘的动画走，问候哪怕淡 0.08 秒也会被带成键盘那 0.25 秒，
                    // 牌先压在 Sofy 和问句上一下。底栏的位置在键盘动画一开始就是终点，
                    // 按它判断，牌还没动问候就已经不在了。回来可以慢慢淡入。
                    .animation(greetingMakesWay ? nil : Motion.move, value: greetingMakesWay)
                    .transition(.opacity)
                    .allowsHitTesting(false)
            }
        }
        .animation(Motion.move, value: stores.chat.showsSkeleton)
        // 连接平常是悄悄连、悄悄重连的；真的连不上一阵了，顶上才挂一句，连上就收。
        .overlay(alignment: .top) { ToastView(text: stores.toasts.message ?? (stores.connection.networkTrouble ? String(localized: "网络不太好，正在重连") : nil)) }
        // 按住说话时压暗整屏的那一层（照微信）。
        .overlay { HoldTalkOverlay(holdTalk: stores.voice.holdTalk) }
        .onAppear { SofyVoice.shared.onFailure = { stores.toasts.show($0) } }
        // 试用用完、这个月的用量用完：整页弹 Sofy Plus，满屏贴底（和故事、主控台一样）。
        .sheet(isPresented: Binding(get: { stores.plus.paywall != nil }, set: { if !$0 { stores.plus.paywall = nil } })) {
            NavigationStack {
                PlusPage(reason: stores.plus.paywall ?? .browse) { stores.plus.paywall = nil }
            }
            .presentationDetents([.large])
            .presentationDragIndicator(.visible)
            // 和主控台同一层厚磨砂：从设置推进去的 Sofy Plus 和这里弹出来的是同一张底。
            .presentationBackground(.thickMaterial)
        }
        // 长按 Sofy 的话选了"举报这条"：问一句原因再发（App Store 1.2）。
        .confirmationDialog("举报这条回复", isPresented: Binding(get: { stores.chat.pendingReport != nil }, set: { if !$0 { stores.chat.pendingReport = nil } }),
                            titleVisibility: .visible) {
            ForEach(ChatStore.ReportReason.allCases) { reason in
                Button(reason.title) { stores.chat.sendReport(reason: reason) }
            }
            Button("取消", role: .cancel) { stores.chat.pendingReport = nil }
        } message: {
            Text("开发者会看到这条回复和前后几句，尽快处理。")
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardUp = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardUp = false }
        .fullScreenCover(isPresented: Bindable(stores.world).moduleOpen) {
            WorldModuleView(stores: stores)
        }
        .fullScreenCover(item: $readingFile) { file in
            FileReaderView(file: file)
        }
        .environment(\.openFile, OpenFileAction { readingFile = $0 })
        .fullScreenCover(isPresented: Bindable(stores.composer).scanOpen) {
            ScanFlow(preset: Self.demoScanImage)
        }
        // 今天、长期、回顾的抽屉从下面弹上来，满屏贴底、厚磨砂。不用系统的 .sheet：它弹出、收起的半秒里整个窗口不收点按，
        // 关掉马上再点会被吞掉。InstantDrawer 是首页上的一层，随时能打断、掉头。
        .onChange(of: showsDrawer) { _, shows in if shows { drawerCovers = true } }
        // 点了"昨晚只睡了 5 小时"那条通知：拉起抽屉，停在长期。
        .onChange(of: HubRoute.shared.pendingMetric, initial: true) { _, metric in
            guard metric != nil else { return }
            HubRoute.shared.pendingMetric = nil
            openDrawer(at: .long)
        }
        // 小组件、灵动岛点进来：一件事拉起今天；点空白处和灵动岛的「打开」只回到对话（不弹键盘，他是来看回话的）；
        // 「跟 Sofy 说」回到对话、键盘弹起；「说话」直接开始语音。
        .onOpenURL { HubRoute.shared.open($0) }
        .onChange(of: HubRoute.shared.pendingNow, initial: true) { _, pending in
            guard pending else { return }
            HubRoute.shared.pendingNow = false
            openDrawer(at: .today)
        }
        // 相机扫了电脑上的登录码：打开设置，推进登录电脑那页。
        .onChange(of: HubRoute.shared.pendingComputerCode, initial: true) { _, code in
            guard let code else { return }
            HubRoute.shared.pendingComputerCode = nil
            showsDrawer = false
            settingsStart = [.computer(code)]
            showsSettings = true
        }
        .onChange(of: HubRoute.shared.pendingChat) {
            showsDrawer = false
            showsSettings = false
        }
        .onChange(of: HubRoute.shared.pendingTalk) {
            showsDrawer = false
            showsSettings = false
            stores.chat.focusComposer()
        }
        .onChange(of: HubRoute.shared.pendingVoice) {
            showsDrawer = false
            showsSettings = false
            if stores.voice.phase == nil { stores.voice.startVoice() }
        }
        // 设置和抽屉一样从下面弹上来、满屏贴底、同一层厚磨砂，一样随时跟手。
        // 收起时把改过的 Sofy 名字发上去，每台设备都换。
        .sheet(isPresented: $showsProfile, onDismiss: { UserAvatarStore.shared.sofyNameEdited(from: sofyNameBefore) }) {
            // 和主控台同一层厚磨砂，两个抽屉看起来是一家的。
            ProfileSheet(name: $storedName)
                .presentationBackground(.thickMaterial)
        }
        #if DEBUG
        #if os(iOS)
        .task { FrameMeter.startIfRequested() }
        #endif
        .task {
            // 截图用：-demoWallet 不连后端也把演示的钱包放上；再带 -demoNotice 让顶上的胶囊说那一句。
            if Billing.demoWallet != nil, let wallet = await Billing.shared.refreshWallet(), ProcessInfo.processInfo.arguments.contains("-demoNotice") {
                try? await Task.sleep(for: .seconds(1))
                stores.plus.noticeIfRunningLow(wallet, force: true)
            }
            // 截图用：-demoHoldTalk 摆出按住说话那一层（cancel 时是滑到取消的样子）。
            let arguments = ProcessInfo.processInfo.arguments
            guard let index = arguments.firstIndex(of: "-demoHoldTalk") else { return }
            try? await Task.sleep(for: .seconds(1))
            let cancelling: Bool = arguments.dropFirst(index + 1).first == "cancel"
            stores.voice.holdTalk = VoiceController.HoldTalk(started: .now, cancelling: cancelling, transcript: "明天早上七点叫我起床")
        }
        .task { await playDemo() }
        #endif
    }

    private static let typingId = "sofy-typing"
    private static let retryId = "sofy-retry"

    /// 冷启动摊开的一手牌：跟着引导页选的几类（StarterDeck）。点了把这件事写进输入框，他改一改再发，没发就什么都不会发生。
    private var starters: [StarterCard] {
        StarterDeck.cards(focuses: UserDefaults.standard.stringArray(forKey: StarterDeck.focusesKey) ?? []) { stores.composer.startWith($0) }
    }


    /// 截图和自测用：-demoScan 后面跟的那张图。正式包里永远是 nil。
    static var demoScanImage: UIImage? {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-demoScan"), index + 1 < arguments.count else { return nil }
        return UIImage(contentsOfFile: arguments[index + 1])
        #else
        return nil
        #endif
    }
}
#endif
