import StoreKit
import SwiftUI

/// 年付月付的分段开关：凹下去的一条胶囊，挑中的那段是拿起来的白块，滑过去。年付那段贴铬黄的省几成。
struct PlanSwitch: View {
    struct Option {
        let id: String
        let title: String
        /// nil：价格还在等 App Store，摆一道骨架。
        let price: String?
        let badge: String?
    }

    @Binding var plan: String
    let options: [Option]
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.id) { segment($0) }
        }
        .padding(4)
        .background { RecessedBackground(shape: RoundedRectangle(cornerRadius: Radius.field, style: .continuous)) }
    }

    /// 一段两行：名字（年付带省几成），下面是宋体的价格。扣款的金额是这一块最醒目的字（App Store 3.1.2）。
    private func segment(_ option: Option) -> some View {
        let chosen = plan == option.id
        return Button {
            withAnimation(Motion.small) { plan = option.id }
        } label: {
            VStack(spacing: 3) {
                HStack(spacing: 6) {
                    Text(option.title)
                        .font(.subheadline.weight(.semibold))
                    if let badge = option.badge { SavingBadge(text: badge) }
                }
                PriceText(price: option.price, loading: option.price == nil)
                    .font(.planPrice)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(chosen ? Color.ink : Color.mute)
            .frame(maxWidth: .infinity)
            .frame(height: 62)
            .background {
                if chosen {
                    CardBackground(cornerRadius: Radius.field - 4, height: .lifted)
                        .matchedGeometryEffect(id: "thumb", in: thumb)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

/// 年付旁边的铬黄小胶囊「省 33%」：整页唯一的一点亮色，和事卡的铬黄同一个颜色。
private struct SavingBadge: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.small14.weight(.bold))
            .foregroundStyle(TaskTone.life.onField)
            .padding(.horizontal, 7)
            .frame(height: 20)
            .background(Capsule().fill(TaskTone.life.color))
            .fixedSize()
    }
}

/// 挑没挑中：挑中是墨色圆里一个勾，没挑中是一个灰圈（原来的浅灰实心圆像是不能点）。
struct OptionMark: View {
    let chosen: Bool

    var body: some View {
        ZStack {
            if chosen {
                Circle().fill(Color.ink)
                Image(systemName: "checkmark")
                    .font(.glyph(.small, weight: .bold))
                    .foregroundStyle(Color.canvas)
            } else {
                Circle().strokeBorder(Color.mute.opacity(0.7), lineWidth: 1.5)
            }
        }
        .frame(width: 24, height: 24)
        .accessibilityHidden(true)
    }
}
