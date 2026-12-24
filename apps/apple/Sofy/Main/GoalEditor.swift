import SwiftUI
import SofyCore
import SofyWire

/// 详情里的「在追的事」：能改的五格（名字、截止、节奏、下一步、约好的下一次），底下「做完了」「删掉」。
/// 照线上 GoalPage 的动作和接口（LongTermStore.editGoal，不改后端），上线前接回来：新详情不能让在追的事少了能改、能结束、能删。
/// 每次从 long.goals 里现算：别的设备上改了、Sofy 改了，这里跟着变；这件事没了（做完、删掉）就退回上一页。
struct GoalEditor: View {
    let long: LongTermStore
    let goalId: String
    /// 卡上带来的那份（long.goals 还没取回来时先用它）。
    let fallback: WireGoal
    /// 做完、删掉以后退回去。
    let leave: () -> Void
    @State private var editing: Field?
    @State private var draft = ""
    @State private var date = Date.now
    @State private var confirmsRemove = false

    enum Field: Identifiable {
        case title, rhythm, nextStep, deadline, nextAt
        var id: Self { self }
    }

    private var goal: WireGoal { long.goals?.first { $0.id == goalId } ?? fallback }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.card) {
            // 只列有内容的格子（以前「没写」「没约」一排排的，像一张没填完的表）；空着的收进「补一项」。
            HubListCard(separatorInset: Space.card) {
                row(.title, String(localized: "名字", comment: "在追的事页面：可以改的一格"), goal.title)
                if let deadline = goal.deadline.flatMap(GoalDates.deadlineText) {
                    row(.deadline, label(.deadline), deadline)
                }
                if let rhythm = goal.rhythm?.trimmingCharacters(in: .whitespaces), !rhythm.isEmpty {
                    row(.rhythm, label(.rhythm), rhythm)
                }
                if let nextStep = goal.nextStep?.trimmingCharacters(in: .whitespaces), !nextStep.isEmpty {
                    row(.nextStep, label(.nextStep), nextStep)
                }
                if let nextAt = goal.nextAt, nextAt > .now {
                    // 明天 20:00、周三 20:30：短，不会被截成「2026年11月10日 20:…」。
                    row(.nextAt, label(.nextAt), SkillRunsSection.when(nextAt))
                }
                if !missing.isEmpty {
                    Menu {
                        ForEach(missing) { field in Button(label(field)) { begin(field) } }
                    } label: {
                        SofyRow(more: String(localized: "补一项", comment: "在追的事页面：没填的格子（截止、节奏、下一步、约好的下一次）收在这里，点开选一项补上"))
                    }
                }
            }
            HStack(spacing: Space.inline) {
                CardButton(title: String(localized: "做完了", comment: "在追的事页面底部：这件事做成了，结束它"), primary: true, size: .large) {
                    long.editGoal(goalId, .done)
                    leave()
                }
                CardButton(title: String(localized: "删掉", comment: "在追的事页面底部：删掉这件事"), size: .large) { confirmsRemove = true }
            }
        }
        .task { long.requestGoals() }
        .alert(editing.map(alertTitle) ?? "", isPresented: textEditing) {
            TextField(String(localized: "写在这里"), text: $draft)
            Button(String(localized: "好了")) { saveText() }
            Button(String(localized: "取消"), role: .cancel) {}
        } message: {
            Text(String(localized: "改了以后 Sofy 照这个来，不会再自己改回去。"))
        }
        .sheet(isPresented: dateEditing) {
            GoalDateSheet(field: editing ?? .deadline, date: $date, onSave: saveDate, onClear: clearDate)
                .presentationDetents([.medium, .large])
        }
        .confirmationDialog(goal.title, isPresented: $confirmsRemove, titleVisibility: .visible) {
            Button(String(localized: "删掉这件事"), role: .destructive) {
                long.editGoal(goalId, .remove)
                leave()
            }
            Button(String(localized: "取消"), role: .cancel) {}
        } message: {
            Text(String(localized: "计划、约好的下一次和日历里的那几条一起撤掉。"))
        }
    }

    /// 空着、可以补的格子。从线头来的事也一样能补（后端存在线头上）。
    private var missing: [Field] {
        var fields: [Field] = []
        if goal.deadline.flatMap(GoalDates.deadlineText) == nil { fields.append(.deadline) }
        if (goal.rhythm?.trimmingCharacters(in: .whitespaces) ?? "").isEmpty { fields.append(.rhythm) }
        if (goal.nextStep?.trimmingCharacters(in: .whitespaces) ?? "").isEmpty { fields.append(.nextStep) }
        if goal.nextAt.map({ $0 <= .now }) ?? true { fields.append(.nextAt) }
        return fields
    }

    private func label(_ field: Field) -> String {
        switch field {
        case .title: String(localized: "名字", comment: "在追的事页面：可以改的一格")
        case .deadline: String(localized: "截止", comment: "在追的事页面：可以改的一格")
        case .rhythm: String(localized: "节奏", comment: "在追的事页面：可以改的一格，比如每天 20 分钟")
        case .nextStep: String(localized: "下一步", comment: "在追的事页面：可以改的一格")
        case .nextAt: String(localized: "约好的下一次", comment: "在追的事页面：可以改的一格，Sofy 到点来找他")
        }
    }

    private func row(_ field: Field, _ label: String, _ value: String) -> some View {
        Button { begin(field) } label: { SofyRow(more: label, detail: value) }
            .buttonStyle(PressableStyle())
    }

    private var textEditing: Binding<Bool> {
        Binding(get: { [.title, .rhythm, .nextStep].contains(editing) }, set: { if !$0 { editing = nil } })
    }

    private var dateEditing: Binding<Bool> {
        Binding(get: { [.deadline, .nextAt].contains(editing) }, set: { if !$0 { editing = nil } })
    }

    private func alertTitle(_ field: Field) -> String {
        switch field {
        case .title: String(localized: "改个名字")
        case .rhythm: String(localized: "多久做一次、每次多久")
        case .nextStep: String(localized: "下一步做什么")
        case .deadline, .nextAt: ""
        }
    }

    private func begin(_ field: Field) {
        switch field {
        case .title: draft = goal.title
        case .rhythm: draft = goal.rhythm ?? ""
        case .nextStep: draft = goal.nextStep ?? ""
        case .deadline: date = goal.deadline.flatMap(GoalDates.day) ?? Calendar.current.date(byAdding: .month, value: 1, to: .now) ?? .now
        case .nextAt: date = goal.nextAt.flatMap { $0 > .now ? $0 : nil } ?? Calendar.current.date(byAdding: .day, value: 1, to: .now) ?? .now
        }
        editing = field
    }

    /// 名字不许清空；节奏、下一步清空就是不要了。服务端限 30 字。
    private func saveText() {
        let text = String(draft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(30))
        switch editing {
        case .title: if !text.isEmpty { long.editGoal(goalId, .update(GoalChange(title: text))) }
        case .rhythm: long.editGoal(goalId, .update(GoalChange(rhythm: text)))
        case .nextStep: long.editGoal(goalId, .update(GoalChange(nextStep: text)))
        default: break
        }
        editing = nil
    }

    private func saveDate() {
        switch editing {
        case .deadline: long.editGoal(goalId, .update(GoalChange(deadline: GoalDates.dayText(date))))
        // 选的钟点已经过了（停在页面上太久）：不发，服务端也会拒。
        case .nextAt: if date > .now { long.editGoal(goalId, .update(GoalChange(nextAt: GoalDates.localText(date)))) }
        default: break
        }
        editing = nil
    }

    private func clearDate() {
        switch editing {
        case .deadline: long.editGoal(goalId, .update(GoalChange(deadline: "")))
        case .nextAt: long.editGoal(goalId, .update(GoalChange(nextAt: "")))
        default: break
        }
        editing = nil
    }
}

/// 改截止、改约好的下一次：截止只选日子，下一次选日子和钟点、不能选已经过去的时候。底下一颗清掉。
private struct GoalDateSheet: View {
    let field: GoalEditor.Field
    @Binding var date: Date
    let onSave: () -> Void
    let onClear: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: Space.group) {
                if field == .deadline {
                    DatePicker(String(localized: "截止"), selection: $date, displayedComponents: .date)
                        .datePickerStyle(.graphical)
                } else {
                    DatePicker(String(localized: "约好的下一次"), selection: $date, in: Date.now..., displayedComponents: [.date, .hourAndMinute])
                        .datePickerStyle(.graphical)
                }
                Button(field == .deadline ? String(localized: "不设截止") : String(localized: "取消这次约定"), role: .destructive, action: onClear)
                    .font(.subheadline)
            }
            .padding(.horizontal, PageLayout.margin)
            .tint(Color.ink)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(String(localized: "好了"), action: onSave) }
            }
            .navigationTitle(field == .deadline ? String(localized: "截止") : String(localized: "约好的下一次"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
        }
    }
}

/// 截止那格的读写：服务端存他的本地日期 YYYY-MM-DD（面试、考试这种带钟点的是 YYYY-MM-DDTHH:mm）。
enum GoalDates {
    static func day(_ text: String) -> Date? {
        let parts = text.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    static func dayText(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// 约好的下一次交给服务端的写法：他的本地钟点 YYYY-MM-DDTHH:mm。
    static func localText(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        return dayText(date) + String(format: "T%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }

    static func deadlineText(_ text: String) -> String? {
        day(text).map { $0.formatted(.dateTime.month().day().weekday()) }
    }
}
