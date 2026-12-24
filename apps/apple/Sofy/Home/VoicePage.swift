import AVFoundation
import SwiftUI
import os
import SofyLog

/// 设置里的「Sofy 的声音」：手机自带的声音，或者下载一个更自然的（LocalNeuralVoice）。
/// 两行二选一，选中的那行右边一个墨色勾；每行都能先试听，更自然的那个没下也能听（安装包里每个声音带了一句 25 KB 的样音）。
/// 更自然的声音有几个不同类型的，下面一张卡挑用哪个，挑了就是用更自然的声音。
/// 选了更自然的就开始下，行里写着下到多少，下好自动换过去；下载的声音可以删掉，空间就回来了。
struct VoicePage: View {
    @State private var voice = NaturalVoice.shared
    @State private var preview = VoicePreview()
    @State private var confirmsRemove = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.row) {
                HubListCard(separatorInset: Space.card) {
                    systemRow
                    naturalRow
                }
                if LocalNeuralVoice.isSupported {
                    Text("更自然的声音有几种，挑一个你听着舒服的", comment: "设置里 Sofy 的声音那页：几个下载的声音上面的一行字")
                        .sofyText(.caption)
                        .padding(.horizontal, PageLayout.outsideInset)
                        .padding(.top, Space.row)
                    HubListCard(separatorInset: Space.card) {
                        ForEach(VoicePack.current.speakers) { speaker in
                            VoiceOption(
                                title: speaker.name,
                                detail: speaker.detail,
                                selected: voice.chosen && voice.speaker == speaker,
                                playing: preview.playing == .natural(speaker.id),
                                onPreview: { preview.toggle(.natural(speaker.id)) },
                                onSelect: { voice.choose(speaker) }
                            )
                        }
                    }
                }
                // 只念中文这件事要说清楚：英文、日文界面的人选了也听不出变化。
                Text("更自然的声音在手机上合成，不用联网。目前只念中文，别的语言还是手机自带的声音。", comment: "设置里 Sofy 的声音那页，两个选项下面的说明")
                    .sofyText(.caption)
                    .padding(.horizontal, PageLayout.outsideInset)
                if voice.phase == .ready {
                    Button(String(localized: "voice.remove", defaultValue: "删掉下载的声音", comment: "设置里 Sofy 的声音那页：删掉下载的声音包")) { confirmsRemove = true }
                        .sofyText(.caption)
                        .buttonStyle(.plain)
                        .frame(minHeight: Control.button)
                        .padding(.horizontal, PageLayout.outsideInset)
                        .confirmationDialog(String(localized: "删掉下载的声音？"), isPresented: $confirmsRemove, titleVisibility: .visible) {
                            Button(String(localized: "voice.remove.confirm", defaultValue: "删掉", comment: "确认删掉下载的声音包"), role: .destructive) { voice.remove() }
                            Button("取消", role: .cancel) {}
                        } message: {
                            Text("腾出 \(Self.packSize)，Sofy 换回手机自带的声音。想用的时候再下。", comment: "删掉声音包前的说明，中间是能腾出的大小")
                        }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.card)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle(String(localized: "voice.title", defaultValue: "Sofy 的声音", comment: "设置里选 Sofy 用什么声音的那一页的标题"))
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear { preview.stop() }
    }

    private static let packSize = ByteCountFormatter.string(fromByteCount: VoicePack.current.totalSize, countStyle: .file)

    /// 选中的是手机自带的：没选更自然的，或者选了但还没下好（下好之前念的都是手机自带的）。
    private var systemSelected: Bool { !voice.isActive }

    private var systemRow: some View {
        VoiceOption(
            title: String(localized: "voice.system", defaultValue: "手机自带", comment: "设置里 Sofy 的声音：用 iPhone 系统的声音"),
            detail: String(localized: "不用下载，马上能用", comment: "设置里 Sofy 的声音：手机自带那行的说明"),
            selected: systemSelected,
            playing: preview.playing == .system,
            onPreview: { preview.toggle(.system) },
            onSelect: { voice.useSystem() }
        )
    }

    private var naturalRow: some View {
        VoiceOption(
            title: String(localized: "voice.natural", defaultValue: "更自然的声音", comment: "设置里 Sofy 的声音：下载到手机上的神经网络声音"),
            detail: naturalDetail,
            selected: voice.isActive,
            playing: preview.playing == .natural(voice.speaker.id),
            progress: downloading,
            onPreview: { preview.toggle(.natural(voice.speaker.id)) },
            onSelect: {
                if case .downloading = voice.phase { voice.cancelDownload() } else { voice.useNatural() }
            }
        )
    }

    private var downloading: Double? {
        if case .downloading(let fraction) = voice.phase { return fraction }
        return nil
    }

    private var naturalDetail: String {
        switch voice.phase {
        case .absent: String(localized: "更像真人说话，要下载 \(Self.packSize)", comment: "设置里更自然的声音那行：还没下载，后面是大小")
        case .downloading(let fraction): String(localized: "正在下载 \(Int(fraction * 100))%，点一下停", comment: "设置里更自然的声音那行：下载中的进度")
        case .ready: String(localized: "正在用的是\(voice.speaker.name)，占 \(Self.packSize)", comment: "设置里更自然的声音那行：已经下好，前面是挑的声音的名字，后面是占的空间")
        case .failed(let message): message
        }
    }
}

/// 一个选项：名字、一行灰字，右边先是试听，再是选中的勾（在下载时是一圈进度）。整行点了就是选它。
private struct VoiceOption: View {
    let title: String
    let detail: String
    let selected: Bool
    let playing: Bool
    var progress: Double?
    let onPreview: () -> Void
    let onSelect: () -> Void

    var body: some View {
        HStack(spacing: Space.row) {
            Button(action: onSelect) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).sofyText(.name).lineLimit(1)
                    Text(detail).sofyText(.caption).lineLimit(2)
                        .contentTransition(.numericText())
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(minHeight: HubRowMetrics.manage)
                .contentShape(.rect)
            }
            .buttonStyle(PressableStyle())
            .accessibilityAddTraits(selected ? .isSelected : [])
            ChipButton(title: playing ? String(localized: "voice.preview.stop", defaultValue: "停", comment: "试听声音时的停止按钮") : String(localized: "voice.preview", defaultValue: "试听", comment: "设置里试听 Sofy 的声音"), soft: true, action: onPreview)
            mark.frame(width: 24, height: 24)
        }
        .padding(.horizontal, Space.card)
    }

    @ViewBuilder private var mark: some View {
        if let progress {
            ZStack {
                Circle().stroke(Color.ink.opacity(Fill.regular), lineWidth: 2.5)
                Circle().trim(from: 0, to: max(progress, 0.02))
                    .stroke(Color.ink, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(Motion.small, value: progress)
            }
            .accessibilityLabel(String(localized: "下载了 \(Int(progress * 100))%", comment: "读屏：声音包下载进度"))
        } else if selected {
            HubCheck().accessibilityLabel(String(localized: "voice.selected", defaultValue: "正在用", comment: "读屏：选中的这个声音"))
        } else {
            Circle().stroke(Color.ink.opacity(Fill.regular), lineWidth: 1.5)
        }
    }
}

/// 试听：手机自带的现念一句，更自然的放安装包里那个声音的样音（voice-preview-<声音>.m4a，和下载的是同一个声音念的）。
@MainActor
@Observable
private final class VoicePreview {
    enum Kind: Equatable {
        case system
        /// 更自然的声音里的哪一个。
        case natural(String)
    }

    private(set) var playing: Kind?

    @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var watcher: Task<Void, Never>?

    /// 两种声音念的是同一句。
    private static let line = String(localized: "voice.preview.line", defaultValue: "你好，我是 Sofy。下载以后，我就用这个声音跟你说话。", comment: "设置里试听手机自带的声音时念的那句；更自然的声音的样音念的也是这句中文")

    func toggle(_ kind: Kind) {
        let wasPlaying = playing
        stop()
        guard wasPlaying != kind else { return }
        #if os(iOS)
        Logger.voice.attempt("set preview audio session") {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try AVAudioSession.sharedInstance().setActive(true)
        }
        #endif
        switch kind {
        case .system:
            let utterance = AVSpeechUtterance(string: Self.line)
            utterance.voice = LocalVoice.voice(for: Self.line)
            utterance.rate = AVSpeechUtteranceDefaultSpeechRate
            synthesizer.speak(utterance)
            playing = .system
            watch { [synthesizer] in synthesizer.isSpeaking }
        case .natural(let speaker):
            guard let url = Bundle.main.url(forResource: "voice-preview-\(speaker)", withExtension: "m4a"),
                  let player = Logger.voice.attempt("open voice preview", { try AVAudioPlayer(contentsOf: url) }) else { return }
            self.player = player
            player.play()
            playing = kind
            watch { [player] in player.isPlaying }
        }
    }

    func stop() {
        watcher?.cancel()
        synthesizer.stopSpeaking(at: .immediate)
        player?.stop()
        player = nil
        playing = nil
    }

    /// 念完了把「停」换回「试听」。
    private func watch(_ isPlaying: @escaping @MainActor () -> Bool) {
        watcher = Task {
            try? await Task.sleep(for: .milliseconds(300))
            while !Task.isCancelled, isPlaying() {
                try? await Task.sleep(for: .milliseconds(150))
            }
            if !Task.isCancelled { playing = nil }
        }
    }
}
