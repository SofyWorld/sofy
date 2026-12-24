#if DEBUG
import SwiftUI
import SofyWire

/// 卡面快照回归：-faceLab <样本.json> <排好的.json> <输出目录>
/// 把参考卡（apps/apple/fixtures/references-*.json，24 张）在对话、陈列、详情三个位置，浅色、深色，标准字号和大一档，
/// 各画成一张 PNG（ImageRenderer，不用截屏、不用滚），写完在输出目录里放一个 done。语言跟着 App 的启动语言
/// （-AppleLanguages），所以同一份样本按中、英、日各跑一遍。对比、拼图在 apps/apple/scripts/snapshots.sh 里做。
/// 图（AsyncImage、地图快照）在 ImageRenderer 里画不出来，是纸色的占位：这里看的是排版、字、装饰和深浅色，不看图本身。
struct FaceLab: View {
    let samples: URL
    let composed: URL
    let folder: URL
    @State private var written: [String] = []

    private struct Sample: Decodable {
        let card: WireCard
    }

    private struct Variant {
        let placement: CardPlacement
        let scheme: ColorScheme
        let size: DynamicTypeSize

        var name: String {
            let where_ = switch placement {
            case .chat: "chat"
            case .spread: "spread"
            case .stack: "stack"
            case .detail: "detail"
            }
            return "faces-\(where_)-\(scheme == .dark ? "dark" : "light")-\(size == .large ? "type0" : "type1").png"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("卡面快照").font(.headline)
            ForEach(written, id: \.self) { Text($0).font(.small14) }
        }
        .padding()
        .task { render() }
    }

    @MainActor private func render() {
        let layouts: [String: ComposedLayout]
        let cards: [WireCard]
        do {
            layouts = try JSONDecoder().decode([String: ComposedLayout].self, from: Data(contentsOf: composed))
            cards = try JSONDecoder().decode([Sample].self, from: Data(contentsOf: samples)).map(\.card)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            // 读不出样本就不写 done：snapshots.sh 等一分钟后报错，不会拿一份空的当成结果。
            written.append("读不出样本：\(error.localizedDescription)")
            return
        }
        var variants: [Variant] = []
        for placement in [CardPlacement.chat, .spread, .detail] {
            for scheme in [ColorScheme.light, .dark] {
                for size in [DynamicTypeSize.large, .xLarge] {
                    variants.append(Variant(placement: placement, scheme: scheme, size: size))
                }
            }
        }
        for variant in variants {
            let sheet = FaceSheet(cards: cards, layouts: layouts, placement: variant.placement)
                .environment(\.colorScheme, variant.scheme)
                .dynamicTypeSize(variant.size)
            let renderer = ImageRenderer(content: sheet)
            renderer.scale = 2
            if let png = renderer.uiImage?.pngData() {
                do {
                    try png.write(to: folder.appendingPathComponent(variant.name))
                    written.append(variant.name)
                } catch {
                    written.append("写不出 \(variant.name)：\(error.localizedDescription)")
                }
            }
        }
        do {
            try Data().write(to: folder.appendingPathComponent("done"))
        } catch {
            written.append("写不出 done：\(error.localizedDescription)")
        }
    }
}

/// 一页样张：三列，每列一张卡一格，宽度和手机上一样（353）。卡下面一行灰字写它是哪张。
private struct FaceSheet: View {
    let cards: [WireCard]
    let layouts: [String: ComposedLayout]
    let placement: CardPlacement

    var body: some View {
        let columns = [GridItem(.fixed(ModuleGrid.wide), spacing: Space.card, alignment: .top),
                       GridItem(.fixed(ModuleGrid.wide), spacing: Space.card, alignment: .top),
                       GridItem(.fixed(ModuleGrid.wide), spacing: Space.card, alignment: .top)]
        LazyVGrid(columns: columns, alignment: .leading, spacing: Space.group) {
            ForEach(Array(cards.enumerated()), id: \.offset) { _, card in
                let face = placement == .chat ? AUICardView.chatFace(layouts[card.key ?? ""] ?? card.face) : (layouts[card.key ?? ""] ?? card.face)
                VStack(alignment: .leading, spacing: Space.inline) {
                    ComposedCard(layout: face, images: card.images(for: face), at: card.at, opens: card.hasReport, placement: placement)
                        .frame(width: face.wide || placement == .chat ? ModuleGrid.wide : ModuleGrid.column)
                    Text(card.key ?? card.title).font(.chartLabel).foregroundStyle(Color.mute)
                }
            }
        }
        .padding(Space.group)
        .background(Color.canvas)
    }
}
#endif
