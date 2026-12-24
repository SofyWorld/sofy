#if os(iOS)
import SwiftUI

/// 加号里的「拍一张」。
/// 系统相机，快门那一排上面浮一颗「拍照翻译」，点了收起相机、换成 ScanFlow。
struct PhotoCamera: View {
    let onPhoto: (UIImage?) -> Void
    let onScan: () -> Void

    /// 系统相机底下快门那一排（连安全区）的高度，胶囊浮在它上面不挡快门。
    private static let shutterBarHeight: CGFloat = 168

    var body: some View {
        ZStack(alignment: .bottom) {
            CameraPicker(onPick: onPhoto)
                .ignoresSafeArea()
            Button(action: onScan) {
                Label(String(localized: "拍照翻译", comment: "拍照页里的入口：拍菜单、外文，逐行翻译"), systemImage: "translate")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, Space.card)
                    .frame(height: Control.button)
                    // 和拍照翻译里「正在看」那颗胶囊同一种：深色毛玻璃，取景框亮暗都看得清。
                    .background(.ultraThinMaterial, in: .capsule)
                    .environment(\.colorScheme, .dark)
            }
            .buttonStyle(PressableStyle())
            .padding(.bottom, Self.shutterBarHeight)
        }
    }
}
#endif
