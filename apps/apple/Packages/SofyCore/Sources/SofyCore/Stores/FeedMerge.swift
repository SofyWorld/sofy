import Foundation
import SofyWire

/// 对话流的几条纯规则，和 Sofy 的对话、故事里的对话共用：服务端来的一条怎么并进手里的流，流式的字怎么接上，哪些条目不显示。
/// 只算不改：store 拿到结果自己改状态（这样没变的时候不碰被观察的属性，界面不白重算）。
enum FeedMerge {
    /// 服务端来的一条并进手里的流要做的那一下。
    enum Step: Equatable {
        /// 手里那条和它一样，不用动。
        case unchanged
        /// 换掉第几条。
        case replace(at: Int, with: FeedItem)
        /// 拿掉第几条，接到最后（后端把它挪到了对话最后）。
        case moveToEnd(from: Int, item: FeedItem)
        /// 新的一条，接在最后。
        case append(FeedItem)
    }

    /// wire 是服务端来的那条，item 是它映射成的 FeedItem（调用的一方先算好，顺手要看它是不是计划卡）。
    /// movedToEnd：同一条换了更大的序号（他说过话以后才更新的卡），后端把它挪到了对话最后，这边也挪过去，不在原地改。
    static func step(for wire: WireItem, item: FeedItem, in feed: [FeedItem], movedToEnd: Bool) -> Step {
        if case .user(_, let clientId?, _, _, _, _) = wire.body, let index = feed.firstIndex(where: { $0.id == clientId }) {
            // 服务端确认了自己刚说的那句：沿用乐观插入时的 id，只换内容。换 id 的话列表会当成删一条、插一条，
            // 气泡淡出再淡入，看起来闪一下。之后重连同步回来的同一条也按 clientId 对上。
            var confirmed = item
            confirmed.id = clientId
            // 刚发的照片手里就有，不用再从服务端下一遍。
            for (offset, photo) in feed[index].photos.enumerated() where offset < confirmed.photos.count {
                confirmed.photos[offset].local = photo.local
            }
            return feed[index] == confirmed ? .unchanged : .replace(at: index, with: confirmed)
        }
        if let index = feed.firstIndex(where: { $0.id == item.id }) {
            return movedToEnd ? .moveToEnd(from: index, item: item) : .replace(at: index, with: item)
        }
        return .append(item)
    }

    /// 这条是长期计划的卡（key 以 goal- 开头）：约好的下一步要在这台手机上排本机提醒。
    static func goalCard(in item: FeedItem) -> WireCard? {
        if case .card(let card) = item.kind, card.key?.hasPrefix("goal-") == true { card } else { nil }
    }

    /// 正在生成、还一个字都没有的气泡。
    static func isBlank(_ item: FeedItem) -> Bool {
        switch item.kind {
        case .sofy(let blocks): blocks.allSatisfy { if case .paragraph(let text) = $0 { text.isEmpty } else { false } }
        case .host(let text): text.isEmpty
        default: false
        }
    }

    /// 流式来的一段字接在气泡最后一段上；不是能接字的条目返回 nil。
    static func appending(_ text: String, to kind: FeedItem.Kind) -> FeedItem.Kind? {
        switch kind {
        case .sofy(var blocks):
            if case .paragraph(let existing) = blocks.last {
                blocks[blocks.count - 1] = .paragraph(existing + text)
            } else {
                blocks.append(.paragraph(text))
            }
            return .sofy(blocks)
        case .host(let existing):
            return .host(existing + text)
        default:
            return nil
        }
    }

    /// 界面上显示的那些。连着后端时，回答过的选项（点过，或者之后他另外说了话）收起来，只留他说的那句；
    /// 离线演示保持原样。查资料、读网页的几行并成一条。
    static func visible(_ source: [FeedItem], live: Bool, answered: Set<String>) -> [FeedItem] {
        guard live else { return source }
        let lastUserIndex = source.lastIndex { if case .user = $0.kind { true } else { false } } ?? -1
        return source.enumerated().compactMap { index, item in
            switch item.kind {
            case .choices:
                return index < lastUserIndex || answered.contains(item.id) ? nil : item
            // 正在生成、还没出字的气泡先不显示，顶部的角色在"想"就够了。
            case .host(let text) where text.isEmpty:
                return nil
            case .sofy(let blocks) where blocks.allSatisfy({ if case .paragraph(let text) = $0 { text.isEmpty } else { false } }):
                return nil
            // Sofy 在后台自己写的卡只在主控台。
            case .card(let card) where card.hubOnly:
                return nil
            default:
                return item
            }
        }
        .foldingSteps()
    }
}
