import SwiftUI
import SofyCore
import SofyWire

/// 工具页的「技能」：他自己定的做法（后端 skills.ts）。一张清单卡，一个技能一行，左边是它的物件或类型色上的一个字，
/// 关着的灰掉。最后一行「新建技能」；一个技能都没有时多一行「周报」示例，点了直接带着示例进编辑页。
struct SkillShelf: View {
    let stores: HomeStores
    @State private var editing: SkillDraft?

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "skill.section", defaultValue: "技能", comment: "工具页的组名：他自己定的做法"))
            if let skills = stores.toolkit.skills {
                // 一个技能一行，最后一行新建；一个都没有时多一行「周报」示例。
                // 同一张清单里一件物件只用一次，认不出或重了的从备用物件里挑。
                let objects = SkillRow.objects(for: skills)
                HubListCard {
                    ForEach(skills) { skill in
                        Button { editing = SkillDraft(skill) } label: { SkillRow(skill: skill, object: objects[skill.id]) }
                            .buttonStyle(PressableStyle())
                            .contextMenu {
                                Button(skill.enabled ? String(localized: "skill.paused", defaultValue: "先不用", comment: "技能关着（暂时不用）；也是把技能关掉的按钮") : String(localized: "用起来", comment: "长按技能的菜单：把关着的技能打开"),
                                       systemImage: skill.enabled ? "pause" : "play") {
                                    stores.toolkit.setSkillEnabled(skill.id, !skill.enabled)
                                }
                                Button("删掉", systemImage: "trash", role: .destructive) { stores.toolkit.removeSkill(skill.id) }
                            }
                    }
                    if skills.isEmpty {
                        Button { editing = .example } label: { SkillRow(skill: SkillDraft.example.preview, example: true) }
                            .buttonStyle(PressableStyle())
                    }
                    Button { editing = SkillDraft() } label: { SofyRow(more: String(localized: "新建技能")) }
                    .buttonStyle(PressableStyle())
                }
                .animation(Motion.quick, value: skills)
            } else {
                SofyWorking().padding(.horizontal, PageLayout.outsideInset).padding(.top, Space.card)
            }
        }
        .task { stores.toolkit.requestSkills() }
        .navigationDestination(item: $editing) { draft in
            SkillEditor(stores: stores, draft: draft)
        }
    }
}

/// 一个技能一行：认得出是什么事就立一件物件（周报是铅笔），认不出从备用物件里挑一件；先不用的是灰的。
struct SkillRow: View {
    let skill: WireSkill
    var object: ClayObject?
    var example = false

    init(skill: WireSkill, object: ClayObject?? = nil, example: Bool = false) {
        self.skill = skill
        // 没人分配时自己猜一件（编辑页预览、示例）。
        self.object = object ?? Self.objects(for: [skill])[skill.id] ?? nil
        self.example = example
    }

    /// 给一张清单里的技能分物件：认得出的用对应那件，认不出或和前面重了的从备用几件里按名字挑一件没用过的，
    /// 一张清单里不重样。先不用的也有物件，画成灰的。
    static func objects(for skills: [WireSkill]) -> [String: ClayObject?] {
        var used = Set<ClayObject>()
        var result: [String: ClayObject?] = [:]
        for skill in skills {
            var pick = ClayObject.guess(skill.name, skill.when).flatMap { used.contains($0) ? nil : $0 }
            if pick == nil {
                // 备用的用完了（技能比备用物件多）就允许重样，也不退回没有物件。
                let free = ClayObject.spare.filter { !used.contains($0) }
                let pool = free.isEmpty ? ClayObject.spare : free
                let seed = skill.name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
                pick = pool[seed % pool.count]
            }
            if let pick { used.insert(pick) }
            result[skill.id] = .some(pick)
        }
        return result
    }

    var body: some View {
        let tone = TaskTone.guess(skill.name, skill.when)
        // 到点自己跑的技能，一行说明写它什么时候动（「每个工作日 09:00」），比「什么时候用」更要紧。
        SofyRow(glyph: object.map(HubGlyph.Face.object) ?? .letter(skill.name, tone, dimmed: !skill.enabled),
               title: example ? String(localized: "\(skill.name)（示例）", comment: "技能清单里的示例那一行，前面是技能名") : skill.name, detail: skill.schedule ?? skill.when, dimmed: !skill.enabled) {
            if skill.enabled {
                HubChevron()
            } else {
                Text(String(localized: "skill.paused", defaultValue: "先不用", comment: "技能关着（暂时不用）；也是把技能关掉的按钮")).sofyText(.caption)
            }
        }
    }
}

// MARK: 编辑

/// 编辑页里的一份草稿：新建时 id 为 nil。
struct SkillDraft: Identifiable, Hashable {
    var id: String
    var skillId: String?
    var name = ""
    var when = ""
    var steps = ""
    var enabled = true

    init() {
        id = UUID().uuidString
    }

    init(_ skill: WireSkill) {
        id = skill.id
        skillId = skill.id
        name = skill.name
        when = skill.when
        steps = skill.steps
        enabled = skill.enabled
    }

    static let example: SkillDraft = {
        var draft = SkillDraft()
        // 一个技能都没有时清单里的示例，点了带着它进编辑页，他存下就是他的技能。
        draft.name = String(localized: "周报", comment: "示例技能的名字：写每周工作总结")
        draft.when = String(localized: "我说写周报的时候", comment: "示例技能：什么时候用")
        draft.steps = String(localized: "按三段写：这周做成了什么、卡在哪、下周做什么。\n先写结论，每段不超过三条，不写客套话。", comment: "示例技能：怎么做")
        return draft
    }()

    var preview: WireSkill { WireSkill(id: id, name: name, when: when, steps: steps, enabled: true) }
}

/// 新建或改一个技能：三格，叫什么、什么时候用、怎么做。底下存下；改的时候还能先不用、删掉。
struct SkillEditor: View {
    let stores: HomeStores
    @State var draft: SkillDraft
    @Environment(\.dismiss) private var dismiss
    @State private var confirmsDelete = false

    /// 和后端 skills.ts 的 SKILL_LIMITS 一致。
    private static let limits = (name: 12, when: 60, steps: 800)

    private var ready: Bool {
        let trimmed = [draft.name, draft.when, draft.steps].map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        return trimmed.allSatisfy { !$0.isEmpty }
            && trimmed[0].count <= Self.limits.name && trimmed[1].count <= Self.limits.when && trimmed[2].count <= Self.limits.steps
    }

    init(stores: HomeStores, draft: SkillDraft) {
        self.stores = stores
        _draft = State(initialValue: draft)
    }

    /// 后端最新的这个技能：到点的时间、上次的结果、账本跟着刷新，不跟草稿走。
    private var live: WireSkill? {
        guard let id = draft.skillId else { return nil }
        return stores.toolkit.skills?.first { $0.id == id }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                // 预览：存好以后在工具页清单里那一行的样子。
                HubListCard { SkillRow(skill: draft.preview) }
                    .animation(Motion.quick, value: draft.name)
                if let skill = live {
                    SkillRunsSection(skill: skill)
                    SkillNotesSection(skill: skill) { note in stores.toolkit.removeSkillNote(skillId: skill.id, noteId: note.id) }
                }
                field(String(localized: "叫什么", comment: "编辑技能：名字那一格的标题"), hint: String(localized: "比如：周报"), text: $draft.name, limit: Self.limits.name)
                field(String(localized: "什么时候用", comment: "编辑技能：什么时候用那一格的标题"), hint: String(localized: "比如：我说写周报的时候"), text: $draft.when, limit: Self.limits.when)
                field(String(localized: "怎么做", comment: "编辑技能：步骤那一格的标题"), hint: String(localized: "照你平常的做法写，Sofy 每次都这样做"), text: $draft.steps, limit: Self.limits.steps, lines: 6)
                if draft.skillId != nil {
                    VStack(spacing: 0) {
                        Toggle(isOn: $draft.enabled) {
                            Text("用这个技能").sofyText(.body)
                        }
                        .tint(Color.switchOn)
                        .padding(.vertical, Space.row)
                        Button { confirmsDelete = true } label: {
                            Text("删掉这个技能")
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
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Button(action: save) {
                Text(draft.skillId == nil ? String(localized: "存成技能") : String(localized: "存下", comment: "编辑技能页底下的保存按钮（改已有的技能）"))
                    .font(.callout.weight(.medium))
                    .foregroundStyle(Color.canvas)
                    .frame(maxWidth: .infinity)
                    .frame(height: Control.large)
                    .background(Capsule().fill(Color.ink.opacity(ready ? 1 : 0.3)))
                    .contentShape(.capsule)
            }
            .buttonStyle(PressableStyle())
            .disabled(!ready)
            .padding(.horizontal, PageLayout.margin)
            .padding(.vertical, Space.inline)
        }
        .glassPage()
        .navigationTitle(draft.skillId == nil ? String(localized: "新建技能") : draft.name)
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("删掉「\(draft.name)」？", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("删掉", role: .destructive) {
                if let id = draft.skillId { stores.toolkit.removeSkill(id) }
                dismiss()
            }
            Button("取消", role: .cancel) {}
        }
    }

    private func save() {
        let trim = { (text: String) in text.trimmingCharacters(in: .whitespacesAndNewlines) }
        stores.toolkit.saveSkill(id: draft.skillId, name: trim(draft.name), when: trim(draft.when), steps: trim(draft.steps), enabled: draft.enabled)
        dismiss()
    }

    private func field(_ title: String, hint: String, text: Binding<String>, limit: Int, lines: Int = 1) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            GroupLabel(text: title)
            VStack(alignment: .trailing, spacing: Space.pair) {
                TextField(hint, text: text, axis: .vertical)
                    .sofyText(.body)
                    .lineLimit(lines...max(lines, 12))
                if text.wrappedValue.count > limit * 4 / 5 {
                    Text(verbatim: "\(text.wrappedValue.count)/\(limit)")
                        .font(.small14)
                        .monospacedDigit()
                        .foregroundStyle(text.wrappedValue.count > limit ? Color.red : Color.mute)
                }
            }
            .padding(Space.card)
            .background { CardBackground() }
        }
    }
}

// MARK: 还能让 Sofy 做的

/// 「技能」下面一小组：他还没用过的高频模板，最多三行。
/// 这是几个说话的起头，不是功能菜单：一行一件物件、一句大白话、一行灰字，点了收起主控台、输入框写好开头，他接着说完，不替他发。
/// 用过的那一类后端就不再给。
struct SkillStarters: View {
    let starters: [WireSkillStarter]
    let onStart: (String) -> Void

    var body: some View {
        if !starters.isEmpty {
            VStack(alignment: .leading, spacing: Space.row) {
                HubGroupLabel(text: String(localized: "还能让 Sofy 做", comment: "工具页的组名：几个常用技能的起头"))
                HubListCard {
                    ForEach(starters) { starter in
                        Button { onStart(starter.prompt) } label: {
                            SofyRow(glyph: ClayObject(rawValue: starter.object).map(HubGlyph.Face.object) ?? .letter(starter.title, TaskTone.guess(starter.title), dimmed: false),
                                   title: starter.title, detail: starter.detail)
                        }
                        .buttonStyle(PressableStyle())
                    }
                }
            }
        }
    }
}

extension WireSkillStarter {
    /// 没连后端时的样子，和后端 skill-templates.ts 的前三个一致（字和译法也照后端 apps/api/messages 的 skillTemplate.*）。
    static let samples: [WireSkillStarter] = [
        WireSkillStarter(id: "reminder", title: String(localized: "demo.starter.reminder.title", defaultValue: "到点提醒一件事", comment: "照后端 skillTemplate.reminder.title 的译法写"),
                         detail: String(localized: "demo.starter.reminder.detail", defaultValue: "每天、工作日、每周几都行", comment: "照后端 skillTemplate.reminder.detail 的译法写"),
                         prompt: String(localized: "demo.starter.reminder.prompt", defaultValue: "每个工作日早上 9 点提醒我", comment: "照后端 skillTemplate.reminder.prompt 的译法写"), object: "clock"),
        WireSkillStarter(id: "watch", title: String(localized: "demo.starter.watch.title", defaultValue: "盯着一个会变的数", comment: "照后端 skillTemplate.watch.title 的译法写"),
                         detail: String(localized: "demo.starter.watch.detail", defaultValue: "汇率、金价、回国机票，过了线才叫你", comment: "照后端 skillTemplate.watch.detail 的译法写"),
                         prompt: String(localized: "demo.starter.watch.prompt", defaultValue: "帮我盯着", comment: "照后端 skillTemplate.watch.prompt 的译法写"), object: "coins"),
        WireSkillStarter(id: "log", title: String(localized: "demo.starter.log.title", defaultValue: "替你记一件事", comment: "照后端 skillTemplate.log.title 的译法写"),
                         detail: String(localized: "demo.starter.log.detail", defaultValue: "猫吃了多少、面种喂了几次，每周回看", comment: "照后端 skillTemplate.log.detail 的译法写"),
                         prompt: String(localized: "demo.starter.log.prompt", defaultValue: "帮我记着", comment: "照后端 skillTemplate.log.prompt 的译法写"), object: "checklist"),
    ]
}

// MARK: 自己跑、账本

/// 到点自己跑的技能：什么时候跑、下一次、到点说的那句话、上一次跑出了什么。没有定时也没跑过就不出现。
struct SkillRunsSection: View {
    let skill: WireSkill

    var body: some View {
        if skill.schedule != nil || skill.lastRun != nil {
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: String(localized: "自己跑", comment: "编辑技能页的组名：到点自己跑的时间和结果"))
                HubListCard(separatorInset: Space.card) {
                    if let schedule = skill.schedule {
                        SofyRow(text: schedule, end: skill.enabled ? nextText.map { String(localized: "下次 \($0)", comment: "技能下一次自己跑的时间（下次 明天 09:00）") } : String(localized: "skill.paused", defaultValue: "先不用", comment: "技能关着（暂时不用）；也是把技能关掉的按钮"))
                    }
                    if let say = skill.say {
                        SkillTextRow(eyebrow: String(localized: "到点说", comment: "编辑技能页：到点时 Sofy 说的那句话的小标题"), text: say)
                    }
                    if let run = skill.lastRun {
                        SkillTextRow(eyebrow: lastRunEyebrow(run), text: run.summary, warns: run.outcome == "failed" || run.outcome == "skipped")
                    }
                }
            }
        }
    }

    private var nextText: String? {
        skill.nextAt.flatMap(wireDate).map(Self.when)
    }

    private func lastRunEyebrow(_ run: WireSkill.Run) -> String {
        let at = wireDate(run.at).map(Self.when) ?? ""
        switch run.outcome {
        case "said": return String(localized: "上次 \(at)，告诉你了", comment: "技能上一次自己跑的结果，at 是时间（今天 09:00）")
        case "quiet": return String(localized: "上次 \(at)，没打扰你", comment: "技能上一次自己跑的结果，at 是时间（今天 09:00）")
        case "failed": return String(localized: "上次 \(at)，没跑成", comment: "技能上一次自己跑的结果，at 是时间（今天 09:00）")
        default: return String(localized: "上次 \(at)，没去跑", comment: "技能上一次自己跑的结果，at 是时间（今天 09:00）")
        }
    }

    /// 今天 09:00、明天 09:00、周三 20:30、11月2日 09:00。钟点跟着手机的 12/24 小时制，日期照手机的语言写。
    /// 离线演示（FeedItem.sample，不绑主线程的静态数据）也用它，所以不跟着 View 绑在主线程上。
    nonisolated static func when(_ date: Date) -> String {
        let calendar = Calendar.current
        let clock = date.formatted(Date.FormatStyle().hour().minute())
        if calendar.isDateInToday(date) { return String(localized: "今天 \(clock)", comment: "技能跑的时间：今天几点") }
        if calendar.isDateInTomorrow(date) { return String(localized: "明天 \(clock)", comment: "技能跑的时间：明天几点") }
        if calendar.isDateInYesterday(date) { return String(localized: "昨天 \(clock)", comment: "技能跑的时间：昨天几点") }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: .now), to: calendar.startOfDay(for: date)).day ?? 0
        if abs(days) < 7 { return date.formatted(Date.FormatStyle().weekday(.abbreviated).hour().minute()) }
        return date.formatted(Date.FormatStyle().month().day().hour().minute())
    }
}

/// 账本：Sofy 替这件事记下的一笔一笔，新的在前，最多摆 30 笔。记错的长按删掉。
struct SkillNotesSection: View {
    let skill: WireSkill
    let onRemove: (WireSkill.Note) -> Void

    var body: some View {
        if let notes = skill.notes, !notes.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: String(localized: "账本", comment: "编辑技能页的组名：Sofy 替这件事记下的一笔笔"))
                HubListCard(separatorInset: Space.card) {
                    ForEach(notes) { note in
                        SkillTextRow(eyebrow: wireDate(note.at).map(SkillRunsSection.when) ?? "", text: note.text)
                            .contextMenu {
                                Button("删掉这一笔", systemImage: "trash", role: .destructive) { onRemove(note) }
                            }
                    }
                }
            }
        }
    }
}

/// 一行说明：上面一行 14 灰字（什么时候、什么事），下面 15 的正文，最多三行。
private struct SkillTextRow: View {
    let eyebrow: String
    let text: String
    var warns = false

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(eyebrow).font(.small14).foregroundStyle(warns ? Color.red : Color.mute).lineLimit(1)
            Text(text).sofyText(.body).lineLimit(3).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.card)
        .padding(.vertical, Space.row)
        .frame(minHeight: HubRowMetrics.compact)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

extension WireSkill {
    /// 没连后端时的样子（演示数据，各语言按当地人设写，见 FeedItem.sample）。
    static let samples: [WireSkill] = [
        WireSkill(id: "s-1", name: String(localized: "demo.skill.weekly.name", defaultValue: "周报", comment: "演示里他的一个技能的名字"),
                  when: String(localized: "demo.skill.weekly.when", defaultValue: "我说写周报的时候", comment: "演示技能「什么时候用」，用他的口吻"),
                  steps: String(localized: "demo.skill.weekly.steps", defaultValue: "按三段写：做成了什么、卡在哪、下周做什么。先写结论。", comment: "演示技能「怎么做」，他写给 Sofy 的做法"), enabled: true),
        WireSkill(id: "s-2", name: String(localized: "demo.skill.speaking.name", defaultValue: "练口语", comment: "演示里他的一个技能的名字：练一门外语口语"),
                  when: String(localized: "demo.skill.speaking.when", defaultValue: "我说想练英语口语的时候", comment: "演示技能「什么时候用」，用他的口吻"),
                  steps: String(localized: "demo.skill.speaking.steps", defaultValue: "用英语陪我聊十分钟，每轮只纠正一个最要紧的错。", comment: "演示技能「怎么做」，他写给 Sofy 的做法"), enabled: true),
        WireSkill(id: "s-3", name: String(localized: "demo.skill.resume.name", defaultValue: "改简历", comment: "演示里他的一个技能的名字"),
                  when: String(localized: "demo.skill.resume.when", defaultValue: "帮我改简历的时候", comment: "演示技能「什么时候用」，用他的口吻"),
                  steps: String(localized: "demo.skill.resume.steps", defaultValue: "先问岗位描述，再逐条对着改。", comment: "演示技能「怎么做」，他写给 Sofy 的做法"), enabled: false),
    ]
}
