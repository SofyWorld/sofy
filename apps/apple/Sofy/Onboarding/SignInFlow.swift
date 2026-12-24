import SwiftUI
import SofyCore

/// 登录：欢迎页上是 Sofy 和名字，下面几种登录方式，苹果 > 谷歌 > 邮箱。没配好的不显示（手机号暂时不放，谷歌等客户端 ID）。
/// 苹果、谷歌账号一步到位；手机号（只收中国大陆号码）和邮箱都是先发验证码，再输码。
/// 登录前这台设备可能已经有一个临时账号（老版本用过），登录时一起带上，对话不丢。
struct SignInFlow: View {
    let baseURL: URL
    @State private var path: [Route] = []

    enum Route: Hashable {
        case address(AccountSignIn.CodeChannel)
        case code(AccountSignIn.CodeChannel, address: String)
    }

    var body: some View {
        NavigationStack(path: $path) {
            WelcomeView(baseURL: baseURL) { channel in path.append(.address(channel)) }
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .address(let channel):
                        AddressEntryView(channel: channel, baseURL: baseURL) { address in
                            path.append(.code(channel, address: address))
                        }
                    case .code(let channel, let address):
                        CodeEntryView(channel: channel, address: address, baseURL: baseURL)
                    }
                }
        }
        .tint(Color.ink)
    }
}

// MARK: 第一页

private struct WelcomeView: View {
    let baseURL: URL
    let onCode: (AccountSignIn.CodeChannel) -> Void

    @State private var mood: SofyMood = .idle
    @State private var appleBusy = false
    @State private var googleBusy = false
    @State private var error: String?
    @State private var asksTestCode = false
    @State private var testCode = ""
    #if os(macOS)
    @State private var pairsWithPhone = false
    #endif
    /// 出场：Sofy 落下来、字晚半拍淡入。开了"减弱动态效果"时一开始就是落好的样子。
    @State private var landed = UIAccessibility.isReduceMotionEnabled
    @State private var greetings = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 0) {
            brand
            VStack(spacing: 12) {
                AuthButton(title: String(localized: "通过 Apple 继续"), icon: .symbol("apple.logo"), style: .filled, busy: appleBusy, action: signInWithApple)
                // 没配好的登录方式不显示。谷歌要有客户端 ID；手机号要接短信，暂时不放。
                if AccountSignIn.googleClientID != nil {
                    AuthButton(title: String(localized: "通过 Google 继续"), icon: .text("G"), style: .soft, busy: googleBusy, action: signInWithGoogle)
                }
                AuthButton(title: String(localized: "通过邮箱继续"), icon: .symbol("envelope"), style: .soft) { onCode(.email) }
                #if os(macOS)
                // 电脑上多一条：手机上已经登着的，扫一下就进同一个号。
                AuthButton(title: String(localized: "用手机登录", comment: "Mac 登录页的按钮：用已经登录的手机扫码登录这台电脑"), icon: .symbol("iphone"), style: .soft) { pairsWithPhone = true }
                #endif
                if let error {
                    Text(error)
                        .font(.small14)
                        .foregroundStyle(Color.stickerRed)
                        .multilineTextAlignment(.center)
                        .padding(.top, 4)
                }
                consentNote
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.bottom, Space.card)
            .animation(Motion.fade, value: error)
        }
        .background(Color.canvas.ignoresSafeArea())
        // Mac 上导航栏就是窗口的标题栏，藏了连左上角的红黄绿三个按钮都没了。
        #if os(iOS)
        .toolbar(.hidden, for: .navigationBar)
        #endif
        #if os(macOS)
        .sheet(isPresented: $pairsWithPhone) {
            MacPairSignIn(baseURL: baseURL) { AccountGate.shared.signedIn($0) }
        }
        #endif
        .alert("登录测试号", isPresented: $asksTestCode) {
            TextField(String(localized: "暗号", comment: "登录测试号时输入的口令，输入框的占位字"), text: $testCode)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(String(localized: "登录", comment: "登录测试号框里的确认按钮")) { signInTestAccount() }
            Button("取消", role: .cancel) {}
        } message: {
            Text("测试号是你和开发者共用的一个号，用来一起复现问题。")
        }
    }

    /// 按钮下面一行小灰字：条款和隐私政策。交给第三方 AI 不在这里同意，登录后单独一页（ConsentPage）点了才算
    /// （App Store 5.1.1(i)/5.1.2(i) 被拒：一行小字不算明确同意）。
    /// 条款和隐私政策在 App 里打开；整句一个译文，链接写在 markdown 里，各语言自己排语序。
    private var consentNote: some View {
        Text(AttributedString(localized: "继续即表示你同意[使用条款](sofy-legal://terms)和[隐私政策](sofy-legal://privacy)。",
                              comment: "欢迎页登录按钮下面的一行小字。两个方括号里的是链接，保留方括号和后面括号里的地址，只翻方括号里的字"))
            .font(.legal)
            .foregroundStyle(Color.mute)
            .tint(Color.ink)
            .lineSpacing(3)
            .multilineTextAlignment(.center)
            .environment(\.openURL, OpenURLAction { url in
                switch url.host() {
                case "terms": openURL.inApp(LegalLinks.terms)
                case "privacy": openURL.inApp(LegalLinks.privacy)
                default: return .discarded
                }
                return .handled
            })
    }

    /// 欢迎页只做一件事：打个招呼，然后登录。中间一只大的 Sofy，一句宋体大标题，一行灰字，没有装饰物。
    /// 几轮之后定成「你好，我是 Sofy」和「一起看见更完整的自己」。
    private var brand: some View {
        VStack(spacing: 0) {
            Spacer()
            VStack(spacing: Space.group) {
                SofyView(mood: mood)
                    .frame(width: 140)
                    .offset(y: landed ? 0 : -48)
                    .opacity(landed ? 1 : 0)
                    .contentShape(Rectangle())
                    .onTapGesture(perform: greet)
                    .haptic(.press, trigger: greetings)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityLabel("Sofy")
                VStack(spacing: Space.row) {
                    Text(String(localized: "你好，我是 Sofy"))
                        .sofyText(.pageTitle)
                    Text(String(localized: "一起看见更完整的自己"))
                        .font(.callout)
                        .foregroundStyle(Color.mute)
                }
                .multilineTextAlignment(.center)
                .padding(.horizontal, PageLayout.margin)
                .opacity(landed ? 1 : 0)
                .offset(y: landed ? 0 : 6)
                // 测试号的入口：长按「你好，我是 Sofy」这两行字
                // 测试包带着暗号，长按直接进；调试包弹框输。
                .contentShape(Rectangle())
                .onLongPressGesture(minimumDuration: 1.2, perform: openTestAccount)
            }
            Spacer()
        }
        .task { await enter() }
    }

    /// 打招呼：从上面落下来，落地有分量地弹一下（settle），
    /// 字晚半拍淡入；落稳后蹦一下算说"你好"。整段不到一秒，按钮一直能点。
    private func enter() async {
        guard !landed, !reduceMotion else { return }
        try? await Task.sleep(for: .milliseconds(120))
        withAnimation(Motion.settle) { landed = true }
        try? await Task.sleep(for: .milliseconds(420))
        await hop()
    }

    /// 点 Sofy：蹦一下回应，轻震一下。登录进行中不抢它"在听"的样子。
    private func greet() {
        guard mood == .idle else { return }
        greetings += 1
        Task { await hop() }
    }

    private func hop() async {
        guard mood == .idle else { return }
        mood = .happy
        try? await Task.sleep(for: .milliseconds(700))
        if mood == .happy { mood = .idle }
    }

    private func signInWithApple() {
        error = nil
        appleBusy = true
        mood = .listen
        Task {
            defer { appleBusy = false }
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.withApple(baseURL: baseURL, currentToken: SofyAccount.currentToken)
                mood = .happy
                AccountGate.shared.signedIn(issued)
            } catch {
                mood = .idle
                self.error = error.message
            }
        }
    }

    private func signInWithGoogle() {
        error = nil
        googleBusy = true
        mood = .listen
        Task {
            defer { googleBusy = false }
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.withGoogle(baseURL: baseURL, currentToken: SofyAccount.currentToken)
                mood = .happy
                AccountGate.shared.signedIn(issued)
            } catch {
                mood = .idle
                self.error = error.message
            }
        }
    }

    private func openTestAccount() {
        guard AccountSignIn.testEntryEnabled else { return }
        if let code = AccountSignIn.bundledTestCode {
            testCode = code
            signInTestAccount()
        } else {
            testCode = ""
            asksTestCode = true
        }
    }

    private func signInTestAccount() {
        let code = testCode.trimmingCharacters(in: .whitespaces)
        guard !code.isEmpty else { return }
        Task {
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.testAccount(code: code, baseURL: baseURL)
                // 测试号是共用的老号，不走引导。
                AccountGate.shared.signedIn(AccountSignIn.Issued(token: issued.token, switched: true, returning: true))
            } catch {
                self.error = error.message
            }
        }
    }
}

/// 欢迎页的登录按钮：高 52 的胶囊，图标在文字左边，整行居中。墨色的给首选（苹果），浅灰实底的给其余，都不描边。
private struct AuthButton: View {
    enum Icon {
        case symbol(String)
        /// 品牌字母（谷歌的 G），不用 SF Symbols 里长得不一样的替代品。
        case text(String)
    }

    enum Style { case filled, soft }

    let title: String
    let icon: Icon
    let style: Style
    var busy = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                if busy {
                    ProgressView().tint(style == .filled ? Color.canvas : Color.ink)
                } else {
                    HStack(spacing: 8) {
                        switch icon {
                        case .symbol(let name): Image(systemName: name).font(.glyph(.button, weight: .medium))
                        case .text(let letter): Text(letter).font(.glyph(.button, weight: .bold))
                        }
                        Text(title).font(.body.weight(.medium))
                    }
                }
            }
            .foregroundStyle(style == .filled ? Color.canvas : Color.ink)
            .frame(maxWidth: .infinity)
            .frame(height: Control.large)
            .background { CapsuleSurface(style: style == .filled ? .ink : .soft) }
            .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle())
        .disabled(busy)
    }
}

// MARK: 填手机号、邮箱

private struct AddressEntryView: View {
    let channel: AccountSignIn.CodeChannel
    let baseURL: URL
    let onSent: (String) -> Void

    @State private var address = ""
    @State private var busy = false
    @State private var error: String?
    @FocusState private var focused: Bool

    private var trimmed: String { address.trimmingCharacters(in: .whitespaces) }

    /// 本地先粗看一眼格式，不像的不让点；真正的校验在后端。
    private var looksValid: Bool {
        switch channel {
        case .phone: trimmed.filter(\.isNumber).count == 11
        case .email: trimmed.contains("@") && trimmed.split(separator: "@").last?.contains(".") == true
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            OnboardingHeading(
                title: channel == .phone ? String(localized: "输入手机号") : String(localized: "输入邮箱"),
                detail: channel == .phone ? String(localized: "我们会发一个 6 位验证码到这个号码，目前只支持中国大陆。") : String(localized: "我们会发一个 6 位验证码到这个邮箱。")
            )
            .padding(.top, Space.row)
            FieldCard(focused: focused) {
                HStack(spacing: 12) {
                    if channel == .phone {
                        Text(verbatim: "+86")
                            .font(.body.weight(.medium))
                            .foregroundStyle(Color.ink)
                        Rectangle().fill(Color.line).frame(width: 1, height: 22)
                    }
                    TextField(channel == .phone ? String(localized: "手机号") : String(localized: "邮箱地址"), text: $address)
                        .font(.body)
                        .keyboardType(channel == .phone ? .numberPad : .emailAddress)
                        .textContentType(channel == .phone ? .telephoneNumber : .emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focused)
                        .submitLabel(.next)
                        .onSubmit(send)
                }
            }
            .padding(.top, Space.group)
            InlineError(message: error)
                .padding(.top, Space.row)
                .padding(.horizontal, Space.pair)
            Spacer()
            PrimaryCapsule(title: String(localized: "获取验证码"), busy: busy, enabled: looksValid, action: send)
                .padding(.bottom, Space.row)
        }
        .padding(.horizontal, PageLayout.margin)
        .background(Color.canvas.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        // 推进来的页面要等转场结束才能拿到焦点，直接在 onAppear 里设会被吞掉。
        .task {
            try? await Task.sleep(for: .milliseconds(450))
            focused = true
        }
        .onChange(of: address) { error = nil }
    }

    private func send() {
        guard looksValid, !busy else { return }
        busy = true
        error = nil
        let address = channel == .phone ? trimmed.filter(\.isNumber) : trimmed
        Task {
            defer { busy = false }
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.sendCode(channel, to: address, baseURL: baseURL)
                onSent(address)
            } catch {
                self.error = error.message
            }
        }
    }
}

// MARK: 输验证码

private struct CodeEntryView: View {
    let channel: AccountSignIn.CodeChannel
    let address: String
    let baseURL: URL

    @State private var code = ""
    @State private var busy = false
    @State private var error: String?
    @State private var shakes: CGFloat = 0
    /// 下一次能重发的时间。
    @State private var resendAt = Date.now.addingTimeInterval(60)
    @FocusState private var focused: Bool

    private static let length = 6

    /// 138 0013 8000 这样分段，邮箱原样。
    private var displayedAddress: String {
        guard channel == .phone, address.count == 11 else { return address }
        let digits = Array(address)
        return "\(String(digits[0..<3])) \(String(digits[3..<7])) \(String(digits[7..<11]))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            OnboardingHeading(
                title: String(localized: "输入验证码"),
                detail: channel == .phone ? String(localized: "已发送至 \(displayedAddress)") : String(localized: "已发送至 \(displayedAddress)。没收到的话，看看垃圾邮件。")
            )
            .padding(.top, Space.row)
            ZStack {
                // 真正接收输入的是这个看不见的输入框；短信里的验证码能直接从键盘上方点选填入。
                TextField("", text: $code)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .focused($focused)
                    .opacity(0.02)
                    .frame(width: 1, height: 1)
                    .accessibilityLabel(String(localized: "验证码"))
                HStack(spacing: Space.inline) {
                    ForEach(0..<Self.length, id: \.self) { index in
                        digitBox(at: index)
                    }
                }
                .contentShape(.rect)
                .onTapGesture { focused = true }
            }
            .modifier(Shake(animatableData: shakes))
            .padding(.top, Space.group)
            InlineError(message: error)
                .padding(.top, Space.row)
            TimelineView(.periodic(from: .now, by: 1)) { timeline in
                let remaining = Int(resendAt.timeIntervalSince(timeline.date).rounded(.up))
                if remaining > 0 {
                    Text(String(localized: "\(remaining) 秒后可以重新获取"))
                        .font(.small14)
                        .foregroundStyle(Color.faint)
                } else {
                    Button(String(localized: "重新获取验证码"), action: resend)
                        .sofyText(.label)
                }
            }
            .padding(.top, Space.pair)
            Spacer()
            if busy {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.bottom, Space.card)
            }
        }
        .padding(.horizontal, PageLayout.margin)
        .background(Color.canvas.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        // 推进来的页面要等转场结束才能拿到焦点，直接在 onAppear 里设会被吞掉。
        .task {
            try? await Task.sleep(for: .milliseconds(450))
            focused = true
        }
        .onChange(of: code) {
            let digits = String(code.filter(\.isNumber).prefix(Self.length))
            if digits != code { code = digits }
            if !digits.isEmpty { error = nil }
            if digits.count == Self.length { verify(digits) }
        }
    }

    private func digitBox(at index: Int) -> some View {
        let characters = Array(code)
        let digit = index < characters.count ? String(characters[index]) : ""
        let active = focused && index == min(characters.count, Self.length - 1)
        return Text(digit)
            .font(.codeDigit)
            .foregroundStyle(Color.ink)
            .frame(maxWidth: .infinity)
            .frame(height: Control.large)
            // 每一格是凹进去的槽；正要填的那一格抬起来成一块白卡，不靠描边说"在这儿"。
            .background {
                let shape = RoundedRectangle(cornerRadius: Radius.field, style: .continuous)
                ZStack {
                    RecessedBackground(shape: shape)
                    SurfaceBackground(cornerRadius: Radius.field)
                        .opacity(active ? 1 : 0)
                }
            }
            .animation(Motion.small, value: active)
    }

    private func verify(_ digits: String) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.verifyCode(digits, channel: channel, address: address, baseURL: baseURL, currentToken: SofyAccount.currentToken)
                AccountGate.shared.signedIn(issued)
            } catch {
                self.error = error.message
                code = ""
                withAnimation(.linear(duration: 0.4)) { shakes += 1 }
            }
        }
    }

    private func resend() {
        error = nil
        resendAt = .now.addingTimeInterval(60)
        Task {
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.sendCode(channel, to: address, baseURL: baseURL)
            } catch {
                self.error = error.message
                resendAt = .now
            }
        }
    }
}
