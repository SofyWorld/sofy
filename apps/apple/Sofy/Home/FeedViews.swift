import SwiftUI
import os
import SofyWire
import SofyCore
import SofyLog

struct FeedRow: View {
    let item: FeedItem
    /// 这一条是 Sofy 正在做的这一轮的过程（还没答完）。
    var live = false
    let onChoose: (FeedItem.Choice) -> Void
    var onAcceptInvite: (WireInvite) -> Void = { _ in }
    /// 卡片上的日程加进了手机日历，参数是那一条的 id。
    var onEventAdded: (String) -> Void = { _ in }
    /// 邀请卡上点"接着玩"，参数是世界的 id。
    var onContinueWorld: (String) -> Void = { _ in }
    /// 卡片上的按钮：说的话和那张卡的 key。
    var onReply: (String, String?) -> Void = { _, _ in }
    /// 他对 Sofy 排的一张卡的反应：那一条的 id、哪种反应、好看时抽出来的模板。
    var onPageSignal: (String, PageSignal, JSONValue?) -> Void = { _, _, _ in }
    /// 他长按 Sofy 的话点了个表情：那一条的 id、哪个表情。不给就不出表情那一排。
    var onReact: ((String, String) -> Void)?
    /// 他长按 Sofy 的话选了"举报这条"：那一条的 id、按着的那条气泡的字。不给就不出这一项。
    var onReport: ((String, String) -> Void)?
    /// 拍一拍那一行里写的名字。
    var sofyName = "Sofy"

    var body: some View {
        switch item.kind {
        case .timestamp(let text):
            Text(text)
                .font(.small14.weight(.medium))
                .monospacedDigit()
                .foregroundStyle(Color.mute)
                .frame(maxWidth: .infinity)
                .padding(.top, 6)
                .padding(.bottom, 10)

        case .scene(let text):
            HStack(spacing: 10) {
                Rectangle().fill(Color.line).frame(height: 0.5)
                Text(text)
                    .sofyText(.caption)
                    .lineLimit(1)
                    .fixedSize()
                Rectangle().fill(Color.line).frame(height: 0.5)
            }
            .padding(.horizontal, 24)
            .padding(.top, 14)
            .padding(.bottom, 12)

        case .sofy(let blocks):
            SofyBubble(blocks: blocks, itemID: item.id, reaction: item.reaction, onReact: onReact.map { react in { react(item.id, $0) } },
                       onReport: onReport.map { report in { report(item.id, $0) } })
                .bubbleWidth(alignment: .leading)

        case .host(let text):
            SofyBubble(blocks: [.paragraph(text)])
                .bubbleWidth(alignment: .leading)

        case .user(let text):
            VStack(alignment: .trailing, spacing: 4) {
                // 他发的照片在话的上面，一张一张靠右排。
                ForEach(Array(item.photos.enumerated()), id: \.offset) { _, photo in
                    FeedPhotoView(photo: photo)
                }
                ForEach(item.files) { file in
                    FileTile(file: file)
                }
                if let voice = item.voice {
                    VoiceNoteBubble(clip: voice, transcript: text)
                } else if !text.isEmpty {
                    Text(text)
                        .bubbleText()
                        .foregroundStyle(Color.canvas)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(Color.ink, in: .rect(cornerRadius: Radius.bubble, style: .continuous))
                        .contentShape(.contextMenuPreview, .rect(cornerRadius: Radius.bubble, style: .continuous))
                        .contextMenu { MessageMenu(text: text) }
                }
            }
            .overlay(alignment: .topLeading) {
                if let reaction = item.reaction {
                    ReactionBadge(emoji: reaction, byYou: false)
                        .offset(x: -10, y: -14)
                        .transition(.scale(scale: 0.4, anchor: .bottomTrailing).combined(with: .opacity))
                }
            }
            // 点了表情给角标让出位置，不压到上一条。
            .padding(.top, item.reaction == nil ? 0 : 12)
            .animation(Motion.pop, value: item.reaction)
            .bubbleWidth(alignment: .trailing)

        case .choices(let choices):
            // 几个方案挑一个带走：一排票根。普通的快捷回复还是胶囊。
            if choices.contains(where: { $0.detail != nil }) {
                TicketPicker(choices: choices, onChoose: onChoose)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 4)
            } else {
                HStack(spacing: 8) {
                    ForEach(choices) { choice in
                        ChoicePill(choice: choice) { onChoose(choice) }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 4)
                .padding(.bottom, 2)
            }

        case .systemNote(let symbol, let text):
            Label(text, systemImage: symbol)
                .sofyText(.caption)
                .labelStyle(CompactLabelStyle())
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
                .frame(maxWidth: .infinity, alignment: .leading)

        case .nudge(let fromSofy):
            NudgeLine(name: sofyName, fromSofy: fromSofy)

        case .steps(let steps):
            StepsRow(steps: steps, live: live)

        case .invite(let invite):
            DoorCard(invite: invite, onOpen: { onAcceptInvite(invite) }, onContinue: onContinueWorld)
                .bubbleWidth(alignment: .leading)
                .padding(.vertical, 2)

        case .journey(let journey):
            JourneyCard(journey: journey)
                .padding(.vertical, 8)

        case .draft(let draft):
            DraftCard(draft: draft)
                .bubbleWidth(alignment: .leading)
                .padding(.vertical, 2)

        case .document(let file, let summary):
            DocumentCard(file: file, summary: summary)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 2)

        case .card(let card):
            // 卡片占满信息流的宽（393 屏上 353），不跟气泡一样只占 78%。
            AUICardView(card: card, context: .chat, onReply: { onReply($0, card.key) },
                        onEventAdded: { onEventAdded(item.id) }, onOpenWorld: onContinueWorld, itemId: item.id)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 2)

        case .page(let page):
            PageCardView(itemID: item.id, page: page, onReply: { onReply($0, nil) }, onSignal: { onPageSignal(item.id, $0, $1) })
                .frame(maxWidth: .infinity)
                .padding(.vertical, 2)

        case .cardGroup(let members):
            CardGroupRow(members: members, onReply: onReply, onEventAdded: onEventAdded, onOpenWorld: onContinueWorld)
                .padding(.vertical, 2)
        }
    }
}

/// 从世界回来后留下的一张卡：去了哪、多久、发生了什么。居中，不属于任何一方。
private struct JourneyCard: View {
    let journey: WireJourney

    var body: some View {
        VStack(spacing: Space.inline) {
            HStack(spacing: Space.inline) {
                HostBadge(host: journey.host, size: 26)
                Text("从《\(journey.worldTitle)》回来")
                    .sofyText(.item)
            }
            Text(journey.summary)
                .sofyText(.caption)
                .multilineTextAlignment(.center)
                .lineLimit(5)
            Text(journey.ended
                 ? String(localized: "第 \(journey.episodeIndex) 集走完了，待了 \(journey.minutes) 分钟")
                 : String(localized: "第 \(journey.episodeIndex) 集还没走完，待了 \(journey.minutes) 分钟"))
                .font(.small14.weight(.medium))
                .monospacedDigit()
                .foregroundStyle(Color.mute)
        }
        .padding(Space.card)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).fill(Color.panel))
        .padding(.horizontal, 12)
    }
}

/// 选项是他对 Sofy 一句问话的几种回答，地位相同，样子也一样：浅灰实底、没有边、墨色字。
private struct ChoicePill: View {
    let choice: FeedItem.Choice
    let action: () -> Void

    var body: some View {
        // 几个选项地位相同，同一个样子：浅底胶囊，和全 App 的次按钮同一个家族。
        Button(choice.title, action: action)
            .buttonStyle(.sofy(.secondary))
    }
}

/// Sofy 这一轮查了什么、看了哪页：平时收成一行"查了 3 次资料"，点一下展开逐条看，再点收起。
private struct StepsRow: View {
    let steps: [FeedItem.Step]
    let live: Bool
    @State private var expanded = false

    private var summary: String {
        if live { return String(localized: "正在查资料") }
        let searches = steps.count { $0.symbol == "magnifyingglass" }
        let reads = steps.count - searches
        switch (searches > 0, reads > 0) {
        case (true, true): return String(localized: "查了 \(searches) 次资料，看了 \(reads) 个网页")
        case (true, false): return String(localized: "查了 \(searches) 次资料")
        case (false, true): return String(localized: "看了 \(reads) 个网页")
        case (false, false): return ""
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(Motion.quick) { expanded.toggle() }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "magnifyingglass").imageScale(.small)
                    Text(summary)
                        .contentTransition(.opacity)
                    Image(systemName: "chevron.right")
                        .font(.glyph(.small))
                        .rotationEffect(.degrees(expanded ? 90 : 0))
                }
                .sofyText(.caption)
                .padding(.vertical, 4)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(expanded ? Text("收起过程") : Text("展开看查了什么"))

            if expanded {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                        Label(step.text, systemImage: step.symbol)
                            .labelStyle(CompactLabelStyle())
                            .lineLimit(2)
                    }
                }
                .sofyText(.caption)
                .padding(.leading, 10)
                .overlay(alignment: .leading) {
                    Rectangle().fill(Color.line).frame(width: 1)
                }
                .padding(.leading, 6)
                .padding(.bottom, 4)
                .transition(.opacity.combined(with: .offset(y: -4)))
            }
        }
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(Motion.fade, value: live)
    }
}

struct CompactLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        // 小字折行时，图标对齐第一行。
        HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
            configuration.icon.imageScale(.small)
            configuration.title
        }
    }
}

/// 按下时缩到 0.97、120ms，配一下轻触感，代替系统按钮的高亮变灰。
struct PressableStyle: ButtonStyle {
    /// 点了真的会发生点什么才给按下去的样子和轻触感。
    /// 按钮本来就会做事，默认 true；卡片外面套的按钮由点开以后有没有新东西决定，传 false 就是一张静止的卡。
    var interactive = true

    func makeBody(configuration: Configuration) -> some View {
        let pressed = interactive && configuration.isPressed
        configuration.label
            .scaleEffect(pressed ? 0.97 : 1)
            .animation(Motion.press, value: pressed)
            .haptic(.press, trigger: pressed) { _, now in now }
    }
}

extension View {
    /// 正文：16pt 系统字体（随动态字体缩放），行距宽松。中文 17pt 一行太满，16pt 加宽行距读起来更舒展。
    func bubbleText() -> some View {
        font(.callout).lineSpacing(5)
    }
}

/// 气泡最宽占一行的 78%（一行十五六个字最好读），短内容按自身宽度，贴左或贴右。
private struct BubbleWidthLayout: Layout {
    var fraction: CGFloat = 0.78
    var alignment: HorizontalAlignment

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let available = proposal.width ?? .infinity
        let size = child.sizeThatFits(ProposedViewSize(width: available * fraction, height: nil))
        return CGSize(width: proposal.width ?? size.width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        let size = child.sizeThatFits(ProposedViewSize(width: bounds.width * fraction, height: nil))
        let x = alignment == .trailing ? bounds.maxX - size.width : bounds.minX
        child.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(size))
    }
}

extension View {
    /// 对话里气泡和卡片的宽度：按屏宽的一个比例排，不铺满。
    func bubbleWidth(alignment: HorizontalAlignment) -> some View {
        BubbleWidthLayout(alignment: alignment) { self }
    }
}

/// 长按一条消息的菜单。Sofy 的话上面一排表情，下面复制、听一下、分享。
/// 复制只有一个，复制的就是按着、浮起来的那一条。
struct MessageMenu: View {
    let text: String
    /// Sofy 的话可以"听一下"，念的是她这一整段。
    var spoken: String?
    /// 他已经点了的表情，那一个在一排里显示成选中。
    var reaction: String?
    var onReact: ((String) -> Void)?
    /// Sofy 的话可以举报（App Store 1.2）：点了由首页问原因、发出去。
    var onReport: (() -> Void)?

    /// 一排常用的回应：赞、喜欢、好笑、感动、谢谢、有点疑问。
    static let reactions = ["👍", "❤️", "😂", "🥹", "🙏", "🤔"]

    var body: some View {
        if let onReact {
            ControlGroup {
                ForEach(Self.reactions, id: \.self) { emoji in
                    Button { onReact(emoji) } label: {
                        Label { Text(emoji) } icon: { Image(uiImage: ReactionImage.image(emoji, selected: emoji == reaction)) }
                    }
                }
            }
            .controlGroupStyle(.palette)
            // 一排表情默认点了菜单不收，点完就该收起来看角标。
            .menuActionDismissBehavior(.enabled)
        }
        Button { UIPasteboard.general.string = text } label: { Label("复制", glyph: .copy) }
        if let spoken {
            Button { SofyVoice.shared.speak(spoken) } label: { Label("听一下", glyph: .listen) }
        }
        ShareLink(item: text) { Label("分享", glyph: .share) }
        if let onReport {
            Divider()
            Button(action: onReport) { Label("举报这条", glyph: .report) }
        }
    }
}

/// 菜单里那一排表情：系统菜单只认图片，先把表情画成原色图，点过的那个垫一个浅底。
private enum ReactionImage {
    @MainActor private static var cache: [String: UIImage] = [:]

    @MainActor static func image(_ emoji: String, selected: Bool) -> UIImage {
        let key = "\(emoji)-\(selected)"
        if let image = cache[key] { return image }
        let renderer = ImageRenderer(content: Text(emoji)
            .font(.emoji)
            .frame(width: 36, height: 36)
            .background(selected ? Color.gray.opacity(0.25) : Color.clear, in: .circle))
        renderer.scale = 3
        let image = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal)
        cache[key] = image
        return image
    }
}

/// 拍一拍：居中一行小灰字，和时间一样不属于谁。
struct NudgeLine: View {
    let name: String
    let fromSofy: Bool

    /// 一句整的，名字前后空不空格交给各语言的译文（同输入框的占位字）。
    private var text: String {
        fromSofy
            ? String(localized: "\(name) 拍了拍你", comment: "拍一拍：对方拍了你，name 多半是 Sofy")
            : String(localized: "你拍了拍 \(name)", comment: "拍一拍：你拍了对方，name 多半是 Sofy")
    }

    var body: some View {
        Text(text)
            .font(.small14.weight(.medium))
            .foregroundStyle(Color.mute)
            .frame(maxWidth: .infinity)
            .padding(.top, 6)
            .padding(.bottom, 10)
    }
}

/// 他按住说的一条语音：墨色气泡，秒数越长越宽，点一下放他自己录的那段；转出来的字小字跟在下面，Sofy 读的就是它。
/// 别的设备上同步来的没有录音，气泡只是个样子，看字。
struct VoiceNoteBubble: View {
    let clip: VoiceClip
    let transcript: String
    private let player = VoiceNotePlayer.shared

    private var playing: Bool { clip.clientId != nil && player.playing == clip.clientId }
    private var playable: Bool { VoiceNotes.exists(clip.clientId) }

    /// 和微信一样，短的窄、长的宽：1 秒 76，往上每秒加 3，最宽 210。
    private var width: CGFloat { min(76 + CGFloat(clip.seconds - 1) * 3, 210) }

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            Button {
                if let id = clip.clientId, playable { player.toggle(id) }
            } label: {
                HStack(spacing: 6) {
                    Text(verbatim: "\(clip.seconds)″")
                        .font(.label15)
                        .monospacedDigit()
                    Image(systemName: "wave.3.left")
                        .font(.glyph(.regular))
                        .symbolEffect(.variableColor.iterative.reversing, isActive: playing)
                }
                .foregroundStyle(Color.canvas)
                .padding(.horizontal, 14)
                .frame(width: width, height: 40, alignment: .trailing)
                .background(Color.ink, in: .rect(cornerRadius: Radius.bubble, style: .continuous))
                .contentShape(.contextMenuPreview, .rect(cornerRadius: Radius.bubble, style: .continuous))
            }
            .buttonStyle(PressableStyle())
            .contextMenu { MessageMenu(text: transcript) }
            .accessibilityLabel("语音 \(clip.seconds) 秒")
            .accessibilityHint(playable ? Text("点一下播放") : Text(verbatim: ""))
            if !transcript.isEmpty {
                Text(transcript)
                    .sofyText(.caption)
                    .multilineTextAlignment(.trailing)
                    .textSelection(.enabled)
            }
        }
    }
}


/// 同一轮连着出的几张卡：一张一屏宽少一点，横着滑，右边露出下一张的边，看得出还有。
/// 每张还是完整的一张卡（同一个 AUICardView），点开、按钮、加日历都照单张的来。
private struct CardGroupRow: View {
    let members: [FeedItem.GroupedCard]
    let onReply: (String, String?) -> Void
    let onEventAdded: (String) -> Void
    let onOpenWorld: (String) -> Void

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(alignment: .top, spacing: Space.row) {
                ForEach(members) { member in
                    AUICardView(card: member.card, context: .chat, onReply: { onReply($0, member.card.key) },
                                onEventAdded: { onEventAdded(member.id) }, onOpenWorld: onOpenWorld, itemId: member.id)
                        .containerRelativeFrame(.horizontal) { width, _ in width - 36 }
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
    }
}
