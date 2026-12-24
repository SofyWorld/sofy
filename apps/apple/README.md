# Sofy for Apple platforms

SwiftUI, iOS 18+（iOS 26 起用系统玻璃）。工程由 XcodeGen 从 `project.yml` 生成，`.xcodeproj` 不进仓库。

```bash
brew install xcodegen
cd apps/apple && xcodegen generate && open Sofy.xcodeproj
```

## 四个目标（照 project.yml）

- `Sofy`（iPhone）：编 `Sofy/` 全部，加上 `SofyWidgets/` 里小组件的画法（Mac 菜单栏、灵动岛的 App Intent 两边都认）。`CardAssets/obj/` 原样进包，卡片网页按 `obj/<名字>.webp` 取图。
- `SofyWidgets`（桌面、锁屏小组件和灵动岛）：编 `SofyWidgets/`、`Sofy/Shared/`（日志用 SofyLog 包，不依赖 SofyCore），外加 project.yml 里点名的几个 `Design/`、`Character/` 文件和宋体。往这几个文件里加东西，要保证扩展里也编得过。
- `SofyMac`（macOS 26）：编 `SofyMac/`、`Sofy/`（不含 `SofyApp.swift`、`Scan/`、`LiveActivity/`）和 `SofyWidgets/` 的画法，UIKit 的名字在 `SofyMac/UIKitShims.swift` 里接到 AppKit。
- `SofyTests`（macOS 单元测试）：和 `SofyMac` 编同一份共用代码（不含 Mac 的 `@main`、字表、图片、字体和着色器），加上 `SofyTests/`；方案里同时跑 SofyLog、SofyWire、SofyCore 三个包的测试。

改了 Mac 也编的共用代码，自己再编一次 `SofyMac`；往 `#if DEBUG` 里挪了东西，再编一次 Release。

## 签名

把 `project.yml` 里的 `DEVELOPMENT_TEAM` 换成你的团队 ID，`com.example` 换成你自己的包名前缀；后端地址用 `SOFY_API_BASE_URL` 传入，空着就是离线演示。

## 目录

- `Sofy/Character/`：Sofy 本人。`SofyRig` 管参数和逐帧插值，`SofyView` 用 Canvas 画，`SofyClay` 是黏土质感的着色器。
- `Packages/SofyCore/`：本地 Swift 包，首页的数据和逻辑。一块一个 store（对话 `ChatStore`、输入框 `ComposerStore`、主控台 `HubStore`、记忆 `MemoryStore`、工具和连接器 `ToolkitStore`、语音 `VoiceController`、账号 `AccountController`、Sofy Plus `PlusStore`、故事 `WorldStore`、提示 `ToastCenter`、连接 `ConnectionController`），服务端的消息由 `ServerMessageRouter` 分给它们，`HomeStores` 负责组装；还有长连接 `SofyConnection`、账号的请求 `AccountSignIn`、对话流的模型（`FeedItem`、`World`、待发的照片和文件）。不 import SwiftUI、UIKit：怎么动、震不震由界面层定（`StoreMotion`），要说的话只说是哪一句（`StoreText`），系统能力从注入点接进来。测试在包里（`swift test --package-path Packages/SofyCore`）。
- `Sofy/CoreLive/`：App 接给 SofyCore 的那一层：各个注入点的 `.live`（本机缓存、小组件、推送、钱包、麦克风、实时活动）、`StoreText` 的中文、前后台（`HomeStores+App.swift`）、离线演示的内容。
- `Packages/SofyLog/`：本地 Swift 包，日志和代替 `try?` 的帮手，App、小组件、SofyCore 都用。
- `Sofy/Home/`：首页、对话、主控台、故事、按住说话的界面；界面直接拿 SofyCore 里具体的 store（`stores.chat`、`stores.hub`……，首页那一套由 `HomeStores.inApp()` 建）。写小组件摘要的 `WidgetPublisher`：今天页最前面的卡由 `WidgetCardStage` 用同一个 `ThingCardView` 画成图交给小组件。
- `Sofy/Design/`：设计系统（颜色、字、间距、玻璃、动效）、卡片（`CardKit`、`PageCard`、`EventCard`、`Charts`）、黏土物件渲染（`Goop*`）、骨架图标 `SofyGlyph`。
- `Packages/SofyWire/`：本地 Swift 包，和后端之间传的消息。`SofyProtocol.generated.swift` 由 `pnpm gen` 从 `packages/protocol/schema` 生成，不手改；`WireSupport.swift` 是生成不了的几处手写解法；测试是样本对照（`ProtocolSamplesTests`）。类型都是 public，用的文件 `import SofyWire`。
- `Sofy/Network/`：`SofyProtocol.swift` 是 App 自己的协议便利写法（要翻译的字、类型色），苹果和谷歌登录的窗口、推送、收费、语音（现在用手机自带的声音念）。
- `Sofy/Onboarding/` 登录、同意、引导、权限；`Sofy/Scan/` 拍照识别（只有 iPhone）；`Sofy/Files/` 文件阅读；`Sofy/Cards/` 卡片点开的唯一一处判断。
- `Sofy/Shared/`：App 和小组件共用的代码（小组件摘要、注意力记录、实时活动）。
- `SofyWidgets/Stills/`：打进小组件的 Sofy 静止图（空着时坐在那里的她）。卡面不打包，App 运行时画好放进 App Group。
- `SofyTests/`：App 接给 SofyCore 那一层的测试，在 Mac 上跑，不开模拟器：`xcodebuild test -project Sofy.xcodeproj -scheme SofyTests -destination 'platform=macOS' -derivedDataPath build/DerivedData`。测试包不挂宿主 App，自己编一份和 Mac 版一样的共用代码。这个方案同时跑各个本地包自己的测试（SofyCore 的 store 测试、SofyWire 的样本对照、SofyLog）。

## 调试用的启动参数

| 参数 | 做什么 |
|---|---|
| `-offline`、`-api <地址>` | 不连后端；连指定的后端（调试包默认连本机 `127.0.0.1:8795`） |
| `-cardLab [后端地址]`，`-cardLabPage 1…11` | 卡片样张页 |
| `-clayLab`、`-avatarLab`、`-deskLab [文件]` | 黏土物件、头像、主控台方块的对比页 |
| `-shapeLab [big / icon / eyes / compare / cast]` | 形状对比页 |
| `-exportIcon <路径>` | 导出 App 图标 |
| `-onboarding`、`-introLab`、`-introStep`、`-noSplash`、`-autoTestLogin` | 登录、同意、引导页的截图和自测 |
| `-emptyHub`、`-demo…`、`-fakeTranscript`、`-requestPush`、`-frameMeter` | 截图用的空态和演示、模拟器里的语音、推送权限、掉帧计 |

App 图标由代码导出：`xcrun simctl launch <device> com.example.sofy -exportIcon <app 容器 tmp 目录>/AppIcon.png`，再拷到 `Sofy/Assets.xcassets/AppIcon.appiconset/`。
