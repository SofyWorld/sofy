import SwiftUI
import WidgetKit

/// 菜单栏右上角那个墨色小 Sofy，点开是今天最前面的两张卡（和桌面中号小组件同一块），
/// 下面是随手交代的入口和打开 Sofy。不弹窗、不闪，有事就安安静静放在这里。
struct MenuBarPanel: View {
    @State private var entry = MenuBarPanel.currentEntry()

    var body: some View {
        VStack(alignment: .leading, spacing: Space.row) {
            if entry.snapshot.cards.isEmpty {
                Text("Sofy 这会儿没有要你留意的事。")
                    .font(.body15)
                    .foregroundStyle(Color.mute)
                    .frame(maxWidth: .infinity, minHeight: 120)
            } else {
                NowWidgetView(entry: entry, fixedFamily: .systemMedium)
                    .environment(\.widgetLab, true)
                    .frame(width: 329, height: 155)
                    .clipShape(.rect(cornerRadius: Radius.widgetPreview))
            }
            Divider()
            Button {
                QuickCapture.shared.show()
            } label: {
                HStack {
                    Text("交给 Sofy…")
                    Spacer()
                    Text(QuickCapture.shared.shortcut).foregroundStyle(Color.mute)
                }
            }
            .buttonStyle(.plain)
            Button("打开 Sofy") { MacSofy.shared.showMainWindow() }
                .buttonStyle(.plain)
            Button("退出 Sofy") { NSApp.terminate(nil) }
                .buttonStyle(.plain)
                .foregroundStyle(Color.mute)
        }
        .font(.body15)
        .padding(Space.row + 4)
        .frame(width: 361)
        .onAppear {
            entry = Self.currentEntry()
            MacPresence.shared.resume()
        }
    }

    private static func currentEntry() -> SnapshotEntry {
        SnapshotEntry(date: .now, snapshot: WidgetStore.read() ?? .empty)
    }
}
