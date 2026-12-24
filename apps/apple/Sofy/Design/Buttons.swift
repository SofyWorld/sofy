import SwiftUI

/// 按钮只有一个家族：三种身份（墨色的首选、浅底的其余、卡里凹进去的次按钮），
/// 三种高度（小胶囊 32、按钮 44、通栏 52），一律是胶囊形；按下去缩到 0.97、轻轻一下触感（PressableStyle 同一套）。
/// 一组按钮里最多一个墨色的。选项胶囊（回答 Sofy 的一句问话）几个地位相同，都用浅底。
struct SofyButtonStyle: ButtonStyle {
    enum Role {
        /// 墨色实底：这一组里首选的那一个。
        case primary
        /// 浅底：其余的、选项胶囊、页面上的次按钮。
        case secondary
        /// 凹进去：卡里的次按钮（卡是一张纸，按钮是纸上压下去的一块）。
        case recessed
    }

    enum Size {
        case chip, regular, large

        var height: CGFloat {
            switch self {
            case .chip: Control.chip
            case .regular: Control.button
            case .large: Control.large
            }
        }

        var font: Font {
            switch self {
            case .chip: .small14.weight(.semibold)
            case .regular: .label15
            case .large: .buttonLabel
            }
        }

        var padding: CGFloat {
            switch self {
            case .chip: Space.row + Space.pair
            case .regular, .large: Space.card
            }
        }
    }

    var role: Role = .secondary
    var size: Size = .regular
    /// 撑满一行（通栏按钮、事卡底下平分一行的两个）。
    var fill = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let pressed = enabled && configuration.isPressed
        configuration.label
            .font(size.font)
            .lineLimit(1)
            .foregroundStyle(!enabled ? Color.mute : role == .primary ? Color.canvas : Color.ink)
            .padding(.horizontal, size.padding)
            .frame(maxWidth: fill ? .infinity : nil)
            .frame(height: size.height)
            .background { CapsuleSurface(style: !enabled ? .recessed : role == .primary ? .ink : role == .secondary ? .soft : .recessed) }
            .contentShape(.capsule)
            .scaleEffect(pressed ? 0.97 : 1)
            .animation(Motion.press, value: pressed)
            .haptic(.press, trigger: pressed) { _, now in now }
    }
}

extension ButtonStyle where Self == SofyButtonStyle {
    static func sofy(_ role: SofyButtonStyle.Role = .secondary, size: SofyButtonStyle.Size = .regular, fill: Bool = false) -> SofyButtonStyle {
        SofyButtonStyle(role: role, size: size, fill: fill)
    }
}

/// 胶囊按钮的底。按钮不描边：
/// 墨色是首选的那一个，贴在页面上，上沿亮一线、影子笔直往下；浅灰实底是其余的；凹进去的是还不能点的。
struct CapsuleSurface: View {
    enum Style { case ink, soft, recessed }

    let style: Style

    var body: some View {
        switch style {
        case .ink:
            Capsule()
                .fill(Color.ink)
                .overlay(Capsule().strokeBorder(LinearGradient(colors: [.white.opacity(0.22), .white.opacity(0)], startPoint: .top, endPoint: .center),
                                                lineWidth: 1))
                .background(Capsule().inset(by: 10).fill(Color.ink).shadow(color: Depth.neutralShadow.opacity(0.22), radius: 10, y: 8))
                .compositingGroup()
        case .soft:
            Capsule().fill(Color.ink.opacity(Fill.subtle))
        case .recessed:
            RecessedBackground(shape: Capsule())
        }
    }
}
