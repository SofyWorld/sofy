import SwiftUI
import SofyCore
import os
import SofyLog

private let stageLog = Logger.sofy("widget")

/// 小组件上的卡面从这里画出来：用今天页同一个 ThingCardView，原样画成图放进 App Group。
/// 小组件里不能跑网络、不能等异步，也没有那 167 种样子的代码，所以卡由 App 画好、小组件只摆图，两边长得一模一样。
///
/// 照片、黏土物件、视频封面是卡自己在界面里取的（.task 只在界面里跑），所以先把要画的卡摆上台：
/// 首页最底下一层看不见地摆着（WidgetCardStageView），等图取完再画。浅色、深色各画一张，小组件跟着系统换。
@MainActor @Observable
final class WidgetCardStage {
    static let shared = WidgetCardStage()

    /// 正在台上的卡。
    private(set) var staged: [ThingCard] = []

    /// 台上等图最多等这么久：取不到的图卡自己会退一档（ThingCardView.degraded），不一直等。
    private static let patience: Duration = .seconds(8)
    /// 画多大：按今天页双列卡的边长画，3 倍，小组件上缩放到自己的大小。
    private static let scale: CGFloat = 3

    /// 画好的一张卡：浅色、深色两个文件名。
    struct Files: Equatable {
        let light: String
        let dark: String
    }

    /// 画一批卡：先上台等图取好，再画成图写进 App Group。返回每张卡（ThingCard.id）画好的文件；没画出来的不在里面。
    func draw(_ cards: [ThingCard]) async -> [String: Files] {
        staged = cards
        defer { staged = [] }
        guard await settle() else { return [:] }
        var files: [String: Files] = [:]
        for card in cards {
            if let drawn = Self.draw(card) { files[card.id] = drawn }
        }
        return files
    }

    /// 等台上的卡把图取完：先给界面一拍摆上台、开始取，然后等到没有在取的图（成了、没成都算），最多 patience。
    /// 黏土物件在后台画，最后再等一拍。被取消（App 收起来了）返回 false，这次不画。
    private func settle() async -> Bool {
        let clock = ContinuousClock()
        let deadline = clock.now + Self.patience
        do {
            try await Task.sleep(for: .milliseconds(600))
            while ImageStore.shared.isBusy, clock.now < deadline {
                try await Task.sleep(for: .milliseconds(250))
            }
            try await Task.sleep(for: .milliseconds(300))
            return true
        } catch {
            return false
        }
    }

    private static func draw(_ card: ThingCard) -> Files? {
        // 文件名每次画都换：小组件按名字读图，换了名字才不会读到系统缓存着的旧图。
        let base = "\(fileSafe(card.id))-\(UUID().uuidString.prefix(8))"
        var names: [String] = []
        for dark in [false, true] {
            let renderer = ImageRenderer(content: WidgetCardFace(card: card).environment(\.colorScheme, dark ? .dark : .light))
            renderer.scale = scale
            let name = "\(base)-\(dark ? "dark" : "light").png"
            guard let png = renderer.uiImage?.pngData(), WidgetStore.writeCard(png, name: name) else {
                stageLog.notice("widget card not drawn: \(card.id.count, privacy: .public) chars id")
                return nil
            }
            names.append(name)
        }
        return Files(light: names[0], dark: names[1])
    }

    private static func fileSafe(_ id: String) -> String {
        String(id.unicodeScalars.map { CharacterSet.alphanumerics.contains($0) ? Character($0) : "_" }.prefix(40))
    }
}

/// 交给小组件的那一张：今天页双列卡的大小，不歪、没有点按。
struct WidgetCardFace: View {
    let card: ThingCard

    var body: some View {
        ThingCardView(card: card)
            .frame(width: ThingCardMetrics.width, height: ThingCardMetrics.width)
    }
}

/// 台：摆在首页最底下一层，看不见、点不到、读屏不读，只为让台上的卡自己把图取好。没有要画的卡时什么都不摆。
struct WidgetCardStageView: View {
    @State private var stage = WidgetCardStage.shared

    var body: some View {
        ZStack {
            ForEach(stage.staged) { card in
                WidgetCardFace(card: card)
            }
        }
        .frame(width: 0, height: 0)
        .opacity(0)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

extension CardForm {
    /// 内容是一张能拖的系统地图（地点、路线、照片地图）：画成图时地图那块是空的，这几种不放上小组件。
    var drawsLiveMap: Bool {
        switch body {
        case .places: true
        case .more(let more):
            switch more {
            case .placeMap, .photoMap, .tracker, .appointment, .locate, .workout: true
            default: false
            }
        default: false
        }
    }
}
