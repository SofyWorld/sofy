import Foundation

/// 装「交给 Sofy」快捷指令（截屏 + 交给 Sofy）：App 截不了别的 App 的屏，得靠快捷指令里的「截屏」把图递过来。
/// 点一下就装进「快捷指令」App，再到 设置 → 操作按钮 里选它。
enum ScreenHandoffSetup {
    /// 快捷指令的安装地址，换成你自己的：在「快捷指令」里做一个「截屏 + 交给 Sofy」，用 iCloud 分享链接，
    /// 或者 `shortcuts sign --mode anyone` 签好名放到自己的网页上（签名绑着你的包名，所以这里不带现成的文件）。
    /// 不能走 shortcuts://import-shortcut?url=…：「快捷指令」只认 icloud.com/shortcuts 的分享链接。
    static let shortcutURL = URL(string: "https://app.example.com/shortcuts/sofy.shortcut")!
}
