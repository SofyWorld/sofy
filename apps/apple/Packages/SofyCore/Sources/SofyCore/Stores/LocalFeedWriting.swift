import Foundation
import Observation
import SofyWire

// MARK: 离线演示往对话里写

extension ChatStore: LocalFeedWriting {
    func appendLocal(_ item: FeedItem, _ cue: StoreMotion.Cue) {
        motion.animate(cue) { feed.append(item) }
    }

    func updateLocal(_ id: String, kind: FeedItem.Kind) {
        guard let index = feed.firstIndex(where: { $0.id == id }) else { return }
        feed[index].kind = kind
    }
}

/// 离线演示的打字回话往哪条对话流里写：和 Sofy 的对话，或者演示的故事。
@MainActor
protocol LocalFeedWriting: AnyObject {
    func appendLocal(_ item: FeedItem, _ cue: StoreMotion.Cue)
    func updateLocal(_ id: String, kind: FeedItem.Kind)
}
