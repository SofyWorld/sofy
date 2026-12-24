import SwiftUI
import SofyCore

/// 登录页和引导页共用的几样东西：标题、大按钮、输入框的底、出错的那行字。

/// 页面顶上的一问一答：宋体大标题，下面一行灰字。
struct OnboardingHeading: View {
    let title: String
    var detail: String?
    var alignment: HorizontalAlignment = .leading

    var body: some View {
        VStack(alignment: alignment, spacing: Space.inline) {
            Text(title)
                .sofyText(.pageTitle)
                .fixedSize(horizontal: false, vertical: true)
            if let detail {
                Text(detail)
                    .font(.small14)
                    .lineSpacing(4)
                    .foregroundStyle(Color.mute)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .multilineTextAlignment(alignment == .center ? .center : .leading)
        .frame(maxWidth: .infinity, alignment: Alignment(horizontal: alignment, vertical: .center))
    }
}

/// 底部的主按钮：墨色胶囊，整行宽。忙的时候换成转圈，不能再点。
struct PrimaryCapsule: View {
    let title: String
    var symbol: String?
    var busy = false
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                if busy {
                    ProgressView().tint(Color.canvas)
                } else {
                    HStack(spacing: Space.inline) {
                        if let symbol { Image(systemName: symbol).font(.glyph(.button)) }
                        Text(title).font(.body.weight(.medium))
                    }
                }
            }
            .foregroundStyle(enabled ? Color.canvas : Color.mute)
            .frame(maxWidth: .infinity)
            .frame(height: Control.large)
            .background { CapsuleSurface(style: enabled ? .ink : .recessed) }
            .contentShape(.capsule)
        }
        .buttonStyle(PressableStyle(interactive: enabled && !busy))
        .disabled(!enabled || busy)
        .animation(Motion.small, value: enabled)
    }
}


/// 输入框：一行高 52，底是 FieldBackground。
struct FieldCard<Content: View>: View {
    var focused = false
    @ViewBuilder let content: Content

    var body: some View {
        content
            .frame(minHeight: Control.large)
            .modifier(FieldBackground(focused: focused))
    }
}

/// 输入框的底：凹进去的一块，不描边。聚焦时槽再深一点，光标说明在哪。
struct FieldBackground: ViewModifier {
    var focused = false

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: Radius.field, style: .continuous)
        content
            .padding(.horizontal, Space.card)
            .background {
                RecessedBackground(shape: shape)
                    .overlay(shape.fill(Color.ink.opacity(focused ? 0.03 : 0)))
            }
            .animation(Motion.small, value: focused)
    }
}

/// 引导页顶上的进度：凹进去的一道轨道，走过的那段是墨色。
struct OnboardingProgress: View {
    let value: Int
    let total: Int

    var body: some View {
        GeometryReader { proxy in
            let fraction = total > 0 ? CGFloat(value) / CGFloat(total) : 0
            ZStack(alignment: .leading) {
                RecessedBackground(shape: Capsule())
                Capsule()
                    .fill(Color.ink)
                    .frame(width: max(6, proxy.size.width * fraction))
            }
        }
        .frame(height: 6)
        .animation(Motion.move, value: value)
        .accessibilityElement()
        .accessibilityLabel(String(localized: "第 \(value) 步，共 \(total) 步"))
    }
}

/// 出错时那行红字，没错就占着位置不显示，免得页面跳。
struct InlineError: View {
    let message: String?

    var body: some View {
        Text(message ?? " ")
            .font(.small14)
            .foregroundStyle(Color.stickerRed)
            .opacity(message == nil ? 0 : 1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .animation(Motion.fade, value: message)
    }
}

extension AccountSignIn.Failure {
    /// 给人看的那句话。取消了不说话。
    var message: String? {
        switch self {
        case .canceled: nil
        case .rejected(let message): message
        case .refused: String(localized: "没成功，等会儿再试")
        case .network: String(localized: "没连上网络，等会儿再试")
        }
    }
}

/// 来回晃一下，告诉他输错了。
struct Shake: GeometryEffect {
    var travel: CGFloat = 8
    var animatableData: CGFloat

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: travel * sin(animatableData * .pi * 4), y: 0))
    }
}

