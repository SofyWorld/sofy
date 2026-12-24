import SwiftUI
import AVFoundation
import MapKit
import os
import SofyLog
import SofyCore
import SofyWire

// 图、视频、声音、地图的样子（第 3 到 6 组里最常用的几种）：照片铺满、一段短片、一段节目、条目卡、地图上的点。

private let formMediaLog = Logger.sofy("media")

// MARK: 3.1.1 铺满做底

/// 照片是底（ThingFaceView 画），左下角两行白字，右下角一个玻璃圆钮交出去。
struct PhotoForm: View {
    let photo: CardForm.Photo
    let state: FormState
    /// 要完整显示的图（白纸上的图表、截图）：画在标题和左下角之间，不裁、不压字。
    @Environment(\.thingPicture) private var picture

    var body: some View {
        VStack(spacing: 0) {
            if let url = picture.flatMap({ WireCard.mediaURLs([$0]).first }) {
                CollageImage(url: url, fit: true)
                    .padding(.vertical, ThingCardMetrics.gap)
            } else {
                Spacer(minLength: 0)
            }
            FormFooter(label: state.label, lines: 2) {
                if let handoff = photo.handoff {
                    HandoffButton(handoff: handoff, state: state)
                } else {
                    FormCorner(state: state)
                }
            }
            .shadow(color: .black.opacity(picture == nil ? Fill.strong : 0), radius: Space.inline)
        }
    }
}

// MARK: 4.1.2 一段短片

/// 左上角大标题下面一块圆角的屏：封面铺满，中间一个播放钮，右下角剩余时间，下沿一根进度线。点了就地放（画面推近一点），再点暂停，放完回到开头。
struct ClipForm: View {
    let clip: CardForm.Clip
    let state: FormState
    @State private var player = FormPlayer()

    private var duration: Double { player.duration ?? clip.duration }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack {
                if player.started, let avPlayer = player.avPlayer {
                    PlayerLayerView(player: avPlayer)
                        .scaleEffect(player.playing ? 1.06 : 1)
                        .animation(Motion.scene, value: player.playing)
                } else {
                    ClipCover(src: clip.poster)
                }
                Button { toggle() } label: {
                    Image(systemName: player.playing ? "pause.fill" : "play.fill")
                        .font(.glyph(.regular, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: FormMetrics.play, height: FormMetrics.play)
                        .background(.ultraThinMaterial, in: Circle())
                }
                .buttonStyle(PressableStyle())
                .opacity(player.playing ? Fill.faded : 1)
                .accessibilityLabel(player.playing ? String(localized: "暂停", comment: "读屏：暂停卡上的视频") : String(localized: "播放", comment: "读屏：播放卡上的视频"))
            }
            .overlay(alignment: .bottom) {
                // 进度线贴在屏的下沿。
                Capsule().fill(.white.opacity(Fill.strong))
                    .frame(height: FormMetrics.clipBar)
                    .overlay(alignment: .leading) {
                        GeometryReader { proxy in
                            Capsule().fill(.white).frame(width: proxy.size.width * CGFloat(duration > 0 ? player.position / duration : 0))
                        }
                    }
                    .opacity(player.started ? 1 : 0)
            }
            .overlay(alignment: .bottomTrailing) {
                if duration > 0 { ClipDuration(seconds: duration - player.position).padding(Space.inline) }
            }
            .clipScreen()
            if state.label != nil {
                FormFooter(label: state.label) { EmptyView() }
                    .padding(.top, ThingCardMetrics.gap)
            }
        }
        .onDisappear { player.stop() }
    }

    private func toggle() {
        guard let url = WireCard.mediaURLs([clip.url]).first else { return }
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }
}

// MARK: 5.1.2 一段节目

/// 一条波形：听过的亮、没听的淡，红线是听到的地方。点「接着听」从上次的地方放，点波形跳过去，暂停停在听到的地方。
struct EpisodeForm: View {
    let episode: CardForm.Episode
    let state: FormState
    @State private var player = FormPlayer()
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.openURL) private var openURL

    private var duration: Double { player.duration ?? episode.duration }
    private var position: Double { player.started ? player.position : episode.position }
    private var bars: [Double] { episode.waveform.isEmpty ? Self.wave(seed: episode.url) : episode.waveform }

    var body: some View {
        let played = duration > 0 ? position / duration : 0
        VStack(alignment: .leading, spacing: 0) {
            GeometryReader { proxy in
                HStack(alignment: .center, spacing: 2) {
                    ForEach(Array(bars.enumerated()), id: \.offset) { index, value in
                        Capsule()
                            .fill(ink.opacity(Double(index) / Double(max(bars.count, 1)) < played ? 1 : Fill.strong))
                            .frame(height: max(FormMetrics.wave * CGFloat(value / 100), 3))
                    }
                }
                .frame(maxHeight: .infinity)
                .overlay(alignment: .leading) {
                    Capsule().fill(accent).frame(width: 2, height: FormMetrics.wave + Space.pair * 1.5)
                        .offset(x: proxy.size.width * CGFloat(played) - 1)
                }
                .contentShape(Rectangle())
                .onTapGesture { location in seek(to: location.x / max(proxy.size.width, 1)) }
            }
            .frame(height: FormMetrics.wave)
            .padding(.top, Space.row)
            HStack {
                if episode.preview {
                    // 只是一段试听：左边写明是试听，有完整版的地址右边点了去听完整版。
                    Text(String(localized: "form.episode.preview", defaultValue: "试听 \(Int(duration.rounded())) 秒", comment: "节目卡：这是一段几秒的试听"))
                    Spacer(minLength: 0)
                    if let full = episode.openURL.flatMap(URL.init(string:)) {
                        Button { openURL(full) } label: {
                            Text(String(localized: "form.episode.full", defaultValue: "听完整版", comment: "节目卡：试听旁边，点了去听完整的那首或那期"))
                        }
                        .buttonStyle(.plain)
                    }
                } else {
                    Text(String(localized: "form.episode.heard", defaultValue: "听到 \(Int(position / 60)) 分钟", comment: "节目卡：听到第几分钟"))
                    Spacer(minLength: 0)
                    Text(String(localized: "form.episode.total", defaultValue: "共 \(Int((duration / 60).rounded())) 分钟", comment: "节目卡：一共几分钟"))
                }
            }
            .font(.thingText(FormType.note, weight: .bold))
            .thingInk(.secondary)
            .padding(.top, Space.pair * 1.5)
            Spacer(minLength: 0)
            FormFooter(label: state.label) {
                FormButton(title: player.playing ? String(localized: "暂停", comment: "节目卡：正在放，点了暂停")
                                                 : state.buttonText ?? (episode.position > 0 ? String(localized: "接着听", comment: "节目卡：从上次听到的地方接着放")
                                                                                               : String(localized: "听", comment: "节目卡：从头放")),
                           glyph: player.playing ? "pause.fill" : "play.fill") { play() }
            }
        }
        .onDisappear { player.stop() }
    }

    private func play() {
        guard let url = WireCard.mediaURLs([episode.url]).first else { return }
        if !player.started { player.load(url, at: episode.position) }
        player.toggle(url, rewind: false)
        Haptics.play(.press)
    }

    private func seek(to fraction: Double) {
        guard let url = WireCard.mediaURLs([episode.url]).first else { return }
        if !player.started { player.load(url, at: 0) }
        player.seek(to: min(max(fraction, 0), 1) * duration)
        Haptics.play(.select)
    }

    /// 没给波形时按地址算一串稳定的起伏（同一期每次一样），只是样子，不是真的音量。
    static func wave(seed: String, count: Int = 32) -> [Double] {
        var state = seed.unicodeScalars.reduce(UInt64(1469598103934665603)) { ($0 ^ UInt64($1.value)) &* 1099511628211 }
        return (0..<count).map { _ in
            state = state &* 6364136223846793005 &+ 1442695040888963407
            return 25 + Double(state >> 33 % 1000) / Double(UInt64(1) << 31) * 75
        }
    }
}

// MARK: 6.1.10 条目卡

/// 左边竖的封面，右边名字、评分、年份作者、一句话。
struct EntryForm: View {
    let entry: CardForm.Entry
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            front
            FormFooter(label: state.label, state: state)
                .padding(.top, ThingCardMetrics.gap)
        }
    }

    private var front: some View {
        // 名字就是左上角的大标题，这里只放封面和评分、出处、一句话；封面按标题下面剩下的高度缩，比例不变。
        HStack(alignment: .top, spacing: Space.inline + 2) {
            Group {
                if let url = WireCard.mediaURLs([entry.cover]).first { CollageImage(url: url) } else { ink.opacity(Fill.regular) }
            }
            .aspectRatio(FormMetrics.poster.width / FormMetrics.poster.height, contentMode: .fit)
            .frame(maxHeight: FormMetrics.poster.height)
            .clipShape(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
            // 正文不截成省略号：放不下就少放一条（先拿掉那一句，再拿掉小字）。
            ViewThatFits(in: .vertical) {
                entryText(meta: true, oneLine: true)
                entryText(meta: false, oneLine: true)
                entryText(meta: false, oneLine: false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.top, ThingCardMetrics.gap)
    }

    private func entryText(meta: Bool, oneLine: Bool) -> some View {
            VStack(alignment: .leading, spacing: 3) {
                if let score = entry.score {
                    HStack(alignment: .firstTextBaseline, spacing: 3) {
                        Text(score.formatted(.number.precision(.fractionLength(1)))).font(.thingSerif(FormType.value))
                        Text(String(repeating: "★", count: Int((score / 2).rounded()))).font(.thingText(FormType.tiny)).tracking(1)
                    }
                    .foregroundStyle(accent)
                }
                if meta, !entry.meta.isEmpty { Text(entry.meta).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(Color.mute).fixedSize(horizontal: false, vertical: true) }
                if oneLine, !entry.oneLine.isEmpty { Text(entry.oneLine).font(.thingText(FormType.note, weight: .bold)).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true) }
            }
    }
}

// MARK: 1.7.6 地图上的点

/// 真地图（MapKit，去掉兴趣点、去色），你的位置一个蓝点，两到四个针；亮的那个针上一颗黑胶囊写多远。
struct PlacesForm: View {
    let places: CardForm.Places
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    private var lit: Int { places.primary }

    var body: some View {
        // 这几个地方是什么在卡框的标题里；下面一块圆角的地图，最下面一行。
        VStack(spacing: 0) {
            MapReader { proxy in
                // 底图去色；针和蓝点画在地图外面一层（按坐标换算位置），红针不跟着去色。
                Map(initialPosition: .rect(Self.rect(places)), interactionModes: [])
                    .mapStyle(.standard(emphasis: .muted, pointsOfInterest: .excludingAll))
                    .saturation(0)
                    .overlay {
                        GeometryReader { _ in
                            if let origin = places.origin, let point = proxy.convert(origin.location, to: .local) {
                                Circle().fill(ThingGround.klein.fill).frame(width: Space.row, height: Space.row)
                                    .overlay(Circle().strokeBorder(.white, lineWidth: 2))
                                    .position(point)
                            }
                            ForEach(Array(places.places.enumerated()), id: \.offset) { index, place in
                                if let point = proxy.convert(place.location.location, to: .local) {
                                    pin(index, place)
                                        .alignmentGuide(VerticalAlignment.center) { $0[.bottom] }
                                        .position(x: point.x, y: point.y - FormMetrics.pin / 2 - (index == lit ? FormMetrics.chip / 2 + Space.pair / 2 : 0))
                                }
                            }
                        }
                    }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: Radius.media, style: .continuous))
            .padding(.top, ThingCardMetrics.gap)
            FormFooter(label: state.label ?? places.places[safe: places.primary]?.detail, state: state)
                .padding(.top, ThingCardMetrics.gap)
        }
    }



    private func pin(_ index: Int, _ place: CardForm.Place) -> some View {
        VStack(spacing: Space.pair) {
            if index == lit {
                Text(place.distanceText)
                    .font(.thingText(FormType.lead, weight: .heavy))
                    .foregroundStyle(.white)
                    .padding(.horizontal, Space.inline + 1)
                    .frame(height: FormMetrics.chip)
                    .background(Color.inkOnWhite, in: Capsule())
                    .fixedSize()
            }
            Image(systemName: "mappin")
                .font(.glyph(.regular, weight: .heavy))
                .foregroundStyle(index == places.primary ? accent : Color.inkOnWhite)
                .frame(width: FormMetrics.pin, height: FormMetrics.pin)
        }
    }

    /// 把你的位置和所有地方都框进来，四边留一点。
    static func rect(_ places: CardForm.Places) -> MKMapRect {
        let points = (places.places.map(\.location) + [places.origin].compactMap { $0 }).map { MKMapPoint($0.location) }
        let box = points.reduce(MKMapRect.null) { $0.union(MKMapRect(origin: $1, size: MKMapSize(width: 0, height: 0))) }
        let pad = max(box.size.width, box.size.height, 600) * 0.35
        return box.insetBy(dx: -pad, dy: -pad)
    }
}

extension CardForm.Coordinate {
    var location: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
}

// MARK: 放声音和视频

/// 卡上的播放器：就地放、停、拖。短的声音放完回到开头；长的（视频、节目）暂停停在原地。
@MainActor @Observable
final class FormPlayer {
    private(set) var avPlayer: AVPlayer?
    private(set) var playing = false
    private(set) var started = false
    private(set) var position: Double = 0
    private(set) var duration: Double?
    private var loaded: URL?
    private var ticker: Task<Void, Never>?

    func load(_ url: URL, at start: Double) {
        // 卡上的节目、歌、短片要出声：静音键开着也放（默认的 ambient 会被静音键关掉）。
        #if os(iOS)
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            formMediaLog.error("audio session for card media: \(error.localizedDescription, privacy: .public)")
        }
        #endif
        let player = AVPlayer(url: url)
        if start > 0 { player.seek(to: CMTime(seconds: start, preferredTimescale: 600)) }
        avPlayer = player
        loaded = url
        started = true
        position = start
    }

    /// 放或停。rewind：停下（或放完）回到开头，读词那种几秒的声音。
    func toggle(_ url: URL, rewind: Bool) {
        if loaded != url { load(url, at: 0) }
        guard let avPlayer else { return }
        if playing {
            avPlayer.pause()
            if rewind { avPlayer.seek(to: .zero); position = 0 }
            playing = false
            ticker?.cancel()
            return
        }
        if let item = avPlayer.currentItem, item.duration.isNumeric, avPlayer.currentTime() >= item.duration { avPlayer.seek(to: .zero) }
        avPlayer.play()
        playing = true
        tick(rewind: rewind)
    }

    func seek(to seconds: Double) {
        avPlayer?.seek(to: CMTime(seconds: seconds, preferredTimescale: 600))
        position = seconds
    }

    func stop() {
        avPlayer?.pause()
        playing = false
        ticker?.cancel()
    }

    /// 放的时候每 0.2 秒读一次走到哪了；放完了停下。
    private func tick(rewind: Bool) {
        ticker?.cancel()
        ticker = Task { [weak self] in
            while !Task.isCancelled, let self, let player = self.avPlayer {
                self.position = player.currentTime().seconds
                if let item = player.currentItem, item.duration.isNumeric {
                    self.duration = item.duration.seconds
                    if player.currentTime() >= item.duration {
                        self.playing = false
                        // 放完都回到开头（短的声音、视频、节目一样），下次点从头放。
                        self.seek(to: 0)
                        return
                    }
                }
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
    }
}

#if os(iOS)
/// 视频铺满（裁边，不留黑边）。
struct PlayerLayerView: UIViewRepresentable {
    let player: AVPlayer

    func makeUIView(context: Context) -> PlayerUIView {
        let view = PlayerUIView()
        view.playerLayer.player = player
        view.playerLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ view: PlayerUIView, context: Context) { view.playerLayer.player = player }

    final class PlayerUIView: UIView {
        override static var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as? AVPlayerLayer ?? AVPlayerLayer() }
    }
}
#else
struct PlayerLayerView: NSViewRepresentable {
    let player: AVPlayer

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        let layer = AVPlayerLayer(player: player)
        layer.videoGravity = .resizeAspectFill
        view.layer = layer
        view.wantsLayer = true
        return view
    }

    func updateNSView(_ view: NSView, context: Context) { (view.layer as? AVPlayerLayer)?.player = player }
}
#endif
