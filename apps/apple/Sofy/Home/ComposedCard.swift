import SwiftUI
import os
import SofyWire
import SofyLog

struct ComposedCard: View {
    let layout: ComposedLayout
    /// 这张卡后端取到的图（WireCard.layoutImages），image 积木按序号取。
    var images: [URL] = []
    /// 这件事的时间（卡的 at）：when 积木现场按它写「今晚」「明天」「昨晚」，排版里不写死相对时间，卡留几天也不会错。
    var at: Date?
    /// 点开有更多（详情页）：内容太长的在一个高度截住，真被截了才让卡底的字淡进纸里。
    /// 淡出说的是「这里还没完」，和能不能点无关，所以只在真截了的时候出现。
    var opens = false
    /// 这张卡摆在哪：卡自己按它决定装饰的预算、标不标能点（CardPlacement）。
    var placement: CardPlacement = .spread
    /// 卡面内容本来有多高，比截住的高度高才算被截了。
    @State private var naturalHeight: CGFloat = 0
    private var cap: CGFloat? { opens ? (layout.wide ? FaceMetrics.cap.wide : FaceMetrics.cap.square) : nil }
    private var truncated: Bool { cap.map { naturalHeight > $0 + 1 } ?? false }
    private var marked: Bool { opens && placement == .chat }
    var budget: CardPlacement.Budget { placement.budget }
    /// 这张卡实际用哪种纸：对话里一律白纸，色场、黑卡只在陈列里用（一屏只有一处大声，对话里那一处留给卡上的主体）。
    var paperKind: ComposedLayout.Paper {
        switch layout.paper {
        case .field: budget.fieldPaper ? .field : .white
        case .ink: budget.inkPaper ? .ink : .white
        case .white: .white
        }
    }
    /// 票根贴出来了，顶上那行「今天早上」就不再写：同一个时间只说一次。
    private var showsTicket: Bool { budget.ticket && (layout.stickers?.contains { $0.type == "ticket" } ?? false) }
    @Environment(\.openURL) var openURL
    /// 详情里的一块图（card-report 的 plate）：同一套积木，只是条目不截、说明能折行，详情里要看全。
    var full = false
    /// 直接画在正文里：不要纸、不要内边距、不贴贴纸和物件，
    /// 标题是图的一行说明，图和照片四角都圆。像新闻客户端正文里插的图表和视频，不是一张张小卡。
    var bare = false

    var tone: TaskTone { layout.tone }
    var onField: Bool { paperKind == .field || paperKind == .ink }
    var ink: Color { paperKind == .field ? tone.onField : paperKind == .ink ? .white : Color.ink }
    var soft: Color { onField ? ink.opacity(Fill.soft) : ink }
    var mute: Color { onField ? ink.opacity(Fill.soft) : Color.mute }
    /// 白纸上的类型色（深色模式提亮一档，铬黄换墨色）；色场和黑卡上就是字的颜色。
    var accent: Color { onField ? ink : tone.text }
    var onAccent: Color { onField ? (paperKind == .ink ? Color.ink : tone.color) : (tone == .life ? .white : tone.onField) }

    /// 一行事实：值墨色，它是什么灰色；几条之间空一个全角宽，不用「·」拼。
    /// 值是数（6:35、¥38、T2）就数在前（「6:35 到机场」），值是字就说明在前（「价格 一年最低」），读起来都顺。
    static func factLine(_ items: [ComposedLayout.Item], ink: Color, mute: Color) -> Text {
        items.prefix(3).enumerated().reduce(Text("")) { line, entry in
            let (index, item) = entry
            // 不加粗：值用墨色、说明用灰，靠深浅分主次。
            let value = Text(item.v ?? item.label ?? "").foregroundColor(ink)
            let name = item.v != nil ? (item.label ?? "") : ""
            let numeric = item.v?.contains(where: \.isNumber) ?? true
            let pair = name.isEmpty ? value : numeric ? value + Text(" \(name)").foregroundColor(mute) : Text("\(name) ").foregroundColor(mute) + value
            return line + (index > 0 ? Text(Self.gap) : Text("")) + pair
        }
    }

    /// 一行里几样东西之间的空：一个全角宽（em space），会在这里折行。
    static let gap = "\u{2003}"

    /// 有引语的卡：引语是主角，标题和说明退一级。
    var quoted: Bool { layout.blocks.contains { $0.type == "quote" } }

    /// 卡上有自己的主体（大字、对阵、比分、前后、引语、图表、图、地图）：主体是这张卡唯一的重点，标题退一级、小一号。
    /// 没有主体的卡，标题就是重点。一张卡只有一处最大最黑。
    private var hasVisual: Bool {
        layout.blocks.contains { ["display", "faceoff", "score", "change", "quote", "figures", "media", "bars", "cells", "meter", "weather", "sky", "images", "map", "qr"].contains($0.type) } || hero != nil
    }

    /// 卡上的字号就这几档：顶上一行小灰字、主体（唯一的大字，唯一用类型色的）、
    /// 宋体标题一档（横卡 17、方块卡 15）、其余一档 14（墨色或灰）。条目不带说明、不上色，要做的那一下也是墨色。
    static func titleSize(wide: Bool) -> CGFloat { wide ? 17 : 15 }

    /// 标题：宋体；有马克笔的那几个字底下压一道黄（参考稿「灵光 2.0」那种），一张卡最多一处。
    func titleText(_ text: String, mark: String?) -> Text {
        guard budget.marker, let mark, let range = text.range(of: mark) else { return Text(text) }
        var marked = AttributedString(String(text[range]))
        marked.backgroundColor = TaskTone.life.color.opacity(onField ? Fill.soft : Fill.faded)
        if onField { marked.foregroundColor = Color.ink }
        return Text(String(text[..<range.lowerBound])) + Text(marked) + Text(String(text[range.upperBound...]))
    }

    /// 标题的字：宋体、行距、颜色、对齐，一处定。
    func styledTitle(_ text: Text) -> some View {
        text.font(layout.wide ? .faceTitle : .faceTitleSmall)
            .lineSpacing(3).foregroundStyle(ink).multilineTextAlignment(centered ? .center : .leading)
    }

    /// 标题里一个自然的断处（逗号、顿号、冒号、分号）在中间那一段：在它后面换行。断处太靠前或太靠后（两半一长一短）就不用。
    static func naturalBreak(_ text: String) -> String? {
        let marks: Set<Character> = ["，", "、", "：", "；", ",", ":", ";"]
        let characters = Array(text)
        guard characters.count >= 8 else { return nil }
        let middle = characters.count / 2
        // 中间那六成里的断处，两半都至少四个字（英文字母窄，按字数算的「中间」偏不了多少）。
        let candidates = characters.indices.filter { marks.contains(characters[$0]) && $0 >= max(3, characters.count / 5) && $0 <= characters.count * 4 / 5 && characters.count - $0 > 4 }
        guard let at = candidates.min(by: { abs($0 - middle) < abs($1 - middle) }) else { return nil }
        let head = String(characters[...at])
        let tail = String(characters[(at + 1)...]).trimmingCharacters(in: .whitespaces)
        return head + "\n" + tail
    }

    /// 一串大字：数字、钟点用 Archivo Black，夹在中间的中文单位（小时、分、本、天）排小，和设计稿「5小时16分」一样。
    static func numeral(_ text: String, size: CGFloat) -> Text {
        var runs: [(String, Bool)] = []
        for char in text {
            let han = char.unicodeScalars.allSatisfy { (0x4E00...0x9FFF).contains($0.value) || (0x3040...0x30FF).contains($0.value) || (0xAC00...0xD7AF).contains($0.value) }
            if let last = runs.last, last.1 == han { runs[runs.count - 1].0.append(char) } else { runs.append((String(char), han)) }
        }
        return runs.reduce(Text("")) { line, run in
            let piece = run.1
                ? Text(run.0.trimmingCharacters(in: .whitespaces)).font(.numeralUnit(for: size))
                : Text(run.0).font(.numeral(size))
            return line + piece
        }
    }

    /// 有对阵、比分的卡（主角在正中）：标题和说明也居中，和设计稿一样。
    var centered: Bool { layout.blocks.contains { $0.type == "faceoff" || $0.type == "score" } }

    /// 右上角贴着票根、印章或圆章：顶上那行小字让开，没有就不让（小方卡上让了会把字挤成省略号）。
    /// 卡面上排的块（图另画）。
    private var faceBlocks: [ComposedLayout.Block] {
        let shown = layout.blocks.filter { ($0.type != "image" || $0.role == "logo" || $0.role == "icon") && !($0.type == "when" && showsTicket) }
        return Array(Self.merged(shown, at: at).prefix(8))
    }

    /// 宽卡只有一件物件撑着、其余都是字：物件放在字的右边。返回物件名。
    private func besideObject(_ blocks: [ComposedLayout.Block]) -> String? {
        guard layout.wide, hero == nil, thumb == nil, let object = blocks.first(where: { $0.type == "object" })?.text,
              blocks.allSatisfy({ ["eyebrow", "when", "image", "title", "quote", "body", "act", "facts", "source", "object", "display"].contains($0.type) }) else { return nil }
        return object
    }

    /// 能点的胶囊能不能收进内容里（物件下面，或者最后一行字的右边），不单起一行。截住了就不收，免得一起被淡掉。
    private var pillInline: Bool {
        guard marked, !truncated else { return false }
        let blocks = faceBlocks
        if aside(blocks) != nil { return false }
        if besideObject(blocks) != nil { return true }
        return blocks.last.map { ["eyebrow", "when", "title", "quote", "body", "act", "source", "display"].contains($0.type) } ?? false
    }

    /// 对话里能点的卡：一个胶囊，里面只有 ›，不写字。
    /// 读完一张卡眼睛落在右下，顺手就点。
    private var morePill: some View {
        Image(systemName: "chevron.right")
            .font(.glyph(.small, weight: .bold))
            .foregroundStyle(ink)
            .frame(width: FaceMetrics.morePill.width, height: FaceMetrics.morePill.height)
            .background(Capsule().fill(ink.opacity(onField ? Fill.regular : Fill.subtle)))
            .accessibilityHidden(true)
    }

    /// 卡角贴着票根、印章或圆章（这个位置允许贴的那种才算）。
    private var cornerSticker: Bool { cornerStickerSpec != nil }
    var cornerStickerSpec: ComposedLayout.Sticker? {
        layout.stickers?.first { sticker in
            switch sticker.type {
            case "ticket": budget.ticket
            case "stamp": budget.stamp
            case "badge": budget.badge
            default: false
            }
        }
    }

    /// 主角图：放在最上面，铺到白边里（不压字）。小图：在文字左边。序号对不上的图不画。
    /// 陈列里的宽卡，小图是一张横的照片（宽高比 1.3 以上）就当主角图铺满：照片挤在 88 宽的竖框里只剩中间一条；
    /// 一期的主角卡有图就大图打头。
    var hero: URL? { picture(role: "hero") ?? (promotesThumb ? picture(role: "thumb") : nil) }
    private var thumb: URL? { promotesThumb ? nil : picture(role: "thumb") }

    private var promotesThumb: Bool {
        guard layout.wide, placement != .chat, picture(role: "hero") == nil, picture(role: "thumb") != nil else { return false }
        return (ratio(role: "thumb") ?? 0) >= 1.3
    }

    private func ratio(role: String) -> Double? { asset(role: role)?.ratio }

    private func asset(role: String) -> ComposedLayout.Asset? {
        guard let index = layout.blocks.first(where: { $0.type == "image" && ($0.role ?? "hero") == role })?.image,
              let assets = layout.assets, assets.indices.contains(index) else { return nil }
        return assets[index]
    }

    /// 主角图、小图要是一段视频的封面，就是这段视频的网址（promotesThumb 以后小图成了主角图，也跟着走）。
    private var heroVideo: URL? { asset(role: "hero")?.videoURL ?? (promotesThumb ? asset(role: "thumb")?.videoURL : nil) }
    private var thumbVideo: URL? { promotesThumb ? nil : asset(role: "thumb")?.videoURL }

    private func picture(role: String) -> URL? {
        guard let block = layout.blocks.first(where: { $0.type == "image" && ($0.role ?? "hero") == role }),
              let index = block.image, images.indices.contains(index) else { return nil }
        return images[index]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let hero {
                // 取不到整块不占地方（ImageGate），在取的时候先占着位置、排版不跳。
                ImageGate(url: hero, reserve: true) {
                    VideoCover(url: hero, video: heroVideo)
                        // 详情里的图（原文的现场照片、讲到的地方）比卡面上的大一号，照片本身就是信息。
                        .frame(height: full ? FaceMetrics.hero.detail : layout.wide ? FaceMetrics.hero.wide : FaceMetrics.hero.square)
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: Radius.paperInner, bottomLeadingRadius: bare ? Radius.paperInner : 0,
                                                          bottomTrailingRadius: bare ? Radius.paperInner : 0, topTrailingRadius: Radius.paperInner, style: .continuous))
                        .padding([.top, .horizontal], bare ? 0 : CardMetrics.dieCut)
                        .padding(.bottom, bare ? Space.inline : 0)
                }
            }
            HStack(alignment: .top, spacing: Space.row) {
                if let thumb {
                    ImageGate(url: thumb, reserve: true) {
                        VideoCover(url: thumb, video: thumbVideo, small: true)
                            .frame(width: FaceMetrics.thumb.width, height: FaceMetrics.thumb.height)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
                    }
                }
                // 紧凑：块与块之间 8，四周 16。
                let blocks = faceBlocks
                if let split = aside(blocks) {
                    // 宽卡的主体是窄的一块：后面的字挪到它右边，不留一大片空白。
                    VStack(alignment: .leading, spacing: CardMetrics.faceGap) {
                        ForEach(Array(split.head.enumerated()), id: \.offset) { index, block in self.block(block).padding(.trailing, clearance(index)).frame(minHeight: band(index), alignment: .topLeading) }
                        HStack(alignment: .center, spacing: Space.row) {
                            Group {
                                if split.number.type == "change" { narrowChange(split.number) } else { self.block(split.number) }
                            }
                            .fixedSize()
                            VStack(alignment: .leading, spacing: Space.pair) {
                                ForEach(Array(split.rest.enumerated()), id: \.offset) { index, block in self.block(block).padding(.trailing, split.head.isEmpty ? clearance(index) : 0).frame(minHeight: split.head.isEmpty ? band(index) : 0, alignment: .topLeading) }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        ForEach(Array(split.below.enumerated()), id: \.offset) { _, block in self.block(block) }
                    }
                } else if let object = besideObject(blocks) {
                    // 宽卡只有一件物件撑着：物件放在字的右边，不单占一行把卡撑高。
                    // 一句话当主角的（quote）也算：方块在对话里撑成宽卡（chatFace），物件原来排在字下面单占一行，
                    // 撑宽后就掉到右下角、上面空一大块。
                    // 带胶囊时右边一栏比两行字高：字靠上排，不上下居中各空一截。
                    HStack(alignment: pillInline ? .top : .center, spacing: Space.row) {
                        VStack(alignment: .leading, spacing: CardMetrics.faceGap) {
                            ForEach(Array(blocks.filter { $0.type != "object" }.enumerated()), id: \.offset) { index, block in self.block(block).padding(.trailing, clearance(index)).frame(minHeight: band(index), alignment: .topLeading) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        // 能点的胶囊收在物件下面这一栏，不另起一行把卡撑出一条空白。
                        VStack(alignment: .trailing, spacing: 2) {
                            NamedClayObjectView(name: object, size: pillInline ? FaceMetrics.object.square : FaceMetrics.object.wide)
                            if pillInline { morePill }
                        }
                    }
                } else {
                    // 最后一块是字：胶囊放在卡的右下角、和最后一行并排，那块字给它让出一个胶囊加一道缝的宽度，
                    // 字长了就在让出来的地方之前折行，胶囊不会贴着字（「¥2,380，自动还款已开 ›」几乎压上去）。
                    ZStack(alignment: .bottomTrailing) {
                        VStack(alignment: .leading, spacing: CardMetrics.faceGap) {
                            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                                self.block(block).padding(.trailing, pillInline && index == blocks.count - 1 ? max(clearance(index), FaceMetrics.morePill.width + Space.card) : clearance(index)).frame(minHeight: band(index), alignment: .topLeading)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        // 胶囊比一行字高：往下垂一点，和最后一行居中对齐，不顶到上一行的尾巴。
                        if pillInline { morePill.alignmentGuide(.bottom) { $0[.bottom] - (FaceMetrics.morePill.height - 18) / 2 } }
                    }
                }
            }
            .padding(bare ? 0 : CardMetrics.faceInset)
            // 能点开的卡太长就在一个高度截住，真截了才让卡底的字淡进纸里。
            // 用遮罩淡出，不叠一块纸色：实心色、黑卡的纸是渐变的，叠色会看出一块。
            .fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { naturalHeight = $0 }
            .frame(maxHeight: cap, alignment: .top)
            .clipped()
            .mask {
                if truncated {
                    VStack(spacing: 0) {
                        Color.black
                        LinearGradient(colors: [.black, .black.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: 34)
                    }
                } else {
                    Color.black
                }
            }
            if marked, !pillInline {
                // 卡底是图、地图、码这类东西（或者截住了），胶囊放不进内容里，才在下面单起一行。
                morePill
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .padding(.horizontal, CardMetrics.faceInset - 2)
                    .padding(.top, -Space.pair)
                    .padding(.bottom, CardMetrics.faceInset - 2)
            }
        }
        // 方块卡不再定死 196 高（内容少时下半截是空的）：并排的两张一样高，跟着高的那张走（EditionCollage）。
        .frame(maxWidth: .infinity, maxHeight: layout.wide ? nil : .infinity, alignment: .topLeading)
        .background { if !bare { paper } }
        .overlay(alignment: .topTrailing) { if !bare { stickers } }
        .overlay(alignment: cornerSticker ? .bottomTrailing : .topTrailing) { if !bare { clay } }
        .environment(\.inkPalette, InkPalette(primary: ink, secondary: soft, tertiary: mute))
    }

    /// 卡角的黏土物件（后端只在卡上没有真图时给）：卡角已经贴了票根、印章就挪到右下角。
    /// 陈列里探出卡边一点、歪一点；对话里待在卡里、不歪，而且卡上已经有主体（大字、图、对阵）时不放：一张卡只有一处强调。
    @ViewBuilder
    private var clay: some View {
        // 右下角要留给 ›：卡角也贴着东西时就不放物件了。
        if showsClay, let name = layout.stickers?.first(where: { $0.type == "clay" })?.text {
            let size: CGFloat = layout.wide ? FaceMetrics.object.wide : FaceMetrics.object.square
            NamedClayObjectView(name: name, size: budget.clayBreakout ? size : FaceMetrics.object.square)
                .rotationEffect(.degrees(budget.clayBreakout ? (cornerSticker ? -8 : 8) : 0))
                // 整件都在卡里：上下不出卡（上面可能是别的卡、标签栏），右边也不探出去——左滑收起那一层会把探出去的一截裁掉
                //（引语卡的鞋子被卡的右边缘切掉一块）。陈列里歪一点，对话里摆正。
                .offset(x: -Space.inline, y: cornerSticker ? -Space.inline : Space.inline)
                .accessibilityHidden(true)
        }
    }

    /// 宽卡的主体是窄的一块（一个大字、前后对比、条码）：主体上面的照常排，主体后面的几行字挪到主体右边，
    /// 不让一行短字各占一整行、右边空一半。主体后面没有字、
    /// 或者还有别的图表，就不拆。
    private func aside(_ blocks: [ComposedLayout.Block]) -> (head: [ComposedLayout.Block], number: ComposedLayout.Block, rest: [ComposedLayout.Block], below: [ComposedLayout.Block])? {
        guard layout.wide, hero == nil, thumb == nil,
              // 宋体的大字是一句话，不是窄的一块：挪到旁边要 fixedSize 撑成一整行，和右栏互相挤，排版算不完。
              let at = blocks.firstIndex(where: { Self.compact.contains($0.type) && $0.face != "serif" }) else { return nil }
        let head = Array(blocks[..<at]), rest = Array(blocks[(at + 1)...])
        guard !rest.isEmpty,
              head.allSatisfy({ ["eyebrow", "when", "image", "title", "body"].contains($0.type) }),
              rest.allSatisfy({ ["title", "body", "act", "facts", "source", "object"].contains($0.type) }) else { return nil }
        // 右边那栏只放短的几行（短标题、要做的事、事实、一句说明）；长标题挤进去会断成三四行，放回大字上面占一整行。
        // 大字已经是看得见的东西，物件不再挤进右边那栏。
        // 事实行、出处也不进窄栏（三条事实挤在里面会被截成「01…」），放到下面占一整行。
        let long = rest.filter { $0.type == "title" && ($0.text?.count ?? 0) > 8 }
        let below = rest.filter { $0.type == "facts" || $0.type == "source" }
        let beside = rest.filter { $0.type != "object" && $0.type != "facts" && $0.type != "source" && !($0.type == "title" && ($0.text?.count ?? 0) > 8) }
        guard !beside.isEmpty else { return nil }
        return (head + long, blocks[at], beside, below)
    }

    private static let compact: Set<String> = ["display", "change", "qr"]

    /// 前后对比放在字旁边时竖着排：上面一行小字和划掉的原来的，下面写大现在的，占的宽度只有一半。
    private func narrowChange(_ block: ComposedLayout.Block) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if let text = block.text { Text(text).font(.eyebrow).foregroundStyle(mute) }
                Text(block.a?.num ?? "").font(.numeral(FaceType.was.square)).strikethrough(true, color: ink.opacity(Fill.faded)).foregroundStyle(ink.opacity(Fill.faded))
            }
            Self.numeral(block.b?.num ?? "", size: big(FaceType.display.wide, FaceType.display.square)).foregroundStyle(accent).lineLimit(1)
        }
    }

    /// 右上角贴着票根、印章、圆章时，卡上第一行（不管是小字、标题还是大字旁边那栏）让开贴纸；
    /// 右上角是黏土物件时，头两行让开物件（物件待在卡里以后会压住标题的尾巴）。
    private func clearance(_ index: Int) -> CGFloat {
        if cornerSticker {
            // 票根 100 宽、往外探 8，转了 7 度：宽卡让 86。
            return index == 0 ? (layout.wide ? 86 : 52) : 0
        }
        guard index < 2, showsClay else { return 0 }
        let size = budget.clayBreakout ? (layout.wide ? FaceMetrics.object.wide : FaceMetrics.object.square) : FaceMetrics.object.square
        // 物件离纸边 8，字离纸边 17：字让出物件的宽，减掉两边已经隔开的那 9。
        return size + Space.inline - CardMetrics.faceInset + Space.pair
    }

    /// 宽卡右上角贴着票根时，第一块撑到票根那么高：票根待在卡里以后，下面的对阵、大字不再钻到票根底下（顶带，layout.md 3.1）。
    private func band(_ index: Int) -> CGFloat {
        guard index == 0, layout.wide, cornerStickerSpec?.type == "ticket" else { return 0 }
        return FaceMetrics.ticketBand
    }

    /// 卡角的黏土物件这次画不画（见 clay）。
    private var showsClay: Bool {
        layout.stickers?.contains(where: { $0.type == "clay" }) == true && !(cornerSticker && marked) && (budget.clayBreakout || !hasVisual)
    }

    /// 清单、步骤里一条配的小图：方的、白边、歪一点，像贴在本子上的小照片。
    @ViewBuilder
    func itemPicture(_ item: ComposedLayout.Item, index: Int) -> some View {
        if let at = item.image, images.indices.contains(at) {
            let side = full ? FaceMetrics.itemPicture.detail : FaceMetrics.itemPicture.face
            ImageGate(url: images[at]) {
                CollageImage(url: images[at])
                    .frame(width: side, height: side)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                    .padding(2)
                    .background(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).fill(Color.slip))
                    .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                    .rotationEffect(.degrees(index % 2 == 0 ? -4 : 3))
            }
        }
    }
    /// 大字的档：一期的主角卡已经没了，卡面都用安静的一档。
    /// 大字的档：一期的主角最大，别的卡小一档。
    func big(_ wide: CGFloat, _ square: CGFloat) -> CGFloat {
        (layout.wide ? wide : square) * FaceType.quiet
    }

    /// 清单、步骤的一条：卡面上名字和说明一行（说明紧跟名字读，不甩到最右边）；详情里的图说明另起一行，能折行，读得全。
    @ViewBuilder
    func itemText(_ item: ComposedLayout.Item) -> some View {
        if full {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.label ?? "").font(.small14).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
                if let note = item.note { Text(note).font(.small14).foregroundStyle(mute).fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            Text(item.label ?? "").font(.small14).foregroundStyle(ink).lineLimit(1)
            if let note = item.note { Text(note).font(.small14).foregroundStyle(mute).lineLimit(1) }
        }
    }
}
