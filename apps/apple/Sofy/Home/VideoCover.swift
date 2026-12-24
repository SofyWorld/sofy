import SwiftUI
import SofyWire

/// 卡面上的一张图；是视频的封面时（后端取图的条目是 video|网址）加一个播放的圆，封面慢慢推近一点又退回去，
/// 点了在 App 里打开原文看（能看的东西就让他看出来能看）。不是视频就是一张照片。
struct VideoCover: View {
    let url: URL
    var video: URL?
    /// 字旁边的小图：播放的圆小一号。
    var small = false
    @Environment(\.openURL) var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var drifting = false

    var body: some View {
        if let video {
            Button { openURL.inApp(video) } label: {
                ZStack {
                    CollageImage(url: url)
                        .scaleEffect(drifting ? 1.06 : 1)
                    Image(systemName: "play.fill")
                        .font(.glyph(small ? .regular : .large, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: small ? Control.chip : Control.large, height: small ? Control.chip : Control.large)
                        .background(.black.opacity(Fill.faded), in: Circle())
                }
                .contentShape(.rect)
            }
            .buttonStyle(PressableStyle())
            .accessibilityLabel(Text("看视频", comment: "详情里一段视频的封面：点了在应用里打开看"))
            .onAppear { if !reduceMotion { withAnimation(Motion.drift) { drifting = true } } }
        } else {
            CollageImage(url: url)
        }
    }
}
