import StoreKit
import SwiftUI
import SofyCore

/// 设置页最底下的账号一组：账号和数据、退出登录、删除账号，下面一行版本号。
/// 收不回来的事放在最后，平常要点的东西在上面；两件都再问一遍。清空数据还在「账号和数据」里，要亲手打字确认。
struct SettingsAccountSection: View {
    let stores: HomeStores
    /// 退出、删号之前先收起这一页。
    let leave: (@escaping @MainActor () -> Void) -> Void
    let wallet: PlusWallet?

    @State private var confirmsSignOut = false
    @State private var confirmsDelete = false
    @State private var managing = false

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            HubGroupLabel(text: String(localized: "settings.group.account", defaultValue: "账号", comment: "设置页最底下的组名：账号和数据、退出登录、删除账号"))
            HubListCard(separatorInset: Space.card) {
                NavigationLink(value: SettingsSheet.Page.account) {
                    SofyRow(more: String(localized: "账号和数据"), detail: SofyAccount.signInMethod)
                }
                .buttonStyle(PressableStyle())
                Button { confirmsSignOut = true } label: {
                    SofyRow(text: String(localized: "退出登录"))
                }
                .buttonStyle(PressableStyle())
                // 挂在按钮上：iOS 26 的确认框从挂着它的那块弹出来，挂在整页上会从页顶指下来。
                .confirmationDialog("退出登录？", isPresented: $confirmsSignOut, titleVisibility: .visible) {
                    Button("退出登录", role: .destructive) { leave { stores.account.signOut() } }
                    Button("取消", role: .cancel) {}
                } message: {
                    Text("对话和 Sofy 记得的事都留在账号里，用同一个账号登录就都回来了。")
                }
                Button { confirmsDelete = true } label: {
                    SofyRow(danger: String(localized: "删除账号"), detail: String(localized: "连账号一起删掉，找不回来"))
                }
                .buttonStyle(PressableStyle())
            }
            // 有订阅时删号前先说清楚：扣费在 Apple 那边，删号停不了（Apple 的删号指引要求提醒），管理订阅就放在这句后面。
            if wallet?.isSubscribed == true {
                HStack(spacing: Space.inline) {
                    Text("删除账号不会取消订阅。")
                        .foregroundStyle(Color.mute)
                    Button("管理订阅") { managing = true }
                        .fontWeight(.semibold)
                        .foregroundStyle(Color.ink)
                        .buttonStyle(.plain)
                }
                .font(.small14)
                .frame(minHeight: Control.button)
                .padding(.horizontal, PageLayout.outsideInset)
            }
            // 反馈问题时说得清是哪一版。
            Text(Self.version)
                .sofyText(.caption)
                .frame(maxWidth: .infinity)
                .padding(.top, Space.row)
        }
        .manageSubscriptionsSheet(isPresented: $managing)
        .alert("删除账号？", isPresented: $confirmsDelete) {
            Button(String(localized: "删除", comment: "删除账号确认框里的红色按钮"), role: .destructive) { leave { stores.account.deleteAccount() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text(String(localized: "settings.delete.message",
                        defaultValue: "对话和 Sofy 记得的事都会删掉，找不回来，没用完的加量包也一起作废。订阅在 Apple 那边扣费，删号不会自动取消，要先在 Sofy Plus 里点“管理订阅”取消。",
                        comment: "删除账号确认框的说明：后果，以及订阅要另外去取消"))
        }
    }

    private static var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? ""
        let build = info?["CFBundleVersion"] as? String ?? ""
        return build.isEmpty ? "Sofy \(short)" : String(localized: "Sofy \(short)（\(build)）", comment: "设置页底下的版本号，括号里是构建号")
    }
}
