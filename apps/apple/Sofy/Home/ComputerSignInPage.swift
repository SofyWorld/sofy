import SwiftUI

/// 登录电脑：网页版、Windows 版屏幕上出一个码，他用这台已经登录的手机扫一下，电脑就登进同一个号。
/// 两条路进来：系统相机扫了码、通用链接打开 Sofy（scanned 带着码，只要他点一下确认，防止别人骗他扫）；
/// 设置里点「登录电脑」，自己输码下面那 6 位。都在主控台里推进来，不另弹抽屉。后端见 ComputerSignIn。
struct ComputerSignInPage: View {
    /// 扫码进来的那串码。nil 是从设置进来，自己输。
    var scanned: String?

    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var working = false
    @State private var failure: String?
    /// 登好了的那台电脑报的名字。
    @State private var signedIn: String?
    @FocusState private var codeFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                if signedIn == nil {
                    if let scanned { scannedCode(scanned) } else { codeEntry }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.card)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .animation(Motion.quick, value: signedIn)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            footer
                .padding(.horizontal, PageLayout.margin)
                .padding(.vertical, Space.inline)
        }
        .glassPage()
        .navigationBarTitleDisplayMode(.inline)
        .haptic(.success, trigger: signedIn)
        .onAppear {
            if scanned == nil { codeFocused = true }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            ClayObjectView(object: .laptop, size: 52)
            Text(signedIn == nil ? String(localized: "登录电脑", comment: "登录电脑页的标题") : String(localized: "电脑上登好了", comment: "登录电脑页：电脑已经登进他的账号"))
                .sofyText(.pageTitle)
                .padding(.top, Space.card)
            Text(subtitle)
                .sofyText(.caption)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, Space.pair)
            if let failure {
                Text(failure)
                    .sofyText(.item)
                    .padding(.top, Space.inline)
            }
        }
        .padding(.horizontal, PageLayout.outsideInset)
    }

    private var subtitle: String {
        if let signedIn {
            return String(localized: "\(signedIn)已经登进你的账号，过几秒就能在那边接着聊。", comment: "登录电脑页登好以后：%@ 是电脑报的设备名，比如 Windows 电脑")
        }
        return String(localized: "电脑上会登进你现在这个账号，对话和 Sofy 记得的事都在。", comment: "登录电脑页的说明")
    }

    /// 扫码进来：把码摆出来，他对一眼电脑屏幕上的是不是这串。
    private func scannedCode(_ code: String) -> some View {
        section(String(localized: "电脑上显示的码", comment: "登录电脑页：扫到的那串码上面的组名")) {
            Text(code)
                .font(.codeInput)
                .tracking(6)
                .foregroundStyle(Color.ink)
                .frame(maxWidth: .infinity)
                .padding(.vertical, Space.row)
            ListRow(text: String(localized: "这个码要不是你自己刚扫的，别点登录。", comment: "登录电脑页：防止被别人骗着扫码"))
                .overlay(alignment: .top) { Hairline() }
        }
    }

    /// 自己输码：一个大号的格子，字母自动大写，满 6 位就能登。
    private var codeEntry: some View {
        section(String(localized: "输码", comment: "登录电脑页：输码那一组的组名")) {
            ListRow(text: String(localized: "在电脑上打开 Sofy，用手机相机扫屏幕上的码就行。扫不了的话，把码下面那 6 位输在这里。", comment: "登录电脑页：怎么登"))
            TextField("ABC234", text: $code)
                .font(.codeInput)
                .tracking(6)
                .multilineTextAlignment(.center)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .keyboardType(.asciiCapable)
                .submitLabel(.go)
                .focused($codeFocused)
                .onChange(of: code) { _, typed in
                    let cleaned = ComputerSignIn.clean(typed)
                    if cleaned != typed { code = cleaned }
                }
                .onSubmit { Task { await claim() } }
                .frame(maxWidth: .infinity)
                .padding(.vertical, Space.row)
                .overlay(alignment: .top) { Hairline() }
        }
    }

    private var ready: Bool { (scanned ?? code).count == ComputerSignIn.codeLength }

    @ViewBuilder
    private var footer: some View {
        VStack(spacing: Space.inline) {
            if signedIn != nil {
                wideButton(String(localized: "好", comment: "登录电脑页：登好以后回去"), primary: true) { dismiss() }
            } else {
                wideButton(String(localized: "登录这台电脑", comment: "登录电脑页：确认帮电脑登录的按钮"), primary: true) {
                    Task { await claim() }
                }
                .disabled(working || !ready)
                if scanned != nil {
                    textButton(String(localized: "取消", comment: "登录电脑页：不登了")) { dismiss() }
                }
            }
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            GroupLabel(text: title)
                .padding(.top, Space.group)
            VStack(spacing: 0, content: content)
                .trimsRowPadding()
                .padding(Space.card)
                .background { CardBackground() }
        }
    }

    private func wideButton(_ title: String, primary: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.callout.weight(.medium))
                .foregroundStyle(primary ? Color.canvas : Color.ink)
                .frame(maxWidth: .infinity)
                .frame(height: Control.large)
                .background(Capsule().fill(primary ? Color.ink : Color.panel))
                .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle())
    }

    private func textButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.footnote.weight(.medium))
                .foregroundStyle(Color.mute)
                .frame(maxWidth: .infinity)
                .frame(height: Control.button)
                .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
    }

    private func claim() async {
        let typed = scanned ?? code
        guard typed.count == ComputerSignIn.codeLength, !working else { return }
        working = true
        defer { working = false }
        do {
            let device = try await ComputerSignIn.claim(code: typed)
            failure = nil
            codeFocused = false
            signedIn = device
        } catch {
            failure = error.message
        }
    }
}
