# 客户端逻辑（@sofy/client）

网页、安卓、Windows 共用的、不碰界面的那一层。界面在 `apps/web`，只管画；这里管跟后端说话、对话里的状态、缓存，以及卡片、文件、Sofy 形象这些东西怎么算。

以后界面要是换成别的写法（比如 React Native），只重写界面，这个包原样引用。所以这里：

- 不碰 DOM：`tsconfig` 里没有 DOM 的类型，用了 `document`、`window` 就编不过。浏览器才有的东西（存储、相机、通知）由界面那层传进来。
- 只依赖 `@sofy/protocol` 和 `@sofy/i18n`，不依赖 React。
- 在 Node 里就能测：`pnpm --filter @sofy/client test`。

## 里面有什么

- 跟后端说话：`api`（接口）、`transport`（WebSocket）、`connection`（断了重连、补消息）、`session`（登录状态）、`account`、`device`。
- 对话：`home`（对话页的全部状态：发消息、出字、失败重试、照片和文件）、`feed`（对话记录怎么排、怎么并）、`pacer`（Sofy 的话一个字一个字出来的节奏）、`markdown`（她回话里的段落块）、`ics`（加到日历的文件）、`cache`、`clock`。
- `cards/`：卡片的数据怎么读、怎么折叠、日程和倒数怎么算。
- `bodies/`：文件类型、表格、Markdown 文档、Sofy 排的卡的网页、故事里的门和主持人。
- `sofy/rig`：Sofy 的形象参数，照 `apps/apple` 的 `SofyRig.swift`。

引用时写到文件名：`import { SofyApi } from "@sofy/client/api"`、`import { readCard } from "@sofy/client/cards/model"`。
