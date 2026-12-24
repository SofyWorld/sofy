import EventKit
import SwiftUI
import SofyCore
import os
import SofyWire
import SofyLog

private let toolsTabLog = Logger.sofy("tools")

/// 连接和能力（1.0 重构，原来主控台的「工具」页撤出一级，挪进设置）：Sofy 能用的东西都在这一页，
/// 按管什么分组（时间和安排、查资料、身体和身边、你的账号），一组一张清单卡、一行一件：连上了一个墨色勾，
/// 还差手机授权的一个「授权」胶囊，没连的一个「连接」胶囊。日历、健康、位置这些手机权限就在对应那一行上开。
/// 技能和插件市场先藏起来，代码和后端都留着：SkillShelf、ConnectorMarket 还在，只是没有入口。
/// 目录和文案来自后端（tools/connectors.ts），这里只管画、连接和授权。
struct ConnectionsPage: View {
    let stores: HomeStores
    @State private var opened: WireConnector?
    @State private var permissions = PhonePermissions.current
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.group) {
                Text("Sofy 用得上的都在这里，连上一样，她就多会一样。", comment: "连接和能力页最上面一句：这一页是什么")
                    .sofyText(.caption)
                    .padding(.horizontal, PageLayout.outsideInset)
                connections
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.row)
            .padding(.bottom, Space.page)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle(SettingsEntry.connections)
        .navigationBarTitleDisplayMode(.inline)
        .task { stores.toolkit.requestConnectors() }
        .animation(Motion.quick, value: stores.toolkit.connectors)
        .animation(Motion.quick, value: permissions)
        // 详情在同一个导航里推进去，不再叠一个抽屉（和换头像一样）。
        .navigationDestination(item: $opened) { connector in
            connectorPage(connector)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            permissions = .current
        }
        #if DEBUG
        // 截图用：-demoConnector health 打开这一页时直接推进这个插件的详情。
        .task(id: stores.toolkit.connectors?.isEmpty) {
            let arguments = ProcessInfo.processInfo.arguments
            guard opened == nil, let index = arguments.firstIndex(of: "-demoConnector"), index + 1 < arguments.count,
                  let connector = stores.toolkit.connectors?.first(where: { $0.id == arguments[index + 1] }) else { return }
            opened = connector
        }
        #endif
    }

    /// 所有能连的插件（快做好了的不列），按组一张清单卡。插件市场藏起来以后，没连的也在这里直接连。
    @ViewBuilder
    private var connections: some View {
        if let connectors = stores.toolkit.connectors {
            let shown = connectors.filter { $0.status != .soon }
            let groups = ConnectorGroup.split(shown, fallback: String(localized: "tools.connections", defaultValue: "连接", comment: "工具页分组标题：已经连着的插件"))
            ForEach(groups) { group in
                VStack(alignment: .leading, spacing: Space.row) {
                    HubGroupLabel(text: group.title)
                    HubListCard {
                        ForEach(group.connectors) { connector in
                            connectionRow(connector)
                        }
                    }
                }
            }
        } else {
            SofyWorking().padding(.horizontal, PageLayout.outsideInset).padding(.top, Space.card)
        }
    }

    private func connectionRow(_ connector: WireConnector) -> some View {
        let state = link(of: connector)
        return Button { opened = connector } label: {
            SofyRow(glyph: .object(connector.object), title: connector.title, detail: state.detail(connector)) {
                switch state {
                case .connected, .builtin: HubCheck()
                // 权限被他关了：不是要马上动手的事，浅底胶囊，不做整页唯一的黑块。
                case .permissionDenied: ChipButton(title: String(localized: "去设置"), soft: true) { connect(connector) }
                // 没连的：浅底「连接」，一页里墨色的留给还差授权那一步的。
                case .off: ChipButton(title: String(localized: "tools.connect", defaultValue: "连接", comment: "按钮：连上这个插件"), soft: true) { connect(connector) }
                default: ChipButton(title: String(localized: "授权", comment: "胶囊按钮：给插件授手机权限")) { connect(connector) }
                }
            }
        }
        .buttonStyle(PressableStyle())
    }

    @ViewBuilder
    private func connectorPage(_ connector: WireConnector) -> some View {
        let current = stores.toolkit.connectors?.first { $0.id == connector.id } ?? connector
        if current.pairsDevice {
            HealthConnectorPage(connector: current)
        } else {
            ConnectorPage(connector: current, link: link(of: current),
                          onConnect: { connect(current) },
                          onDisconnect: { stores.toolkit.setConnector(current.id, enabled: false) })
        }
    }

/// 连没连上：后端记着他开没开，要手机授权的再看手机给没给。
    private func link(of connector: WireConnector) -> ConnectorLink {
        switch connector.status {
        case .soon: return .soon
        case .off: return .off
        case .builtin: return .builtin
        case .on:
            guard let permission = connector.permission else { return .connected }
            switch permissions.of(permission) {
            case .granted: return .connected
            case .notAsked: return .needsPermission
            case .denied: return .permissionDenied
            }
        }
    }

    /// 连接：开上，要授权的接着弹系统授权；以前拒过的系统不会再弹，带他去设置。
    private func connect(_ connector: WireConnector) {
        // 配对设备的（健康数据）要在详情页里生成令牌。
        if connector.pairsDevice {
            opened = connector
            return
        }
        if connector.status == .off { stores.toolkit.setConnector(connector.id, enabled: true) }
        guard let permission = connector.permission else { return }
        switch permissions.of(permission) {
        case .granted: break
        case .notAsked: Task { permissions = await PhonePermissions.request(permission) }
        case .denied: if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
        }
    }
}

/// 插件市场整页：已连接、未连接、快做好了三组两列方块，点「连接」直接连或弹系统授权。
private struct ConnectorMarket<Page: View>: View {
    let stores: HomeStores
    @Binding var permissions: PhonePermissions
    let link: (WireConnector) -> ConnectorLink
    let connect: (WireConnector) -> Void
    let page: (WireConnector) -> Page
    @State private var opened: WireConnector?

    var body: some View {
        ScrollView {
            if let connectors = stores.toolkit.connectors {
                VStack(alignment: .leading, spacing: Space.group) {
                    // 按管什么分组，一组里连没连上看方块右上角；老后端不发分组时照旧按连没连上分。
                    if connectors.allSatisfy({ $0.group != nil }) {
                        ForEach(ConnectorGroup.split(connectors, fallback: "")) { group in
                            self.group(group.title, group.connectors)
                        }
                    } else {
                        group(String(localized: "已连接"), connectors.filter { [.connected, .builtin].contains(link($0)) })
                        group(String(localized: "未连接"), connectors.filter { ![.connected, .builtin].contains(link($0)) && $0.status != .soon })
                        group(String(localized: "快做好了", comment: "插件分组：还没做好、快能用的"), connectors.filter { $0.status == .soon })
                    }
                }
                .padding(.horizontal, PageLayout.margin)
                .padding(.top, Space.row)
                .padding(.bottom, Space.page)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
                .animation(Motion.quick, value: connectors)
                .animation(Motion.quick, value: permissions)
            }
        }
        .scrollIndicators(.hidden)
        .glassPage()
        .navigationTitle("插件")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(item: $opened) { connector in page(connector) }
    }

    @ViewBuilder
    private func group(_ name: String, _ connectors: [WireConnector]) -> some View {
        if !connectors.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                GroupLabel(text: name)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.row), GridItem(.flexible(), spacing: Space.row)], spacing: Space.row) {
                    ForEach(connectors) { connector in
                        ConnectorTile(connector: connector, link: link(connector),
                                      onOpen: { opened = connector },
                                      onConnect: { connector.pairsDevice ? (opened = connector) : connect(connector) })
                    }
                }
            }
        }
    }
}

enum ConnectorLink: Equatable {
    /// builtin：Sofy 自带、一直开着（节假日、词典），不用连也断不开。
    case connected, builtin, off, needsPermission, permissionDenied, soon

    /// 方块上那一行：连上了写它能做什么，没连上写差哪一步。
    func detail(_ connector: WireConnector) -> String {
        switch self {
        case .connected, .builtin, .off, .soon: connector.blurb
        case .needsPermission: connector.permissionMissingText
        case .permissionDenied: connector.permissionDeniedText
        }
    }
}

// MARK: 方块

/// 一个插件一个方块，和卡片规范里的方块同一套：左上角贴着它的贴纸，下面宋体名字和一句话。
/// 右上角是连接状态：连上了一个小勾，没连上一个「连接」；快做好了的整块淡一点。
private struct ConnectorTile: View {
    let connector: WireConnector
    let link: ConnectorLink
    let onOpen: () -> Void
    let onConnect: () -> Void

    var body: some View {
        Button(action: onOpen) {
            tile.contentShape(.rect(cornerRadius: Radius.tile))
        }
        .buttonStyle(PressableStyle())
        .overlay(alignment: .topTrailing) {
            switch link {
            case .connected, .builtin:
                Image(systemName: "checkmark")
                    .font(.glyph(.small, weight: .bold))
                    .foregroundStyle(Color.ink)
                    .frame(width: CardMetrics.cornerButton, height: CardMetrics.cornerButton)
                    .background(Circle().fill(Color.panel))
                    .padding(Space.row)
                    .accessibilityLabel("已连接")
            case .off, .needsPermission, .permissionDenied:
                Button(action: onConnect) {
                    Text(link == .permissionDenied ? String(localized: "去设置") : String(localized: "tools.connect", defaultValue: "连接", comment: "按钮：连上这个插件"))
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.canvas)
                        .padding(.horizontal, Space.row)
                        .frame(height: Control.chip)
                        .background(Color.ink, in: .capsule)
                        // 胶囊半径 16 + 离角 12，和方块的 32 圆角大致同心。
                        .padding(Space.row)
                        .contentShape(.rect)
                }
                .buttonStyle(PressableStyle())
            case .soon:
                EmptyView()
            }
        }
    }
}

private extension ConnectorTile {
    /// 和 AUITileView 同一个版式：左上一个 40 高的字形，下面宋体名字和一句话。
    /// 快做好了的卡照样是实白，只是字形和名字用灰字，不整张降透明度（在玻璃上会发灰）。
    var tile: some View {
        let soon = link == .soon
        return VStack(alignment: .leading, spacing: 0) {
            ConnectorGlyph(connector: connector, dimmed: soon)
            Spacer(minLength: Space.row)
            Text(connector.title)
                .font(.cardTile)
                .foregroundStyle(soon ? Color.mute : Color.ink)
                .lineLimit(1)
            Text(link.detail(connector))
                .sofyText(.caption)
                .lineLimit(1)
                .padding(.top, Space.pair)
        }
        .padding(Space.card)
        .frame(maxWidth: .infinity, minHeight: ModuleGrid.unit, maxHeight: ModuleGrid.unit, alignment: .topLeading)
        .background { CardBackground(cornerRadius: Radius.tile) }
    }
}

/// 插件的字形：它的黏土物件，和技能、近期里的物件同一套。快做好了的褪成灰。
struct ConnectorGlyph: View {
    let connector: WireConnector
    var size: CGFloat = ModuleGrid.glyph
    var dimmed = false

    var body: some View {
        ClayObjectView(object: connector.object, size: size)
            .grayscale(dimmed ? 1 : 0)
            .opacity(dimmed ? 0.55 : 1)
            .frame(height: size, alignment: .leading)
            .accessibilityHidden(true)
    }
}

extension WireConnector {
    /// 每个插件一件物件。先用后端目录里指定的；老后端没发时，认识的 id 用定好的那件；
    /// 后端新加的插件不用等 App 登记：按名字和一句话挑（健康数据是一颗心），挑不出按 id 从备用几件里定一件，
    /// 同一个插件在清单、市场、详情里永远是同一件。
    var object: ClayObject {
        // 后端指定了就用它：新插件的物件在后端目录里定，不用等 App 发版。
        if let objectName, let named = ClayObject(rawValue: objectName) { return named }
        return switch id {
        case "web": .globe
        case "calendar": .calendar
        case "reminders-app": .checklist
        case "places", "location": .pin
        case "feishu": .envelope
        case "health": .heart
        // 自带的三件：节假日和农历是月亮，书影音是票，词典是书。
        case "days": .moon
        case "library": .ticket
        case "dictionary": .book
        case "notion": .document
        default:
            ClayObject.guess(title, blurb) ?? {
                let seed = id.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
                return Self.spareObjects[seed % Self.spareObjects.count]
            }()
        }
    }

    /// 插件认不出时的备用物件：不指向具体事情的几件（拼图、对话气泡 删了，本身说不出意思）。
    private static let spareObjects: [ClayObject] = [.bulb, .document, .envelope, .globe]

    /// 配一台设备、拿令牌推数据的（via link），连接走自己的详情页。
    var pairsDevice: Bool { via == "link" }
}

// MARK: 详情

/// 点开一个插件，推进来的一页：谁提供的、连没连上、能做什么、会碰到你的什么，底下一个按钮连接或断开。
private struct ConnectorPage: View {
    let connector: WireConnector
    let link: ConnectorLink
    let onConnect: () -> Void
    let onDisconnect: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    // 页头在卡片外面，和下面卡片里的字对齐。
                    VStack(alignment: .leading, spacing: 0) {
                        ConnectorGlyph(connector: connector, size: 52, dimmed: link == .soon)
                        Text(connector.title)
                            .sofyText(.pageTitle)
                            .padding(.top, Space.card)
                        Text(link == .builtin
                             ? String(localized: "Sofy 自带，数据来自\(connector.by)", comment: "插件详情：自带的插件，by 是数据来源，比如「公开的放假通知」「开源词典」")
                             : link == .connected
                             ? String(localized: "已经连上了，\(connector.by) 提供", comment: "插件详情：by 是提供方，比如 DeepSeek、iPhone")
                             : connector.viaText.map { String(localized: "\(connector.by) 提供，\($0)", comment: "插件详情：提供方，怎么连") }
                                ?? String(localized: "\(connector.by) 提供", comment: "插件详情：by 是提供方"))
                            .sofyText(.caption)
                            .padding(.top, Space.pair)
                    }
                    .padding(.horizontal, PageLayout.outsideInset)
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
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            footer
                .padding(.horizontal, PageLayout.margin)
                .padding(.vertical, Space.inline)
        }
        .glassPage()
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        GroupLabel(text: title)
            .padding(.top, Space.group)
        VStack(spacing: 0, content: content)
            .trimsRowPadding()
            .padding(Space.card)
            .background { CardBackground() }
    }

    @ViewBuilder
    private var footer: some View {
        switch link {
        case .connected:
            wideButton(String(localized: "断开", comment: "按钮：断开这个插件"), primary: false) {
                onDisconnect()
                dismiss()
            }
        case .off, .needsPermission:
            wideButton(String(localized: "tools.connect", defaultValue: "连接", comment: "按钮：连上这个插件"), primary: true) {
                onConnect()
                dismiss()
            }
        case .permissionDenied:
            VStack(spacing: Space.inline) {
                wideButton(connector.openPermissionText, primary: true, action: onConnect)
                wideButton(String(localized: "断开", comment: "按钮：断开这个插件"), primary: false) {
                    onDisconnect()
                    dismiss()
                }
            }
        case .soon:
            note(String(localized: "还没做好，做好了就能连"))
        case .builtin:
            note(String(localized: "一直开着，不用你操心", comment: "自带插件详情页底部：不用连接也不用断开"))
        }
    }

    private func wideButton(_ title: String, primary: Bool, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.sofy(primary ? .primary : .secondary, size: .large, fill: true))
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .sofyText(.caption)
            .frame(maxWidth: .infinity)
            .frame(height: Control.large)
    }
}

// MARK: 分组

/// 插件按管什么分的一组：后端给的组名，顺序照目录。
struct ConnectorGroup: Identifiable {
    let id: String
    let title: String
    let connectors: [WireConnector]

    /// 按 group 分开，组的先后照第一次出现的顺序；没有分组的（老后端）归到 fallback 一组。
    static func split(_ connectors: [WireConnector], fallback: String) -> [ConnectorGroup] {
        var order: [String] = []
        var members: [String: [WireConnector]] = [:]
        var titles: [String: String] = [:]
        for connector in connectors {
            let key = connector.group ?? ""
            if members[key] == nil { order.append(key) }
            members[key, default: []].append(connector)
            titles[key] = titles[key] ?? connector.groupTitle ?? fallback
        }
        return order.map { ConnectorGroup(id: $0, title: titles[$0] ?? fallback, connectors: members[$0] ?? []) }
    }
}

// MARK: 日历权限

/// 工具页只关心三种：给了、没问过、拒了。只写权限也算给了（加得进去）。
enum PermissionAccess {
    case granted, notAsked, denied
}

/// 要手机授权的插件（日历、定位）各自的授权状态，回到前台时重新查一遍。
struct PhonePermissions: Equatable {
    var calendar: PermissionAccess
    var location: PermissionAccess

    @MainActor
    static var current: PhonePermissions {
        let calendar: PermissionAccess = switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess, .writeOnly: .granted
        case .notDetermined: .notAsked
        default: .denied
        }
        let location: PermissionAccess = switch PhoneLocation.shared.access {
        case .granted: .granted
        case .notAsked: .notAsked
        case .denied: .denied
        }
        return PhonePermissions(calendar: calendar, location: location)
    }

    func of(_ permission: String) -> PermissionAccess {
        permission == "location" ? location : calendar
    }

    /// 弹系统授权，他点完以后返回新的状态。
    @MainActor
    static func request(_ permission: String) async -> PhonePermissions {
        if permission == "location" {
            _ = await PhoneLocation.shared.request()
        } else {
            await toolsTabLog.attempt("request calendar access") { try await EKEventStore().requestFullAccessToEvents() }
        }
        return .current
    }
}

extension WireConnector {
    /// 还差手机授权时方块上那一行。按权限各写整句，不拼"定位""日历"。
    var permissionMissingText: String {
        permission == "location" ? String(localized: "还差定位授权") : String(localized: "还差日历授权")
    }

    /// 他在系统设置里关了权限。
    var permissionDeniedText: String {
        permission == "location" ? String(localized: "定位权限被关了") : String(localized: "日历权限被关了")
    }

    /// 详情页去设置的按钮。
    var openPermissionText: String {
        permission == "location" ? String(localized: "去设置里打开定位权限") : String(localized: "去设置里打开日历权限")
    }
}

// MARK: 没连后端时的样子

extension WireConnector {
    /// 和后端 tools/connectors.ts 的目录一致，截图和没连上时用。字和译法照后端 apps/api/messages 的 connector.*。
    static let samples: [WireConnector] = [
        WireConnector(id: "web", title: String(localized: "demo.connector.web.title", defaultValue: "上网查", comment: "照后端 connector.web.title 的译法写"),
                      blurb: String(localized: "demo.connector.web.blurb", defaultValue: "查新闻、价格、链接", comment: "照后端 connector.web.blurb 的译法写"),
                      by: "DeepSeek", symbol: "globe",
                      abilities: [String(localized: "demo.connector.web.ability1", defaultValue: "搜索网页，答案里带上出处", comment: "照后端 connector.web.ability1 的译法写"), String(localized: "demo.connector.web.ability2", defaultValue: "打开一个链接，读里面写了什么", comment: "照后端 connector.web.ability2 的译法写")],
                      privacy: String(localized: "demo.connector.web.privacy", defaultValue: "只把搜索词和链接发出去，不带你的名字和聊天记录。", comment: "照后端 connector.web.privacy 的译法写"), status: .on, permission: nil, via: "service"),
        WireConnector(id: "calendar", title: String(localized: "demo.connector.calendar.title", defaultValue: "手机日历", comment: "照后端 connector.calendar.title 的译法写"),
                      blurb: String(localized: "demo.connector.calendar.blurb", defaultValue: "约好的事写进日历", comment: "照后端 connector.calendar.blurb 的译法写"),
                      by: "iPhone", symbol: "calendar",
                      abilities: [String(localized: "demo.connector.calendar.ability1", defaultValue: "把面试、看病、约饭这类事加进日历", comment: "照后端 connector.calendar.ability1 的译法写"), String(localized: "demo.connector.calendar.ability2", defaultValue: "看你接下来的安排，在要紧的事之前提醒你准备", comment: "照后端 connector.calendar.ability2 的译法写"), String(localized: "demo.connector.calendar.ability3", defaultValue: "在追的事约好下一次，也写进日历；事情取消了，把那条删掉", comment: "照后端 connector.calendar.ability3 的译法写")],
                      privacy: String(localized: "demo.connector.calendar.privacy", defaultValue: "Sofy 会看你接下来两周的安排，好在面试、出发之前提醒你；只删 Sofy 自己加的那几条，不改你原有的日程。", comment: "照后端 connector.calendar.privacy 的译法写"), status: .on, permission: "calendar", via: "device"),
        WireConnector(id: "location", title: String(localized: "demo.connector.location.title", defaultValue: "大致位置", comment: "照后端 connector.location.title 的译法写"),
                      blurb: String(localized: "demo.connector.location.blurb", defaultValue: "天气和当地的事", comment: "照后端 connector.location.blurb 的译法写"),
                      by: "iPhone", symbol: "location",
                      abilities: [String(localized: "demo.connector.location.ability1", defaultValue: "你问天气、穿什么、附近有什么时，看你在哪个城市、那里今明两天的天气", comment: "照后端 connector.location.ability1 的译法写"), String(localized: "demo.connector.location.ability2", defaultValue: "你出门、换了城市，Sofy 想事情时会考虑进去", comment: "照后端 connector.location.ability2 的译法写")],
                      privacy: String(localized: "demo.connector.location.privacy", defaultValue: "只到城市，坐标截到约 10 公里，存 60 天。天气用 MET Norway 的预报，只把这个粗坐标发过去，不带你是谁。", comment: "照后端 connector.location.privacy 的译法写"), status: .on, permission: "location", via: "device"),
        WireConnector(id: "health", title: String(localized: "demo.connector.health.title", defaultValue: "健康数据", comment: "照后端 connector.health.title 的译法写"),
                      blurb: String(localized: "demo.connector.health.blurb", defaultValue: "步数、睡眠、心率", comment: "照后端 connector.health.blurb 的译法写"),
                      by: String(localized: "demo.connector.health.by", defaultValue: "手表", comment: "照后端 device.watch 的译法写：配对的手表"), symbol: "heart.text.square",
                      abilities: [String(localized: "demo.connector.health.ability1", defaultValue: "看你手表记的步数、睡眠、心率和运动", comment: "照后端 connector.health.ability1 的译法写"), String(localized: "demo.connector.health.ability2", defaultValue: "聊到你累不累、睡得怎么样、练得怎么样时，用实际的数说话", comment: "照后端 connector.health.ability2 的译法写"), String(localized: "demo.connector.health.ability3", defaultValue: "把手表的数放进长期，数不对劲时告诉你", comment: "照后端 connector.health.ability3 的译法写")],
                      privacy: String(localized: "demo.connector.health.privacy", defaultValue: "手表用一个单独的设备令牌把数据推给 Sofy，只能往里写，随时可以在这页作废。数据存在你自己的账号里，只在 Sofy 回话用得上时读。", comment: "照后端 connector.health.privacy 的译法写"), status: .off, permission: nil, via: "link"),
        WireConnector(id: "reminders-app", title: String(localized: "demo.connector.reminders.title", defaultValue: "提醒事项", comment: "照后端 connector.reminders.title 的译法写"),
                      blurb: String(localized: "demo.connector.reminders.blurb", defaultValue: "放进系统提醒事项", comment: "照后端 connector.reminders.blurb 的译法写"),
                      by: "iPhone", symbol: "checklist",
                      abilities: [String(localized: "demo.connector.reminders.ability1", defaultValue: "把要办的事加进提醒事项，和你别的清单放在一起", comment: "照后端 connector.reminders.ability1 的译法写")],
                      privacy: nil, status: .soon, permission: nil, via: "device"),
        WireConnector(id: "places", title: String(localized: "demo.connector.places.title", defaultValue: "附近的地方", comment: "照后端 connector.places.title 的译法写"),
                      blurb: String(localized: "demo.connector.places.blurb", defaultValue: "找附近的店、查路线", comment: "照后端 connector.places.blurb 的译法写"),
                      by: String(localized: "demo.connector.places.by", defaultValue: "Apple 地图", comment: "照后端 connector.places.by 的译法写"), symbol: "map",
                      abilities: [String(localized: "demo.connector.places.ability1", defaultValue: "按你说的找附近的店和地方", comment: "照后端 connector.places.ability1 的译法写"), String(localized: "demo.connector.places.ability2", defaultValue: "算过去要多久", comment: "照后端 connector.places.ability2 的译法写")],
                      privacy: nil, status: .soon, permission: nil, via: "device"),
        WireConnector(id: "feishu", title: String(localized: "demo.connector.feishu.title", defaultValue: "飞书", comment: "照后端 connector.feishu.title 的译法写"),
                      blurb: String(localized: "demo.connector.feishu.blurb", defaultValue: "看日程、文档和消息", comment: "照后端 connector.feishu.blurb 的译法写"),
                      by: String(localized: "demo.connector.feishu.title", defaultValue: "飞书", comment: "照后端 connector.feishu.title 的译法写"), symbol: "paperplane",
                      abilities: [String(localized: "demo.connector.feishu.ability1", defaultValue: "查你飞书里的日程和待办", comment: "照后端 connector.feishu.ability1 的译法写"), String(localized: "demo.connector.feishu.ability2", defaultValue: "读你分享给 Sofy 的文档", comment: "照后端 connector.feishu.ability2 的译法写")],
                      privacy: String(localized: "demo.connector.feishu.privacy", defaultValue: "登录飞书授权后才能用，随时可以断开。", comment: "照后端 connector.feishu.privacy 的译法写"), status: .soon, permission: nil, via: "account"),
    ]
}
