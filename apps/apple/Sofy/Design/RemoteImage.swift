import SwiftUI
#if canImport(UIKit)
import UIKit
#endif
import os
import SofyLog

private let imageLog = Logger.sofy("image")

/// 卡上的图从哪儿来、取没取到：取到的放在内存里，再画时马上就有；取不到的记下来，
/// 再画时直接不占地方，不会先闪一下空框再消失。
/// 磁盘缓存交给系统的 URLCache；一张图最多等 10 秒，等不到算取不到。
@MainActor @Observable
final class ImageStore {
    static let shared = ImageStore()

    enum State {
        case loading
        case loaded(UIImage)
        case failed
    }

    private(set) var states: [URL: State] = [:]
    @ObservationIgnored private let session: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 10
        configuration.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: configuration)
    }()

    func state(_ url: URL) -> State? { states[url] }

    /// 正在取的：同一张图好几处要（同一张卡在几期里各一行），只取一次，大家等同一个。
    @ObservationIgnored private var inflight: [URL: Task<Void, Never>] = [:]

    /// 还有图在取：把卡画成图交给小组件之前，等它们取完（WidgetCardStage）。
    var isBusy: Bool { !inflight.isEmpty }

    /// 还没取过才去取；取过的（成了、没成）都不再取。
    /// 取图的活不跟着哪一处的视图走：先要的那一行滑走、视图没了，别处还在等这张图（以前先要的那处被取消，
    /// 状态退回「没取过」，等着的几处就一直空着，之前几期里同一张卡的三行都没出图）。
    func load(_ url: URL) async {
        switch states[url] {
        case .loaded, .failed: return
        case .loading, nil: break
        }
        if let running = inflight[url] {
            await running.value
            return
        }
        states[url] = .loading
        let running = Task { await fetch(url) }
        inflight[url] = running
        await running.value
        inflight[url] = nil
    }

    private func fetch(_ url: URL) async {
        do {
            let (data, response) = try await session.data(from: url)
            guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true, let image = UIImage(data: data) else {
                imageLog.info("image unusable: status \((response as? HTTPURLResponse)?.statusCode ?? 0, privacy: .public), \(data.count, privacy: .public) bytes")
                states[url] = .failed
                return
            }
            states[url] = .loaded(image)
        } catch {
            imageLog.info("image not fetched: \(error.logReason, privacy: .public)")
            states[url] = .failed
        }
    }
}

/// 一张图的位置：取到了才画外面这一层（框、圆角、白边、播放键）；取不到整块不占地方。
/// reserve 是大图（主角图、字旁边的小图、视频封面）：在取的时候先按外面给的大小占着一块纸色，图来了原地换上，排版不跳；
/// 小图（标志、清单里的小照片、一排封面）在取的时候也不占地方，取到了淡进来。
struct ImageGate<Content: View, Fallback: View>: View {
    let url: URL
    var reserve = false
    @ViewBuilder var content: Content
    /// 取不到时换成的东西（一列图标里那一行换成一个小圆点，字照样对齐）；不给就什么都不画。
    @ViewBuilder var fallback: Fallback
    @State private var store = ImageStore.shared

    var body: some View {
        Group {
            switch store.state(url) {
            case .loaded:
                content.transition(.opacity)
            case .failed:
                fallback
            case .loading, nil:
                // 不占位的小图在取的时候也要有一个视图挂着下面的 task：空视图上的 task 不会跑，
                // 别处没先取过的图就一直出不来（之前几期的行、一排封面都中过）。
                if reserve { content } else { Color.clear.frame(width: 0, height: 0) }
            }
        }
        .animation(Motion.fade, value: store.isLoaded(url))
        .task(id: url) { await store.load(url) }
    }
}

extension ImageGate where Fallback == EmptyView {
    init(url: URL, reserve: Bool = false, @ViewBuilder content: () -> Content) {
        self.init(url: url, reserve: reserve, content: content, fallback: { EmptyView() })
    }
}

extension ImageStore {
    func isLoaded(_ url: URL) -> Bool {
        if case .loaded = states[url] { true } else { false }
    }
}

/// 卡上的真东西：后端取好的图（layout.assets，走 /media/ 转一道）。外面用 ImageGate 包着时，取不到这一块根本不出现；
/// 还在取的时候是一块很淡的纸色（只有占位的大图会画出来）。
struct CollageImage: View {
    let url: URL
    /// 完整显示不裁（图表、截图、示意图、文档）；默认铺满再裁。
    var fit = false
    @State private var store = ImageStore.shared

    var body: some View {
        // 尺寸只由外面给的框定（Color.clear 占位），图铺进去再裁：很宽的图（全景、横幅）按自己的比例填满时
        // 不会把整页撑出屏幕（详情里一张 3:1 的图把整页推歪了）。
        Color.clear
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .overlay {
                if case .loaded(let image) = store.state(url) {
                    if fit { Image(uiImage: image).resizable().scaledToFit() } else { Image(uiImage: image).resizable().scaledToFill() }
                } else {
                    Color.ink.opacity(Fill.subtle)
                }
            }
            .clipped()
            .task(id: url) { await store.load(url) }
    }
}
