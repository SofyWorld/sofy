# Sofy

Sofy 是一个会记事、会主动找你的个人 agent。它记得你在追的事，替你留意外面的消息，把值得看的整理成卡片，在合适的时候提醒你。

这个仓库是 Sofy 的产品代码。

## 目录

| 目录 | 是什么 |
|---|---|
| `apps/apple` | iPhone、Mac 和小组件，SwiftUI |
| `apps/api` | 后端，Cloudflare Workers 加 Agents SDK |
| `apps/web` | 网页版，也是安卓和 Windows 版的界面，React 加 TypeScript |
| `apps/android`、`apps/windows`、`apps/wear` | 安卓壳（Capacitor）、Windows 壳（Tauri）、手表 |
| `packages/protocol` | 前后端之间的消息格式，TypeScript 和 Swift 都从它生成 |
| `packages/memory`、`packages/world`、`packages/client`、`packages/i18n`、`packages/sql` | 记忆、故事世界、客户端逻辑、多语言、SQL 小工具 |

## 先跑起来

要 Node 24 和 pnpm 10。

```bash
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # 填 DEEPSEEK_API_KEY 和 AUTH_SECRET
pnpm dev:api                                       # 后端，127.0.0.1:8795
pnpm --filter @sofy/web dev                        # 网页版，默认连上面这个后端
```

不想配模型，可以先用模拟后端看界面，见 `apps/web/README.md`。iPhone 版见 `apps/apple/README.md`。

`pnpm check` 跑类型检查、测试、多语言检查和防泄露检查。

## 自己部署要改的地方

- `example.com`：全仓库都是占位域名，换成你自己的。
- `YOUR_TEAM_ID`、`com.example`：换成你的苹果团队 ID 和包名前缀。
- `apps/api/wrangler.jsonc`：D1 编号、语音服务、登录用的客户端 ID。
- 会员：商品编号、价格和每档额度都是示例值，换成你自己在 App Store 建的商品和你定的额度。
- 发屏幕给 Sofy 的快捷指令：仓库里只有占位地址，要自己做一条、放到你的域名下。
- `apps/web` 构建时传 `VITE_API_BASE`、`VITE_APPLE_SERVICES_ID`、`VITE_GOOGLE_WEB_CLIENT_ID`。

## 许可证

代码按 [GNU AGPL v3.0](LICENSE) 开源：可以用、改、分发，但改过的版本，包括只作为网络服务提供的，都要按同样的许可证公开源码。

「Sofy」这个名字和 Sofy 的形象不在授权范围内。你发布自己的版本时，请换掉名字、图标和角色形象。

Copyright (C) 2026 Sofy contributors

## 第三方

字体、语音模型和数据的来源与许可证见 `THIRD_PARTY_NOTICES.md`。
