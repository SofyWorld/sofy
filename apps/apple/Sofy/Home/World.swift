import SwiftUI
import SofyWire
import SofyCore

/// Sofy 的一位朋友：真实的历史人物或公版文学角色，不用在世的真人。
/// 画过专门造型的（李白、晏子）外观在 `Companion` 里，App 和小组件共用；
/// 后端新加的主持人还没有专门造型时，先用通用的团子，身体是他那个世界的颜色。
struct HostCharacter: Equatable, Sendable {
    let name: String
    let shape: SofyShape
    let ink: Color
    let costume: SofyCostume?
    /// 灵动岛和锁屏上画谁。没有专门造型的主持人先画 Sofy。
    let companion: Companion
    /// 他在想怎么回你时，胶囊里显示的小动作（名字另起一行，这里不重复）。
    let thinking: String
    /// Sofy 进这个世界穿什么。后端给了就由换了装的 Sofy 代替主持人出现在画面里（见 `WorldFigure`）。
    var outfit: SofyOutfit?

    init(companion: Companion, thinking: String) {
        name = companion.name
        shape = companion.shape
        ink = companion.ink
        costume = companion.costume
        self.companion = companion
        self.thinking = thinking
    }

    init(wire: WireHost) {
        if let known = Self.costumes[wire.costume] {
            self = known
        } else {
            name = wire.name
            shape = .current
            ink = Color(worldHex: wire.color) ?? .ink
            costume = nil
            companion = .sofy
            thinking = String(localized: "在想怎么接", comment: "世界里主持人在想怎么回你时胶囊里的小动作")
        }
        outfit = wire.outfit.map { SofyOutfit(wire: $0, color: Color(worldHex: wire.color) ?? .ink) }
    }

    static func == (lhs: HostCharacter, rhs: HostCharacter) -> Bool {
        lhs.name == rhs.name && lhs.companion == rhs.companion && lhs.ink == rhs.ink
    }

    static let liBai = HostCharacter(companion: .liBai, thinking: String(localized: "仰头喝了一口，在想怎么接", comment: "李白在想怎么回你时胶囊里的小动作"))
    static let yanZi = HostCharacter(companion: .yanZi, thinking: String(localized: "捋着胡子打量你", comment: "晏子在想怎么回你时胶囊里的小动作"))

    /// 后端主持人的造型 id 对应到画好的造型。
    private static let costumes: [String: HostCharacter] = ["li-bai": .liBai, "yan-zi": .yanZi]
}

extension SofyOutfit {
    init(wire: WireOutfit, color: Color) {
        hat = wire.hat.flatMap(Hat.init(rawValue:))
        prop = wire.prop.flatMap(Prop.init(rawValue:))
        self.color = color
    }
}

// MARK: 世界里的 Sofy

/// 世界里画谁：后端给了装扮就画换了装的 Sofy；老版本后端没给，还画原来的主持人。
/// 存档大卡、任意门、顶部胶囊、世界页都走这里。
struct WorldFigure: View {
    let host: HostCharacter
    var mood: SofyMood = .idle
    var style: SofyView.Style = .portrait
    /// 身后的底色，装扮和身体之间的缝用它。
    var backdrop: Color = .card

    var body: some View {
        if let outfit = host.outfit {
            SofyView(mood: mood, style: style, outfit: outfit, backdrop: backdrop)
        } else {
            SofyView(mood: mood, style: style, shape: host.shape, ink: host.ink, costume: host.costume)
        }
    }
}

extension Color {
    /// 世界的颜色，后端给的是 "#1f6f78" 这样的十六进制。深色模式下提亮一点，免得在黑底上发闷。
    init?(worldHex: String) {
        let digits = worldHex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard digits.count == 6, let rgb = UInt32(digits, radix: 16) else { return nil }
        let lift: (UInt32) -> UInt32 = { channel in channel + (255 - channel) * 15 / 100 }
        let dark = lift((rgb >> 16) & 0xFF) << 16 | lift((rgb >> 8) & 0xFF) << 8 | lift(rgb & 0xFF)
        self.init(light: rgb, dark: dark)
    }
}

extension World {
    /// 主持人画成谁（后端的造型 id 对应到画好的造型，没有就是通用的团子）。
    var character: HostCharacter { HostCharacter(wire: host) }
    /// 世界的颜色。界面本身只有黑白，颜色只属于世界，所以世界色只用在主持人身上和背景的一层薄光里。
    var color: Color { Color(worldHex: host.color) ?? character.ink }

    /// 对话流里的场景分隔线：地点加时间。
    var sceneLine: String { StoreText.worldScene(place: place, moment: moment).localized }

    /// 世界名加地点，地点空时只写名字。
    var nameAndPlace: String {
        place.isEmpty ? name : String(localized: "\(name)，\(place)", comment: "世界卡片上的一行：世界名，地点")
    }
}

/// 世界里点左上角或顶部胶囊：谁在带你、在哪、待了多久，你在这里是谁，以及回到现实的出口。
struct WorldSheet: View {
    let world: World
    let onLeave: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                WorldFigure(host: world.character, backdrop: .canvas)
                    .frame(width: 180, height: 140)
                    .padding(.top, 24)
                Text(world.host.name)
                    .sofyText(.pageTitle)
                Text(world.nameAndPlace)
                    .sofyText(.caption)
                    .multilineTextAlignment(.center)
                TimelineView(.periodic(from: world.enteredAt, by: 30)) { context in
                    let minutes = max(1, Int(context.date.timeIntervalSince(world.enteredAt) / 60))
                    Text(world.moment.map { String(localized: "\($0)，这次待了 \(minutes) 分钟", comment: "世界卡片：时间，在这个世界待了多久") }
                         ?? String(localized: "这次待了 \(minutes) 分钟"))
                        .font(.small14)
                        .monospacedDigit()
                        .foregroundStyle(Color.mute)
                }

                if let character = world.detail?.character {
                    CharacterCard(character: character)
                        .padding(.top, 22)
                } else if world.isPreparing {
                    Text("\(world.host.name)正在布置这个世界")
                        .sofyText(.caption)
                        .padding(.top, 22)
                }

                Button(action: onLeave) {
                    Text("回到 Sofy")
                        .font(.label15)
                        .foregroundStyle(Color.canvas)
                        .frame(maxWidth: .infinity)
                        .frame(height: 52)
                        .background(Color.ink, in: .capsule)
                }
                .buttonStyle(PressableStyle())
                .padding(.top, 28)
                .padding(.bottom, 16)
            }
            .padding(.horizontal, 24)
        }
        .presentationDetents(world.detail?.character == nil ? [.medium] : [.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

/// 你魂穿成的那个人。只有黑白，数值用细线条，不做成游戏面板。
private struct CharacterCard: View {
    let character: WireCharacter

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 4) {
                Text("你在这里是")
                    .sofyText(.caption)
                Text(character.name)
                    .font(.headline)
                    .foregroundStyle(Color.ink)
                Text(character.identity)
                    .sofyText(.item)
                Text(character.background)
                    .sofyText(.caption)
                    .padding(.top, 2)
            }

            VStack(spacing: 10) {
                meter(character.healthName, character.hp, character.maxHp)
                meter(character.energyName, character.energy, character.maxEnergy)
                ForEach(character.attributes) { attribute in
                    meter(attribute.name, attribute.value, attribute.max)
                }
            }

            HStack(spacing: 0) {
                stat("\(character.money)", character.currencyName)
                stat(character.level, String(localized: "身份", comment: "世界里角色卡：你的身份等级"))
                stat("\(character.reputation)", String(localized: "声望", comment: "世界里角色卡：声望数值"))
            }
            .background(Color.panel, in: .rect(cornerRadius: Radius.attachment, style: .continuous))

            if !character.statusEffects.isEmpty {
                section(String(localized: "状态", comment: "世界里角色卡：身上的状态效果")) {
                    Text(character.statusEffects.formatted(.list(type: .and)))
                        .sofyText(.item)
                }
            }
            if !character.inventory.isEmpty {
                section(String(localized: "身上", comment: "世界里角色卡：身上带的东西")) {
                    ForEach(character.inventory) { item in
                        Label {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(item.name).sofyText(.item)
                                Text(item.description).sofyText(.caption)
                            }
                        } icon: {
                            Image(systemName: item.symbol).foregroundStyle(Color.mute)
                        }
                    }
                }
            }
            if !character.relationships.isEmpty {
                section(String(localized: "认识的人")) {
                    ForEach(character.relationships, id: \.name) { relationship in
                        HStack(alignment: .firstTextBaseline) {
                            Text(relationship.name).sofyText(.item)
                            if let note = relationship.note {
                                Text(note).sofyText(.caption).lineLimit(1)
                            }
                            Spacer()
                            Text(verbatim: relationship.value > 0 ? "+\(relationship.value)" : "\(relationship.value)")
                                .font(.small14)
                                .monospacedDigit()
                                .foregroundStyle(Color.mute)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func meter(_ label: String, _ value: Int, _ maximum: Int) -> some View {
        HStack(spacing: 12) {
            Text(label)
                .sofyText(.item)
                // 别的语言名字长，至少 44，长了就撑开。
                .fixedSize()
                .frame(minWidth: 44, alignment: .leading)
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.line)
                    Capsule().fill(Color.ink)
                        .frame(width: proxy.size.width * CGFloat(max(0, min(value, maximum))) / CGFloat(max(maximum, 1)))
                }
            }
            .frame(height: 3)
            Text(verbatim: "\(value)")
                .font(.small14)
                .monospacedDigit()
                .foregroundStyle(Color.mute)
                .frame(width: 30, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.label15)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(label)
                .font(.small14.weight(.medium))
                .foregroundStyle(Color.mute)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }

    private func section(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .sofyText(.caption)
            content()
        }
    }
}
