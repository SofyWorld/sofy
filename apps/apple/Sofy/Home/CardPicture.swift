import SwiftUI
import SofyWire

/// 一件事在一行里（之前几期、简讯）、一叠卡和夹子的封面上用什么图。
/// 行上有真图就用真图（原文配图、封面、产品照、网站和机构的标志），黏土物件只是没真图时的兜底；
/// 同一屏不重复同一件物件，挑不出不重样的就不放图，字照样对齐。以前行只认物件，后端取到的图到了 App 却没人用。
enum CardPicture: Equatable {
    /// 照片、封面、原文配图、视频封面：裁成圆角方块。
    case photo(URL)
    /// 机构、网站的标志（白底圆章），App、游戏的图标（圆角方块铺满）。
    case mark(URL, icon: Bool)
    /// 黏土物件，按名字取。
    case object(String)

    var url: URL? {
        switch self {
        case .photo(let url), .mark(let url, _): url
        case .object: nil
        }
    }
}

extension WireCard {
    /// 这张卡取到的真图，最像这件事的在前：主角图、字旁边的小图、视频和音频的封面、一排封面的头一张、清单的配图、
    /// 顶上那行小字前的标志或图标、对阵两方的标志、书的封面，最后是取到了但卡面上没用上的图（网站配图当照片，机构的当标志）。
    @MainActor var realPictures: [CardPicture] {
        let face = face
        let images = images(for: face)
        let keys = face.assets?.map(\.key) ?? layoutAssetKeys
        func image(_ index: Int?) -> URL? { index.flatMap { images.indices.contains($0) ? images[$0] : nil } }
        var pictures: [CardPicture] = []
        func add(_ picture: CardPicture?) {
            guard let picture, let url = picture.url, !pictures.contains(where: { $0.url == url }) else { return }
            pictures.append(picture)
        }
        let isMark: (ComposedLayout.Block) -> Bool = { $0.role == "logo" || $0.role == "icon" }
        for role in ["hero", "thumb"] {
            for block in face.blocks where block.type == "image" && !isMark(block) && (block.role ?? "hero") == role {
                add(image(block.image).map(CardPicture.photo))
            }
        }
        for block in face.blocks where block.type == "media" { add(image(block.image).map(CardPicture.photo)) }
        for block in face.blocks where block.type == "images" { add(image(block.list?.first).map(CardPicture.photo)) }
        for block in face.blocks { for item in block.items ?? [] { add(image(item.image).map(CardPicture.photo)) } }
        for block in face.blocks where (block.type == "image" || block.type == "eyebrow") && isMark(block) {
            add(image(block.image).map { CardPicture.mark($0, icon: block.role == "icon") })
        }
        for block in face.blocks { for side in [block.a, block.b] { add(image(side?.image).map { CardPicture.mark($0, icon: false) }) } }
        for case .books(let books) in blocks {
            for cover in books.compactMap(\.cover) { add(Self.mediaURLs([cover]).first.map(CardPicture.photo)) }
        }
        for (index, url) in images.enumerated() {
            let key = keys.indices.contains(index) ? keys[index] ?? "" : ""
            add(key.hasPrefix("org|") ? .mark(url, icon: false) : .photo(url))
        }
        return pictures
    }

    /// 夹子、一叠卡的封面要一张照片（标志撑不起一整块封面）。
    @MainActor var coverPhoto: URL? {
        realPictures.lazy.compactMap { picture -> URL? in
            if case .photo(let url) = picture { return url }
            return nil
        }.first
    }

    /// 卡上版式里取到的图的条目（「org|…」「page|…」），和 layoutImages 一样只算取到了的、顺序对得上。
    private var layoutAssetKeys: [String?] {
        guard case .object(let fields) = layout, let assets = fields["assets"]?.arrayValue else { return [] }
        return assets.filter { $0["found"] == .bool(true) }.map { $0["key"]?.stringValue }
    }
}

extension ImageStore {
    func hasFailed(_ url: URL) -> Bool {
        if case .failed = state(url) { true } else { false }
    }
}

extension ClayObject {
    /// 按名字能挑的每一件，越具体的在前（guess 只要头一件）；同一屏要换一件不重样的时候往后找。
    static func candidates(_ parts: String?...) -> [ClayObject] {
        let text = KeywordText(parts)
        return table.filter { _, words in text.mentions(any: words) }.map(\.0)
    }
}


/// 行左边 40 的那一栏：照片裁成圆角方块，标志是圆章，物件是贴纸；没有图也占着这一栏，几行的字始终对齐。
/// 图取不到时这一栏空着（不换成物件：换上去的那件可能和别的行重样）。
struct RowPictureView: View {
    let picture: CardPicture?
    var size: CGFloat = HubRowMetrics.glyph

    var body: some View {
        ZStack {
            Color.clear
            switch picture {
            case .photo(let url):
                ImageGate(url: url) {
                    // 网站的配图多是横的、字在左边：靠左裁，留下站名和标题那一截，不是中间半个词。
                    LeadingCrop(url: url)
                        .frame(width: size, height: size)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                        .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                }
            case .mark(let url, let icon):
                ComposedCard.mark(url, icon: icon, size: size)
            case .object(let name):
                NamedClayObjectView(name: name, size: size)
            case nil:
                EmptyView()
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// 铺满一块、靠左裁的图（取到了才有，外面由 ImageGate 管取没取到）。
private struct LeadingCrop: View {
    let url: URL
    @State private var store = ImageStore.shared

    var body: some View {
        Color.clear.overlay(alignment: .leading) {
            if case .loaded(let image) = store.state(url) {
                Image(uiImage: image).resizable().scaledToFill()
            }
        }
        .clipped()
    }
}
