import SwiftUI
import SofyWire
import SofyCore

/// 故事模块：开新故事、接着玩的时候盖满全屏的那一层，和首页 Sofy 的对话互不混。三个状态：
/// 去个新地方（冷启动，一叠剧本牌，或者说想去哪）→ 正在打开 → 在故事里玩。
/// 去过的故事（存档）在故事页（StoriesView）里，对话里的邀请卡也能接着玩。离开故事就回到 Sofy。
struct WorldModuleView: View {
    let stores: HomeStores

    var body: some View {
        Group {
            if let world = stores.world.world {
                WorldPlayStage(stores: stores, world: world)
                    .transition(.opacity)
            } else {
                lobby
                    .transition(.opacity)
            }
        }
        .animation(Motion.page, value: stores.world.world?.id)
        .overlay(alignment: .top) { ToastView(text: stores.toasts.message) }
    }

    private var lobby: some View {
        ZStack {
            Color.canvas.ignoresSafeArea()
            if stores.world.isOpeningDoor {
                OpeningStage()
                    .transition(.opacity)
            } else {
                NewDoorStage(catalog: stores.world.hub?.catalog ?? []) { stores.world.openWorld($0) }
                    .transition(.opacity)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack {
                GlassCircleButton(symbol: "xmark", label: String(localized: "回到 Sofy"), size: TopBar.buttonSize) { stores.world.closeModule() }
                Spacer()
            }
            .overlay {
                Text(stores.world.isOpeningDoor ? String(localized: "正在打开", comment: "世界模块顶上：门正在打开") : String(localized: "去个新地方"))
                    .sofyText(.label)
                    .padding(.horizontal, 18)
                    .frame(height: 40)
                    .glassSurface(in: .capsule, interactive: false)
                    .contentTransition(.opacity)
            }
            .glassGroup()
            .padding(.horizontal, 14)
            .padding(.top, 6)
        }
        .animation(Motion.move, value: stores.world.isOpeningDoor)
    }
}

/// 门正在打开：服务端在开世界、或者正连着一个世界。Sofy 在中间开心地等着。
private struct OpeningStage: View {
    var body: some View {
        VStack(spacing: 28) {
            SofyView(mood: .happy)
                .frame(width: 150)
            Text("正在进入故事")
                .sofyText(.caption)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// 在世界里玩：顶部中间是主持人，左边回到 Sofy，右边是你在这里的身份；对话只有这个世界的记录；
/// 输入框左边是这个世界的工具箱。和首页同一套组件，但内容完全是这个世界的。
private struct WorldPlayStage: View {
    let stores: HomeStores
    let world: World
    @State private var showsWorldSheet = false
    @State private var scrollPosition = ScrollPosition(edge: .bottom)
    @State private var atBottom = true

    var body: some View {
        ScrollView {
                LazyVStack(spacing: 6) {
                    let items = stores.world.displayedFeed
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        FeedRow(item: item, onChoose: stores.chat.choose)
                            .padding(.top, feedSpeakerChanged(at: index, in: items) ? 12 : 0)
                            .transition(.feedInsert)
                            .id(item.id)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .frame(maxWidth: 700)
                .frame(maxWidth: .infinity)
            }
            .modifier(ChatScrolling(position: $scrollPosition, nearBottom: $atBottom, endId: stores.world.displayedFeed.last?.id,
                                    endIsMine: stores.world.displayedFeed.last?.speaker == .user, growTick: stores.chat.revealTick))
        .background {
            ZStack(alignment: .top) {
                Color.canvas
                // 世界的颜色只透出薄薄一层，从顶部往下散开。
                LinearGradient(colors: [world.color.opacity(0.16), world.color.opacity(0)], startPoint: .top, endPoint: .center)
            }
            .ignoresSafeArea()
        }
        .floatingBar(edge: .top) {
            TopBar(
                name: world.host.name,
                mood: SofyMood(stores.chat.mood),
                world: world,
                activity: stores.world.activity,
                menuSymbol: "chevron.left",
                menuLabel: String(localized: "回到 Sofy"),
                moreSymbol: "person.text.rectangle",
                moreLabel: String(localized: "你在这里", comment: "世界里右上角按钮的读屏名：看你在这里的身份"),
                onMenu: { stores.world.leaveWorld() },
                onSofy: { showsWorldSheet = true },
                onMore: { showsWorldSheet = true }
            )
        }
        .floatingBar(edge: .bottom) {
            Composer(stores: stores, name: world.host.name, inWorld: true)
        }
        .overlay { HoldTalkOverlay(holdTalk: stores.voice.holdTalk) }
        .overlay {
            if stores.world.displayedFeed.isEmpty {
                VStack(spacing: 14) {
                    Text(world.failed ? String(localized: "这个世界没能打开") : String(localized: "\(world.host.name)正在布置\(world.name)"))
                        .sofyText(.caption)
                    if world.failed {
                        Button("回到 Sofy") { stores.world.leaveWorld() }
                            .sofyText(.label)
                    }
                }
                .transition(.opacity)
            }
        }
        .sheet(isPresented: $showsWorldSheet) {
            WorldSheet(world: world) {
                showsWorldSheet = false
                stores.world.leaveWorld()
            }
        }
    }
}

/// 开一扇新门：冷启动。上面一句问话，推荐的剧本叠成一叠牌摆在输入框上方，翻到喜欢的点一下就走；
/// 也可以不挑，在输入框里说想去哪、想当谁。
private struct NewDoorStage: View {
    let catalog: [WireCatalogEntry]
    let onOpen: (OpenWorldRequest) -> Void
    @State private var wish = ""
    @FocusState private var focused: Bool

    private var trimmedWish: String { wish.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            VStack(spacing: 10) {
                Text("想去哪儿？")
                    .font(.pageTitle)
                    .tracking(-0.5)
                    .foregroundStyle(Color.ink)
                Text("翻翻看，或者直接说你想去哪")
                    .sofyText(.caption)
            }
            Spacer()

            if !catalog.isEmpty {
                CardDeck(cards: catalog.map { entry in
                    DeckCard(id: entry.id, face: .world(entry.host), title: entry.title, line: entry.description) {
                        onOpen(OpenWorldRequest(genreId: entry.genreId, presetTitle: entry.presetTitle))
                    }
                })
                .padding(.bottom, 18)
            }

            field
                .padding(.horizontal, 14)
                .padding(.bottom, 8)
        }
    }

    /// 和主界面的输入框一模一样，只是说的话是"想去哪"。
    private var field: some View {
        HStack(alignment: .bottom, spacing: 2) {
            TextField("想去哪里，想当谁", text: $wish, prompt: Text("想去哪里，想当谁").foregroundStyle(Color.mute), axis: .vertical)
                .font(.body)
                .lineLimit(1...4)
                .focused($focused)
                .submitLabel(.go)
                .onSubmit(go)
                .padding(.vertical, 10)
                .frame(minHeight: 42)
            Button(action: go) {
                Image(systemName: "arrow.up")
                    .font(.glyph(.large))
                    .foregroundStyle(Color.canvas)
                    .frame(width: 52, height: 42)
                    .background(Color.ink, in: .capsule)
            }
            .buttonStyle(PressableStyle())
            .disabled(trimmedWish.isEmpty)
            .opacity(trimmedWish.isEmpty ? 0.3 : 1)
            .accessibilityLabel("出发")
        }
        .padding(.leading, 18)
        .padding([.trailing, .vertical], 4)
        .frame(minHeight: 50)
        .glassSurface(in: .rect(cornerRadius: Radius.worldBar, style: .continuous))
    }

    private func go() {
        guard !trimmedWish.isEmpty else { return }
        onOpen(OpenWorldRequest(wish: trimmedWish))
    }
}

/// 主持人的小头像：旅程卡用。
struct HostBadge: View {
    let host: WireHost
    var size: CGFloat = 44

    var body: some View {
        WorldFigure(host: HostCharacter(wire: host), style: .badge)
            .frame(width: size, height: size * 0.86)
    }
}
