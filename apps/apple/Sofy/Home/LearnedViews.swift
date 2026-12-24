import SwiftUI
import SofyCore
import SofyWire

// MARK: 偏好

/// 记忆页的「你的偏好」一组：和别的记忆一样是最新三条紧凑行，
/// Sofy 猜的、等他确认的那条右边写「等你确认」；组名右边「全部 N」点开是能改能删的整页，暂停中也写在组名上。
struct LearnedGroup: View {
    let stores: HomeStores
    @State private var showsAll = false

    var body: some View {
        let learned = stores.memory.learned ?? []
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: stores.memory.learningPaused ? String(localized: "你的偏好（先不学新的）") : String(localized: "你的偏好"),
                          trailing: learned.isEmpty
                              ? String(localized: "learned.peek", defaultValue: "看看", comment: "记忆页「你的偏好」组名右边的按钮：还没有偏好时点进去看看")
                              : String(localized: "全部 \(learned.count)", comment: "组名右边的按钮：看全部 N 条")) { showsAll = true }
            HubListCard(separatorInset: Space.card) {
                if learned.isEmpty {
                    Button { showsAll = true } label: {
                        SofyRow(text: String(localized: "说\u{201C}以后……\u{201D}，Sofy 就记在这里", comment: "「你的偏好」空着时的一行：跟 Sofy 说「以后……」这类话，她就记成偏好")).contentShape(.rect)
                    }
                    .buttonStyle(PressableStyle())
                }
                ForEach(learned.prefix(3)) { item in
                    if item.source == .guessed {
                        // Sofy 猜的、等他确认的：只有一句话加一个"对不对"，按约定的规则是行，右边两个胶囊直接答（3.2 唯一的例外）。
                        HStack(spacing: Space.inline) {
                            Text(item.text)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Color.ink)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            ChipButton(title: String(localized: "learned.confirm", defaultValue: "对", comment: "Sofy 猜的一条偏好右边的按钮：猜对了"), soft: true) { stores.memory.editLearned(item.id, .confirm) }
                            ChipButton(title: String(localized: "learned.reject", defaultValue: "不是", comment: "Sofy 猜的一条偏好右边的按钮：猜错了，删掉"), soft: true) { stores.memory.editLearned(item.id, .remove) }
                        }
                        .padding(.horizontal, Space.card)
                        .frame(height: HubRowMetrics.compact)
                    } else {
                        Button { showsAll = true } label: {
                            SofyRow(text: item.text).contentShape(.rect)
                        }
                        .buttonStyle(PressableStyle())
                    }
                }
            }
        }
        .task { stores.memory.requestLearned() }
        .navigationDestination(isPresented: $showsAll) { LearnedPage(stores: stores) }
    }
}

/// 一条学到的东西。点他说的、猜的偏好可以改说法或删掉；口味只能删。
private struct LearnedRow: View {
    let item: WireLearned
    let stores: HomeStores
    @State private var editing = false
    @State private var draft = ""

    var body: some View {
        Button {
            draft = item.text
            editing = true
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.text)
                    .font(.body15)
                    .lineSpacing(4)
                    .foregroundStyle(Color.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                Text(detail)
                    .sofyText(.caption)
                    .fixedSize(horizontal: false, vertical: true)
                if let strength = item.strength {
                    StrengthBar(value: strength).padding(.top, Space.pair)
                }
                if item.source == .guessed {
                    HStack(spacing: Space.inline) {
                        pill(String(localized: "对，照这样做", comment: "Sofy 猜的一条偏好下面的按钮：猜对了"), primary: true) { stores.memory.editLearned(item.id, .confirm) }
                        pill(String(localized: "learned.reject", defaultValue: "不是", comment: "Sofy 猜的一条偏好右边的按钮：猜错了，删掉"), primary: false) { stores.memory.editLearned(item.id, .remove) }
                    }
                    .padding(.top, Space.inline)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, Space.row)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .alert(item.source == .taste ? String(localized: "删掉这一条口味？") : String(localized: "改一下这条偏好"), isPresented: $editing) {
            if item.source != .taste {
                TextField("比如：回答先给结论", text: $draft)
                Button("保存") {
                    let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty, text != item.text { stores.memory.editLearned(item.id, .rewrite(String(text.prefix(200)))) }
                }
            }
            Button("删掉", role: .destructive) { stores.memory.editLearned(item.id, .remove) }
            Button("取消", role: .cancel) {}
        } message: {
            Text(item.source == .taste ? String(localized: "Sofy 排卡时不再照这一条。") : String(localized: "改过的算你亲口说的，Sofy 照新的做。"))
        }
    }

    /// 管哪里，从哪来。每种搭配是一整句，日期照手机的语言写。
    private var detail: String {
        let card = item.scope == .card
        switch item.source {
        case .said:
            if let at = item.at {
                let day = at.formatted(.dateTime.month().day())
                return card ? String(localized: "管卡片，\(day)你说的", comment: "一条偏好下面的灰字：管卡片怎么排，哪天他亲口说的")
                            : String(localized: "管说话做事，\(day)你说的", comment: "一条偏好下面的灰字：管 Sofy 怎么说话做事，哪天他亲口说的")
            }
            return card ? String(localized: "管卡片，你说的", comment: "一条偏好下面的灰字：管卡片怎么排，他亲口说的")
                        : String(localized: "管说话做事，你说的", comment: "一条偏好下面的灰字：管 Sofy 怎么说话做事，他亲口说的")
        case .guessed:
            return card ? String(localized: "管卡片，Sofy 猜的，你点了对才照做")
                        : String(localized: "管说话做事，Sofy 猜的，你点了对才照做")
        case .taste:
            return item.detail ?? String(localized: "卡片口味")
        }
    }

    private func pill(_ title: String, primary: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.small14.weight(.semibold))
                .foregroundStyle(primary ? Color.canvas : Color.ink)
                .padding(.horizontal, Space.row)
                .frame(height: Control.chip)
                .background(Capsule().fill(primary ? Color.ink : Color.panel))
                .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle())
    }
}

/// 口味有多大把握：一根细条，随时间淡掉。
private struct StrengthBar: View {
    let value: Double

    var body: some View {
        Capsule()
            .fill(Color.line)
            .frame(height: 4)
            .overlay(alignment: .leading) {
                GeometryReader { proxy in
                    Capsule().fill(Color.ink).frame(width: proxy.size.width * max(0.06, min(1, value)))
                }
            }
            .frame(maxWidth: 120)
            .accessibilityLabel(Text("把握 \(value.formatted(.percent.precision(.fractionLength(0))))", comment: "读屏：Sofy 对这条卡片口味有几成把握"))
    }
}

/// 你的偏好整页：你说的、Sofy 猜的、卡片口味三组，底下暂停学习和全部重来。
private struct LearnedPage: View {
    let stores: HomeStores
    @State private var confirmsReset = false

    var body: some View {
        let learned = stores.memory.learned ?? []
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                group(String(localized: "你说的", comment: "「你的偏好」整页的组名：他亲口说的偏好"), learned.filter { $0.source == .said })
                group(String(localized: "Sofy 猜的", comment: "「你的偏好」整页的组名：Sofy 猜的偏好"), learned.filter { $0.source == .guessed })
                group(String(localized: "卡片口味"), learned.filter { $0.source == .taste })
                if learned.isEmpty {
                    Text("还没有学到的东西。")
                        .font(.body15)
                        .foregroundStyle(Color.mute)
                        .padding(.horizontal, PageLayout.outsideInset)
                }
                controls
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .animation(Motion.quick, value: stores.memory.learned)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle("你的偏好")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("全部重来？", isPresented: $confirmsReset, titleVisibility: .visible) {
            Button("忘掉所有偏好和卡片口味", role: .destructive) { stores.memory.resetLearning() }
            Button("取消", role: .cancel) {}
        } message: {
            Text("技能、关于你的事和聊过的话都还在。")
        }
    }

    @ViewBuilder
    private func group(_ name: String, _ items: [WireLearned]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: name)
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        LearnedRow(item: item, stores: stores)
                            .overlay(alignment: .top) { if index > 0 { Hairline() } }
                    }
                }
                .trimsRowPadding()
                .padding(Space.card)
                .background { CardBackground() }
            }
        }
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 0) {
            GroupLabel(text: String(localized: "learned.section.learning", defaultValue: "学习", comment: "「你的偏好」整页底下的组名：Sofy 从他的反应里学偏好（暂停学习、全部重来）"))
            VStack(spacing: 0) {
                Toggle(isOn: Binding(get: { stores.memory.learningPaused }, set: { stores.memory.setLearningPaused($0) })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("暂停学习").sofyText(.body)
                        Text("暂停时 Sofy 不再从你的反应里猜，你明说的照记。")
                            .sofyText(.caption)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .tint(Color.switchOn)
                .padding(.vertical, Space.row)
                Button { confirmsReset = true } label: {
                    Text("全部重来")
                        .font(.body15)
                        .foregroundStyle(Color.red)
                        .frame(maxWidth: .infinity, minHeight: Control.button, alignment: .leading)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .overlay(alignment: .top) { Hairline() }
            }
            .trimsRowPadding()
            .padding(Space.card)
            .background { CardBackground() }
        }
    }
}

extension WireLearned {
    /// 没连后端时的样子（演示数据，各语言按当地人设写，见 FeedItem.sample）。
    static let samples: [WireLearned] = [
        WireLearned(id: "p1", source: .said, scope: .card, text: String(localized: "demo.learned.font", defaultValue: "卡片标题用系统字体", comment: "演示里 Sofy 记下的他的一条偏好：卡片怎么排"), at: .now),
        WireLearned(id: "p2", source: .said, scope: .chat, text: String(localized: "demo.learned.answer", defaultValue: "回答先给结论，别铺垫", comment: "演示里 Sofy 记下的他的一条偏好：怎么回话"), at: .now.addingTimeInterval(-86_400 * 3)),
        WireLearned(id: "p3", source: .guessed, scope: .card, text: String(localized: "demo.learned.list", defaultValue: "清单卡五条以内", comment: "演示里 Sofy 猜的他的一条偏好")),
        WireLearned(id: "tu1", source: .taste, scope: .card, text: String(localized: "demo.learned.taste", defaultValue: "照「这周跑步」那张的样子排", comment: "演示里 Sofy 学到的一种卡片排法：照他说好看的那张卡"),
                    detail: String(localized: "demo.learned.taste.detail", defaultValue: "你说好看的卡，抽成了 4 个空位的模板", comment: "上面那条下面的灰字"), strength: 0.66),
    ]
}
