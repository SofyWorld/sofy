import SwiftUI
import SofyCore
import SofyWire

// MARK: 记忆

/// 记忆：Sofy 对他的了解（hub v2：他是什么样的人、在意什么、他的偏好；具体的事在近期和长期）。
/// "像 Claude 的记忆那样，分几类，每类是一段描述你的话，不是一条条列出来"，原来只列 kind 是 fact 的最新三条，
/// 他生活里正在进行的事（在调作息、在找工作）全被滤掉了。现在按类摆成卡片，每张卡是 Sofy 在后台写好的一段话；
/// 点一张卡推进那一类的整页，一条条能改能删（点开多给的是条目和改删，不再把那段话排一遍）。
/// 那段话还没写好时（刚聊完、后台还在写）卡上先列这一类最新的几条，不编内容。偏好照旧在最下面「你的偏好」。
struct MemoryTab: View {
    let stores: HomeStores
    let onStart: (String) -> Void
    @State private var query = ""
    @State private var opened: MemorySection?

    var body: some View {
        if let memories = stores.memory.memories {
            let sections = MemorySection.group(memories, summaries: stores.memory.sections)
            if sections.isEmpty && (stores.memory.learned ?? []).isEmpty {
                // 聊过了但还没整理出记忆（一段对话停下来一阵才整理）：别说"一无所知"，像是刚才的话白说了。
                MemoryEmpty(settling: stores.chat.feed.contains { if case .user = $0.kind { true } else { false } }, onStart: onStart)
            } else {
                let needle = query.trimmingCharacters(in: .whitespaces)
                VStack(alignment: .leading, spacing: Space.group) {
                    if !memories.isEmpty {
                        SofySearchField(prompt: String(localized: "搜 Sofy 对你的了解"), text: $query)
                    }
                    if needle.isEmpty {
                        if !sections.isEmpty {
                            VStack(spacing: Space.row) {
                                ForEach(sections) { section in
                                    Button { opened = section } label: { MemorySectionCard(section: section) }
                                        .buttonStyle(PressableStyle())
                                }
                            }
                        }
                        InterestsGroup(stores: stores, onStart: onStart)
                        LearnedGroup(stores: stores)
                    } else {
                        MemorySearchResults(stores: stores, hits: memories.filter { $0.text.localizedCaseInsensitiveContains(needle) })
                    }
                }
                .navigationDestination(item: $opened) { section in MemorySectionPage(stores: stores, sectionId: section.id) }
            }
        } else {
            SofyWorking().padding(.horizontal, PageLayout.outsideInset).padding(.top, Space.card)
        }
    }
}

/// 一类记忆：名字、Sofy 写的那段话、这一类的条目（新的在前）。
struct MemorySection: Identifiable, Hashable {
    let id: String
    let summary: String?
    let items: [WireMemory]

    /// 后端给的顺序：你这个人、工作和学习、生活和健康、喜欢的东西、身边的人。没分过类的（旧后端）放进「你这个人」。
    static let order = ["about", "work", "life", "interests", "people"]

    var name: String { Self.name(id) }

    // 推页只认是哪一类；页里读 stores 的最新数据。
    static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id && lhs.summary == rhs.summary && lhs.items == rhs.items }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    static func name(_ id: String) -> String {
        switch id {
        case "work": String(localized: "工作和学习")
        case "life": String(localized: "生活和健康")
        case "interests": String(localized: "喜欢的东西")
        case "people": String(localized: "身边的人")
        default: String(localized: "你这个人")
        }
    }

    static func group(_ memories: [WireMemory], summaries: [WireMemorySection]) -> [MemorySection] {
        let sorted = memories.sorted { ($0.observedAt ?? .distantPast) > ($1.observedAt ?? .distantPast) }
        let grouped = Dictionary(grouping: sorted) { $0.section.flatMap { order.contains($0) ? $0 : nil } ?? "about" }
        return order.compactMap { id in
            guard let items = grouped[id], !items.isEmpty else { return nil }
            return MemorySection(id: id, summary: summaries.first { $0.id == id }?.summary, items: items)
        }
    }
}

/// 一类的卡：宋体名字加箭头，下面是 Sofy 写的一段话；还没写好时是最新的三条，每条一行。
private struct MemorySectionCard: View {
    let section: MemorySection

    var body: some View {
        VStack(alignment: .leading, spacing: Space.inline) {
            HStack(alignment: .firstTextBaseline, spacing: Space.inline) {
                Text(section.name)
                    .sofyText(.headline)
                    .frame(maxWidth: .infinity, alignment: .leading)
                HubChevron()
            }
            if let summary = section.summary {
                Text(summary)
                    .font(.body15)
                    .lineSpacing(5)
                    .foregroundStyle(Color.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: Space.pair) {
                    ForEach(section.items.prefix(3)) { item in
                        Text(item.text)
                            .font(.body15)
                            .foregroundStyle(Color.inkSoft)
                            .lineLimit(2)
                    }
                }
            }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Space.card)
        .background { CardBackground() }
        .contentShape(.rect)
    }
}

/// 一类的整页：顶上只有名字认路，下面是这一类的每一条和哪天说的；点一条改说法或删掉。
/// 读的是 stores 里的最新数据，改了删了马上变；那段话过几秒在后台重写，回到上一页就是新的。
private struct MemorySectionPage: View {
    let stores: HomeStores
    let sectionId: String

    var body: some View {
        let section = MemorySection.group(stores.memory.memories ?? [], summaries: stores.memory.sections).first { $0.id == sectionId }
        let items = section?.items ?? []
        ScrollView {
            VStack(alignment: .leading, spacing: Space.row) {
                if items.isEmpty {
                    Text(String(localized: "这一类都删掉了。"))
                        .font(.body15)
                        .foregroundStyle(Color.mute)
                        .padding(.horizontal, PageLayout.outsideInset)
                } else {
                    MemoryRowsCard(stores: stores, items: items)
                    Text(String(localized: "点一条可以改说法或删掉，上一页那段话会跟着改。"))
                        .sofyText(.caption)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, PageLayout.outsideInset)
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .animation(Motion.quick, value: items)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle(MemorySection.name(sectionId))
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// 搜到的条目：和整页同样的行，能改能删。
private struct MemorySearchResults: View {
    let stores: HomeStores
    let hits: [WireMemory]

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: hits.isEmpty
                          ? String(localized: "没找到", comment: "搜记忆没有结果时的组名")
                          : String(localized: "找到 \(hits.count) 条"))
            if !hits.isEmpty { MemoryRowsCard(stores: stores, items: Array(hits.prefix(30))) }
        }
    }
}

/// 一张白卡里的条目，行间细线。
struct MemoryRowsCard: View {
    let stores: HomeStores
    let items: [WireMemory]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                MemoryRow(item: item, stores: stores)
                    .overlay(alignment: .top) { if index > 0 { Hairline() } }
            }
        }
        .trimsRowPadding()
        .padding(.horizontal, Space.card)
        .padding(.vertical, Space.row)
        .background { CardBackground() }
    }
}

/// 一条记忆：正文，下面一行是哪天说的。点了弹框改说法或删掉。
private struct MemoryRow: View {
    let item: WireMemory
    let stores: HomeStores
    @State private var editing = false
    @State private var draft = ""

    var body: some View {
        Button {
            draft = item.text
            editing = true
        } label: {
            ListRow(text: item.text, detail: item.observedAt.map(Self.said)).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .alert(String(localized: "改一下这条"), isPresented: $editing) {
            TextField(text: $draft) { EmptyView() }
            Button(String(localized: "保存")) {
                let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty, text != item.text { stores.memory.editMemory(item.id, .rewrite(String(text.prefix(200)))) }
            }
            Button(String(localized: "删掉"), role: .destructive) { stores.memory.editMemory(item.id, .remove) }
            Button(String(localized: "取消"), role: .cancel) {}
        } message: {
            Text(String(localized: "改过的算你亲口说的。删掉以后 Sofy 就不再记得这件事。"))
        }
    }

    private static func said(_ date: Date) -> String {
        if Calendar.current.isDateInToday(date) { return String(localized: "今天说的") }
        if Calendar.current.isDateInYesterday(date) { return String(localized: "昨天说的") }
        let day = date.formatted(Date.FormatStyle().month().day())
        return String(localized: "\(day)说的")
    }
}

/// 「你感兴趣的」：Sofy 记下的兴趣，她照这些去找东西放进今天。放在设置的记忆里，和「喜欢的东西」「你的偏好」挨着
/// 一行一个：名字，灰字写凭什么（她看出来的写明是她看出来的）。点一行可以说不感兴趣了；
/// 最后一行起个头跟她说还对什么感兴趣。
struct InterestsGroup: View {
    let stores: HomeStores
    let onStart: (String) -> Void
    @State private var dropping: WireInterest?

    var body: some View {
        if !stores.memory.interests.isEmpty {
            VStack(alignment: .leading, spacing: Space.row) {
                VStack(alignment: .leading, spacing: Space.pair) {
                    HubGroupLabel(text: String(localized: "你感兴趣的"))
                    Text(String(localized: "Sofy 照这些去找值得看的，放进今天。"))
                        .sofyText(.caption)
                        .padding(.horizontal, PageLayout.outsideInset)
                }
                HubListCard(separatorInset: Space.card) {
                    ForEach(stores.memory.interests) { interest in
                        Button { dropping = interest } label: {
                            SofyRow(object: nil, title: interest.title, detail: Self.detail(interest), showsChevron: false)
                        }
                        .buttonStyle(PressableStyle())
                    }
                    Button { onStart(String(localized: "我还对", comment: "填进对话输入框的开头，他接着写还对什么感兴趣（我还对……）")) } label: {
                        SofyRow(more: String(localized: "还对什么感兴趣？跟 Sofy 说"))
                    }
                    .buttonStyle(PressableStyle())
                }
            }
            .confirmationDialog(dropping?.title ?? "", isPresented: Binding(get: { dropping != nil }, set: { if !$0 { dropping = nil } }), titleVisibility: .visible) {
                Button(String(localized: "不感兴趣了"), role: .destructive) {
                    if let id = dropping?.id { stores.memory.dropInterest(id) }
                }
                Button(String(localized: "取消"), role: .cancel) {}
            } message: {
                Text(String(localized: "Sofy 就不再照这个去找了。"))
            }
        }
    }

    private static func detail(_ interest: WireInterest) -> String? {
        guard let why = interest.why else { return interest.origin == "seen" ? String(localized: "Sofy 看出来的") : nil }
        return interest.origin == "seen" ? String(localized: "Sofy 看出来的：\(why)") : why
    }
}

