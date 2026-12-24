# 网页版（也是安卓和 Windows 版的界面）

安卓、网页、Windows 共用这一份代码。安卓是这份网页装进 Capacitor，Windows 以后装进 Tauri。iPhone 和 Mac 是 `apps/apple` 的 SwiftUI，不用这里的界面。

## 目录

- 不碰界面的逻辑（接口、连接、对话状态、缓存，卡片和文件怎么算，Sofy 的形象参数）在 `packages/client`，这里用 `@sofy/client/<文件名>` 引用。以后界面换写法，那个包原样留着。
- `src/ui`：界面。`home` 是对话页，`onboarding` 是登录和同意，`cards` 是卡片，`bodies` 是各种消息体（文件、草稿、门、行程……），`sofy` 是 Sofy 的形象，`kit` 是按钮、抽屉这些通用件。
- `src/lab`：单独看 Sofy 形象、卡片、消息体的页面，开发时打开 `/lab.html`。
- `messages/`：给人看的文案。只写 `zh-Hans.json`，其余五种语言照 `packages/i18n/README.md` 翻。
- `capacitor.config.ts`：安卓壳的配置；安卓工程在 `apps/android`。
- `scripts/mock-server.ts`：模拟后端，见下面。

## 本地跑

不指定后端时连本机的 `127.0.0.1:8795`。

- 连本机后端：`apps/api/scripts/dev.sh --sandbox web` 起一个沙盒后端（端口看它的输出），再 `VITE_API_BASE=http://127.0.0.1:<端口> pnpm --filter @sofy/web dev`。
- 连模拟后端：`pnpm --filter @sofy/web mock`（127.0.0.1:8796），再 `VITE_API_BASE=http://127.0.0.1:8796 pnpm --filter @sofy/web dev`。任何邮箱、任何验证码都能登进去，对话里摆好了每一种消息；说带「练」「题」的话回一段练习，带「卡」的回一张卡，`/long` 回一大段，`/fail` 让这条发不出去，`/notify` 推一条主动消息。截图挑毛病用这个，不花钱。

检查：`pnpm --filter @sofy/web typecheck`、`pnpm --filter @sofy/client test`；仓库根目录的 `pnpm check` 都会跑。

## 安卓

要装好 Android SDK（`ANDROID_HOME`）和 JDK 21。

```
pnpm --filter @sofy/web android        # 构建网页，拷进安卓工程
cd apps/android && ./gradlew assembleDebug
```

测试包在 `apps/android/app/build/outputs/apk/debug/app-debug.apk`。

## 上线

`pnpm --filter @sofy/web deploy`：构建后用 wrangler 发到 app.example.com（只有静态文件）。先改 `wrangler.jsonc` 里的域名，再登录 Cloudflare。
