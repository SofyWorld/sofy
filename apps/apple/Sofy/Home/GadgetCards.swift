import SwiftUI
import SofyWire

/// 不走卡片数据的两样东西：任意门和第一版留下的草稿。日程、计划、整理都已经是 AUI 卡片（见 CardKit）。
/// 它们也用 CardKit 的同一套底板和字阶。

// MARK: 任意门

/// 任意门：通往一个故事世界。没去过时是一扇开着的门，主持人站在门里；去过之后这张卡就是那个世界的存档，
/// 写着停在哪，点"接着玩"回去。
struct DoorCard: View {
    let invite: WireInvite
    let onOpen: () -> Void
    let onContinue: (String) -> Void

    /// 后端没有单独的"走完了"字段，只在 status 那句话里按他的语言写（apps/api/messages 的 invite.ended）：六种都认，老卡的「走完」也认。
    private var ended: Bool {
        guard let status = invite.status else { return false }
        return status.contains("走完") || Self.endedStatuses.contains(status)
    }

    private static let endedStatuses: Set<String> = ["This chapter is over", "この章はおしまい", "이번 이야기는 끝났어요", "Este capítulo terminó"]

    var body: some View {
        CardShell(title: nil) {
            DoorArt(host: invite.host, open: !ended)
                .frame(maxWidth: .infinity)
                .overlay(alignment: .topTrailing) {
                    if ended { Stamp(text: String(localized: "走完了", comment: "任意门卡上盖的章：这个故事世界这一段已经走完")) }
                }
                .padding(.top, Space.pair)
            VStack(alignment: .leading, spacing: Space.pair) {
                Text(invite.title)
                    .sofyText(.headline)
                    .lineLimit(2)
                Text(invite.status ?? invite.reason)
                    .font(.small14)
                    .lineSpacing(2)
                    .foregroundStyle(Color.mute)
                    .lineLimit(3)
            }
            .padding(.top, Space.row)
        } actions: {
            if let worldId = invite.worldId, invite.accepted {
                CardButton(title: ended ? String(localized: "再去看看", comment: "任意门卡：故事走完后回去看看") : String(localized: "接着玩", comment: "任意门卡：回到故事世界接着玩"), primary: !ended) { onContinue(worldId) }
            } else if !invite.accepted {
                CardButton(title: String(localized: "去看看", comment: "任意门卡：第一次进这个故事世界"), primary: true, action: onOpen)
            }
        }
    }
}

/// 一扇门：拱形门框，门里透出这个世界的颜色，主持人站在里面；关上时门板合起来。
struct DoorArt: View {
    let host: WireHost
    var open = true

    var body: some View {
        let character = HostCharacter(wire: host)
        ZStack(alignment: .bottom) {
            Capsule()
                .fill(Color.ink)
                .frame(width: 176, height: 2)
            ZStack(alignment: .bottom) {
                ArchShape()
                    .fill(character.ink.opacity(Fill.regular))
                if open {
                    WorldFigure(host: character, style: .badge, backdrop: Color.card.mix(with: character.ink, by: 0.14))
                        .frame(width: 58)
                        .padding(.bottom, 4)
                } else {
                    ArchShape().fill(Color.card)
                    Rectangle().fill(Color.ink).frame(width: 1.2)
                }
                ArchShape()
                    .stroke(Color.ink, style: StrokeStyle(lineWidth: 2, lineCap: .round))
            }
            .frame(width: 82, height: 112)
            .overlay(alignment: .bottomTrailing) {
                if open {
                    DoorLeaf()
                        .fill(Color.card)
                        .overlay(DoorLeaf().stroke(Color.ink, style: StrokeStyle(lineWidth: 2, lineJoin: .round)))
                        .frame(width: 30, height: 104)
                        .offset(x: 30)
                }
            }
        }
        .frame(height: 118)
        .accessibilityElement()
        .accessibilityLabel(open ? String(localized: "一扇开着的门，\(host.name)在门里") : String(localized: "一扇关着的门"))
    }
}

/// 拱形门框：上面半圆，下面直边，底边开口。
struct ArchShape: Shape {
    func path(in rect: CGRect) -> Path {
        let radius = rect.width / 2
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + radius))
        path.addArc(center: CGPoint(x: rect.midX, y: rect.minY + radius), radius: radius,
                    startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false)
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
        return path
    }
}

/// 推开的门板：从门框右边往外斜出去。
private struct DoorLeaf: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + rect.height * 0.12))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - rect.height * 0.06))
        path.closeSubpath()
        return path
    }
}

/// 盖在卡上的一个章：衬线字，细边框，歪一点。
private struct Stamp: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(.footnote, design: .serif).weight(.heavy))
            .tracking(1.5)
            .foregroundStyle(Color.ink)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .overlay(RoundedRectangle(cornerRadius: Radius.mark).stroke(Color.ink, lineWidth: 1.6))
            .rotationEffect(.degrees(-9))
            .opacity(0.85)
    }
}

// MARK: 写好的

/// 替他写好的一段话（这个道具已经停用，只为以前对话里留下的卡片）。
struct DraftCard: View {
    let draft: WireDraft
    @State private var copied = false

    var body: some View {
        CardShell(title: draft.subject ?? draft.title, detail: draft.to.map { String(localized: "给\($0)", comment: "写好的一段话是给谁的，后面是人名") }) {
            Text(draft.text)
                .font(.body15)
                .lineSpacing(5)
                .foregroundStyle(Color.inkSoft)
                .textSelection(.enabled)
        } actions: {
            CardButton(title: copied ? String(localized: "已复制") : String(localized: "复制", comment: "按钮：把写好的话复制下来"), symbol: copied ? "checkmark" : nil, action: copy)
        }
    }

    private func copy() {
        UIPasteboard.general.string = [draft.subject, draft.text].compactMap { $0 }.joined(separator: "\n\n")
        withAnimation(Motion.quick) { copied = true }
        Task {
            try? await Task.sleep(for: .seconds(1.8))
            withAnimation(Motion.quick) { copied = false }
        }
    }
}
