import SwiftUI
import SofyCore
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// 几个方案挑一个带走：Sofy 排了两三个方案，画成一张纸上的一排票根。
/// 每张票左边是彩色的存根，写宋体大号的序号；右边白色的票身写方案名和一句说明；存根和票身之间一道虚线的撕口，两头各咬一个半圆缺口。
/// 点一张：它拿起来、微微一歪（落定的弹簧），然后像撕下来一样离开（不再飞进左上角的主控台，那个入口没了）；
/// 别的票退后到 82%，原来的位置留一圈虚线框。只给"挑一个方案带走"用，普通的选项还是胶囊。
struct TicketPicker: View {
    let choices: [FeedItem.Choice]
    let onChoose: (FeedItem.Choice) -> Void

    @State private var picked: String?
    /// 拿起来以后飞走了：原位只剩虚线框。
    @State private var flown = false

    var body: some View {
        VStack(spacing: Space.inline) {
            ForEach(Array(choices.enumerated()), id: \.element.id) { index, choice in
                let isPicked = picked == choice.id
                ZStack {
                    // 撕走以后原位留的虚线框。
                    TicketShape()
                        .stroke(Color.mute.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
                        .opacity(isPicked && flown ? 1 : 0)
                    Button { pick(choice) } label: {
                        TicketFace(number: index + 1, title: choice.title, detail: choice.detail, lifted: isPicked)
                    }
                    .buttonStyle(PressableStyle())
                    .disabled(picked != nil)
                    .scaleEffect(isPicked ? Depth.liftedScale : 1)
                    .rotationEffect(.degrees(isPicked ? -3 : 0))
                    .offset(y: isPicked ? -6 : 0)
                    .opacity(isPicked && flown ? 0 : 1)
                    .steppedBack(picked != nil && !isPicked)
                    .zIndex(isPicked ? 1 : 0)
                }
                .frame(height: TicketFace.height)
                .zIndex(isPicked ? 1 : 0)
            }
        }
        .padding(Space.inline)
        // 一张纸：票是从这张纸上撕下来的。纸是凹进去的一块，票贴在上面；纸的圆角 = 票的圆角 + 两者之间的 8（同心）。
        .background { RecessedBackground(shape: RoundedRectangle(cornerRadius: TicketShape.radius + Space.inline, style: .continuous)) }
        .haptic(.press, trigger: picked) { _, new in new != nil }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("挑一个方案")
    }

    private func pick(_ choice: FeedItem.Choice) {
        guard picked == nil else { return }
        withAnimation(Motion.settle) { picked = choice.id }
        Task { @MainActor in
            // 先让它拿起来、歪一下，再撕下来。
            try? await Task.sleep(for: .milliseconds(260))
            withAnimation(Motion.small) { flown = true }
            try? await Task.sleep(for: .seconds(Motion.sceneSeconds))
            onChoose(choice)
        }
    }
}

/// 一张票：彩色存根 + 白色票身，中间虚线撕口。
struct TicketFace: View {
    let number: Int
    let title: String
    let detail: String?
    var lifted = false

    static let height: CGFloat = 84
    nonisolated static let stub: CGFloat = 68

    var body: some View {
        let tone = TaskTone.guess(title, detail)
        HStack(spacing: 0) {
            Text(verbatim: "\(number)")
                .font(.ticketNumber)
                .foregroundStyle(tone.onField)
                .frame(width: Self.stub)
                .frame(maxHeight: .infinity)
                .background { ToneField(tone: tone, cornerRadius: .zero).clipped() }
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(title)
                    .sofyText(.faceTitle)
                    .lineLimit(1)
                if let detail {
                    Text(detail)
                        .sofyText(.caption)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, Space.card - Space.pair)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .background(Color.card)
        }
        .frame(height: Self.height)
        .clipShape(TicketShape())
        // 撕口：存根和票身之间一道虚线。
        .overlay(alignment: .leading) {
            Rectangle()
                .stroke(Color.mute.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                .frame(width: 0.5)
                .padding(.vertical, TicketShape.notch + 2)
                .offset(x: Self.stub)
        }
        .background {
            // 影子挂在票的形状上：贴着时小而软，拿起来时大而软，都笔直往下。
            TicketShape()
                .fill(Color.card)
                .shadow(color: Depth.neutralShadow.opacity(lifted ? 0.22 : 0.10), radius: lifted ? 16 : 4, y: lifted ? 14 : 2)
        }
        .contentShape(TicketShape())
        .accessibilityElement(children: .combine)
    }
}

/// 票的外形：圆角矩形，存根和票身交界的上下两头各咬掉一个半圆。
struct TicketShape: Shape {
    static let radius: CGFloat = 16
    static let notch: CGFloat = 6

    func path(in rect: CGRect) -> Path {
        let body = Path(roundedRect: rect, cornerRadius: Self.radius, style: .continuous)
        let x = rect.minX + TicketFace.stub
        var notches = Path()
        notches.addEllipse(in: CGRect(x: x - Self.notch, y: rect.minY - Self.notch, width: Self.notch * 2, height: Self.notch * 2))
        notches.addEllipse(in: CGRect(x: x - Self.notch, y: rect.maxY - Self.notch, width: Self.notch * 2, height: Self.notch * 2))
        return body.subtracting(notches)
    }
}
