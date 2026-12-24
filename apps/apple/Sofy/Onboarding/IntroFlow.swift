import SwiftUI
import SofyCore

/// 新用户登录后的引导：几个问题，每页一个，都能跳过。
/// 第一页是「你最关心哪些方面」：六类和长期里的文件夹同一套，
/// 可以多选、可以跳过，记进 Sofy 的记忆（focuses）。每页的灰字只有一句。
/// 从简单到复杂：想在哪方面变好（点几下）→ 称呼和自我介绍（要打字，放最后）。
/// 原来还有一步选 Sofy 的说话方式，去掉了。原来第一页问「什么时候找你比较好」，
/// 去掉了：推送时间由后端按他所在地区、手机健康里的睡眠和步数、日历自己定（proactive.ts 的 rhythmOf），通知授权在后面的权限页问。
/// 版式照主流 App 的问卷式引导：顶上一条进度、一句问题、一列选项、底部一个"继续"。
/// 答完交给后端写进 Sofy 的记忆（POST /me/intro）。选项的 id 和后端 intro.ts 一一对应。
struct IntroFlow: View {
    let baseURL: URL

    @State private var step: Step = Self.initialStep
    @State private var forward = true
    @State private var answers = IntroAnswers(name: UserAvatarStore.shared.name)
    @State private var saving = false
    @State private var error: String?

    enum Step: Int, CaseIterable {
        case focus, name
    }

    private let steps = Step.allCases

    /// 调试包可以用 -introStep 1 直接停在第二页，截图用。
    private static var initialStep: Step {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if let index = arguments.firstIndex(of: "-introStep"), index + 1 < arguments.count,
           let raw = Int(arguments[index + 1]), let step = Step(rawValue: raw) { return step }
        #endif
        return .focus
    }

    private var isLast: Bool { step == steps.last }

    var body: some View {
        VStack(spacing: 0) {
            topBar
                .padding(.horizontal, Space.row)
                .padding(.top, Space.inline)
            ZStack {
                page(step)
                    .id(step)
                    .transition(.asymmetric(
                        insertion: .offset(x: forward ? 40 : -40).combined(with: .opacity),
                        removal: .offset(x: forward ? -40 : 40).combined(with: .opacity)
                    ))
            }
            .frame(maxHeight: .infinity, alignment: .top)
            bottomBar
                .padding(.horizontal, PageLayout.margin)
                .padding(.bottom, Space.row)
        }
        .background(Color.canvas.ignoresSafeArea())
        .tint(Color.ink)
        .animation(Motion.move, value: step)
    }

    private var topBar: some View {
        HStack(spacing: Space.row) {
            Button {
                if let index = steps.firstIndex(of: step), index > 0 { go(to: steps[index - 1]) }
            } label: {
                Image(systemName: "chevron.left")
                    .font(.glyph(.button))
                    .foregroundStyle(Color.ink)
                    .frame(width: Control.button, height: Control.button)
                    .contentShape(.rect)
            }
            .opacity(step == steps.first ? 0 : 1)
            .disabled(step == steps.first)
            .accessibilityLabel(String(localized: "上一步"))
            OnboardingProgress(value: (steps.firstIndex(of: step) ?? 0) + 1, total: steps.count)
            Button(String(localized: "跳过")) { skip() }
                .font(.subheadline)
                .foregroundStyle(Color.mute)
                .frame(height: Control.button)
                .padding(.leading, Space.pair)
        }
    }

    @ViewBuilder
    private func page(_ step: Step) -> some View {
        switch step {
        case .focus: FocusPage(focuses: $answers.focuses)
        case .name: NamePage(name: $answers.name, about: $answers.about)
        }
    }

    private var bottomBar: some View {
        VStack(spacing: Space.inline) {
            if let error {
                Text(error)
                    .font(.small14)
                    .foregroundStyle(Color.stickerRed)
                    .multilineTextAlignment(.center)
            }
            PrimaryCapsule(title: isLast ? String(localized: "onboarding.intro.done", defaultValue: "完成", comment: "认识一下最后一页的主按钮") : String(localized: "继续", comment: "认识一下翻到下一页的主按钮"), busy: saving && isLast, enabled: canContinue, action: advance)
        }
    }

    /// 没选就不亮"继续"，要跳过就点右上角。最后一页称呼可以不填，"完成"一直能点。
    private var canContinue: Bool {
        switch step {
        case .focus: !answers.focuses.isEmpty
        case .name: true
        }
    }

    /// 右上角「跳过」：第一页跳过就是一类都不选，直接问称呼。
    private func skip() {
        if step == .focus { answers.focuses = [] }
        advance()
    }

    private func go(to next: Step) {
        error = nil
        forward = next.rawValue > step.rawValue
        step = next
    }

    private func advance() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        guard let index = steps.firstIndex(of: step), index + 1 < steps.count else {
            submit()
            return
        }
        go(to: steps[index + 1])
    }

    /// 交给后端，存上了就进首页。
    private func submit() {
        guard !saving, let token = SofyAccount.currentToken else { return }
        saving = true
        error = nil
        let name = answers.name.trimmingCharacters(in: .whitespaces)
        if !name.isEmpty { UserAvatarStore.shared.rename(name) }
        // 首页冷启动那手牌按这几类挑（StarterDeck）。
        UserDefaults.standard.set(answers.focuses, forKey: StarterDeck.focusesKey)
        Task {
            defer { saving = false }
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.saveIntro(answers.trimmed, baseURL: baseURL, token: token)
                AccountGate.shared.introFinished()
            } catch {
                self.error = error.message.map { String(localized: "没保存上：\($0)") }
            }
        }
    }
}

/// 引导页的回答，原样交给后端。
struct IntroAnswers: Encodable, Sendable {
    var name: String
    var about = ""
    /// 选的几类，id 和后端 intro.ts 的 INTRO_FOCUSES 一一对应。
    var focuses: [String] = []

    var trimmed: IntroAnswers {
        var copy = self
        copy.name = String(name.trimmingCharacters(in: .whitespaces).prefix(Self.nameLimit))
        copy.about = String(about.trimmingCharacters(in: .whitespacesAndNewlines).prefix(IntroAnswers.aboutLimit))
        return copy
    }

    static let aboutLimit = 200
    /// 和 UserAvatarStore.nameLimit 一致，后端也是 16。
    static let nameLimit = 16
}

// MARK: 每一页

/// 一页的骨架：问题、一行说明，下面是这一页的内容，内容长了能滚。
private struct QuestionPage<Content: View>: View {
    let title: String
    let detail: String
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                OnboardingHeading(title: title, detail: detail)
                    .padding(.top, Space.group)
                content
                    .padding(.top, Space.group)
                    .padding(.bottom, Space.card)
            }
            .padding(.horizontal, PageLayout.margin)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

/// 一行选项：黏土物件、标题、说明，右边是选中标记。多选是勾，单选是圆点。
/// 行是贴在页面上的白卡，不描边。物件和主控台上是同一套黏土，选上时弹一下，右边的勾变成墨色。
private struct ChoiceRow: View {
    let title: String
    var detail: String?
    var object: ClayObject?
    let selected: Bool
    var multiple = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Space.row) {
                if let object {
                    ClayObjectView(object: object, size: 36)
                        .scaleEffect(selected ? 1.12 : 1)
                        .animation(Motion.settle, value: selected)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.body.weight(selected ? .semibold : .regular))
                        .foregroundStyle(Color.ink)
                    if let detail {
                        Text(detail)
                            .sofyText(.caption)
                    }
                }
                Spacer(minLength: Space.inline)
                mark
            }
            .padding(.leading, object == nil ? Space.card : Space.row)
            .padding(.trailing, Space.card)
            .padding(.vertical, Space.inline)
            .frame(minHeight: 56)
            .background { SurfaceBackground(cornerRadius: Radius.field) }
            .contentShape(.rect)
            .animation(Motion.small, value: selected)
        }
        .buttonStyle(PressableStyle())
        .haptic(.select, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder
    private var mark: some View {
        if multiple {
            ZStack {
                RecessedBackground(shape: Circle())
                Circle().fill(Color.ink).opacity(selected ? 1 : 0)
                Image(systemName: "checkmark")
                    .font(.glyph(.small, weight: .bold))
                    .foregroundStyle(Color.canvas)
                    .opacity(selected ? 1 : 0)
            }
            .frame(width: 24, height: 24)
        } else {
            Circle()
                .strokeBorder(selected ? Color.ink : Color.ink.opacity(Fill.regular), lineWidth: selected ? 6 : 1.5)
                .frame(width: 22, height: 22)
        }
    }
}

/// 称呼加一段选填的自我介绍。给 Sofy 改名放在 Sofy 的资料页里，不放进第一次的引导。
private struct NamePage: View {
    @Binding var name: String
    @Binding var about: String
    @FocusState private var focused: Field?

    private enum Field { case name, about }

    var body: some View {
        QuestionPage(title: String(localized: "我该怎么叫你？"),
                     detail: String(localized: "不填也行。")) {
            VStack(alignment: .leading, spacing: 0) {
                FieldCard(focused: focused == .name) {
                    TextField(String(localized: "名字或昵称"), text: $name)
                        .font(.body)
                        .textContentType(.nickname)
                        .focused($focused, equals: .name)
                        .submitLabel(.next)
                        .onSubmit { focused = .about }
                        .onChange(of: name) {
                            if name.count > IntroAnswers.nameLimit { name = String(name.prefix(IntroAnswers.nameLimit)) }
                        }
                }
                Text(String(localized: "说说你自己（选填）"))
                    .font(.label15)
                    .foregroundStyle(Color.ink2)
                    .padding(.top, Space.group)
                TextField(String(localized: "做什么工作、住哪儿、喜欢什么"), text: $about, axis: .vertical)
                    .font(.body)
                    .lineLimit(3...6)
                    .focused($focused, equals: .about)
                    .padding(.vertical, Space.card)
                    .modifier(FieldBackground(focused: focused == .about))
                    .padding(.top, Space.row)
                    .onChange(of: about) {
                        if about.count > IntroAnswers.aboutLimit { about = String(about.prefix(IntroAnswers.aboutLimit)) }
                    }
            }
        }
        .task {
            guard name.isEmpty else { return }
            try? await Task.sleep(for: .milliseconds(450))
            focused = .name
        }
    }
}

/// 「你最关心哪些方面」：六类和长期里的文件夹同名（ThingTopic.title），物件和主控台上是同一套黏土，可以多选。
private struct FocusPage: View {
    @Binding var focuses: [String]

    private var options: [(id: String, title: String, object: ClayObject)] {
        [
            (id: "study", title: ThingTopic.study.title, object: .gradcap),
            (id: "life", title: ThingTopic.life.title, object: .house),
            (id: "work", title: ThingTopic.work.title, object: .briefcase),
            (id: "money", title: ThingTopic.money.title, object: .coins),
            (id: "health", title: ThingTopic.health.title, object: .heart),
            (id: "interest", title: ThingTopic.interest.title, object: .guitar),
        ]
    }

    var body: some View {
        QuestionPage(title: String(localized: "你最关心哪些方面？"),
                     detail: String(localized: "可以多选，这些方面的事我会多替你留意。")) {
            VStack(spacing: Space.inline) {
                ForEach(options, id: \.id) { option in
                    ChoiceRow(title: option.title, object: option.object, selected: focuses.contains(option.id)) {
                        if let index = focuses.firstIndex(of: option.id) { focuses.remove(at: index) } else { focuses.append(option.id) }
                    }
                }
            }
        }
    }
}
