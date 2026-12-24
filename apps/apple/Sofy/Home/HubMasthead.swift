import SwiftUI
import SofyWire

// MARK: 刊头

/// 他的头像在左，挨着他的名字（宋体），放在抽屉导航栏的左边，和右边的关闭按钮同一行。这一页是他的，标题写名字，不写日期。点头像换头像，点名字改名字。
/// 原来右边坐着 Sofy、下面还有一段 Sofy 写的导语；这页是"你的"，头像也放这里。
struct Masthead: View {
    /// 点头像：在抽屉里推进设置。
    let onAvatar: () -> Void
    @State private var renames = false
    @State private var draftName = ""
    private let profile = UserAvatarStore.shared

    var body: some View {
        HStack(alignment: .center, spacing: Space.inline) {
            Button(action: onAvatar) {
                UserAvatarView(size: Control.button - Space.inline)
            }
            .buttonStyle(PressableStyle())
            .accessibilityLabel("换头像")
            // 名字点了直接改。不加笔的图标，按下去有回弹就够说明能点。
            Button {
                draftName = profile.name
                renames = true
            } label: {
                // 没起名字时写"你"：这一页本来就是他的；灰色的"起个名字"挂在页头像没做完。
                Text(profile.name.isEmpty ? String(localized: "hub.masthead.you", defaultValue: "你", comment: "主控台左上角：他还没起名字时写在头像旁边的称呼") : profile.name)
                    // 宋体 20，和卡片标题一级：放进导航栏那一行后，28 会比关闭按钮还抢眼。
                    // 衬线：英文 New York、中文思源宋体（见 Font.sofySerif）。之前只用思源宋体，
                    .sofyText(.headline)
                    .lineLimit(1)
                    // 导航栏的项不给字留宽度，不撑开就整段被压没了。
                    .fixedSize()
                .contentShape(.rect)
            }
            .buttonStyle(PressableStyle())
            .accessibilityLabel(profile.name.isEmpty ? String(localized: "起个名字") : String(localized: "\(profile.name)，改名字", comment: "读屏：主控台左上角他的名字，点了能改"))
        }
        .alert("你的名字", isPresented: $renames) {
            TextField("名字", text: $draftName)
            Button("取消", role: .cancel) {}
            Button("好") {
                profile.rename(draftName)
            }
        } message: {
            Text("写在这一页的最上面。")
        }
    }
}
