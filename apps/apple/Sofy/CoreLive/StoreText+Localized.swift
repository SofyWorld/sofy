import Foundation
import SofyCore
import SofyWire

// SofyCore 里的 store 只说是哪一句（StoreText），给人看的字在这里，进 App 的字表（Sofy/Shared/Localizable.xcstrings）。
// 这些句子原来写在各个 store 里，搬过来时原文和说明都没改，字表里的译文照旧对得上。

extension StoreWords {
    /// App 用的那份：照手机语言。
    static let localized = StoreWords { $0.localized }
}

extension StoreText {
    var localized: String {
        switch self {
        case .tooManyPhotos: String(localized: "一次最多发 4 张")
        case .tooManyFiles: String(localized: "一次最多发 4 个文件")
        case .filesNeedConnection: String(localized: "没连上 Sofy，文件发不了")
        case .fileUnreadable: String(localized: "这个文件读不出来")
        case .fileTooLarge: String(localized: "文件太大了，最多 20MB")
        case .toolMention(let title): String(localized: "「\(title)」", comment: "工具箱里点一件东西，插进输入框的写法：把道具名括起来")

        case .fileStillUploading: String(localized: "文件还在传，等一下")
        case .fileUploadFailed: String(localized: "有个文件没传上去，拿掉再发")
        case .lineNotSent: String(localized: "没连上，这句没发出去")
        case .tapAgain: String(localized: "没连上，再点一次试试")
        case .tryAgainLater: String(localized: "没连上，等会儿再试")
        case .replyCut: String(localized: "Sofy 这句没说完，可以再问一次")
        case .reportOffline: String(localized: "现在连不上，等会儿再试")
        case .reportReceived: String(localized: "收到了，我们会尽快看")
        case .reportNotSent: String(localized: "没发出去，等会儿再试")

        case .switchedToTestAccount: String(localized: "已切到测试号")
        case .signedOutEverywhere: String(localized: "别的设备都退出了，这台照常用", comment: "退出所有设备成功后的提示")
        case .accountRequestFailed(let failure, let request): failure.message ?? request.fallback

        case .accountLinked(let title): String(localized: "连上了\(title)", comment: "提示：登录授权一个账号插件成功，title 是插件名，比如 Notion")
        case .accountLinkFailed(let title): String(localized: "\(title)没连上，再试一次", comment: "提示：登录授权一个账号插件失败，title 是插件名")

        case .voiceNeedsConnection: String(localized: "语音要连着 Sofy 才能用")
        case .holdTalkReady: String(localized: "好了，按住说话")
        case .holdTalkNeedsPermission: String(localized: "要在设置里允许麦克风和语音识别，才能发语音")
        case .holdTalkTooShort: String(localized: "说话时间太短")
        case .holdTalkUnheard: String(localized: "没听清，再说一遍")

        case .worldNotOpened: String(localized: "没连上 Sofy，故事没打开")
        case .worldFailed: String(localized: "这个世界没能打开")
        case .arrived(let place): String(localized: "带你到了\(place)", comment: "实时活动标题：到了世界里的某个地点")
        case .receivedTool(let title): String(localized: "收下了\(title)", comment: "世界里拿到一件道具时对话里的一行")
        case .hostThinking(let host): HostCharacter(wire: host).thinking
        case .worldScene(let place, let moment):
            moment.map { String(localized: "\(place)，\($0)", comment: "对话里的场景分隔线：地点，时间") } ?? place

        case .legacyEventWhenWhere(let when, let location): String(localized: "\(when)，\(location)", comment: "日程卡详情：时间，地点")
        case .legacyAddToCalendar: String(localized: "放进日历")
        case .legacyNoteItem(let label, let text): String(localized: "\(label)：\(text)", comment: "整理卡列表一项：短名目：内容")
        }
    }
}

private extension StoreText.AccountRequest {
    /// 后端没给话（或者是网络以外说不清的错）时说的那句。
    var fallback: String {
        switch self {
        case .testAccount: String(localized: "没成功，等会儿再试")
        case .signOutEverywhere: String(localized: "没退出成，等会儿再试", comment: "退出所有设备失败的提示")
        case .deleteAccount: String(localized: "没删掉，等会儿再试")
        case .wipeData: String(localized: "没清掉，等会儿再试")
        }
    }
}

extension PlusNotice {
    /// 首页顶上 Sofy 胶囊展开说的那一句。
    var text: String {
        switch self {
        case .trialRunningLow: String(localized: "试用快用完了，想接着用可以订阅", comment: "首页顶上 Sofy 胶囊展开说的一句，试用额度剩两成时说一次")
        case .quotaRunningLow: String(localized: "这个月的用量快用完了", comment: "首页顶上 Sofy 胶囊展开说的一句，订阅用户这个月剩一成时说一次")
        }
    }
}

extension ChatStore.ReportReason {
    /// 举报页上显示的原因。
    var title: String {
        switch self {
        case .inaccurate: String(localized: "report.reason.inaccurate", defaultValue: "不准确", comment: "举报原因：回答不准确")
        case .offensive: String(localized: "report.reason.offensive", defaultValue: "冒犯", comment: "举报原因：内容冒犯人")
        case .dangerous: String(localized: "report.reason.dangerous", defaultValue: "危险", comment: "举报原因：内容有危险")
        case .other: String(localized: "report.reason.other", defaultValue: "别的", comment: "举报原因：其他")
        }
    }
}

extension SofyMood {
    /// store 说的样子换成角色的表情。
    init(_ cue: MoodCue) {
        switch cue {
        case .idle: self = .idle
        case .listen: self = .listen
        case .think: self = .think
        case .speak: self = .speak
        case .happy: self = .happy
        }
    }
}
