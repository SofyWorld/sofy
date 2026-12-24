#if DEBUG
import SwiftUI
import SofyCore
import SofyWire

/// 详情页的排版对照（调试用）：拿管理口导出的一张真卡和它的详情，照详情页的样子排出来截图。
///   -reportLab <文件夹> [old|new] [第几屏]
/// 文件夹里放 card.json（快照里那张卡的 body）和 report.json（/admin/card-report?key= 回的 report）。
/// old 照 以前的排法（MarkdownDocument 一段段排），new 照 ReportArticle；第几屏从 0 数，一屏往下挪 720 点，
/// 截长文时一屏一张。不接网络，卡和图片照常从 /media/ 取。
struct ReportLab: View {
    let folder: URL
    var old = false
    var screen = 0

    var body: some View {
        let card = Self.decode(WireCard.self, folder.appending(path: "card.json"))
        let report = Self.decode(WireCardReport.self, folder.appending(path: "report.json"))
        GeometryReader { _ in
            VStack(alignment: .leading, spacing: Space.card) {
                if let card {
                    ThingCardView(card: ThingCard(card: card, itemId: "lab", pinned: false), scale: .tile)
                        .frame(width: ModuleGrid.column)
                    VStack(alignment: .leading, spacing: Space.inline) {
                        Text(card.title).sofyText(.pageTitle).fixedSize(horizontal: false, vertical: true)
                    }
                }
                if let report {
                    if old { OldReport(report: report) } else { CardReportView(report: report) }
                }
            }
            .padding(.horizontal, PageLayout.margin)
            .padding(.top, Space.page)
            .offset(y: -CGFloat(screen) * 720)
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .background(Color.drawer)
        .ignoresSafeArea(edges: .bottom)
    }

    private static func decode<T: Decodable>(_ type: T.Type, _ url: URL) -> T? {
        do {
            return try JSONDecoder().decode(type, from: Data(contentsOf: url))
        } catch {
            return nil
        }
    }
}

/// 以前的排法：字一段段交给 MarkdownDocument（16 号、行距 7），图插在中间。
private struct OldReport: View {
    let report: WireCardReport

    static func layout(_ value: JSONValue) -> ComposedLayout? {
        do {
            return try JSONDecoder().decode(ComposedLayout.self, from: JSONEncoder().encode(value))
        } catch {
            return nil
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.group) {
            ForEach(Array(CardReportView.parts(report.markdown).enumerated()), id: \.offset) { _, part in
                switch part {
                case .text(let text):
                    MarkdownDocument(CardReportView.citeLinks(text, sources: report.sources))
                case .plate(let index):
                    if report.plates.indices.contains(index), let value = report.plates[index], let layout = Self.layout(value) {
                        ComposedCard(layout: layout, images: WireCard.mediaURLs((layout.assets ?? []).map(\.src)), full: true, bare: true)
                            .padding(.vertical, Space.inline)
                    }
                }
            }
        }
    }
}
#endif
