import SwiftUI

/// 行尾的小胶囊按钮：32 高，墨色实底（「授权」「连接」），soft 是浅底。
struct ChipButton: View {
    let title: String
    var soft = false
    let action: () -> Void

    var body: some View {
        Button(title, action: action)
            .buttonStyle(.sofy(soft ? .secondary : .primary, size: .chip))
    }
}

/// 搜索框：44 高，浅底胶囊。
struct SofySearchField: View {
    let prompt: String
    @Binding var text: String

    var body: some View {
        HStack(spacing: Space.inline) {
            Image(systemName: "magnifyingglass").font(.glyph(.regular, weight: .medium))
            TextField(prompt, text: $text).font(.subheadline)
            if !text.isEmpty {
                Button { text = "" } label: { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.plain)
                    .accessibilityLabel("清掉")
            }
        }
        .foregroundStyle(Color.mute)
        .padding(.horizontal, Space.card - Space.pair)
        .frame(height: Control.button)
        .background(Capsule().fill(Color.ink.opacity(Fill.subtle)))
    }
}
