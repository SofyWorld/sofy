import AVFoundation
import SwiftUI
import os
import SofyLog

/// 详情里的一集播客（card-report 的 plate，media 积木 face 为 audio）：封面、这一集的标题、播放键。
/// 地址是音频文件就在 App 里直接放；不是（播客在苹果目录里的那一页）就交给系统，在播客 App 里听。
struct AudioPlate: View {
    let url: URL
    let cover: URL?
    let title: String?
    let ink: Color
    let mute: Color
    @Environment(\.openURL) private var openURL
    private let player = EpisodePlayer.shared

    private var playable: Bool { EpisodePlayer.isAudio(url) }
    private var playing: Bool { player.current == url && player.playing }

    var body: some View {
        Button {
            if playable { player.toggle(url) } else { openURL(url) }
        } label: {
            HStack(spacing: 12) {
                if let cover {
                    ImageGate(url: cover) {
                        CollageImage(url: cover)
                            .frame(width: 64, height: 64)
                            .clipShape(RoundedRectangle(cornerRadius: Radius.inset, style: .continuous))
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    if let title { Text(title).font(.small14).foregroundStyle(ink).lineLimit(2).multilineTextAlignment(.leading) }
                    Text(playable ? (playing ? String(localized: "正在放", comment: "详情里一集播客：正在 App 里放") : String(localized: "点了就在这里听", comment: "详情里一集播客：点了在 App 里直接放"))
                         : String(localized: "去播客里听", comment: "详情里一档播客：点了打开系统的播客 App"))
                        .font(.small14)
                        .foregroundStyle(mute)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: playable ? (playing ? "pause.fill" : "play.fill") : "arrow.up.forward")
                    .font(.glyph(.regular, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Color.ink, in: Circle())
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(Text(title ?? String(localized: "播客", comment: "详情里一集播客的无障碍名字")))
    }
}

/// App 里放播客的那一个播放器：一次只放一条，换一条就停上一条；Sofy 念东西时先停。
@MainActor @Observable
final class EpisodePlayer {
    static let shared = EpisodePlayer()

    private(set) var current: URL?
    private(set) var playing = false
    @ObservationIgnored private var player: AVPlayer?

    /// 地址是不是一个音频文件（订阅源里的 enclosure）。
    nonisolated static func isAudio(_ url: URL) -> Bool {
        ["mp3", "m4a", "aac", "wav", "ogg", "opus"].contains(url.pathExtension.lowercased())
    }

    func toggle(_ url: URL) {
        if current == url, let player {
            if playing { player.pause() } else { player.play() }
            playing.toggle()
            return
        }
        SofyVoice.shared.stop()
        #if os(iOS)
        // 静音键打开时也要出声；Mac 没有音频会话，直接放。
        Logger.voice.attempt("set audio plate session") {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try AVAudioSession.sharedInstance().setActive(true)
        }
        #endif
        player?.pause()
        let next = AVPlayer(url: url)
        player = next
        current = url
        next.play()
        playing = true
    }

    func stop() {
        player?.pause()
        playing = false
    }
}
