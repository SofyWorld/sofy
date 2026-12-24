import SwiftUI
import SofyWire
import SofyCore

/// 首页输入框上面那张「今天」：在追的事今天那一步（计划里排在今天、还没做的那一步），一条玻璃胶囊，和输入框一套。
/// 点「现在开始」等于他说了这句：带着那件事的卡（key goal-…）发出去，他的气泡只写「现在开始」，
/// Sofy 在对话里接着带他做这一步（后端 tools-layer 的 buttonNote：点了在追的事那张卡上的按钮，就在对话里带着做）。
/// 新主界面照旧保留（上线前：输入框上面这条保持线上行为）。
/// 能收起成一个小胶囊，收起的那天一直收着，第二天再摊开（1.0 重构）。
/// 对话最后几条里已经有这件事的卡（刚聊着它、刚定下它），这里就不再摆一遍：同一件事只摆一次。
struct TodayDock: View {
    /// 今天的卡从这里取（新主界面把 HubStore 拆开以后，在追的事那张卡在 today.hubFeed 里）。
    let hub: TodayStore
    let chat: ChatStore
    /// 冷启动那手牌在、键盘起来了、在故事里：先让开。
    var hidden: Bool
    /// 收起的那天（yyyy-MM-dd）。
    @AppStorage("home-today-folded-day") private var foldedDay = ""
    /// 这次打开 App 点过「现在开始」的那几件：Sofy 正在对话里带着做，先不摆；做完后端把那一步标成做了，自然就没了。
    @State private var started: Set<String> = []

    /// 摆出来的那一步。
    struct Step: Equatable {
        /// 那件事的卡的 key（goal-…），发回去时带上。
        let key: String
        let step: String
        let goal: String
        let object: WireCard.CardObject?
    }

    var body: some View {
        let step = hidden ? nil : current
        let folded = foldedDay == Self.today
        ZStack(alignment: .bottomLeading) {
            if let step {
                if folded {
                    pill(step)
                        .transition(.scale(scale: 0.9, anchor: .bottomLeading).combined(with: .opacity))
                } else {
                    card(step)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(Motion.quick, value: step)
        .animation(Motion.quick, value: folded)
    }

    /// 排在最前面的一件：最新记下的那件事先；对话最后几条里已经有它的、刚点过开始的跳过。
    private var current: Step? {
        let recent = Set(chat.feed.suffix(Self.recentWindow).compactMap { item -> String? in
            if case .card(let card) = item.kind { return card.key }
            return nil
        })
        let goals = Digest(feed: hub.hubFeed, reminders: []).shelved
            .filter(\.card.isGoal)
            .sorted { $0.order > $1.order }
        for shelf in goals {
            guard let key = shelf.card.key, !started.contains(key), !recent.contains(key), let text = shelf.card.todayStep else { continue }
            let object = shelf.card.object ?? ClayObject.guess(shelf.card.title).map { WireCard.CardObject(name: $0.rawValue, hint: nil) }
            return Step(key: key, step: text, goal: shelf.card.title, object: object)
        }
        return nil
    }

    private func card(_ step: Step) -> some View {
        HStack(spacing: Space.row) {
            if let object = step.object {
                NamedClayObjectView(name: object.name, hint: object.hint, size: HubRowMetrics.glyph)
                    .accessibilityHidden(true)
            }
            // 这一步一行放得下，下面一行灰字写是哪件事的；放不下就让它占两行，不写灰字：整条最多两行高，和输入框一般高矮。
            ViewThatFits(in: .horizontal) {
                VStack(alignment: .leading, spacing: 2) {
                    stepText(step, lines: 1)
                    // 灰字不算进「放不放得下」：理想宽度记 0，太长就截。
                    Text(step.goal)
                        .sofyText(.caption)
                        .lineLimit(1)
                        .frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
                }
                stepText(step, lines: 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(Self.startText) { start(step) }
                .buttonStyle(.sofy(.secondary, size: .chip))
                .fixedSize()
            Button { foldedDay = Self.today } label: {
                Image(systemName: "chevron.down")
                    .font(.glyph(.small))
                    .foregroundStyle(Color.mute)
                    .frame(width: Self.foldWidth, height: HubRowMetrics.compact)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "home.today.fold", defaultValue: "收起今天这一步", comment: "首页输入框上面「今天」那条右边的收起按钮的读屏名"))
        }
        .padding(.leading, Space.inline)
        .padding(.vertical, Space.inline)
        .glassSurface(in: Capsule())
    }

    private func stepText(_ step: Step, lines: Int) -> some View {
        Text(step.step)
            .font(.label15)
            .foregroundStyle(Color.ink)
            .lineLimit(lines)
    }

    /// 收起来的样子：一个小胶囊，那件事的物件和「今天」两个字，点了摊开。
    private func pill(_ step: Step) -> some View {
        Button { foldedDay = "" } label: {
            HStack(spacing: Space.inline) {
                if let object = step.object {
                    NamedClayObjectView(name: object.name, hint: object.hint, size: Self.pillObject)
                        .accessibilityHidden(true)
                }
                Text(String(localized: "home.today.pill", defaultValue: "今天", comment: "首页输入框上面「今天」那条收起来以后的小胶囊上的字：今天还有在追的事要做的一步，点了摊开"))
                    .font(.label15)
                    .foregroundStyle(Color.ink)
                Image(systemName: "chevron.up")
                    .font(.glyph(.mini))
                    .foregroundStyle(Color.mute)
            }
            .padding(.horizontal, Space.row)
            .padding(.vertical, Space.inline)
            .glassSurface(in: Capsule())
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: "home.today.unfold", defaultValue: "今天还有一步要做，点开看", comment: "首页「今天」小胶囊的读屏名：收起来的那条，点了摊开"))
    }

    private func start(_ step: Step) {
        started.insert(step.key)
        chat.reply(Self.startText, card: step.key)
    }

    /// 按钮上的字，也是他发出去的那句（他的气泡只写这句）。和后端到点那次的「现在开始」按钮同一句话。
    private static var startText: String {
        String(localized: "home.today.start", defaultValue: "现在开始", comment: "首页输入框上面「今天」那条上的按钮，点了等于他自己说了这句、发给 Sofy（他的气泡里就是这几个字），Sofy 接着带他做今天那一步。照他自己说话的口气")
    }

    /// 对话最后几条里有这件事的卡就不再摆。
    private static let recentWindow = 6
    /// 收起按钮的宽：比小记号宽一圈，好点中。
    private static let foldWidth: CGFloat = 36
    /// 小胶囊里那件物件：和旁边的字一样高一点。
    private static let pillObject: CGFloat = 24

    /// 他那边的今天（按本机时区，不按 UTC）。
    private static var today: String { Date.ISO8601FormatStyle(timeZone: .current).year().month().day().format(.now) }
}
