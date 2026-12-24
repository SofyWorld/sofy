import Foundation
import SofyCore
import SofyLog
import SofyWire
import WidgetKit
import os

private let liveLog = Logger.sofy("store")

// SofyCore 的 store 碰到的外面，正式跑时接的都是这台设备上的真东西：本机缓存、小组件、本机提醒、推送、账号页、钱包、
// 麦克风和语音识别、实时活动、文件。测试换成假的（SofyCoreTests 的 Fakes.swift）。

extension HomeStores.Outside {
    /// App 用的那一套。demo：离线演示（没连后端）时各个 store 摆的。
    @MainActor static func live(demo: OfflineDemo) -> HomeStores.Outside {
        HomeStores.Outside(services: .live, motion: .live, device: .live, account: .live, wallet: .live, voice: .live,
                           worldActivity: .live, files: .live, demo: demo)
    }
}

extension StoreServices {
    static var live: StoreServices {
        StoreServices(
            defaults: .standard,
            words: .localized,
            loadFeed: { FeedCache.load(account: $0) },
            saveFeed: { FeedCache.save($0, account: $1) },
            clearFeed: { FeedCache.clear(account: $0) },
            keepHubFrame: { HubCache.keep($0, account: $1) },
            loadHubFrames: { HubCache.load(account: $0) },
            clearHub: { HubCache.clear(account: $0) },
            syncNudge: { LocalNudges.sync($0) },
            clearNudges: { LocalNudges.removeAll() },
            noteWidgetChat: { WidgetStore.updateAttention { $0.chatted(at: .now) } },
            // 后台还在传的那几张（刚按完就打开了 App）先不补发，传不成的过一会儿也会落到这里。
            pendingScreens: {
                ScreenInbox.pending().filter { !ScreenUploads.inFlight($0.id) }.compactMap { screen in
                    DraftPhoto(jpeg: screen.jpeg, width: screen.width, height: screen.height).map { PendingScreen(id: screen.id, photo: $0) }
                }
            },
            markScreensSent: { ids in ScreenInbox.remove(ids: ids) },
            widgetAttention: {
                let configurations = await liveLog.attempt("read widget configurations") { try await WidgetCenter.shared.currentConfigurations() }
                let placed = configurations?.contains { $0.kind == WidgetStore.Kind.now } ?? false
                let cards = WidgetStore.read().map { WidgetStore.attention().report(snapshot: $0, now: .now) } ?? []
                return (placed, cards)
            }
        )
    }
}

extension ToolkitStore.Device {
    @MainActor static var live: ToolkitStore.Device {
        ToolkitStore.Device(run: { await DeviceTools.run($0) },
                            context: { await PhoneContext.current() },
                            afterContext: { await PhoneHealth.syncIfNeeded() },
                            afterSplash: { await LaunchCoordinator.shared.afterSplash() },
                            openAccountLink: { await AccountLink.open($0) })
    }
}

extension AccountController.Environment {
    @MainActor static var live: AccountController.Environment {
        AccountController.Environment(signedOut: { AccountGate.shared.signedOut() },
                                      dataWiped: { AccountGate.shared.dataWiped() },
                                      eraseLocalData: { LocalUserData.erase() },
                                      forgetLocalProfile: { UserAvatarStore.shared.forget() },
                                      pushToken: { PushRegistration.shared.token },
                                      lastPushToken: { PushRegistration.shared.lastToken },
                                      pushEnvironment: { PushRegistration.environment },
                                      currentAccount: { SofyAccount.currentId },
                                      applyProfile: { profile in Task { await UserAvatarStore.shared.apply(profile) } })
    }
}

extension PlusStore.WalletSource {
    @MainActor static var live: PlusStore.WalletSource {
        PlusStore.WalletSource(current: { Billing.shared.walletIsFresh ? Billing.shared.wallet : nil },
                               refresh: { await Billing.shared.refreshWallet() },
                               accountChanged: { Billing.shared.accountChanged() },
                               reachedOut: {
                                   await Billing.shared.refreshRecap()
                                   return Billing.shared.recap?.reachedOut
                               })
    }
}

extension ComposerStore.Files {
    @MainActor static var live: ComposerStore.Files {
        ComposerStore.Files(maxBytes: FileTransfer.maxBytes,
                            importCopy: { try FileTransfer.importCopy(of: $0) },
                            upload: { try await FileTransfer.upload($0, name: $1) })
    }
}

extension VoiceController.Hardware {
    @MainActor static var live: VoiceController.Hardware {
        VoiceController.Hardware(conversation: { VoiceSession() },
                                 recorder: { HoldToTalk() },
                                 recorderAuthorized: { HoldToTalk.authorized },
                                 requestRecorderAuthorization: { await HoldToTalk.requestAuthorization() },
                                 pruneNotes: { VoiceNotes.prune() },
                                 shortest: HoldToTalk.minDuration,
                                 longest: HoldToTalk.maxDuration)
    }
}

extension VoiceSession: VoiceConversation {}
extension HoldToTalk: HoldTalkRecording {}

extension WorldStore.Activity {
    /// 灵动岛和锁屏上的实时活动（Mac 上 LiveActivityController 什么都不做）。
    @MainActor static var live: WorldStore.Activity {
        let controller = LiveActivityController()
        return WorldStore.Activity(
            start: { world, state in
                controller.start(companion: world.character.companion, worldName: world.name, state: .init(state))
            },
            update: { state, alert in controller.update(.init(state), alert: alert) },
            end: { controller.end() }
        )
    }
}

private extension SofyActivityAttributes.ContentState {
    init(_ state: WorldStore.Activity.State) {
        self.init(mood: SofyMood(state.mood), headline: state.headline, symbol: state.symbol, place: state.place)
    }
}
