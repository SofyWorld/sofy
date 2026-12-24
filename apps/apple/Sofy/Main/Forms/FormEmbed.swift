import SwiftUI
import WebKit
import os
import SofyLog
import SofyCore
import SofyWire

// 4.1.2 里放 YouTube、B 站官方嵌入播放器的那一种（从 FormMedia.swift 挪出来，那个文件快到 600 行了）。

private let embedLog = Logger.sofy("media")

/// 视频的那块屏：左上角大标题下面（卡框画标题），圆角裁好，封面或播放器铺满，中间播放钮，右下角时长。
/// 标题不压在封面上：封面常自带大字（测评、日报的标题图），两层字一定打架。
extension View {
    func clipScreen() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.black)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
    }
}

/// 视频封面：铺满那块屏，按屏的大小居中裁。
struct ClipCover: View {
    let src: String?
    var url: URL?

    var body: some View {
        if let shown = url ?? src.flatMap({ WireCard.mediaURLs([$0]).first }) {
            CollageImage(url: shown).allowsHitTesting(false)
        }
    }
}

/// 时长那颗小胶囊：剩下（放着的时候）或总共多长。
struct ClipDuration: View {
    let seconds: Double

    var body: some View {
        Text(clockText(seconds))
            .font(.thingDigits(FormType.lead, weight: .bold))
            .foregroundStyle(.white)
            .padding(.horizontal, Space.inline)
            .frame(height: FormMetrics.chip)
            .background(.black.opacity(Fill.strong), in: Capsule())
    }
}

/// B 站视频在手机上查到的样子：服务器被 B 站风控，封面、还在不在都只能在手机上问 B 站公开的视频信息接口。
/// 下架、设成不公开的（「稿件不可见」）记成 gone，卡就不再当视频卡画（ThingCardView）。每个 bvid 只问一次。
@MainActor @Observable
final class BilibiliVideos {
    static let shared = BilibiliVideos()

    enum State: Equatable {
        case cover(URL)
        case noCover
        case gone
    }

    private(set) var states: [String: State] = [:]
    @ObservationIgnored private var asked: Set<String> = []

    func state(_ id: String) -> State? { states[id] }

    /// 几个候选里第一个还没问出下架的（还没问的也算，先放它、问到下架再换）；全下架了是 nil。
    func live(_ ids: [String]) -> String? { ids.first { states[$0] != .gone } }

    func load(_ id: String) async {
        guard !asked.contains(id), let api = URL(string: "https://api.bilibili.com/x/web-interface/view?bvid=\(id)") else { return }
        asked.insert(id)
        struct View: Decodable { struct Info: Decodable { let pic: String? }; let code: Int; let data: Info? }
        do {
            let (body, _) = try await URLSession.shared.data(from: api)
            let view = try JSONDecoder().decode(View.self, from: body)
            // 0 是正常；62002 不可见、62004 审核中、-404 没有这个稿件：都是放不了。别的错（限流、网络）不下结论。
            if [62002, 62004, -404].contains(view.code) { states[id] = .gone; return }
            if let pic = view.data?.pic, let url = URL(string: pic.replacingOccurrences(of: "http://", with: "https://")) { states[id] = .cover(url) } else { states[id] = .noCover }
        } catch {
            asked.remove(id)
            embedLog.notice("bilibili view \(id, privacy: .public): \(error.localizedDescription, privacy: .public)")
        }
    }
}

/// 4.1.2 里 YouTube、B 站的视频：地址是官方嵌入播放器（网页），点了就在卡上换成那个播放器放，
/// 控制条用它自己的；右上角「原页」打开原视频那一页（嵌入放不了的时候用）。AVPlayer 放不了这种地址。
struct EmbedClipForm: View {
    /// 后端给的那条；B 站的头一个下架了换成还在的备选（shown）。
    let original: CardForm.Clip
    let state: FormState
    /// 放的过程：封面 → 连播放器（封面上转圈）→ 播放器出来了才换上去；连不上退回封面，播放钮改成去原页。
    @State private var phase: Phase = .cover
    @State private var bilibili = BilibiliVideos.shared
    @Environment(\.openURL) private var openURL

    init(clip: CardForm.Clip, state: FormState) {
        original = clip
        self.state = state
    }

    /// 现在放的那个 B 站视频：候选里第一个还没下架的。
    private var liveID: String? { bilibili.live(original.bilibiliCandidates) }
    private var clip: CardForm.Clip { liveID.map(original.bilibili) ?? original }

    enum Phase: Equatable {
        case cover
        /// 播放器在后面加载，封面还盖着。
        case connecting
        case playing
        /// 这台手机连不上这个播放器（YouTube 在国内网络下常这样）：不留黑屏，退回封面。
        case unreachable
    }

    /// 播放器在不在（连着或已经在放）。
    private var active: Bool { phase == .playing || phase == .connecting }

    var body: some View {
        // 放的时候播放器只占标题下面那块屏，左下角那行留着：点字照样打开详情页，原页按钮也在那行上
        //（播放器盖满整张卡时点不开详情）。
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                if active, let embed = EmbedPlayer.autoplay(clip.url) {
                    EmbedPlayer(url: embed, onLoaded: { revealPlayer() })
                }
                // 连上之前封面照旧盖着、中间转圈，不先露出一块黑。
                if phase != .playing { coverArea(connecting: phase == .connecting) }
            }
            .overlay(alignment: .bottomTrailing) {
                if !active, clip.duration > 0 { ClipDuration(seconds: clip.duration).padding(Space.inline) }
            }
            .clipScreen()
            if state.label != nil || active {
                FormFooter(label: state.label) {
                    if active, let page = clip.page.flatMap(URL.init(string:)) {
                        Button { openURL(page) } label: {
                            Text(String(localized: "原页", comment: "视频卡：打开原视频那一页"))
                                .font(.thingText(FormType.note, weight: .bold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, Space.inline)
                                .frame(height: FormMetrics.chip)
                                .background(.white.opacity(Fill.regular), in: Capsule())
                                .fixedSize()
                        }
                        .buttonStyle(PressableStyle())
                    }
                }
                .padding(.top, ThingCardMetrics.gap)
            }
        }
        // 换到下一个备选时 liveID 变了，这里接着问它（每个 bvid 只问一次）。
        .task(id: liveID) { if let id = liveID { await bilibili.load(id) } }
    }

    /// 封面那一块：连播放器时中间转圈，连不上时播放钮换成去原页。
    private func coverArea(connecting: Bool) -> some View {
        Color.clear
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background { ClipCover(src: clip.poster.isEmpty ? nil : clip.poster, url: fetchedCover) }
            .overlay {
                Button { phase == .unreachable ? openPage() : start() } label: {
                    Group {
                        if connecting {
                            ProgressView().tint(.white)
                        } else {
                            Image(systemName: phase == .unreachable ? "arrow.up.right" : "play.fill")
                                .font(.glyph(.regular, weight: .bold))
                                .foregroundStyle(.white)
                        }
                    }
                    .frame(width: FormMetrics.play, height: FormMetrics.play)
                    .background(.ultraThinMaterial, in: Circle())
                }
                .buttonStyle(PressableStyle())
                .disabled(connecting)
                .accessibilityLabel(phase == .unreachable ? String(localized: "打开原视频", comment: "读屏：视频卡上放不了，去原视频那一页") : String(localized: "播放", comment: "读屏：播放卡上的视频"))
            }
    }

    /// 服务器没给封面的 B 站视频：手机上取到的那张。
    private var fetchedCover: URL? {
        guard clip.poster.isEmpty, let id = bilibiliID, case .cover(let cover) = bilibili.state(id) else { return nil }
        return cover
    }

    private var bilibiliID: String? { CardForm.Clip.bilibiliID(clip.url) ?? clip.page.flatMap(CardForm.Clip.bilibiliID) }

    /// 点播放：先看这台手机连不连得上这个播放器，连得上就在封面后面加载，等它说加载好了再换上去；
    /// 连不上、或者等了 Self.patience 还没加载好，退回封面，左下角说清楚，播放钮改成去原页。
    private func start() {
        Haptics.play(.press)
        guard let embed = EmbedPlayer.autoplay(clip.url) else { openPage(); return }
        withAnimation(Motion.small) { phase = .connecting }
        Task {
            guard await EmbedReach.shared.reachable(embed) else { giveUp(); return }
            do { try await Task.sleep(for: Self.patience) } catch { return }
            if phase == .connecting { giveUp() }
        }
    }

    /// 播放器多久没加载好就算放不了。
    private static let patience = Duration.seconds(12)

    private func revealPlayer() {
        guard phase == .connecting else { return }
        withAnimation(Motion.small) { phase = .playing }
    }

    private func giveUp() {
        guard phase == .connecting else { return }
        withAnimation(Motion.small) {
            phase = .unreachable
            state.note = String(localized: "这里放不了，点一下去原页看", comment: "视频卡：手机连不上嵌入播放器时左下角的话")
        }
        Haptics.play(.warning)
    }

    private func openPage() {
        if let page = clip.page.flatMap(URL.init(string:)) { openURL(page) }
    }
}

/// 这台手机连不连得上嵌入播放器的站（YouTube 在国内网络下连不上）：按站问一次，记到这次打开 App 结束。
@MainActor
final class EmbedReach {
    static let shared = EmbedReach()
    private var known: [String: Bool] = [:]

    func reachable(_ url: URL) async -> Bool {
        guard let host = url.host() else { return false }
        if let answer = known[host] { return answer }
        var request = URLRequest(url: URL(string: "https://\(host)/") ?? url, timeoutInterval: 5)
        request.httpMethod = "HEAD"
        do {
            _ = try await URLSession.shared.data(for: request)
            known[host] = true
            return true
        } catch {
            // 连不上（超时、被拦）才算放不了；不缓存取消，下次再问。
            if (error as? URLError)?.code == .cancelled { return true }
            embedLog.notice("embed host \(host, privacy: .public) unreachable: \(error.localizedDescription, privacy: .public)")
            known[host] = false
            return false
        }
    }
}

/// 官方嵌入播放器：包进一个 iframe 放（YouTube 要有来源页才肯放），就地播、不全屏、点了马上放。
struct EmbedPlayer: UIViewRepresentable {
    let url: URL
    /// 播放器那一层（iframe）加载完了。
    var onLoaded: () -> Void = {}

    func makeCoordinator() -> Loaded { Loaded(onLoaded: onLoaded) }

    /// 接 iframe 的 load 事件（嵌入页里的脚本发过来）。
    final class Loaded: NSObject, WKScriptMessageHandler {
        let onLoaded: () -> Void
        init(onLoaded: @escaping () -> Void) { self.onLoaded = onLoaded }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            let done = onLoaded
            Task { @MainActor in done() }
        }
    }
    /// 嵌入页带个来源：YouTube 嵌入播放器没有 Referer 会报「播放器配置错误」。
    private static let origin = URL(string: "https://example.com")

    /// 加上自动放、就地放的参数；不是 https 的地址不放。
    static func autoplay(_ address: String) -> URL? {
        guard var parts = URLComponents(string: address), parts.scheme == "https" else { return nil }
        var query = parts.queryItems ?? []
        for (name, value) in [("autoplay", "1"), ("playsinline", "1")] where !query.contains(where: { $0.name == name }) {
            query.append(URLQueryItem(name: name, value: value))
        }
        parts.queryItems = query
        return parts.url
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(context.coordinator, name: "sofyEmbed")
        #if os(iOS)
        configuration.allowsInlineMediaPlayback = true
        #endif
        let view = WKWebView(frame: .zero, configuration: configuration)
        #if os(iOS)
        view.isOpaque = false
        view.backgroundColor = .black
        view.scrollView.isScrollEnabled = false
        #endif
        view.loadHTMLString(Self.page(url), baseURL: Self.origin)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Loaded) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "sofyEmbed")
        view.stopLoading()
        view.loadHTMLString("", baseURL: nil)
    }

    private static func page(_ url: URL) -> String {
        let source = url.absoluteString.replacingOccurrences(of: "\"", with: "&quot;")
        return """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
        <body><iframe src="\(source)" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen onload="window.webkit.messageHandlers.sofyEmbed.postMessage('loaded')"></iframe></body></html>
        """
    }
}

