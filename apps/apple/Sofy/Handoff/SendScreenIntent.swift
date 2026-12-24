import AppIntents
import Foundation
import os
import SofyLog
import SofyCore

private let handoffLog = Logger.sofy("screen-handoff")

// 实时活动（LiveActivityIntent）和操作按钮只有 iPhone 有，Mac 版不编这个动作。
#if os(iOS)
/// 「交给 Sofy」：快捷指令里接在「截屏」后面，再把这条快捷指令放到操作按钮上。在哪个 App 里按一下，那一屏就交给 Sofy。
/// 不打开 Sofy：灵动岛上马上出现她在看（ScreenActivity），截图存进本机收件箱（ScreenInbox）、交给系统在后台传（ScreenUploader），
/// 快捷指令到这里就结束，不等传完。
/// 她回完话，后端推送把回话放到灵动岛上、展开一下，几分钟后收掉。关了实时活动的，回话照常推一条通知。
/// 传不上去（没网、还没登录）那张留在收件箱，下次打开 Sofy 连上再发。快捷指令的「截屏」不进相册，不用删。
struct SendScreenIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "交给 Sofy"
    static let description = IntentDescription("把截图交给 Sofy：她看懂这一屏，把用得着的记下来，回话显示在灵动岛上。接在「截屏」后面，放到操作按钮上最顺手。")

    /// 自动接上一步（「截屏」）的结果，不用他在快捷指令里手动选。
    /// 可以没有：App 截不了别的 App 的屏，单独把「交给 Sofy」放上操作按钮时前面没有截屏这一步，原来会弹出来让他挑一张图，
    /// 后端一次都收不到。没有截图就告诉他去设置里装好的快捷指令（截屏 + 交给 Sofy），装一次就能一按即用。
    @Parameter(title: "截图", supportedContentTypes: [.image], inputConnectionBehavior: .connectToPreviousIntentResult)
    var screenshot: IntentFile?

    /// 想让她做什么：不选就是她自己看场景（账单记账、外文翻译……）；建几条快捷指令各放一种也行。
    @Parameter(title: "用法", default: .auto)
    var ask: HandoffAsk

    static var parameterSummary: some ParameterSummary {
        Summary("把\(\.$screenshot)交给 Sofy，\(\.$ask)")
    }

    init() {}

    @MainActor
    func perform() async throws -> some IntentResult {
        guard let screenshot else { throw HandoffProblem.noScreenshot }
        // 缩图和开灵动岛同时做：缩图不在主线程上，岛上马上出现她在看。
        let data = screenshot.data
        async let shrunk = Self.shrink(data)
        let activity = await ScreenActivity.start()
        guard let photo = await shrunk else {
            await activity?.end()
            throw HandoffProblem.unreadableImage
        }
        do {
            let screen = try ScreenInbox.add(photo)
            try ScreenUploader.shared.send(screen, activity: activity, ask: ask.wire)
        } catch {
            // 存进了收件箱的，下次打开 Sofy 补发。
            handoffLog.error("handoff not sent, keeping for later: \(String(describing: error), privacy: .public)")
            await activity?.end()
            throw HandoffProblem.offline
        }
        // 成功不弹字：灵动岛上已经看得到她在看；关了实时活动的，回话到了会推一条通知。
        return .result()
    }

    /// 缩到长边 1280、压成 JPEG（和对话里发照片一样），在后台线程上做。
    private nonisolated static func shrink(_ data: Data) async -> DraftPhoto? {
        DraftPhoto.make(from: data)
    }
}

/// 快捷指令里给「交给 Sofy」挑的用法。值和后端 client-message.ts 的 SCREEN_ASKS 对上，auto 不发。
enum HandoffAsk: String, AppEnum {
    case auto, spend, translate, explain, remember

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "用法"
    static let caseDisplayRepresentations: [HandoffAsk: DisplayRepresentation] = [
        .auto: "让 Sofy 自己看",
        .spend: "记一笔账",
        .translate: "翻译",
        .explain: "解读一下",
        .remember: "记下来",
    ]

    var wire: String? { self == .auto ? nil : rawValue }
}

/// 交不过去时快捷指令顶上弹出的那一行。
enum HandoffProblem: Error, CustomLocalizedStringResourceConvertible {
    case unreadableImage
    case offline
    case noScreenshot

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .unreadableImage: "这张图 Sofy 打不开"
        case .offline: "现在连不上，打开 Sofy 时再交给她"
        case .noScreenshot: "先装好快捷指令：打开 Sofy，设置里点「操作按钮交给 Sofy」"
        }
    }
}

#endif

#if os(iOS)
/// 不用自己建快捷指令也能在「快捷指令」App 和 Siri 里找到「交给 Sofy」。
struct SofyShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SendScreenIntent(),
            phrases: ["把屏幕交给 \(.applicationName)", "让 \(.applicationName) 看看这个"],
            shortTitle: "交给 Sofy",
            systemImageName: "rectangle.on.rectangle"
        )
    }
}
#endif
