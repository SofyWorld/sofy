import SwiftUI
import SofyWire
import SofyCore

/// 一块积木单独是一个视图：
/// 积木的 switch 有三十几种，卡面在五处 ForEach 里各内联一份，整个卡面的类型和值都极大，详情页（抽屉、导航、滚动、正文、图）
/// 又叠得深，拷贝时把栈用穿了。包成一个小结构体，ForEach 里只拷它，switch 在它自己的 body 里算。
struct ComposedBlock: View {
    let card: ComposedCard
    let block: ComposedLayout.Block

    var body: some View { card.blockContent(block) }
}

extension ComposedCard {
    // MARK: 积木

    func block(_ block: ComposedLayout.Block) -> ComposedBlock {
        ComposedBlock(card: self, block: block)
    }

    @ViewBuilder
    func blockContent(_ block: ComposedLayout.Block) -> some View {
        switch block.type {
        case "image":
            // 标志：一个小圆章，放在顶上那行小字前面（航空公司、银行）。
            if block.role == "logo" || block.role == "icon", let index = block.image, images.indices.contains(index) {
                Self.mark(images[index], icon: block.role == "icon", size: 44)
            }
        case "when":
            if let at { Text(Self.when(at)).font(.eyebrow).foregroundStyle(mute).lineLimit(1).minimumScaleFactor(0.8) }
        case "eyebrow":
            if let text = block.text, let index = block.image, images.indices.contains(index) {
                // 标志和小字一行：航空公司、银行在前，「明天早上 · 东航 MU5101」在后。
                HStack(spacing: 10) {
                    Self.mark(images[index], icon: block.role == "icon", size: 36)
                    Text(text).font(.eyebrow).foregroundStyle(mute).lineLimit(1).minimumScaleFactor(0.8)
                }
                
            } else if let text = block.text { Text(text).font(.eyebrow).foregroundStyle(mute).lineLimit(1).minimumScaleFactor(0.8) }
        case "display":
            if let text = block.text {
                if block.face == "serif" {
                    Text(text).font(.sofySerif(layout.wide ? FaceType.displaySerif.wide : FaceType.displaySerif.square, relativeTo: .title)).foregroundStyle(accent).lineLimit(2).minimumScaleFactor(0.6)
                } else {
                    // 设计稿：宽卡 46、小方卡 38，字长了往下缩，不撑满整张卡；「小时」「分」这种中文单位排小（5 小时 24 分）。
                    Self.numeral(text, size: big(FaceType.display.wide, FaceType.display.square)).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(0.45)
                }
            }
        case "title":
            if bare, let text = block.text {
                // 正文里的图：标题是图的一行结论，和正文的小标题一级，不是卡面的大标题。
                Text(text).sofyText(.headline).fixedSize(horizontal: false, vertical: true)
            } else if quoted, let text = block.text {
                // 引语卡：要记住的那句是主角，事情退到一道细线下面，小一号（设计稿 .tip .t）。
                VStack(alignment: .leading, spacing: Space.inline) {
                    Rectangle().fill(ink.opacity(Fill.hairline)).frame(height: 1)
                    Text(text).font(.faceTitleSmall).foregroundStyle(ink)
                }
                .padding(.top, Space.pair)
            } else if let text = block.text {
                // 有主体时标题退一级：小一号；没有主体时标题就是这张卡的重点。
                // 一行放得下就一行；要折的话先在逗号这种自然的断处折（「RED 进四强，／对手要等八强全打完才定」），
                // 两半各自放得下一行才这么折；不然几行一样长地折，最后一行不剩一个孤字。
                ViewThatFits(in: .horizontal) {
                    styledTitle(titleText(text, mark: block.mark)).fixedSize()
                    if let split = Self.naturalBreak(text) {
                        styledTitle(titleText(split, mark: block.mark)).fixedSize()
                    }
                    styledTitle(titleText(text, mark: block.mark))
                        .fixedSize(horizontal: false, vertical: true)
                        .balancedLines(centered ? .center : .leading)
                }
                .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
            }
        case "body":
            // 说明一律灰：它是注解，不和标题抢。
            if let text = block.text { Text(text).font(.small14).lineSpacing(2).foregroundStyle(mute).multilineTextAlignment(centered ? .center : .leading).frame(maxWidth: centered ? .infinity : nil).lineLimit(full ? nil : 2) }
        case "quote":
            if let text = block.text { Text(text).font(.sofySerif(layout.wide ? FaceType.quote.wide : FaceType.quote.square, relativeTo: .title2)).lineSpacing(4).foregroundStyle(accent).fixedSize(horizontal: false, vertical: true) }
        case "source":
            if let text = block.text { Text(text).font(.small14).foregroundStyle(mute).lineLimit(1) }
        case "code":
            if let text = block.text { Text(text).font(.code(layout.wide ? FaceType.code.wide : FaceType.code.square)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.4) }
        case "facts":
            // 几个事实排成一行字（「T2 航站楼 · 6:35 到机场」），数是墨色半粗，说的是什么是灰色，不占两行。
            // 放不下就折成两行，不截成省略号。
            Self.factLine(block.items ?? [], ink: ink, mute: mute)
                .font(.small14)
                .lineLimit(2)
                .minimumScaleFactor(0.9)
        case "shares":
            ShareBar(parts: (block.items ?? []).map { ShareBar.Part(label: $0.label ?? "", value: $0.n ?? 0, share: $0.v ?? "", note: $0.note) },
                     lead: block.lead ?? 0, whole: block.total.map(Double.init), accent: accent, ink: ink)
        case "bars":
            if bare {
                // 正文里的图：高、柱顶写数、亮的是后端挑的主角（标题点到的、最大的、最近的）。
                DetailBars(bars: (block.items ?? []).suffix(12).map { DetailBars.Bar(label: $0.label ?? "", value: $0.n ?? 0, text: $0.v ?? ($0.n ?? 0).formatted()) },
                           lead: block.lead, accent: accent, ink: ink)
            } else {
                faceBars(block)
            }
        case "cells":
            let total = min(max(block.total ?? 0, 1), 14)
            let done = min(block.done ?? 0, total)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.pair), count: min(total, 7)), spacing: Space.pair) {
                ForEach(0..<total, id: \.self) { index in
                    RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(accent.opacity(index < done ? 1 : Fill.regular)).aspectRatio(1, contentMode: .fit)
                }
            }
            .frame(maxWidth: layout.wide ? 260 : .infinity, alignment: .leading)
        case "meter":
            GeometryReader { box in
                ZStack(alignment: .leading) {
                    Capsule().fill(accent.opacity(Fill.regular))
                    Capsule().fill(accent).frame(width: max(10, box.size.width * min(max(block.value ?? 0, 0), 1)))
                }
            }
            .frame(height: 10)
        case "figures":
            // 几个关键数一格一个（详情里的图）：数是主角，宋体、类型色；说的是什么在下面一行灰字。两列，读起来是一张数据表。
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.card, alignment: .topLeading), GridItem(.flexible(), spacing: Space.card, alignment: .topLeading)], alignment: .leading, spacing: Space.row) {
                ForEach(Array((block.items ?? []).prefix(8).enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 2) {
                        Self.numeral(item.v ?? item.label ?? "", size: FaceType.figure).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(0.6)
                        if item.v != nil, let label = item.label { Text(label).font(.small14).foregroundStyle(mute).fixedSize(horizontal: false, vertical: true) }
                    }
                }
            }
        case "steps" where block.face == "time":
            // 时间线：左边是日子（一栏，按最长的日子定宽，类型色），右边是那天的事；不写 1 2 3，先后由日子自己说。
            Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: Space.row, verticalSpacing: Space.inline) {
                ForEach(Array((block.items ?? []).prefix(full ? 12 : 4).enumerated()), id: \.offset) { _, item in
                    GridRow {
                        Text(item.label ?? "").font(.eyebrow.monospacedDigit()).foregroundStyle(accent).lineLimit(1).fixedSize()
                        Text(item.note ?? "").font(.small14).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        case "steps":
            VStack(alignment: .leading, spacing: Space.inline) {
                ForEach(Array((block.items ?? []).prefix(full ? 12 : 4).enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .center, spacing: Space.inline) {
                        Text("\(index + 1)").font(.small14.monospacedDigit()).foregroundStyle(mute).frame(width: 14, alignment: .leading)
                        itemPicture(item, index: index)
                        itemText(item)
                    }
                }
            }
        case "list":
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array((block.items ?? []).prefix(full ? 12 : 5).enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .center) {
                        if item.image == nil { Circle().fill(mute).frame(width: 4, height: 4) }
                        itemPicture(item, index: index)
                        itemText(item)
                    }
                }
            }
        case "images" where block.face == "fan":
            // 两三张照片歪着叠成一手牌：每张白边、各歪一点、往右错开，最后一张最上面。
            let urls = (block.list ?? []).prefix(3).compactMap { images.indices.contains($0) ? images[$0] : nil }
            if !urls.isEmpty {
                ZStack(alignment: .leading) {
                    ForEach(Array(urls.enumerated()), id: \.offset) { index, url in
                        ImageGate(url: url) {
                            CollageImage(url: url)
                                .frame(width: layout.wide ? 132 : 92, height: layout.wide ? 116 : 84)
                                .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
                                .padding(CardMetrics.dieCut)
                                .background(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous).fill(Color.slip))
                                .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                                .rotationEffect(.degrees([-7, 3, 9][index % 3]))
                                .offset(x: CGFloat(index) * (layout.wide ? 96 : 40), y: CGFloat([4, -4, 6][index % 3]))
                        }
                    }
                }
                .frame(maxWidth: .infinity, minHeight: layout.wide ? 140 : 104, alignment: .leading)
                .padding(.vertical, 4)
            }
        case "images":
            let urls = (block.list ?? []).prefix(4).compactMap { images.indices.contains($0) ? images[$0] : nil }
            if !urls.isEmpty {
                HStack(spacing: Space.inline) {
                    ForEach(Array(urls.enumerated()), id: \.offset) { _, url in
                        // 一排书、海报：竖版封面整张露出来（不裁掉书名），宽卡 120 高、小方卡 80 高。取不到的那本不留空框。
                        ImageGate(url: url) {
                            CollageImage(url: url)
                                .aspectRatio(0.7, contentMode: .fit)
                                .frame(height: layout.wide ? 120 : 80)
                                .clipShape(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                                .pasted(RoundedRectangle(cornerRadius: Radius.slip, style: .continuous))
                        }
                    }
                }
            }
        case "score":
            Scoreboard(a: (block.a?.name ?? "", block.a?.num ?? "", logo(block.a)), b: (block.b?.name ?? "", block.b?.num ?? "", logo(block.b)), status: block.text, ink: ink, accent: accent)
        case "weather":
            let days = (block.items ?? []).prefix(7).compactMap { item in item.n.map { (label: item.label ?? "", high: $0, note: item.note) } }
            if days.count >= 2 { WeatherStrip(days: Array(days), ink: ink, accent: onField ? ink : TaskTone.life.color) }
        case "change" where block.face == "goal":
            // 现在到目标：目标还没到，现在的数照常写（不划掉），目标用虚线框起来、颜色淡一级。
            HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                if let text = block.text { Text(text).font(.eyebrow).foregroundStyle(mute) }
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Self.numeral(block.a?.num ?? "", size: big(FaceType.display.wide, FaceType.display.square)).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(0.5)
                    Image(systemName: "arrow.right").font(.glyph(.regular, weight: .bold)).foregroundStyle(ink.opacity(Fill.faded))
                    Self.numeral(block.b?.num ?? "", size: big(FaceType.display.wide, FaceType.display.square)).foregroundStyle(accent.opacity(Fill.faded)).lineLimit(1).minimumScaleFactor(0.5)
                        .padding(.horizontal, Space.inline)
                        .overlay {
                            RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
                                .stroke(accent.opacity(Fill.faded), style: StrokeStyle(lineWidth: ChartMetrics.line, dash: [Space.pair, Space.pair]))
                        }
                }
            }
        case "change":
            // 变了的事：原来的划掉，现在的写大，前面一行小字说变的是什么（起飞、价格）。
            HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                if let text = block.text { Text(text).font(.eyebrow).foregroundStyle(mute) }
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Text(block.a?.num ?? "").font(.numeral(layout.wide ? FaceType.was.wide : FaceType.was.square)).strikethrough(true, color: ink.opacity(Fill.faded)).foregroundStyle(ink.opacity(Fill.faded))
                    Image(systemName: "arrow.right").font(.glyph(.regular, weight: .bold)).foregroundStyle(ink.opacity(Fill.faded))
                    Self.numeral(block.b?.num ?? "", size: big(FaceType.display.wide, FaceType.display.square)).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(0.5)
                }
            }
        case "act":
            // 要他做的那一下：放在最后，一个箭头加一句。
            // 一行字，前面一个箭头，不做成按钮（按钮会多占一整行）。
            if let text = block.text {
                // 不加粗：类型色（色场上是字色）和箭头已经够显眼。
                Text("→ \(text)").font(.small14).foregroundStyle(ink).lineLimit(2)
            }
        case "media" where block.face == "audio":
            if let link = block.url.flatMap(URL.init(string:)) {
                AudioPlate(url: link, cover: block.image.flatMap { images.indices.contains($0) ? images[$0] : nil }, title: block.text, ink: ink, mute: mute)
            }
        case "media":
            // 一段视频：封面加一个播放的圆，点了在应用里打开原文看（能看的东西就让他直接看）。
            // B 站的封面服务器取不到，块上只给 bvid，封面在手机上取（VideoPlate）。
            let cover = block.image.flatMap { images.indices.contains($0) ? images[$0] : nil }
            let bvid = block.bvid ?? block.url.flatMap(CardForm.Clip.bilibiliID)
            if cover != nil || bvid != nil {
                VideoPlate(cover: cover, bvid: bvid, link: block.url.flatMap(URL.init(string:)), caption: block.text, height: full ? 196 : 150, ink: ink)
            }
        case "map":
            if let text = block.text { PlaceMap(place: text, tint: accent, height: layout.wide ? FaceMetrics.hero.square : 84) }
        case "sky":
            if let sky = Sky.allCases.first(where: { $0.symbol == block.role }) ?? block.text.flatMap({ Sky.read($0) }) {
                WeatherNow(sky: sky, place: block.text, temperature: block.items?.first?.v, line: block.items?.first?.label,
                           height: full ? FaceMetrics.hero.detail : layout.wide ? FaceMetrics.hero.wide : FaceMetrics.hero.square)
            }
        case "qr":
            if let text = block.text { CodeImage(text: text, kind: block.face == "bar" ? .bar : .qr, ink: ink) }
        case "object":
            if let text = block.text {
                NamedClayObjectView(name: text, size: layout.wide ? FaceMetrics.object.wide : FaceMetrics.object.square)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
        case "faceoff":
            // 两方和中间收成一组居中，间距固定：中间只有「vs」时不把两边推到卡边、空出一大块。
            HStack(spacing: Space.card) {
                badge(block.a)
                VStack(spacing: Space.pair) {
                    Text(block.mid ?? "vs").font(.numeral(big(FaceType.faceoff, FaceType.faceoff))).foregroundStyle(accent).lineLimit(1).minimumScaleFactor(0.4)
                    // 钟点下面一行小字（五局三胜）。
                    if let text = block.text { Text(text).font(.eyebrow).foregroundStyle(soft).lineLimit(1).minimumScaleFactor(0.8) }
                }
                // 中间限宽、按比例缩字，不用 fixedSize：长一点的字会把整页撑出屏幕。
                .frame(maxWidth: 132)
                badge(block.b)
            }
            .frame(maxWidth: .infinity)
        case "split":
            HStack(spacing: Space.inline) {
                side(block.a, picked: block.pick == 0)
                side(block.b, picked: block.pick == 1)
            }
        default:
            EmptyView()
        }
    }

    /// 顶上那行小字前的小图：机构标志做圆章，App、游戏的图标本身就是圆角方块，铺满不加白边。
    @ViewBuilder
    static func mark<Fallback: View>(_ url: URL, icon: Bool, size: CGFloat, @ViewBuilder fallback: () -> Fallback = { EmptyView() }) -> some View {
        if icon {
            // 图标取不到就整个不画（以前左上留一块空的灰方块），给了替补就换成替补。
            ImageGate(url: url) {
                CollageImage(url: url)
                    .frame(width: size, height: size)
                    .clipShape(RoundedRectangle(cornerRadius: size * 0.225, style: .continuous))
                    .pasted(RoundedRectangle(cornerRadius: size * 0.225, style: .continuous))
            } fallback: {
                fallback()
            }
        } else {
            SideBadge(name: "", logo: url, size: size)
        }
    }

    /// when 紧跟着 eyebrow 时并成一行小字（「明天早上　八强第一场」，中间空一个全角宽），不叠两行灰字。
    static func merged(_ blocks: [ComposedLayout.Block], at: Date?) -> [ComposedLayout.Block] {
        var out: [ComposedLayout.Block] = []
        for block in blocks {
            if block.type == "eyebrow", let last = out.last, last.type == "when", let at {
                out[out.count - 1] = ComposedLayout.Block(type: "eyebrow", text: [when(at), block.text].compactMap { $0 }.joined(separator: gap), image: out.count >= 2 && isMark(out[out.count - 2]) ? out[out.count - 2].image : nil, role: out.count >= 2 && isMark(out[out.count - 2]) ? out[out.count - 2].role : nil)
                // 标志和这行小字并排（见 eyebrow 的 image），标志那块不再单占一行。
                if out.count >= 2, isMark(out[out.count - 2]) { out.remove(at: out.count - 2) }
            } else if block.type == "eyebrow", let last = out.last, isMark(last) {
                out[out.count - 1] = ComposedLayout.Block(type: "eyebrow", text: block.text, image: last.image, role: last.role)
            } else {
                out.append(block)
            }
        }
        return out
    }

    private static func isMark(_ block: ComposedLayout.Block) -> Bool { block.type == "image" && (block.role == "logo" || block.role == "icon") }

    /// 相对现在说这件事是什么时候：今晚、明天早上、昨晚、周五、11月12日。每一种是一整句，跟着手机的语言（以前写死中文，英文手机上也是「明天早上」）。
    static func when(_ date: Date, now: Date = .now) -> String {
        let calendar = Calendar.current
        let hour = calendar.component(.hour, from: date)
        let morning = hour < 11, evening = hour >= 18
        func part(_ early: String, _ later: String, _ night: String) -> String { morning ? early : evening ? night : later }
        if calendar.isDate(date, inSameDayAs: now) {
            return part(String(localized: "when.thisMorning", defaultValue: "今天早上", comment: "卡面顶上一行：这件事在今天早上"),
                        String(localized: "when.thisAfternoon", defaultValue: "今天下午", comment: "卡面顶上一行：这件事在今天下午"),
                        String(localized: "今晚"))
        }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(date, inSameDayAs: tomorrow) {
            return part(String(localized: "when.tomorrowMorning", defaultValue: "明天早上", comment: "卡面顶上一行：这件事在明天早上"),
                        String(localized: "when.tomorrowAfternoon", defaultValue: "明天下午", comment: "卡面顶上一行：这件事在明天下午"),
                        String(localized: "明晚"))
        }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return part(String(localized: "when.yesterdayMorning", defaultValue: "昨天早上", comment: "卡面顶上一行：这件事在昨天早上"),
                        String(localized: "when.yesterdayAfternoon", defaultValue: "昨天下午", comment: "卡面顶上一行：这件事在昨天下午"),
                        String(localized: "when.lastNight", defaultValue: "昨晚", comment: "卡面顶上一行：这件事在昨天晚上"))
        }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 0
        if days > 1, days < 7 { return date.formatted(.dateTime.weekday(.wide)) }
        return date.formatted(.dateTime.month().day())
    }

    /// 卡面上的柱子：矮、不写数，最后一根（或后端挑的那根）亮。
    func faceBars(_ block: ComposedLayout.Block) -> some View {
        let items = Array((block.items ?? []).suffix(12))
        let top = items.compactMap(\.n).max() ?? 1
        return HStack(alignment: .bottom, spacing: Space.pair) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                VStack(spacing: Space.pair) {
                    RoundedRectangle(cornerRadius: Radius.bar, style: .continuous)
                        .fill(accent.opacity(index == (block.lead ?? items.count - 1) ? 1 : Fill.strong))
                        .frame(height: max(5, 40 * (item.n ?? 0) / max(top, 1)))
                    Text(item.label ?? "").font(.chartLabel).foregroundStyle(mute).lineLimit(1)
                }
            }
        }
        .frame(height: 56, alignment: .bottom)
    }

    func logo(_ side: ComposedLayout.Side?) -> URL? {
        side?.image.flatMap { images.indices.contains($0) ? images[$0] : nil }
    }

    /// 对阵的一方：有标志放标志，没有写名字；这一方自己的数（价格、时长）写在它下面，不摆到中间。
    func badge(_ side: ComposedLayout.Side?) -> some View {
        let logo = side?.image.flatMap { images.indices.contains($0) ? images[$0] : nil }
        return VStack(spacing: Space.pair) {
            SideBadge(name: side?.name ?? "", logo: logo, size: 60)
            if let num = side?.num { Text(num).font(.small14.weight(.semibold)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.7) }
        }
    }

    func side(_ side: ComposedLayout.Side?, picked: Bool) -> some View {
        VStack(alignment: .leading, spacing: Space.pair) {
            // 两样说法并排（「静坐清醒」「深睡 / REM」）：名字写全，放不下折一行，不截成「深睡 / R…」；没有数就不空出一行大字。
            Text(side?.name ?? "").font(.eyebrow).lineLimit(2).minimumScaleFactor(0.8)
            if let num = side?.num { Text(num).font(.numeral(FaceType.side)).lineLimit(1).minimumScaleFactor(0.5) }
            if let note = side?.note { Text(note).font(.small14).opacity(Fill.soft).lineLimit(1) }
        }
        .foregroundStyle(picked ? onAccent : ink)
        .padding(Space.row)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: Radius.media, style: .continuous).fill(picked ? accent : ink.opacity(Fill.subtle)))
    }
}

/// 详情里一段视频：封面加播放的圆，点了在应用里打开原视频。服务器给了封面就用；只给了 B 站的号就在手机上取，
/// 取到下架（稿件不可见）就整块不画，取不到封面时留一块深色底和播放钮，不留空白。
struct VideoPlate: View {
    let cover: URL?
    let bvid: String?
    let link: URL?
    let caption: String?
    let height: CGFloat
    let ink: Color
    @State private var bilibili = BilibiliVideos.shared
    @Environment(\.openURL) private var openURL

    private var shown: URL? {
        if let cover { return cover }
        guard let bvid, case .cover(let fetched) = bilibili.state(bvid) else { return nil }
        return fetched
    }

    var body: some View {
        if let bvid, bilibili.state(bvid) == .gone {
            EmptyView()
        } else {
            VStack(alignment: .leading, spacing: Space.inline) {
                Button {
                    if let link { openURL.inApp(link) }
                } label: {
                    ZStack {
                        Color.inkOnWhite
                        if let shown { CollageImage(url: shown) }
                        Image(systemName: "play.fill")
                            .font(.glyph(.large, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: Control.large, height: Control.large)
                            .background(.black.opacity(Fill.faded), in: Circle())
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: height)
                    .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
                    .contentShape(.rect)
                }
                .buttonStyle(PressableStyle())
                .accessibilityLabel(Text("看视频", comment: "详情里一段视频的封面：点了在应用里打开看"))
                if let caption { Text(caption).font(.small14).foregroundStyle(ink).lineLimit(2) }
            }
            .task(id: bvid) { if cover == nil, let bvid { await bilibili.load(bvid) } }
        }
    }
}
