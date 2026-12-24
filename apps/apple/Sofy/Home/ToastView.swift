import SwiftUI
import SofyWire

/// 顶部一闪而过的提示。首页和世界模块共用。
struct ToastView: View {
    let text: String?

    var body: some View {
        if let text {
            Text(text)
                .sofyText(.item)
                .padding(.horizontal, Space.card)
                .padding(.vertical, Space.inline)
                .glassSurface(in: .capsule, interactive: false)
                .padding(.top, 66)
                .transition(.opacity.combined(with: .offset(y: -4)))
                .allowsHitTesting(false)
        }
    }
}
