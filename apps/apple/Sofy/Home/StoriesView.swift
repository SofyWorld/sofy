import SwiftUI
import SofyCore
import SofyWire

/// 故事：主控台右上角推进来。
/// 里面是一叠存档卡，右上角开一个新故事。进了故事就先收起主控台（leave）。
struct StoriesPage: View {
    let stores: HomeStores
    /// 先收起主控台，再做事。
    let leave: (@escaping @MainActor () -> Void) -> Void

    var body: some View {
        ScrollView {
            DoorTab(worlds: stores.world.hub?.worlds,
                    onContinue: { id in leave { stores.world.continueWorld(id) } },
                    onNewDoor: { leave { stores.world.openNewDoor() } })
                .padding(.horizontal, PageLayout.margin)
                .padding(.bottom, Space.page)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle("故事")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { leave { stores.world.openNewDoor() } } label: { GlyphLabel(title: String(localized: "开一个新故事"), glyph: .plus) }
            }
        }
        .task { stores.world.requestWorlds() }
    }
}

/// 任意门：一叠存档大卡，最前面一张完整露出，后面几张露出带着各自世界颜色的边。左右滑换一张，点"接着玩"回去。
/// 开一扇新门在右上角的加号。
struct DoorTab: View {
    let worlds: [WireWorldSummary]?
    let onContinue: (String) -> Void
    let onNewDoor: () -> Void
    @State private var index = 0

    var body: some View {
        if let worlds {
            if worlds.isEmpty {
                DoorEmpty(onNewDoor: onNewDoor)
            } else {
                let start = index % worlds.count
                let ordered = Array((worlds[start...] + worlds[..<start]).prefix(3))
                ZStack(alignment: .top) {
                    ForEach(Array(ordered.enumerated()).reversed(), id: \.element.id) { depth, world in
                        SaveCard(world: world, onContinue: { onContinue(world.id) })
                            .scaleEffect(1 - CGFloat(depth) * 0.07, anchor: .top)
                            .offset(y: -CGFloat(depth) * 10)
                            .allowsHitTesting(depth == 0)
                    }
                }
                .padding(.top, Space.card)
                .gesture(DragGesture(minimumDistance: 20).onEnded { value in
                    guard abs(value.translation.width) > 60 else { return }
                    withAnimation(Motion.heavy) {
                        index = (index + (value.translation.width < 0 ? 1 : worlds.count - 1)) % worlds.count
                    }
                })
                .haptic(.select, trigger: index)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity).padding(.top, Space.card)
        }
    }
}

/// 一张存档大卡：上面一整块是这个世界的颜色，衬着一个大字，换了装的 Sofy 站在里面；
/// 下面一行第几集、你是谁，宋体大标题，停在哪，通栏的"接着玩"。
private struct SaveCard: View {
    let world: WireWorldSummary
    let onContinue: () -> Void

    var body: some View {
        let host = HostCharacter(wire: world.host)
        let ended = world.phase == "ended"
        let tint = host.outfit?.color ?? host.ink
        // 实色的底，不用半透明：装扮和身体之间的缝要用同一个颜色才看不出来。
        let scene = Color.card.mix(with: tint, by: 0.13)
        VStack(alignment: .leading, spacing: 0) {
            // 大字和 Sofy 都放在覆盖层里，不参与排版，画面高度固定。位置照设计稿：Sofy 略偏右，脚离底边 13。
            scene
                .overlay(alignment: .topLeading) {
                    Text(String(world.title.prefix(1)))
                        .font(.worldWatermark)
                        .foregroundStyle(tint.opacity(0.11))
                        .fixedSize()
                        .offset(x: -30, y: -74)
                        .accessibilityHidden(true)
                }
                .overlay(alignment: .bottom) {
                    WorldFigure(host: host, backdrop: scene)
                        .frame(width: 290, height: 241)
                        .offset(x: 22, y: -14)
                }
                .frame(height: 252)
                .clipped()
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(world.characterName.map { String(localized: "第 \(world.episodeIndex) 集，你是\($0)", comment: "故事卡：第几集，你在里面扮演谁") }
                     ?? String(localized: "第 \(world.episodeIndex) 集"))
                    .sofyText(.caption)
                Text(world.title)
                    .sofyText(.pageTitle)
                    .lineLimit(1)
                    .padding(.top, 2)
                Text(ended ? String(localized: "这一段走完了") : String(localized: "停在\(world.scene)", comment: "故事卡：上次停在哪个场景"))
                    .sofyText(.caption)
                    .lineLimit(1)
            }
            .padding(.horizontal, Space.card)
            .padding(.top, Space.card)
            Button(action: onContinue) {
                Text(ended ? String(localized: "再去看看") : String(localized: "接着玩"))
                    .font(.callout.weight(.medium))
                    .foregroundStyle(Color.canvas)
                    .frame(maxWidth: .infinity)
                    .frame(height: Control.large)
                    .background(Color.ink, in: .capsule)
                    .contentShape(.capsule)
            }
            .buttonStyle(PressableStyle())
            .padding(Space.card)
        }
        .background { CardBackground() }
        .clipShape(.rect(cornerRadius: Radius.card, style: .continuous))
    }
}
