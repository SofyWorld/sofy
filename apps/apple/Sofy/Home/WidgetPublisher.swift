import SwiftUI
import WidgetKit
import os
import SofyCore
import SofyLog

private let publisherLog = Logger.sofy("widget")

/// 把今天页最前面那几张卡交给小组件：卡面画成图（WidgetCardStage），连同标题、左下角那句写成一份摘要（WidgetSnapshot）放进 App Group，
/// 再叫小组件重画。摆哪几张、什么顺序，和今天页一模一样（TodayStore.cards，置顶的在前）。
/// 对话流一边出字一边在变，所以一秒最多算一次；同一张卡内容没变就不重画它，摘要没变就不叫小组件重画（WidgetKit 每天给的刷新次数有限）。
@MainActor
final class WidgetPublisher {
    private unowned let stores: HomeStores
    private var pending: Task<Void, Never>?
    private var drawing: Task<Void, Never>?
    /// 画过的卡：内容一样就用上次的图。
    private var drawn: [String: (card: ThingCard, files: WidgetCardStage.Files)] = [:]
    /// 画不出来的卡（这一版内容）：不反复画。
    private var undrawable: [String: ThingCard] = [:]
    private var lastWritten: WidgetSnapshot?

    init(stores: HomeStores) {
        self.stores = stores
    }

    /// 一秒之内只算一次：已经约好了就不再往后推，不然 Sofy 一直在出字时永远轮不到写。
    func schedule() {
        guard pending == nil else { return }
        pending = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(1)) } catch { return }
            self?.publish()
        }
    }

    func publish() {
        pending?.cancel()
        pending = nil
        Self.drawSofy()
        let cards = Array(stores.today.cards.filter(Self.fitsWidget).prefix(WidgetSnapshot.limit))
        let ids = Set(cards.map(\.id))
        drawn = drawn.filter { ids.contains($0.key) }
        undrawable = undrawable.filter { ids.contains($0.key) }
        write(cards)
        let stale = cards.filter { drawn[$0.id]?.card != $0 && undrawable[$0.id] != $0 }
        guard !stale.isEmpty, drawing == nil else { return }
        drawing = Task { [weak self] in
            let files = await WidgetCardStage.shared.draw(stale)
            guard let self else { return }
            for card in stale {
                if let made = files[card.id] { drawn[card.id] = (card, made) } else { undrawable[card.id] = card }
            }
            drawing = nil
            // 画的这几秒里卡可能又变了：再算一遍，没变的不会重画。
            publish()
        }
    }

    /// 写摘要：画好了的卡按今天的顺序摆上，内容刚变、新图还没画好的先用上一版的图。
    private func write(_ cards: [ThingCard]) {
        let snapshot = WidgetSnapshot(writtenAt: .now,
                                      cards: cards.compactMap { card in drawn[card.id].map { Self.entry(card, files: $0.files) } },
                                      hasTalked: Self.hasTalked(stores.chat.feed))
        var comparable = snapshot
        comparable.writtenAt = lastWritten?.writtenAt ?? snapshot.writtenAt
        guard comparable != lastWritten else { return }
        lastWritten = snapshot
        guard WidgetStore.write(snapshot) else { return }
        WidgetStore.pruneCards(keeping: Set(drawn.values.flatMap { [$0.files.light, $0.files.dark] }))
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// 摘要里的一张：标题、左下角那句、底色，和画好的两张图。
    private static func entry(_ card: ThingCard, files: WidgetCardStage.Files) -> WidgetSnapshot.Card {
        let face = card.face
        let key: String? = if case .card(_, let wire) = card.source { wire.key } else { nil }
        return WidgetSnapshot.Card(id: card.id, key: key, title: card.title, label: face?.why?.text ?? card.tag,
                                   light: files.light, dark: files.dark, ground: ground(face?.ground))
    }

    private static func ground(_ ground: ThingFace.Ground?) -> CardGroundColor {
        switch ground {
        case .color(let color)?:
            switch color {
            case .ink: .ink
            case .paper: .paper
            case .klein: .klein
            case .cadmium: .cadmium
            }
        case .photo?: .photo
        case .picture?, nil: .paper
        }
    }

    /// 放得上小组件的卡：画成图时地图那块会是空的，有地图的不放（App 里照常有）。
    private static func fitsWidget(_ card: ThingCard) -> Bool {
        !(card.face?.form?.drawsLiveMap ?? false)
    }

    // MARK: Sofy 本人

    /// 小组件里坐着的 Sofy 会摆的几种神情（空着的时候）。
    static let sofyMoods: [SofyMood] = [.idle, .speak, .happy]

    /// Sofy 的静止图，浅色深色各一张，没画过才画。在屏幕上的进程里画，黏土光影的 shader 才跑得起来。
    static func drawSofy() {
        var drew = false
        for mood in sofyMoods {
            for dark in [false, true] {
                guard let url = WidgetStore.sofyURL(mood: mood.rawValue, dark: dark),
                      !FileManager.default.fileExists(atPath: url.path) else { continue }
                let style = SofyView.Style.badge
                let width: CGFloat = 120
                let frame = SofyRig(shape: .current, mood: mood).advance(to: 0, reduceMotion: true)
                let content = SofyClayFrame(frame: frame, style: style)
                    .frame(width: width, height: width * style.viewBox.height / style.viewBox.width)
                    .environment(\.colorScheme, dark ? .dark : .light)
                let renderer = ImageRenderer(content: content)
                renderer.scale = 3
                guard let png = renderer.uiImage?.pngData() else { continue }
                WidgetStore.writeImage(png, to: url)
                drew = true
            }
        }
        if drew { WidgetCenter.shared.reloadAllTimelines() }
    }

    private static func hasTalked(_ feed: [FeedItem]) -> Bool {
        UserDefaults.standard.bool(forKey: "sofy-has-talked") || feed.contains { if case .user = $0.kind { true } else { false } }
    }
}
