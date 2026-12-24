import Foundation
import SofyWire

/// store 要对他说的每一句话（提示条、插进输入框和对话流的字）。store 只说是哪一句，字由 App 照手机语言给（StoreWords），
/// 字表只有 App 那一份（Sofy/Shared/Localizable.xcstrings），包里不放要翻译的字。App 那边一句一个 case 写在 StoreText+Localized.swift。
public enum StoreText: Equatable, Sendable {
    // MARK: 输入框
    case tooManyPhotos
    case tooManyFiles
    case filesNeedConnection
    case fileUnreadable
    case fileTooLarge
    /// 工具箱里点一件东西，插进输入框的写法。
    case toolMention(String)

    // MARK: 对话
    case fileStillUploading
    case fileUploadFailed
    /// 没连上，这句没发出去。
    case lineNotSent
    /// 没连上，点的东西（选项、卡上的键）要再点一次。
    case tapAgain
    case tryAgainLater
    /// Sofy 回到一半断了。
    case replyCut
    case reportOffline
    case reportReceived
    case reportNotSent

    // MARK: 账号
    case switchedToTestAccount
    case signedOutEverywhere
    /// 账号那几个请求没成：后端给了话就说后端的，没给就按是哪个请求说一句。
    case accountRequestFailed(AccountSignIn.Failure, AccountRequest)

    // MARK: 账号插件
    case accountLinked(String)
    case accountLinkFailed(String)

    // MARK: 语音
    case voiceNeedsConnection
    case holdTalkReady
    case holdTalkNeedsPermission
    case holdTalkTooShort
    case holdTalkUnheard

    // MARK: 故事
    case worldNotOpened
    case worldFailed
    /// 实时活动的标题：到了世界里的某个地点。
    case arrived(place: String)
    /// 世界里拿到一件道具时对话里的一行。
    case receivedTool(String)
    /// 主持人在想怎么回你时胶囊里的小动作。
    case hostThinking(WireHost)
    /// 对话里的场景分隔线：地点，时间。
    case worldScene(place: String, moment: String?)

    // MARK: 第一版的卡
    case legacyEventWhenWhere(when: String, location: String)
    case legacyAddToCalendar
    case legacyNoteItem(label: String, text: String)

    /// 账号那几个请求。
    public enum AccountRequest: Sendable {
        case testAccount, signOutEverywhere, deleteAccount, wipeData
    }
}

/// 把 StoreText 换成给人看的字。正式跑是 App 的 `StoreWords.localized`；测试里随便给一份（看是哪一句就够了）。
public struct StoreWords: Sendable {
    private let text: @Sendable (StoreText) -> String

    public init(_ text: @escaping @Sendable (StoreText) -> String) {
        self.text = text
    }

    public func callAsFunction(_ phrase: StoreText) -> String { text(phrase) }
}
