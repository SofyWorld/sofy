import SwiftUI

/// Mac 的输入框。iPhone 那份包的是 UITextView（为了中文输入法拼字时清空不留半截字）；Mac 的文本框本来就认拼字，
/// 回车是发送，⌥回车换行，最多长到 10 行。接口和 iPhone 那份一样，Composer 不用分开写。
struct ComposerTextView: View {
    @Binding var text: String
    @Binding var focused: Bool
    let placeholder: String
    let onSubmit: () -> Void

    @FocusState private var isFocused: Bool

    var body: some View {
        TextField(placeholder, text: $text, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.body)
            .foregroundStyle(Color.ink)
            .lineLimit(1...10)
            .focused($isFocused)
            .onSubmit(onSubmit)
            .onKeyPress(.return, phases: .down) { press in
                guard press.modifiers.contains(.option) else { return .ignored }
                text.append("\n")
                return .handled
            }
            .onChange(of: focused) { _, wanted in if isFocused != wanted { isFocused = wanted } }
            .onChange(of: isFocused) { _, now in if focused != now { focused = now } }
    }
}
