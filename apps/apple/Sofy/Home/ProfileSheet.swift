import SwiftUI

/// 点顶部胶囊打开：大一号的 Sofy 和可以改的名字。
/// 原来下面写着"你们认识 41 天了"和三个数（128 次聊天……），都是设计稿里的假数，真用户也看到。
/// 要放回来得由后端给真实的数。
struct ProfileSheet: View {
    @Binding var name: String
    @State private var mood: SofyMood = .happy

    var body: some View {
        VStack(spacing: 6) {
            SofyView(mood: mood, style: .portrait)
                .frame(width: 220, height: 160)
                .padding(.top, 28)
                .task {
                    try? await Task.sleep(for: .seconds(2.2))
                    mood = .idle
                }

            TextField("名字", text: $name)
                .font(.pageTitle)
                .multilineTextAlignment(.center)
                .submitLabel(.done)
                .onChange(of: name) { _, newValue in
                    if newValue.count > 16 { name = String(newValue.prefix(16)) }
                }
                .accessibilityLabel("它的名字")
        }
        .padding(.horizontal, 22)
        .padding(.bottom, 24)
        .sofyDrawer()
    }
}
