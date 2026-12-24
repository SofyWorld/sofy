import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif
import WebKit
import os
import SofyWire
import SofyCore
import SofyLog

/// Sofy 排的一张卡（卡片 1.6）：通用卡片容器。
///
/// 版面是模型按模板库写的（spec），清洗、绘制、量尺寸都交给设计系统的那套引擎（Sofy.clean / render / finish），
/// 在一个透明的 WKWebView 里跑，用同一份代码、同一个排版引擎。引擎和模板库从后端 /cards/runtime 取，
/// 存在本机，模板库更新了不用发新版 App。可玩的部分引擎放在沙盒 iframe 里（不能联网、不能弹窗）。
///
/// 卡按 360pt 设计（内容区 296）。网页宽 400（左右各留 20 给贴纸和投影），按实际宽度等比缩放：393 的屏上卡宽 353，和别的卡一样。
struct PageCardView: View {
    let itemID: String
    let page: WirePage
    /// 卡上的按钮：当作他说了这句话。
    var onReply: (String) -> Void = { _ in }
    /// 他对这张卡的反应（好看、不要这样、点开、划走）。好看时带上引擎从这张卡抽出来的模板。
    var onSignal: (PageSignal, JSONValue?) -> Void = { _, _ in }

    @State private var runtime = CardRuntime.shared
    @State private var width: CGFloat = 0
    @State private var cssHeight: CGFloat
    @State private var bridge = PageBridge()
    @State private var snapshot: UIImage?
    /// 他点了这张卡：开着网页，可以按按钮、玩。滑开就收回那一帧。
    @State private var live = false
    /// 点的那一下（网页坐标），网页画好后补发给它，不用点两次。
    @State private var pendingTap: CGPoint?
    /// 开网页那一刻卡在屏幕上的位置；滚动之后压到顶栏或输入框下面就收回那一帧。
    @State private var liveAnchor: CGFloat?
    @State private var shownAt: Date?

    init(itemID: String, page: WirePage, onReply: @escaping (String) -> Void = { _ in }, onSignal: @escaping (PageSignal, JSONValue?) -> Void = { _, _ in }) {
        self.itemID = itemID
        self.page = page
        self.onReply = onReply
        self.onSignal = onSignal
        // 画过的卡记得高度和样子，冷启动、往回翻时不跳、不白。
        _cssHeight = State(initialValue: PageHeights.shared[itemID] ?? 0)
        _snapshot = State(initialValue: CardRuntime.shared.current.flatMap { PageSnapshots.shared.image(for: itemID, version: $0.version, width: PageSnapshots.screenWidth) })
    }

    var body: some View {
        Group {
            if page.status == .ready, let spec = page.spec, let script = runtime.current {
                let document = PageDocument.html(runtime: script, page: page, spec: spec, apiBase: runtime.apiBase)
                ZStack(alignment: .top) {
                    if live {
                        PageWebView(document: document,
                                    bridge: bridge,
                                    zoom: scale,
                                    pendingTap: pendingTap,
                                    onHeight: setHeight,
                                    onAct: onReply,
                                    onFirstTouch: { onSignal(.open, nil) })
                            .opacity(bridge.drawn ? 1 : 0)
                    }
                    // 平常显示画好时拍下的那一帧（玻璃取得到它的颜色，不像网页那样在顶栏下面发黑）。
                    // 开网页时这一帧一直盖在上面，网页把字、图都画齐了才拿掉，不叠影、不露半截图。
                    if let snapshot, !(live && bridge.drawn) {
                        // 拉满宽度，不按图的比例收窄：卡的宽由信息流定，图只是填进去（按图收窄会和测宽互相拽着越缩越小）。
                        Image(uiImage: snapshot).resizable()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .contentShape(.rect)
                            .onTapGesture(coordinateSpace: .local) { point in goLive(tap: point) }
                    }
                    if snapshot == nil, !(live && bridge.drawn) {
                        PagePlaceholder().padding(.horizontal, 20 * scale).padding(.top, PageDocument.padTop * scale)
                    }
                }
                // 第一次画、还没量出高度时先按占位的高度排，量出来再换。
                .frame(maxWidth: .infinity)
                .frame(height: (cssHeight > 0 ? cssHeight : PageDocument.padTop + 200 + PageDocument.padBottom) * scale, alignment: .top)
                .contextMenu {
                    Button { like(document: document) } label: { Label("好看", systemImage: "hand.thumbsup") }
                    Button { onSignal(.dislike, nil) } label: { Label("不要这样", systemImage: "hand.thumbsdown") }
                }
                // 没有那一帧（新排的卡、模板库换了版本）：在屏幕外的画板上画一遍、拍下来。
                .task(id: "\(script.version)-\(Int(scale * 1000))") {
                    guard width > 0, snapshot == nil || snapshotStale(script.version) else { return }
                    if let drawn = await PageRenderer.shared.render(document, zoom: scale, pageWidth: PageDocument.width(script)) {
                        setHeight(drawn.cssHeight)
                        snapshot = drawn.image
                        PageSnapshots.shared.store(drawn.image, for: itemID, version: script.version, width: PageSnapshots.screenWidth)
                    }
                }
            } else {
                PagePlaceholder()
                    .padding(.horizontal, 20 * scale)
                    .padding(.top, PageDocument.padTop * scale)
                    .padding(.bottom, PageDocument.padBottom * scale)
            }
        }
        .task { await runtime.load() }
        .onScrollVisibilityChange(threshold: 0.05) { visible in
            if visible { shownAt = shownAt ?? .now } else { leftScreen() }
        }
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
            // 开着网页又滚动了，卡压到顶栏或输入框下面：先拍下现在的样子，再收回那一帧。
            guard live else { return }
            guard let anchor = liveAnchor else { liveAnchor = frame.minY; return }
            guard abs(frame.minY - anchor) > 24 else { return }
            let screen = Self.screenHeight
            if frame.minY < Self.barTop || frame.maxY > screen - Self.barBottom { endLive() }
        }
        // 网页比信息流左右各宽 20，卡本身和别的卡对齐；上下留给贴纸和投影的那截收回来，不把行距撑大。
        .padding(.horizontal, -20)
        .padding(.top, -(PageDocument.padTop - 8) * scale)
        .padding(.bottom, -(PageDocument.padBottom - 8) * scale)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    /// 顶栏、输入框盖住的高度（全局坐标）：状态栏加顶栏按钮，底下输入框加 Home 条。
    private static let barTop: CGFloat = 110
    private static let barBottom: CGFloat = 110
    private static var screenHeight: CGFloat {
        #if os(iOS)
        (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.screen.bounds.height ?? 874
        #else
        NSScreen.main?.frame.height ?? 900
        #endif
    }

    /// 网页按 400 宽排，按实际宽度等比缩放。量到的是信息流的宽，网页左右各多出 20。
    private var scale: CGFloat { width > 0 ? (width + 40) / PageDocument.width(runtime.current) : 0.98 }

    private func snapshotStale(_ version: String) -> Bool {
        PageSnapshots.shared.image(for: itemID, version: version, width: PageSnapshots.screenWidth) == nil
    }

    private func setHeight(_ height: CGFloat) {
        cssHeight = height
        PageHeights.shared[itemID] = height
    }

    private func goLive(tap point: CGPoint) {
        guard !live else { return }
        pendingTap = CGPoint(x: point.x / scale, y: point.y / scale)
        liveAnchor = nil
        bridge.drawn = false
        live = true
        onSignal(.open, nil)
    }

    private func endLive() {
        Task {
            if let image = await bridge.snapshot() {
                snapshot = image
                if let version = runtime.current?.version { PageSnapshots.shared.store(image, for: itemID, version: version, width: PageSnapshots.screenWidth) }
            }
            live = false
            bridge.drawn = false
            liveAnchor = nil
        }
    }

    /// 整张卡滑出屏幕。划走：看了一会儿，一下没碰就过去了。
    private func leftScreen() {
        if live { endLive() }
        if page.status == .ready, let shownAt, Date.now.timeIntervalSince(shownAt) > 1.5, !bridge.touched { onSignal(.dismiss, nil) }
        shownAt = nil
    }

    private func like(document: String) {
        Task {
            // 引擎从这张卡抽出带空位的模板（或者记一条对库模板的偏好），交给后端存进他的模板架。
            let distilled: JSONValue? = if live { await bridge.distill() } else { await PageRenderer.shared.distill(document) }
            onSignal(.like, distilled)
        }
    }
}

/// 卡还在排：一张白卡里先画出卡的骨架（眉、标题、几行字），一道浅光从左往右扫过去。
/// 以前是一块会呼吸的空白卡，等几秒像是没加载出来。
struct PagePlaceholder: View {
    var body: some View {
        RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
            .fill(Color.card)
            .frame(height: 200)
            .overlay(alignment: .topLeading) {
                TimelineView(.animation) { timeline in
                    let phase = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.6) / 1.6
                    VStack(alignment: .leading, spacing: 0) {
                        bar(width: 56, height: 10)
                        bar(width: 200, height: 20).padding(.top, 14)
                        bar(width: nil, height: 10).padding(.top, 22)
                        bar(width: nil, height: 10).padding(.top, 10)
                        bar(width: 150, height: 10).padding(.top, 10)
                    }
                    .padding(.horizontal, 24)
                    .padding(.top, 26)
                    .mask {
                        LinearGradient(stops: [
                            .init(color: .black.opacity(0.45), location: phase - 0.3),
                            .init(color: .black, location: phase),
                            .init(color: .black.opacity(0.45), location: phase + 0.3),
                        ], startPoint: .leading, endPoint: .trailing)
                    }
                }
            }
            .shadow(color: .black.opacity(0.06), radius: 0, y: 1)
            .shadow(color: .black.opacity(0.12), radius: 17, y: 12)
            .accessibilityElement()
            .accessibilityLabel(Text("正在排一张卡", comment: "卡片还在生成时的占位"))
    }

    private func bar(width: CGFloat?, height: CGFloat) -> some View {
        Capsule()
            .fill(Color.line.opacity(0.8))
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
    }
}
