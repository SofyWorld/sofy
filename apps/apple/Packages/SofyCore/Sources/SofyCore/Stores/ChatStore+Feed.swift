import Foundation
import Observation
import SofyWire

extension ChatStore {
    // MARK: 服务端来的（ServerMessageRouter 调）

    /// 连上（或者落下太多）时的同步。replace：给的是最近一页，整页换上；hasMore：前面还有更早的。
    public func applySync(_ items: [WireItem], replace: Bool, hasMore: Bool) {
        synced = true
        let landing = feed.isEmpty || restored
        restored = false
        if items.contains(where: { if case .user = $0.body { true } else { false } }) { hasTalked = true }
        if replace {
            replaceFeed(with: items)
            olderAvailable = hasMore
            if landing { landingTick &+= 1 }
        } else {
            items.forEach { upsert($0) }
        }
    }

    /// 往上翻取到的更早一页。
    public func applyHistory(_ items: [WireItem], hasMore: Bool) {
        prependOlder(items)
        olderAvailable = hasMore
        loadingOlder = false
    }

    /// 新来一条，或者已有的一条换了内容。
    public func applyItem(_ item: WireItem) {
        // 他点的表情回来了：只换角标，不算 Sofy 有动静（不碰正在输入、表情、压着的卡片）。
        if case .sofy(let blocks, let reaction) = item.body, case .sofy(let shown, let shownReaction)? = wireItems[item.id]?.body,
           blocks == shown, reaction != shownReaction {
            motion.animate(.reaction) { upsert(item) }
            return
        }
        // 拍一拍不是回话：不碰正在输入，也不压着。
        if case .nudge = item.body {
            if !receivedNudge(item) { motion.animate(.arrival) { upsert(item) } }
            return
        }
        // Sofy 这一轮还没说完（还没出字，或者字还在吐），同一轮里工具做出来的卡片、小字先压着，等这句话说完再出来。
        // 不然卡片先冒出来，上面的气泡后长出字来，看起来是字从卡片上面冒出来。
        // 对话流只往下长：先是她的话，说完卡片从下面滑进来。她那条气泡本身不压。
        if !Self.isUser(item) { noteReplyActivity() }
        let isSofyLine = { if case .sofy = item.body { true } else { false } }()
        // 查资料的小字不压：它收在 Sofy 那句话上面，查的时候就能看到在查什么。
        if !Self.isUser(item), !isSofyLine, !Self.isProcessNote(item), pacer.isStreaming || (awaitingReply && !inLiveWorld) {
            lastSeq = max(lastSeq, item.seq)
            heldItems.append(item)
            return
        }
        motion.animate(.arrival) { upsert(item) }
        if case .sofy = item.body, awaitingReply, !inLiveWorld { mood = .think }
    }

    /// 流式来的一段字。语音对话里，Sofy 的话一边出字一边念。
    public func applyDelta(_ text: String, to itemId: String) {
        pacer.push(text, to: itemId)
        if !inLiveWorld { voice?.replyDelta(text, itemId: itemId) }
        if !inLiveWorld, mood != .speak { mood = .speak }
    }

    /// 一条说完了：缓冲里的字吐干净以后定稿，压着的卡片放出来。
    public func applyDone(_ item: WireItem) {
        lastSeq = max(lastSeq, item.seq)
        pacer.finish(item.id) { [weak self] in
            guard let self else { return }
            upsert(item)
            releaseHeldItems()
            if !inLiveWorld { finishReply() }
        }
    }

    /// 撤掉一条（Sofy 只做了事没说话时的空气泡），同时表示这一轮回复结束。主控台那边由 router 另外拿掉。
    public func applyRemove(_ itemId: String) {
        pacer.cancel(itemId)
        motion.animate(.removal) { feed.removeAll { $0.id == itemId } }
        wireItems[itemId] = nil
        saveCache()
        releaseHeldItems()
        if !inLiveWorld { finishReply() }
    }

    /// Sofy 的状态。thinking：这一轮在先想一想再回；replying 为 false：排着的回话都回完了。
    public func applyState(thinking: Bool, replying: Bool?) {
        if thinking, awaitingReply { motion.animate(.status) { sofyThinking = true } }
        // 后端说都回完了：字吐完以后不管自己数到几，都收起停止键和正在输入。
        if replying == false, !inLiveWorld {
            serverIdle = true
            settleIfIdle()
        }
    }

    /// 出错了。只有某一句回话失败才带 itemId；别的错（邀请失效、故事没打开）和回话无关。
    public func applyError(message: String, itemId: String?) {
        if let itemId {
            pacer.cancel(itemId)
            wireItems[itemId] = nil
            motion.animate(.removal) {
                feed.removeAll { $0.id == itemId }
                // 回话失败：最后一句是他说的，就在底下给个重试，不只弹一下就没了。
                if !inLiveWorld, lastSaidIsUser { replyFailed = true }
            }
            releaseHeldItems()
        }
        if !replyFailed || itemId == nil { toast.show(message) }
        world?.abandonDoorRequest()
        if !inLiveWorld, itemId != nil { finishReply() }
    }

    // MARK: 往上翻

    /// 往上翻到顶了：要更早的一页。
    public func loadOlder() {
        guard olderAvailable, !loadingOlder, connection.isLive, let oldest = wireItems.values.map(\.seq).min() else { return }
        loadingOlder = true
        Task {
            do {
                try await connection.send(.history(beforeSeq: oldest))
            } catch {
                // 没发出去：等连上了他再往上翻会再要。
                loadingOlder = false
            }
        }
    }

    // MARK: 内部

    private func upsert(_ wire: WireItem) {
        lastSeq = max(lastSeq, wire.seq)
        // 同一条换了更大的序号：后端把它挪到了对话最后（他说过话以后才更新的卡），这边也挪过去，不在原地改。
        let movedToEnd = wireItems[wire.id].map { $0.seq < wire.seq } ?? false
        wireItems[wire.id] = wire
        saveCache()
        let item = FeedItem(wire: wire, words: services.words)
        if let goal = FeedMerge.goalCard(in: item) { services.syncNudge(goal) }
        switch FeedMerge.step(for: wire, item: item, in: feed, movedToEnd: movedToEnd) {
        case .unchanged:
            break
        case .replace(let index, let replacement):
            feed[index] = replacement
        case .moveToEnd(let index, let moved):
            feed.remove(at: index)
            feed.append(moved)
            arrivalTick &+= 1
        case .append(let appended):
            feed.append(appended)
            arrivalTick &+= 1
        }
    }

    /// 节奏器吐出来的一小段字贴进气泡。这一段起了新的一条短消息（空行）时带动画，新气泡淡入；平常的字不带，免得每个字都在动。
    func reveal(_ text: String, to itemId: String) {
        let wasEmpty = feed.first(where: { $0.id == itemId }).map(FeedMerge.isBlank) ?? false
        defer { revealTick &+= 1 }
        noteReplyActivity()
        if wasEmpty || text.contains("\n\n") {
            motion.animate(.arrival) { appendDelta(text, to: itemId) }
        } else {
            appendDelta(text, to: itemId)
        }
    }

    private func appendDelta(_ text: String, to itemId: String) {
        guard let index = feed.firstIndex(where: { $0.id == itemId }), let kind = FeedMerge.appending(text, to: feed[index].kind) else { return }
        feed[index].kind = kind
    }

    /// 说话期间压着的卡片和小字，按到达的先后放出来。
    func releaseHeldItems() {
        guard !heldItems.isEmpty, !pacer.isStreaming, !awaitingReply || inLiveWorld else { return }
        let items = heldItems
        heldItems = []
        motion.animate(.arrival) {
            for item in items { upsert(item) }
        }
    }

    /// 服务端给的是最近一页（刚打开，或者落下太多）：整页换上。和手里一样的条目沿用原来的 id，列表不会闪；
    /// 他刚说的、服务端还没回显的那句留在最后。
    private func replaceFeed(with items: [WireItem]) {
        let known = Set(wireItems.keys).union(wireItems.values.compactMap { wire in
            if case .user(_, let clientId?, _, _, _, _) = wire.body { clientId } else { nil }
        })
        let unconfirmed = feed.filter { item in
            guard case .user = item.kind else { return false }
            return !known.contains(item.id)
        }
        let previous = Dictionary(feed.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        wireItems = [:]
        var rebuilt: [FeedItem] = []
        for wire in items {
            wireItems[wire.id] = wire
            lastSeq = max(lastSeq, wire.seq)
            var item = FeedItem(wire: wire, words: services.words)
            if let goal = FeedMerge.goalCard(in: item) { services.syncNudge(goal) }
            if case .user(_, let clientId?, _, _, _, _) = wire.body, let mine = previous[clientId] {
                item.id = clientId
                for (offset, photo) in mine.photos.enumerated() where offset < item.photos.count {
                    item.photos[offset].local = photo.local
                }
            }
            rebuilt.append(item)
        }
        let confirmedClientIds = Set(rebuilt.map(\.id))
        rebuilt += unconfirmed.filter { !confirmedClientIds.contains($0.id) }
        if rebuilt != feed { feed = rebuilt }
        saveCache()
    }

    /// 更早的一页接在最前面。滚动锚在底边，前面长高不会把他正在看的那几条顶走。
    private func prependOlder(_ items: [WireItem]) {
        let present = Set(feed.map(\.id))
        let older = items.filter { !present.contains($0.id) && wireItems[$0.id] == nil }
        guard !older.isEmpty else { return }
        for wire in older { wireItems[wire.id] = wire }
        // 不带动画：插在看不见的上方，带了动画的话每一行都会从旧位置滑到新位置，叠在一起闪。
        motion.animate(.silent) { feed.insert(contentsOf: older.map { FeedItem(wire: $0, words: services.words) }, at: 0) }
    }

    /// 服务端回来的拍一拍：他自己那一下换掉本地先插的那行；Sofy 拍回来的，手机轻震两下、她晃一下。
    private func receivedNudge(_ wire: WireItem) -> Bool {
        guard case .nudge(let fromSofy) = wire.body else { return false }
        if !fromSofy, wireItems[wire.id] == nil, let index = feed.lastIndex(where: { $0.kind == .nudge(fromSofy: false) && wireItems[$0.id] == nil }) {
            wireItems[wire.id] = wire
            lastSeq = max(lastSeq, wire.seq)
            feed[index].id = wire.id
            saveCache()
            return true
        }
        if fromSofy, wireItems[wire.id] == nil {
            nudgeTick &+= 1
            motion.feel(.doubleTap)
        }
        return false
    }

    /// 对话里最后一句是他说的（查资料的小字不算：查完没答上来，照样算没回上）。
    var lastSaidIsUser: Bool {
        let last = feed.last { item in
            if case .systemNote(let symbol, _) = item.kind { !FeedItem.Step.processSymbols.contains(symbol) } else { true }
        }
        if case .user = last?.kind { return true }
        return false
    }

    private static func isUser(_ item: WireItem) -> Bool {
        if case .user = item.body { true } else { false }
    }

    private static func isProcessNote(_ item: WireItem) -> Bool {
        if case .note(let symbol, _) = item.body { FeedItem.Step.processSymbols.contains(symbol) } else { false }
    }
}
