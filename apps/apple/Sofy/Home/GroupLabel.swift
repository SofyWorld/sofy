import SwiftUI
import SofyWire
import SofyCore

/// 一组的名字：今天、明天、之后。14 半粗灰字（组名，从宋体 15 改，和工具、记忆页一致）。上面不留白（组与组的 32 由外面给），下面 12。
/// 下面是卡片时往里缩 20，和卡片里的字对齐在离屏幕边 40 的线上；下面直接是一行行的字（不在卡片里）时不缩。
struct GroupLabel: View {
    let text: String
    var alignsWithCards = true

    var body: some View {
        Text(text)
            .font(.small14.weight(.semibold))
            .foregroundStyle(Color.mute)
            .padding(.bottom, Space.row)
            .padding(.horizontal, alignsWithCards ? PageLayout.outsideInset : 0)
            .accessibilityAddTraits(.isHeader)
    }
}

/// 一天的提醒和日程合成的一张时间行卡：最多 4 行，多出来的写「还有 N 件」，点了在原地接着往下长，
/// 不推一页把前 4 行再排一遍。
struct DayCard: View {
    let title: String
    let entries: [Digest.Entry]
    @State private var expanded = false

    var body: some View {
        let shown = expanded ? entries : Array(entries.prefix(4))
        CardShell(title: nil) {
            VStack(spacing: 0) {
                RowsView(rows: shown.map(\.row))
                if entries.count > 4 {
                    FoldRow(open: expanded, text: String(localized: "还有 \(entries.count - 4) 件", comment: "一天的提醒和日程卡最后一行：还有几件没显示，点了展开")) { withAnimation(Motion.morph) { expanded.toggle() } }
                }
            }
            .paddedRowEdge()
        }
    }
}

