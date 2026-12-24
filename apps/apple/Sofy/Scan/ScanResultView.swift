import SwiftUI
import UIKit

/// 识别结果：译文盖在照片上原来那行字的位置，纸色卡片从下面升上来。菜单的菜名能点：
/// 点了照片上那行变成墨色，卡片换成这道菜是什么、什么味道、怎么跟服务员说；「要这道」记进点单，最后一起给服务员看。
struct ScanResultView: View {
    let image: UIImage
    let lines: [ScanLine]
    let result: ScanResult
    /// 照片上是手机自带翻译的译文，Sofy 还在查每道菜。
    var pending = false
    let onClose: () -> Void
    let onRetake: () -> Void

    /// 每行译文最后盖在哪、用什么底色。叠在一起的行只留一条。
    @State private var placements: [String: Placement] = [:]
    @State private var showsOriginal = false
    @State private var selected: String?
    @State private var ordered: [String] = []
    /// 点过（或者先在后台查好）的菜：价格、说明、提醒。
    @State private var infos: [String: ScanDishInfo] = [:]
    @State private var looking: Set<String> = []
    @State private var waiter: WaiterCard?
    @State private var appeared = false
    /// 结果出来时从上往下扫一遍，扫到哪行哪行的译文就出来（和识别相机原型一样）。
    @State private var swept = false

    struct Placement: Equatable {
        /// 照片上占的地方，按照片宽高归一化，用来判断叠没叠。
        let rect: CGRect
        let colors: InkAndPaper
        let shape: LineShape?
    }

    private var boxes: [String: CGRect] { Dictionary(lines.map { ($0.id, $0.rect) }, uniquingKeysWith: { first, _ in first }) }
    private var shapes: [String: LineShape] { Dictionary(lines.compactMap { line in line.shape.map { (line.id, $0) } }, uniquingKeysWith: { first, _ in first }) }
    /// 正文行高的中位数（像素）：字号按它统一，不让每行忽大忽小。
    private var bodyThickness: CGFloat {
        let heights = placements.values.compactMap { $0.shape?.thickness }.sorted()
        return heights.isEmpty ? 20 : heights[heights.count / 2]
    }
    /// 菜就是被标成菜名的那几行（一行一道，id 就是行的 id）；点了查回来的信息并进去。
    private var menuDishes: [ScanDish] {
        let originals = Dictionary(lines.map { ($0.id, $0.text) }, uniquingKeysWith: { first, _ in first })
        return result.lines.filter { $0.role == .dish }.map { line in
            let info = infos[line.id]
            return ScanDish(id: line.id, name: info?.name ?? line.text, original: originals[line.id] ?? line.text, price: info?.price, priceLocal: info?.priceLocal,
                            caution: info?.caution, description: info?.description, tastes: info?.tastes, order: info?.order)
        }
    }
    private var dishes: [String: ScanDish] { Dictionary(menuDishes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }) }

    var body: some View {
        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                ScanTopBar(onClose: onClose) {
                    if !result.lines.isEmpty { originalToggle }
                }
                ScrollViewReader { proxy in
                    ScrollView(showsIndicators: false) {
                        photo.padding(.horizontal, PageLayout.margin).padding(.bottom, 360)
                    }
                    .onChange(of: selected) { _, dishId in
                        guard let dishId else { return }
                        withAnimation(Motion.glide) { proxy.scrollTo(dishId, anchor: UnitPoint(x: 0.5, y: 0.22)) }
                    }
                }
            }
            panel
        }
        .overlay {
            if let waiter {
                WaiterView(card: waiter) { withAnimation(Motion.fade) { self.waiter = nil } }
                    .transition(.opacity)
            }
        }
        .task(id: pending) {
            // 整份译文到了，先在后台把头三道菜查好，他点的时候就是现成的。
            guard !pending else { return }
            for dish in menuDishes.prefix(3) { lookUp(dish.id) }
        }
        .task(id: result.lines.map(\.id)) {
            guard let cgImage = image.cgImage else { return }
            // 译文是一行行流进来的：只给新来的行找位置，已经盖上的不动。
            let wordy = Set(lines.filter { line in line.text.unicodeScalars.contains { CharacterSet.letters.contains($0) } }.map(\.id))
            placements = Self.place(result.lines, boxes: boxes, shapes: shapes, wordy: wordy, image: cgImage, existing: placements)
            if !appeared {
                withAnimation(Motion.scanAppear) { appeared = true }
                withAnimation(Motion.scanSweepOnce) { swept = true }
            }
        }
    }

    /// 从上往下排：和已经放下的行叠得多就不放，免得一摞译文压在一起。
    static func place(_ results: [ScanLineResult], boxes: [String: CGRect], shapes: [String: LineShape], wordy: Set<String>, image: CGImage, existing: [String: Placement]) -> [String: Placement] {
        var placed = existing
        var taken = existing.values.map(\.rect)
        // 原文里一个字母、文字都没有的（价格、编号）不盖：模型偶尔会把它们原样"翻"一遍，盖上去反而把 ¥ 识错的样子露出来。
        let fresh = results.filter { placed[$0.id] == nil && wordy.contains($0.id) }.compactMap { line in boxes[line.id].map { (line, $0) } }.sorted { $0.1.minY < $1.1.minY }
        for (line, box) in fresh {
            let rect = box.insetBy(dx: -box.height * 0.2, dy: -box.height * 0.05)
            let crowded = taken.contains { other in
                let overlap = rect.intersection(other)
                guard !overlap.isNull else { return false }
                return overlap.width * overlap.height > 0.3 * min(rect.width * rect.height, other.width * other.height)
            }
            if crowded { continue }
            taken.append(rect)
            placed[line.id] = Placement(rect: rect, colors: PaperTone.inkAndPaper(image, around: box), shape: shapes[line.id])
        }
        return placed
    }

    // MARK: 照片和盖在上面的译文

    private var photo: some View {
        Image(uiImage: image)
            .resizable()
            .scaledToFit()
            .overlay {
                GeometryReader { geometry in
                    ZStack(alignment: .topLeading) {
                        ForEach(result.lines, id: \.id) { line in
                            if let placement = placements[line.id] {
                                overlayRow(line, placement: placement, in: geometry.size)
                            }
                        }
                    }
                    .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
                    LinearGradient(colors: [.clear, Color(red: 1, green: 0.97, blue: 0.89).opacity(0.22), Color.white.opacity(0.85), .clear], startPoint: .top, endPoint: .bottom)
                        .frame(height: geometry.size.height * 0.14)
                        .offset(y: swept ? geometry.size.height : -geometry.size.height * 0.14)
                        .opacity(swept ? 0 : 1)
                        .blendMode(.screen)
                        .allowsHitTesting(false)
                }
            }
            .clipShape(.rect(cornerRadius: Radius.card))
    }

    @ViewBuilder
    private func overlayRow(_ line: ScanLineResult, placement: Placement, in size: CGSize) -> some View {
        let dish = dishes[line.id]
        let isSelected = dish != nil && dish?.id == selected
        let scale = size.width / max(image.size.width, 1)
        // 没有朝向信息时（不该发生）退回到外接框。
        let shape = placement.shape ?? LineShape(center: CGPoint(x: placement.rect.midX * image.size.width, y: placement.rect.midY * image.size.height),
                                                  length: placement.rect.width * image.size.width, thickness: placement.rect.height * image.size.height * 0.8, angle: 0)
        let row = OverlayRow(text: line.text, heading: line.role == .heading, tappable: dish != nil, shape: shape, bodyThickness: bodyThickness, scale: scale,
                             colors: placement.colors, selected: isSelected, caution: dish?.caution != nil)
            .opacity(appeared && (!showsOriginal || isSelected) ? 1 : 0)
            .animation(Motion.scanLabelIn.delay(appeared && !showsOriginal ? 0.1 + placement.rect.minY * 0.75 : 0), value: appeared)
            .animation(Motion.toggle, value: showsOriginal)
            .id(line.id)
        let center = CGPoint(x: shape.center.x * scale, y: shape.center.y * scale)
        if let dish {
            Button { select(dish.id) } label: { row }
                .buttonStyle(.plain)
                .accessibilityLabel(dish.name)
                .position(center)
        } else {
            row.allowsHitTesting(false)
                .position(center)
        }
    }

    private var originalToggle: some View {
        HStack(spacing: 0) {
            ForEach([false, true], id: \.self) { original in
                Button(original ? String(localized: "原文", comment: "拍照翻译：切到照片原来的字") : String(localized: "译文", comment: "拍照翻译：切到翻译后的字")) { withAnimation(Motion.toggle) { showsOriginal = original } }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(showsOriginal == original ? Color(white: 0.07) : Color(white: 1, opacity: 0.6))
                    .padding(.horizontal, Space.row)
                    .frame(height: Control.chip - 4)
                    .background(showsOriginal == original ? Color(white: 0.95) : .clear, in: .capsule)
            }
        }
        // 外圈让 2，整个切换正好是小胶囊的 32 高。
        .padding(2)
        .background(Color(white: 1, opacity: 0.14), in: .capsule)
        .padding(.trailing, Space.inline)
    }

    // MARK: 下面的卡片

    @ViewBuilder
    private var panel: some View {
        Group {
            if let selected, let index = menuDishes.firstIndex(where: { $0.id == selected }) {
                DishPanel(dish: menuDishes[index], index: index, count: menuDishes.count, ordered: ordered.contains(selected), looking: looking.contains(selected),
                          onRetry: { lookUp(selected) },
                          onToggleOrder: { toggleOrder(selected) },
                          onShow: { show(menuDishes[index]) },
                          onStep: { step in select(menuDishes[index + step].id) },
                          onClose: { withAnimation(Motion.expand) { self.selected = nil } })
                    .id(selected)
                    .transition(.asymmetric(insertion: .move(edge: .bottom), removal: .opacity))
            } else {
                SummaryPanel(result: result, dishCount: menuDishes.count, pending: pending, orderedCount: ordered.count, onShowOrder: showOrder, onRetake: onRetake)
                    .transition(.move(edge: .bottom))
            }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 8)
    }

    private func select(_ dishId: String) {
        withAnimation(Motion.expand) { selected = dishId }
        lookUp(dishId)
        // 顺手把下一道也查好，翻到下一道时不用等。
        if let index = menuDishes.firstIndex(where: { $0.id == dishId }), index + 1 < menuDishes.count { lookUp(menuDishes[index + 1].id) }
    }

    /// 查一道菜：同一道只查一次。附近几行原文（价格、配料）一起带上，让模型配对。
    private func lookUp(_ dishId: String) {
        guard infos[dishId] == nil, !looking.contains(dishId), let line = lines.first(where: { $0.id == dishId }),
              let translated = result.lines.first(where: { $0.id == dishId })?.text else { return }
        looking.insert(dishId)
        let context = Self.neighbours(of: line, in: lines)
        Task {
            let info = await ScanClient.lookupDish(original: line.text, translated: translated, context: context)
            looking.remove(dishId)
            if let info { withAnimation(Motion.fade) { infos[dishId] = info } }
        }
    }

    /// 这道菜附近的原文：同一行右边的（多半是价格），和下面一两行（多半是配料）。
    static func neighbours(of dish: ScanLine, in lines: [ScanLine]) -> [String] {
        let box = dish.rect
        var sameRow: [String] = [], below: [String] = []
        for line in lines where line.id != dish.id {
            let other = line.rect
            let dy = other.midY - box.midY
            let sameColumn = other.minX >= box.minX - 0.05 && other.minX <= box.maxX + 0.45
            if abs(dy) < box.height * 0.7, other.minX > box.minX { sameRow.append("同一行右边：\(line.text)") }
            else if dy > 0, dy < box.height * 3, sameColumn { below.append("下面：\(line.text)") }
        }
        return Array((sameRow + below).prefix(8))
    }

    private func toggleOrder(_ dishId: String) {
        withAnimation(Motion.snap) {
            if let index = ordered.firstIndex(of: dishId) { ordered.remove(at: index) } else { ordered.append(dishId) }
        }
    }

    private func show(_ dish: ScanDish) {
        withAnimation(Motion.fade) {
            waiter = WaiterCard(heading: dish.order ?? dish.original, items: [], footnote: "\(dish.name)（\(dish.original)）")
        }
    }

    private func showOrder() {
        let items = ordered.compactMap { dishes[$0] }.map { WaiterCard.Item(big: $0.original, small: $0.name) }
        withAnimation(Motion.fade) {
            waiter = WaiterCard(heading: result.orderTitle ?? "I'd like to order:", items: items, footnote: nil)
        }
    }
}

// MARK: 照片上的一行译文

/// 一行译文，照原文的样子印回去：底是那一行左中右三段的纸色渐变，边缘柔和地化开；字用原文的墨色、差不多的字号，跟着原文一起斜。
private struct OverlayRow: View {
    let text: String
    let heading: Bool
    let tappable: Bool
    let shape: LineShape
    let bodyThickness: CGFloat
    let scale: CGFloat
    let colors: InkAndPaper
    let selected: Bool
    let caution: Bool

    var body: some View {
        let thickness = shape.thickness * scale
        // 标题（比正文高很多）用自己的高度，其余统一用正文的字号；都不超过自己那一行。
        let reference = heading || shape.thickness > bodyThickness * 1.4 ? shape.thickness : min(shape.thickness, bodyThickness)
        let fontSize = max(7, reference * scale * 0.86)
        let pad = thickness * 0.3
        let ink: Color = selected ? Color(red: 0.96, green: 0.94, blue: 0.9) : Color(uiColor: colors.ink)
        let paper = colors.paper.map { Color(uiColor: $0) }
        HStack(spacing: fontSize * 0.3) {
            Text(text)
                .font(.sofySerif(fontSize))
                .underline(tappable && !selected, pattern: .dot, color: ink.opacity(Fill.dottedUnderline))
                .lineLimit(1)
                .minimumScaleFactor(0.45)
            if caution {
                Circle().fill(Color(red: 0.84, green: 0.24, blue: 0.14)).frame(width: fontSize * 0.36, height: fontSize * 0.36)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, pad)
        .frame(width: max(shape.length * scale, Self.estimatedWidth(text, fontSize: fontSize)) + pad * 2, height: thickness * 1.35)
        .background {
            if selected {
                RoundedRectangle(cornerRadius: thickness * 0.25).fill(Color.scanOverlayInk)
                    .shadow(color: .black.opacity(0.45), radius: thickness * 0.5)
            } else {
                RoundedRectangle(cornerRadius: thickness * 0.3)
                    .fill(LinearGradient(colors: paper, startPoint: .leading, endPoint: .trailing))
                    .shadow(color: paper[1], radius: thickness * 0.3)
                    .shadow(color: paper[1], radius: thickness * 0.15)
            }
        }
        .scaleEffect(selected ? 1.04 : 1)
        .rotationEffect(.radians(shape.angle))
        .contentShape(.rect)
    }

    /// 译文比原文长时（英文短、中文长，或者反过来）让底变宽一点，字就不用缩得看不清。中文按一个字宽，其余按半个。
    static func estimatedWidth(_ text: String, fontSize: CGFloat) -> CGFloat {
        text.unicodeScalars.reduce(0) { width, scalar in width + (scalar.value > 0x2E80 ? fontSize : fontSize * 0.55) }
    }
}

// MARK: 卡片

private struct PanelSurface<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Capsule().fill(Color.scanTrack).frame(width: 38, height: 5).frame(maxWidth: .infinity).padding(.top, Space.inline).padding(.bottom, Space.row)
            content
        }
        .padding(.horizontal, Space.card)
        .padding(.bottom, Space.card)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.scanPaper, in: .rect(cornerRadius: Radius.card))
        .foregroundStyle(Color.scanFg)
        .shadow(color: .black.opacity(0.35), radius: 24, y: 12)
    }
}

private struct SummaryPanel: View {
    let result: ScanResult
    let dishCount: Int
    let pending: Bool
    let orderedCount: Int
    let onShowOrder: () -> Void
    let onRetake: () -> Void

    var body: some View {
        PanelSurface {
            HStack(spacing: Space.inline) {
                if pending {
                    ProgressView().controlSize(.mini)
                } else {
                    Circle().fill(Color.scanGood).frame(width: 8, height: 8)
                }
                Text(pending ? String(localized: "手机已经翻好了") : sceneLabel).font(.footnote.weight(.semibold))
            }
            Text(result.title)
                .font(.scanTitle)
                .padding(.top, Space.row)
            if !result.summary.isEmpty {
                Text(result.summary)
                    .font(.subheadline)
                    .foregroundStyle(Color.scanSoft)
                    .lineSpacing(3)
                    .padding(.top, Space.pair)
            }
            if result.scene == .menu {
                Text("点菜名看是什么、什么味道")
                    .font(.footnote)
                    .foregroundStyle(Color.scanSoft)
                    .padding(.top, Space.row)
            }
            HStack(spacing: Space.inline) {
                if orderedCount > 0 {
                    Button(action: onShowOrder) {
                        Label("点好了 \(orderedCount) 道，给服务员看", systemImage: "hand.raised")
                    }
                    .buttonStyle(ScanButtonStyle(primary: true))
                }
                Button("再拍一张", action: onRetake)
                    .buttonStyle(ScanButtonStyle(primary: orderedCount == 0 && result.scene != .menu))
            }
            .padding(.top, Space.card)
        }
    }

    private var sceneLabel: String {
        switch result.scene {
        case .menu: String(localized: "菜单上有 \(dishCount) 道菜")
        case .text: String(localized: "外文", comment: "拍照翻译：拍到的是一段外文")
        case .other: String(localized: "照片", comment: "拍照翻译：拍到的不是菜单也不是文字")
        }
    }
}

private struct DishPanel: View {
    let dish: ScanDish
    let index: Int
    let count: Int
    let ordered: Bool
    let looking: Bool
    let onRetry: () -> Void
    let onToggleOrder: () -> Void
    let onShow: () -> Void
    let onStep: (Int) -> Void
    let onClose: () -> Void

    var body: some View {
        PanelSurface {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 0) {
                    Text("第 \(index + 1) 道 / 共 \(count) 道").font(.caption.weight(.semibold)).foregroundStyle(Color.scanSoft)
                    Text(dish.name).font(.dishName).padding(.top, Space.pair)
                    Text(dish.original).font(.dishOriginal).foregroundStyle(Color.scanSoft).padding(.top, Space.pair)
                    if let price = dish.price {
                        HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                            Text(price).font(.dishPrice)
                            if let local = dish.priceLocal { Text(local).font(.footnote).foregroundStyle(Color.scanSoft) }
                        }
                        .padding(.top, Space.inline)
                    }
                }
                Spacer(minLength: Space.row)
                Button(action: onClose) {
                    Image(systemName: "xmark").font(.scanCloseGlyph).frame(width: Control.chip, height: Control.chip).background(Color.scanChip, in: .circle)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "scan.dish.collapse", defaultValue: "收起", comment: "拍照翻译：收起菜品详情卡"))
            }
            if let description = dish.description {
                Text(description)
                    .font(.subheadline)
                    .foregroundStyle(Color.scanSoft)
                    .lineSpacing(3)
                    .padding(.top, Space.row)
            } else if looking {
                HStack(spacing: Space.inline) {
                    ProgressView().controlSize(.small)
                    Text("正在查这道菜").font(.subheadline).foregroundStyle(Color.scanSoft)
                }
                .padding(.top, Space.row)
            } else {
                Button(action: onRetry) {
                    Label("没查到这道菜，点一下再查", systemImage: "arrow.clockwise")
                }
                .font(.subheadline)
                .foregroundStyle(Color.scanSoft)
                .buttonStyle(.plain)
                .padding(.top, Space.row)
            }
            if let tastes = dish.tastes, !tastes.isEmpty {
                HStack(spacing: Space.inline) {
                    ForEach(tastes, id: \.self) { taste in
                        Text(taste).font(.footnote.weight(.semibold)).padding(.horizontal, Space.row).frame(height: Control.chip).background(Color.scanChip, in: .capsule)
                    }
                }
                .padding(.top, Space.row)
            }
            if let caution = dish.caution {
                HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                    Circle().fill(Color.scanWarn).frame(width: 8, height: 8)
                    Text(caution).font(.subheadline.weight(.semibold))
                }
                .padding(.top, Space.row)
            }
            HStack(spacing: Space.row) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("点这道菜可以说").font(.caption).foregroundStyle(Color.scanSoft)
                    Text(dish.order ?? dish.original).font(.callout.weight(.semibold))
                }
                Spacer(minLength: 0)
                Button("给服务员看", action: onShow)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.scanPaper)
                    .padding(.horizontal, Space.row)
                    .frame(height: Control.chip)
                    .background(Color.scanFg, in: .capsule)
            }
            // 嵌在卡片里的一块：内边距 12、圆角 12。
            .padding(Space.row)
            .background(Color.scanChip, in: .rect(cornerRadius: Radius.inset))
            .padding(.top, Space.row)
            HStack {
                Button { onStep(-1) } label: { Label("上一道", systemImage: "chevron.left") }
                    .disabled(index == 0)
                Spacer()
                Button(action: onToggleOrder) {
                    Label(ordered ? String(localized: "已点", comment: "拍照点菜：这道菜已加入") : String(localized: "要这道", comment: "拍照点菜：把这道菜加入"), systemImage: ordered ? "checkmark" : "plus")
                }
                .buttonStyle(ScanButtonStyle(primary: !ordered, done: ordered))
                Spacer()
                Button { onStep(1) } label: { Label("下一道", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                    .disabled(index == count - 1)
            }
            .font(.subheadline.weight(.semibold))
            .buttonStyle(.plain)
            .padding(.top, Space.card)
        }
        .gesture(
            DragGesture(minimumDistance: 30).onEnded { value in
                let dx = value.translation.width
                guard abs(dx) > 50, abs(dx) > abs(value.translation.height) * 1.4 else { return }
                if dx < 0, index < count - 1 { onStep(1) }
                if dx > 0, index > 0 { onStep(-1) }
            }
        )
    }
}

private struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: Space.inline) { configuration.title; configuration.icon }
    }
}

private struct ScanButtonStyle: ButtonStyle {
    var primary: Bool
    var done = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(done ? Color.white : primary ? Color.scanPaper : Color.scanFg)
            .padding(.horizontal, Space.card)
            .frame(height: Control.button)
            .background(done ? Color.scanGood : primary ? Color.scanFg : Color.scanChip, in: .capsule)
            .opacity(configuration.isPressed ? 0.75 : 1)
    }
}

// MARK: 给服务员看

struct WaiterCard: Equatable {
    struct Item: Equatable { let big: String; let small: String }
    let heading: String
    let items: [Item]
    let footnote: String?
}

private struct WaiterView: View {
    let card: WaiterCard
    let onClose: () -> Void

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.scanPaper.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text("把手机给服务员看").font(.subheadline).foregroundStyle(Color.scanSoft)
                    Text(card.heading)
                        .font(.waiterHeading(alone: card.items.isEmpty))
                        .padding(.top, Space.row)
                    ForEach(Array(card.items.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: Space.pair) {
                            Text(item.big).font(.waiterItem)
                            Text(item.small).font(.callout).foregroundStyle(Color.scanSoft)
                        }
                        .padding(.vertical, Space.row)
                        .overlay(alignment: .top) { Rectangle().fill(Color.scanTrack).frame(height: 1) }
                    }
                    .padding(.top, Space.inline)
                    if let footnote = card.footnote {
                        Text(footnote).font(.callout).foregroundStyle(Color.scanSoft).padding(.top, Space.card)
                    }
                }
                .foregroundStyle(Color.scanFg)
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, 90)
                .padding(.bottom, Space.page)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Button(action: onClose) {
                Image(systemName: "xmark").font(.waiterCloseGlyph).foregroundStyle(Color.scanFg)
                    .frame(width: 36, height: 36).background(Color.scanChip, in: .circle)
            }
            .padding(Space.card)
            .accessibilityLabel(Text("关闭", comment: "给服务员看的整页上的关闭按钮"))
        }
    }
}

// MARK: 颜色

/// 识别页自己的几种颜色，和识别相机原型一致：纸色的卡、两级灰、提醒用的红、做完的绿。
extension Color {
    static let scanPaper = Color(light: 0xF5F4F0, dark: 0x1A1A19)
    static let scanFg = Color(light: 0x121211, dark: 0xEEEEEA)
    static let scanSoft = Color(light: 0x6A6B66, dark: 0x9C9D97)
    static let scanChip = Color(light: 0xEAE9E4, dark: 0x2A2A28)
    static let scanTrack = Color(light: 0xD3D2CD, dark: 0x3A3A37)
    static let scanWarn = Color(light: 0xE0432A, dark: 0xFF6B52)
    static let scanGood = Color(light: 0x1B7446, dark: 0x62C98E)
    /// 盖在照片上的字：印在纸上的墨色，深浅模式都一样（照片本身不变色）。
    static let scanOverlayInk = Color(red: 0.137, green: 0.118, blue: 0.102)
}
