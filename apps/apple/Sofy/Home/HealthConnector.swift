import SwiftUI
import os
import SofyWire
import SofyCore
import SofyLog

private let healthLinkLog = Logger.sofy("health")

/// 健康数据插件的详情页：手表拿一个设备令牌，把步数、睡眠、心率直接推给后端，不经过手机。
/// 连手表像电视登录：手表上显示 6 位码，这里输进去就连上（后端 pairing.ts）。直接生成令牌、复制给手表留作备用。
/// 这页还看连没连、最近一次同步，一台台断开设备（最后一台断开就是没连了）。数据格式和接口见后端 health.ts。
/// 文案都是 String(localized:)，跟着系统语言走；能做的事和隐私说明照后端目录给的。
struct HealthConnectorPage: View {
    let connector: WireConnector
    @State private var status: WireHealthStatus?
    @State private var created: WireHealthTokenCreated?
    @State private var working = false
    @State private var failure: String?
    @State private var copied = false
    /// 正在输手表上的码。
    @State private var pairing = false
    @State private var code = ""
    /// 刚用码连上的那块手表。
    @State private var paired: WireDeviceToken?
    /// 这台 iPhone 的「健康」还没问过读权限。HealthKit 只告诉问没问过，不告诉给了哪几样。
    @State private var phoneHealthUnasked = false
    @FocusState private var codeFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                if pairing { codeEntry }
                if let paired { pairedNote(paired) }
                if let created { setup(created) }
                phoneHealth
                sync
                devices
                section(String(localized: "能做的事")) {
                    ForEach(Array(connector.abilities.enumerated()), id: \.offset) { index, ability in
                        ListRow(text: ability)
                            .overlay(alignment: .top) { if index > 0 { Hairline() } }
                    }
                }
                if let privacy = connector.privacy {
                    section(String(localized: "会碰到你的什么")) {
                        ListRow(text: privacy)
                    }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.card)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .animation(Motion.quick, value: status)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            footer
                .padding(.horizontal, PageLayout.margin)
                .padding(.vertical, Space.inline)
        }
        .glassPage()
        .navigationBarTitleDisplayMode(.inline)
        .task {
            phoneHealthUnasked = await PhoneHealth.needsAsking()
            await refresh()
        }
        .refreshable { await refresh() }
    }

    private var connected: Bool { status?.connected ?? (connector.status == .on) }

    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            ConnectorGlyph(connector: connector, size: 52)
            Text(String(localized: "健康数据"))
                .sofyText(.pageTitle)
                .padding(.top, Space.card)
            Text(connected ? String(localized: "手表连上了") : String(localized: "还没连手表"))
                .sofyText(.caption)
                .padding(.top, Space.pair)
            if let failure {
                Text(failure)
                    .sofyText(.item)
                    .padding(.top, Space.inline)
            }
        }
        .padding(.horizontal, PageLayout.outsideInset)
    }

    /// 输码：一个大号的格子，字母自动大写，满 6 位就能连。
    private var codeEntry: some View {
        section(String(localized: "连接手表")) {
            ListRow(text: String(localized: "在手表上打开 Sofy，把它显示的 6 位码输在这里。"),
                detail: String(localized: "手表上写着已连接、没出码？它还连着别的账号，在手表上点「换个账号连」。"))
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
                    let cleaned = String(typed.uppercased().filter { $0.isLetter || $0.isNumber }.prefix(6))
                    if cleaned != typed { code = cleaned }
                }
                .onSubmit { Task { await claim() } }
                .frame(maxWidth: .infinity)
                .padding(.vertical, Space.row)
                .overlay(alignment: .top) { Hairline() }
        }
    }

    private func pairedNote(_ device: WireDeviceToken) -> some View {
        section(String(localized: "连上了", comment: "健康数据页：刚用码连上手表那一组的组名")) {
            ListRow(text: device.label,
                    detail: String(localized: "手表几秒内会开始同步"))
        }
    }

    /// 刚生成的令牌：地址和令牌原样摆出来，底下的按钮一次复制两样。只这一次能看到。
    private func setup(_ created: WireHealthTokenCreated) -> some View {
        section(String(localized: "连接手表")) {
            ListRow(text: String(localized: "在手表上的 Sofy 应用里填这两项。令牌只显示这一次，别发给别人。"))
            credential(String(localized: "地址", comment: "健康数据页：手表要填的上传地址"), created.ingestUrl)
                .overlay(alignment: .top) { Hairline() }
            credential(String(localized: "令牌", comment: "健康数据页：手表要填的设备令牌"), created.token)
                .overlay(alignment: .top) { Hairline() }
        }
    }

    private func credential(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: Space.pair) {
            Text(title).sofyText(.caption)
            Text(value)
                .font(.system(.footnote, design: .monospaced))
                .foregroundStyle(Color.ink)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, Space.row)
    }

    @ViewBuilder
    private var sync: some View {
        if let status {
            section(String(localized: "同步", comment: "健康数据页：同步情况那一组的组名")) {
                if status.sources.isEmpty {
                    ListRow(text: String(localized: "还没收到数据"),
                            detail: connected ? String(localized: "手表推过一次就会出现在这里") : nil)
                } else {
                    ForEach(Array(status.sources.enumerated()), id: \.offset) { index, source in
                        ListRow(text: String(localized: "最近同步 \(HealthCopy.relative(source.lastSyncAt))", comment: "%@ 是多久以前，如 5 分钟前"),
                                detail: String(localized: "\(source.device ?? source.source)，收到 \(source.samples) 条", comment: "%@ 是设备名，%lld 是收到几条数据"))
                            .overlay(alignment: .top) { if index > 0 { Hairline() } }
                    }
                }
            }
        }
    }

    /// 这台 iPhone 自己的「健康」：他点了才弹系统授权（App Store 5.1.1(iv)：不在系统弹窗前放能跳过的说明页）。
    @ViewBuilder
    private var phoneHealth: some View {
        if PhoneHealth.isAvailable {
            section(String(localized: "这台 iPhone", comment: "健康数据页：读这台 iPhone 上「健康」数据那一组的组名")) {
                HStack(spacing: Space.row) {
                    ListRow(text: String(localized: "读取「健康」里的睡眠、步数和心率"),
                            detail: phoneHealthUnasked ? nil : String(localized: "要改读哪几样，去「健康」App 里的 Sofy 那一项", comment: "健康数据页：问过权限以后的说明"))
                    if phoneHealthUnasked {
                        ChipButton(title: String(localized: "tools.connect", defaultValue: "连接", comment: "按钮：连上这个插件")) {
                            Task {
                                await PhoneHealth.requestAccess()
                                phoneHealthUnasked = await PhoneHealth.needsAsking()
                                await PhoneHealth.syncIfNeeded()
                                NotificationCenter.default.post(name: .phoneAccessChanged, object: nil)
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var devices: some View {
        if let tokens = status?.tokens, !tokens.isEmpty {
            section(String(localized: "连着的设备")) {
                ForEach(Array(tokens.enumerated()), id: \.element.id) { index, token in
                    HStack(spacing: Space.row) {
                        ListRow(text: token.label,
                                detail: token.lastUsedAt.map { String(localized: "上次推送 \(HealthCopy.relative($0))", comment: "%@ 是多久以前，如 5 分钟前") } ?? String(localized: "还没推过"))
                        ChipButton(title: String(localized: "断开", comment: "健康数据页：断开这台设备的按钮"), soft: true) {
                            Task { await revoke(token) }
                        }
                    }
                    .overlay(alignment: .top) { if index > 0 { Hairline() } }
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

    @ViewBuilder
    private var footer: some View {
        VStack(spacing: Space.inline) {
            if pairing {
                wideButton(String(localized: "health.pair.connect", defaultValue: "连接", comment: "健康数据页：输完手表上的码后点的按钮"), primary: true) {
                    Task { await claim() }
                }
                .disabled(working || code.count != 6)
                textButton(String(localized: "取消", comment: "健康数据页：不输码了")) {
                    pairing = false
                    code = ""
                }
            } else if let created {
                wideButton(copied ? String(localized: "已复制", comment: "健康数据页：地址和令牌已复制") : String(localized: "复制地址和令牌"), primary: true) {
                    UIPasteboard.general.string = HealthCopy.setupText(created)
                    copied = true
                }
            } else {
                wideButton(connected ? String(localized: "再连一块手表") : String(localized: "连接手表"), primary: !connected) {
                    paired = nil
                    failure = nil
                    pairing = true
                    codeFocused = true
                }
                // 备用：手表上没法输码时（比如自己用 adb 装的调试版），生成令牌手动传过去。
                textButton(String(localized: "改用设备令牌")) {
                    Task { await createToken() }
                }
                .disabled(working)
            }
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

    // MARK: 后端

    private func claim() async {
        guard code.count == 6, !working else { return }
        working = true
        defer { working = false }
        do {
            paired = try await HealthLink.claim(code: code).device
            pairing = false
            code = ""
            failure = nil
            await refresh()
        } catch {
            failure = error.message
        }
    }

    private func refresh() async {
        do {
            status = try await HealthLink.status()
            failure = nil
        } catch {
            failure = error.message
        }
    }

    private func createToken() async {
        working = true
        defer { working = false }
        do {
            created = try await HealthLink.createToken(label: String(localized: "手表", comment: "新令牌的设备名，存到后端后显示在连着的设备里"))
            copied = false
            await refresh()
        } catch {
            failure = error.message
        }
    }

    private func revoke(_ token: WireDeviceToken) async {
        do {
            try await HealthLink.revoke(token.id)
            if created?.device.id == token.id { created = nil }
            await refresh()
        } catch {
            failure = error.message
        }
    }
}

// MARK: 接口

/// /v1/health/* 的几个调用，用这台设备登录的 token。后端地址和念字共用首页连上时（HomeStores.startInApp）设好的那个。
@MainActor
enum HealthLink {
    enum Failure: Error {
        case offline
        case rejected(String)

        var message: String {
            switch self {
            case .offline: String(localized: "连不上 Sofy，等会儿再试")
            case .rejected(let reason): reason
            }
        }
    }

    static func status() async throws(Failure) -> WireHealthStatus {
        try await call("v1/health/status", method: "GET", as: WireHealthStatus.self)
    }

    static func createToken(label: String) async throws(Failure) -> WireHealthTokenCreated {
        try await call("v1/health/tokens", method: "POST", body: ["label": label], as: WireHealthTokenCreated.self)
    }

    /// 输了手表上的码：后端在这个账号里发令牌，手表自己去取。
    static func claim(code: String) async throws(Failure) -> WireHealthPairClaimed {
        try await call("v1/health/pair/claim", method: "POST", body: ["code": code], as: WireHealthPairClaimed.self)
    }

    static func revoke(_ id: String) async throws(Failure) {
        _ = try await call("v1/health/tokens/\(id)", method: "DELETE", as: Acknowledged.self)
    }

    private struct Acknowledged: Decodable { let ok: Bool }
    private struct ErrorReply: Decodable { let error: String }

    private static func call<Reply: Decodable>(_ path: String, method: String, body: [String: String]? = nil, as reply: Reply.Type) async throws(Failure) -> Reply {
        guard let baseURL = SofyVoice.shared.baseURL, let token = SofyAccount.currentToken else { throw .offline }
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = healthLinkLog.attempt("encode health request") { try JSONEncoder().encode(body) }
        }
        guard let (data, response) = await healthLinkLog.attempt("send health request", { try await URLSession.shared.data(for: request) }) else { throw .offline }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200, let decoded = healthLinkLog.attempt("decode health reply", { try JSONDecoder().decode(Reply.self, from: data) }) else {
            let reason = healthLinkLog.attempt("decode health error") { try JSONDecoder().decode(ErrorReply.self, from: data) }?.error
            throw .rejected(reason ?? String(localized: "没成功，等会儿再试"))
        }
        return decoded
    }
}

// MARK: 文案

/// 健康插件页的几处格式。文案本身写在用的地方（String(localized:)），翻译见 packages/i18n。
enum HealthCopy {
    /// 后端给的 ISO 时间写成"5 分钟前"。
    static func relative(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return iso }
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .short
        return formatter.localizedString(for: date, relativeTo: .now)
    }

    /// 复制给手表的那段话：地址和令牌各一行，手表那头按行取。
    static func setupText(_ created: WireHealthTokenCreated) -> String {
        [
            String(localized: "Sofy 健康数据"),
            "\(String(localized: "地址", comment: "健康数据页：手表要填的上传地址")): \(created.ingestUrl)",
            "\(String(localized: "令牌", comment: "健康数据页：手表要填的设备令牌")): \(created.token)",
        ].joined(separator: "\n")
    }
}
