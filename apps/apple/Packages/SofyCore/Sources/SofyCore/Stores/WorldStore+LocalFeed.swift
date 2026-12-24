import Foundation
import Observation
import SofyWire

extension WorldStore: LocalFeedWriting {
    func appendLocal(_ item: FeedItem, _ cue: StoreMotion.Cue) {
        motion.animate(cue) { feed.append(item) }
    }

    func updateLocal(_ id: String, kind: FeedItem.Kind) {
        guard let index = feed.firstIndex(where: { $0.id == id }) else { return }
        feed[index].kind = kind
    }
}
