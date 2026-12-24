import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif
import WebKit
import os
import SofyWire
import SofyLog

private let pageLog = Logger.sofy("cards")

// MARK: - 网页

enum PageDocument {
    /// 网页的 CSS 宽度：卡的设计宽度（模板库说了算，1.6 是 360），左右各留 20。
    static func width(_ runtime: CardRuntime.Script?) -> CGFloat { CGFloat(runtime?.cardWidth ?? 360) + 40 }
    /// 卡上面留给卡角贴纸的高度，下面留给投影的高度。
    static let padTop: CGFloat = 40
    static let padBottom: CGFloat = 32

    static func html(runtime: CardRuntime.Script, page: WirePage, spec: JSONValue, apiBase: URL?) -> String {
        let payload: [String: JSONValue] = [
            "ask": .string(page.ask),
            "spec": spec,
            "assets": page.assets ?? .array([]),
            "mine": page.mine ?? .null,
            "base": .string(apiBase.map { $0.absoluteString.hasSuffix("/") ? $0.absoluteString : $0.absoluteString + "/" } ?? ""),
            // 网页里要显示的几句话也从 App 这边按当前语言给，跟着 JSON 一起转义。
            "playFailed": .string(String(localized: "这段没跑起来。", comment: "卡片里的可玩部分出错时，替换它的一行小字")),
        ]
        // 键排好序：同一张卡每次拼出来的网页一字不差，界面刷新时才不会重新装一遍网页。
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let json = pageLog.attempt("encode card payload") { try encoder.encode(payload) }.flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        // 嵌进 <script> 的 JSON 不能出现 </script>。
        let safeJSON = json.replacingOccurrences(of: "</", with: "<\\/")
        let safeJS = runtime.js.replacingOccurrences(of: "</script", with: "<\\/script")
        return """
        <!doctype html><html lang="\(Bundle.main.preferredLocalizations.first ?? "zh-Hans")"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
        <style>\(runtime.css)
        html,body{margin:0;background:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}
        body{width:\(Int(width(runtime)))px;box-sizing:border-box;padding:\(Int(padTop))px 20px \(Int(padBottom))px;overflow:hidden}
        .acts span{cursor:pointer}
        </style></head><body><div id="host"></div>
        <script>window.__page=\(safeJSON);</script>
        <script>\(safeJS)
        \(mountScript)</script></body></html>
        """
    }

    /// 装卡：清洗、绘制、量尺寸（引擎做），再接上按钮、第一次触碰、高度、可玩出错这几件事。
    private static let mountScript = #"""
    (function(){
      const P=window.__page,host=document.getElementById("host");
      const post=m=>{try{webkit.messageHandlers.sofy.postMessage(m)}catch(e){}};
      const assets=(P.assets||[]).map(a=>a&&a.src&&!/^https?:/.test(a.src)&&P.base?Object.assign({},a,{src:P.base+a.src}):a);
      let o;
      try{o=Sofy.clean(P.spec,assets,P.mine?[P.mine]:[]);host.innerHTML=Sofy.render(o);Sofy.finish(host,o)}
      catch(e){post({failed:String(e&&e.message||e)});return}
      window.sofyDistill=()=>{try{return Sofy.distill(o,{ask:P.ask})}catch(e){return null}};
      const report=()=>post({height:Math.ceil(document.body.getBoundingClientRect().height)});
      host.querySelectorAll(".ev img").forEach(img=>img.addEventListener("error",()=>{const ev=img.closest(".ev");if(ev)ev.remove();report()}));
      host.querySelectorAll(".acts span").forEach(b=>b.addEventListener("click",()=>post({act:b.textContent.trim()})));
      let touched=false;const first=()=>{if(touched)return;touched=true;post({touch:true})};
      // 点开：真的点了一下（滚动时手指划过不算），或者开始玩卡里的可玩部分。
      document.addEventListener("click",first,{capture:true});
      // 一张卡说太多，引擎把后面几段收起来了：点那一行全部展开。
      host.querySelectorAll(".more").forEach(m=>m.addEventListener("click",()=>{host.querySelectorAll("[hidden]").forEach(x=>x.hidden=false);m.remove();report()}));
      addEventListener("blur",()=>{if(document.activeElement&&document.activeElement.tagName==="IFRAME")first()});
      addEventListener("message",e=>{const d=e.data;if(!d||d.sofyPlay!=="error")return;
        host.querySelectorAll("iframe.play").forEach(f=>{if(f.contentWindow===e.source){const n=document.createElement("p");n.className="t-note";n.textContent=P.playFailed;f.replaceWith(n);report()}})});
      new ResizeObserver(report).observe(document.body);
      if(document.fonts)document.fonts.ready.then(report);
      addEventListener("load",report);report();
      // 画齐了：字体到了、卡里的图都加载完（或失败被拿掉），再等两帧，App 才把盖在上面的那一帧拿掉。
      const imgs=[...document.images].map(i=>i.complete?Promise.resolve():new Promise(r=>{i.addEventListener("load",r);i.addEventListener("error",r);setTimeout(r,4000)}));
      Promise.all([document.fonts?document.fonts.ready:null,...imgs]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{report();post({ready:true})})));
    })();
    """#
}

/// 屏幕外的画板：一张网页，排队把卡一张张画好、拍下来。信息流里平常显示拍下的这一帧，不为每张卡开一个网页。
@MainActor
final class PageRenderer: NSObject, @MainActor WKScriptMessageHandler {
    static let shared = PageRenderer()

    struct Drawn {
        let image: UIImage
        let cssHeight: CGFloat
    }

    private var webView: WKWebView?
    private var queue: Task<Void, Never> = Task {}
    private var waiting: CheckedContinuation<CGFloat?, Never>?
    private var lastHeight: CGFloat = 0
    private var loads = 0

    func render(_ document: String, zoom: CGFloat, pageWidth: CGFloat) async -> Drawn? {
        await serially { [self] in
            guard let webView = board(), let height = await load(document, zoom: zoom, pageWidth: pageWidth, in: webView) else { return nil }
            webView.frame.size.height = ceil(height * zoom)
            webView.layoutIfNeeded()
            guard let image = await Self.capture(webView) else { return nil }
            return Drawn(image: image, cssHeight: height)
        }
    }

    /// 长按「好看」时这张卡没开着网页：在画板上装一次，向引擎要抽出来的模板。
    func distill(_ document: String) async -> JSONValue? {
        await serially { [self] in
            guard let webView = board(), await load(document, zoom: 1, pageWidth: 400, in: webView) != nil else { return nil }
            let value = await pageLog.attempt("distill card") { try await webView.evaluateJavaScript("JSON.stringify(window.sofyDistill ? window.sofyDistill() : null)") } as? String
            guard let data = value?.data(using: .utf8),
                  let decoded = pageLog.attempt("decode distilled card", { try JSONDecoder().decode(JSONValue.self, from: data) }), decoded != .null else { return nil }
            return decoded
        }
    }

    static func capture(_ webView: WKWebView) async -> UIImage? {
        let configuration = WKSnapshotConfiguration()
        configuration.afterScreenUpdates = true
        return await pageLog.attempt("snapshot card") { try await webView.takeSnapshot(configuration: configuration) }
    }

    /// 一次只画一张。
    private func serially<T: Sendable>(_ work: @escaping @MainActor () async -> T?) async -> T? {
        let previous = queue
        let task = Task { @MainActor in
            await previous.value
            return await work()
        }
        queue = Task { _ = await task.value }
        return await task.value
    }

    /// 画板挂在窗口里但在屏幕外（不在窗口里的网页不出图）。
    private func board() -> WKWebView? {
        if let webView { return webView }
        #if os(iOS)
        guard let window = (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.keyWindow else { return nil }
        #else
        guard let window = (NSApp.keyWindow ?? NSApp.windows.first)?.contentView else { return nil }
        #endif
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(self, name: "sofy")
        let webView = WKWebView(frame: CGRect(x: -2000, y: 0, width: window.bounds.width, height: 800), configuration: configuration)
        #if os(iOS)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isUserInteractionEnabled = false
        #else
        webView.underPageBackgroundColor = .clear
        webView.setValue(false, forKey: "drawsBackground")
        #endif
        window.addSubview(webView)
        self.webView = webView
        return webView
    }

    /// 装一张卡，等它画齐（字体、图片都到了），返回网页里的高度。超时当没画出来。
    private func load(_ document: String, zoom: CGFloat, pageWidth: CGFloat, in webView: WKWebView) async -> CGFloat? {
        webView.frame.size.width = pageWidth * zoom
        webView.frame.size.height = 800
        webView.pageZoom = zoom
        lastHeight = 0
        loads += 1
        let thisLoad = loads
        return await withCheckedContinuation { continuation in
            waiting = continuation
            webView.loadHTMLString(document, baseURL: Bundle.main.resourceURL)
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(8))
                if self?.loads == thisLoad { self?.finish(nil) }
            }
        }
    }

    private func finish(_ height: CGFloat?) {
        guard let waiting else { return }
        self.waiting = nil
        waiting.resume(returning: height)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let message = message.body as? [String: Any] else { return }
        if let height = message["height"] as? Double, height > 0 { lastHeight = CGFloat(height) }
        if message["ready"] != nil, lastHeight > 0 { finish(lastHeight) }
        if message["failed"] != nil { finish(nil) }
    }
}

/// 卡片容器和网页之间：网页里第一次被碰过没有，以及向引擎要这张卡抽出来的模板。
@MainActor @Observable
final class PageBridge {
    fileprivate weak var webView: WKWebView?
    var touched = false
    /// 网页已经画好、量过尺寸，可以盖住拍下的那一帧了。
    var drawn = false

    /// 网页现在的样子（收回那一帧前拍一下，计时转到哪就停在哪）。
    func snapshot() async -> UIImage? {
        guard let webView, drawn else { return nil }
        return await PageRenderer.capture(webView)
    }

    func distill() async -> JSONValue? {
        guard let webView else { return nil }
        guard let value = await pageLog.attempt("distill card", { try await webView.evaluateJavaScript("JSON.stringify(window.sofyDistill ? window.sofyDistill() : null)") }) as? String,
              let data = value.data(using: .utf8) else { return nil }
        let decoded = pageLog.attempt("decode distilled card") { try JSONDecoder().decode(JSONValue.self, from: data) }
        if case .null = decoded { return nil }
        return decoded
    }
}

struct PageWebView: UIViewRepresentable {
    let document: String
    let bridge: PageBridge
    /// 网页按 400 宽排好再整体缩放到实际宽度。
    let zoom: CGFloat
    /// 点开这张卡的那一下（网页坐标），画好后补发。
    let pendingTap: CGPoint?
    let onHeight: (CGFloat) -> Void
    let onAct: (String) -> Void
    let onFirstTouch: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(WeakHandler(context.coordinator), name: "sofy")
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        #if os(iOS)
        configuration.dataDetectorTypes = []
        #endif
        let webView = WKWebView(frame: .zero, configuration: configuration)
        #if os(iOS)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #else
        // Mac 的 WKWebView 没有 scrollView：透明底用 underPageBackgroundColor，内容按高度撑开，外面不滚。
        webView.underPageBackgroundColor = .clear
        webView.setValue(false, forKey: "drawsBackground")
        #endif
        webView.allowsLinkPreview = false
        webView.navigationDelegate = context.coordinator
        #if DEBUG
        webView.isInspectable = true
        #endif
        bridge.webView = webView
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        let coordinator = context.coordinator
        coordinator.webView = webView
        if abs(webView.pageZoom - zoom) > 0.001 { webView.pageZoom = zoom }
        coordinator.onHeight = onHeight
        coordinator.onReady = { [bridge, pendingTap, weak webView] in
            bridge.drawn = true
            // 补发点开时的那一下：点在按钮上就等于按了按钮。
            if let tap = pendingTap {
                webView?.evaluateJavaScript("(()=>{const e=document.elementFromPoint(\(tap.x),\(tap.y));if(e&&e.tagName!=='IFRAME')e.click()})()")
            }
        }
        coordinator.onAct = onAct
        coordinator.onFirstTouch = { [bridge] in
            guard !bridge.touched else { return }
            bridge.touched = true
            onFirstTouch()
        }
        guard coordinator.loaded != document else { return }
        coordinator.loaded = document
        // 物件贴纸（obj/*.webp）和宋体在 App 包里，网页以包的资源目录为基址去取。
        webView.loadHTMLString(document, baseURL: Bundle.main.resourceURL)
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "sofy")
    }

    #if os(macOS)
    static func dismantleNSView(_ webView: WKWebView, coordinator: Coordinator) { dismantleUIView(webView, coordinator: coordinator) }
    #endif

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        var loaded: String?
        weak var webView: WKWebView?
        var onHeight: (CGFloat) -> Void = { _ in }
        var onReady: () -> Void = {}
        var onAct: (String) -> Void = { _ in }
        var onFirstTouch: () -> Void = {}

        func receive(_ body: Any) {
            guard let message = body as? [String: Any] else { return }
            if let height = message["height"] as? Double, height > 0 { onHeight(CGFloat(height)) }
            if message["ready"] != nil { onReady() }
            if let act = message["act"] as? String, !act.isEmpty { onAct(act) }
            if message["touch"] != nil { onFirstTouch() }
            if let failed = message["failed"] as? String { pageLog.notice("card failed to render: \(failed)") }
        }

        /// 卡里不跳转：出处这类网页在 App 里用系统的浏览器打开，看完点完成回到卡上，不跳去 Safari；电话、地图这些交给系统。
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url else { return .allow }
            if !UIApplication.shared.presentBrowser(url) { await UIApplication.shared.open(url) }
            return .cancel
        }
    }

    /// WKUserContentController 强引用 handler，隔一层免得网页和 Coordinator 互相拽着不放。
    private final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var coordinator: Coordinator?
        init(_ coordinator: Coordinator) { self.coordinator = coordinator }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            coordinator?.receive(message.body)
        }
    }
}
