import SwiftUI

/// 页面和卡里的三种状态：在取、取不到、空着。
/// 在取的时候是 Sofy 自己在想（歪头、眼睛往上瞟），下面一排纸面骨架按内容的样子先占好位置，到了原地换成真的；
/// 不用系统的转圈。按钮里的小转圈（登录、买）是按钮自己的状态，不算页面在取。

/// 一页还在取：小 Sofy 在想，旁边一句（没有就只是 Sofy），下面几道纸面骨架。
struct SofyWorking: View {
    var text: String?
    /// 下面几道骨架：0 就只有 Sofy 那一行。
    var lines = 3

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HStack(spacing: Space.inline) {
                SofyView(mood: .think, style: .badge)
                    .frame(width: 34, height: 28)
                    .accessibilityHidden(true)
                if let text { Text(text).sofyText(.caption) }
            }
            if lines > 0 { PaperSkeleton(lines: lines) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(text.map { Text($0) } ?? Text("正在取", comment: "读屏：页面还在取内容，Sofy 在想"))
    }
}

/// 纸面骨架：几道圆头的浅灰横条，最后一道短一点，整块一起慢慢呼吸（不是闪烁的光带，光只落在东西上）。
struct PaperSkeleton: View {
    var lines = 3

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30)) { timeline in
            let phase = (sin(timeline.date.timeIntervalSinceReferenceDate * 2 * .pi / 1.6) + 1) / 2
            VStack(alignment: .leading, spacing: Space.inline) {
                ForEach(0..<lines, id: \.self) { index in
                    Capsule()
                        .fill(Color.ink.opacity(Fill.subtle))
                        .frame(height: 12)
                        .frame(maxWidth: index == lines - 1 && lines > 1 ? 180 : .infinity, alignment: .leading)
                }
            }
            .opacity(0.6 + 0.4 * phase)
        }
        .accessibilityHidden(true)
    }
}

/// 取不到：一行灰字说怎么了，后面一个「再试一次」。不用红字、不弹框。
struct SofyRetry: View {
    let text: String
    let action: () -> Void

    var body: some View {
        HStack(spacing: Space.inline) {
            Text(text).sofyText(.caption)
            Button(action: action) {
                Text("再试一次", comment: "取不到内容时的按钮：再取一次").font(.label15).foregroundStyle(Color.ink)
            }
            .buttonStyle(PressableStyle())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
