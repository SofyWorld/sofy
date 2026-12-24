import Foundation
import SofyWire

/// 不是在对话里打的、替他交给 Sofy 的东西：操作按钮上「交给 Sofy」当场没传上去的屏幕。
/// App 回到前台、连上的时候各发一次（HomeStores、ServerMessageRouter）。
extension ChatStore {
    /// 操作按钮上「交给 Sofy」当场没传上去、存在本机的屏幕：一张一条发出去，不带字，Sofy 回她看懂了什么、记了什么。
    /// 用那一屏自己的 id 当 clientId：后台其实已经传上去了的，后端认出来不再进一次对话。
    /// 他正在打的字、Sofy 正在回都不挡：他按那一下就是要她马上看。故事里先不发，回到对话再发。
    public func sendScreenHandoffs() {
        guard connection.isOnline, !inLiveWorld else { return }
        let pending = services.pendingScreens()
        guard !pending.isEmpty else { return }
        for screen in pending {
            say("", photos: [screen.photo], via: "screen", clientId: screen.id)
        }
        services.markScreensSent(Set(pending.map(\.id)))
    }
}
