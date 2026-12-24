# Sofy API

Cloudflare Workers 加 Agents SDK。每个用户一个 `SofyAgent`（Durable Object），对话流存在它自己的 SQLite 里。
App 和它之间的消息格式定义在 `packages/protocol/schema/protocol.schema.json`。

## 本地跑

```bash
cp apps/api/.dev.vars.example apps/api/.dev.vars   # 填 DEEPSEEK_API_KEY 和 AUTH_SECRET
pnpm install
pnpm dev:api                                       # http://127.0.0.1:8795
```

iOS 模拟器的调试构建默认连 `http://127.0.0.1:8795`。启动参数 `-api <地址>` 换地址，`-offline` 只跑本地模拟。

## 部署

1. 把 `wrangler.jsonc` 里的 `example.com` 换成你的域名，`YOUR_D1_DATABASE_ID` 换成你建的 D1（词典数据用 `scripts/reference/build.mjs` 生成后导入）。
2. 用 `wrangler secret put` 配密钥。必需的是 `DEEPSEEK_API_KEY` 和 `AUTH_SECRET`，其余可选的（推送、App Store、看板口令这些）见 `src/env.d.ts`。
3. `pnpm --filter @sofy/api run deploy`。

推送用 `APNS_KEY`（.p8 全文）、`APNS_KEY_ID`、`APNS_TEAM_ID`，没配就不发推送。

## DeepSeek 花费看板

`https://api.example.com/admin/spend`，第一次打开填 `ADMIN_TOKEN`。每次调 DeepSeek 都按小时、种类、用户、
模型记进全局的 `SpendLedger`（`src/durable/spend.ts`、`src/domains/billing/spend-book.ts`），每 10 分钟查一次余额。余额低于 ¥20
（`SPEND_ALERT_BALANCE_CNY`）、一天花超 ¥30（`SPEND_ALERT_DAILY_CNY`）、一小时突然花很多、余额掉的比记上的多 ¥5 以上，各提醒一次；
`SPEND_ALERT_USER` 设成你的账号 ID 就同时推到你手机上。
记在哪一种也就定了扣谁的钱（`categoryOf`）：card、表情这些是他发起的，扣他的用量；计划、编一期、提前写报告（prewrite）这些是 Sofy 主动做的，
扣 Sofy 主动的钱。后台一件事要调好几次模型（编一期：挑一次、每张卡各写一次），用 `jobMeter` 记在同一种上，trace 合成一条，预算按整件事估。

## 换模型

`wrangler.jsonc` 里的 `SOFY_MODEL`（还有 `HOST_MODEL`、`MEMORY_MODEL`），格式是"服务商:模型名"。线上一律 `deepseek:deepseek-flash`，不用 v4-pro。
服务商登记在 `src/platform/llm.ts`，对应的 key 放进 `.dev.vars`。DeepSeek 只认 `deepseek-flash`；其他服务商走 OpenAI 兼容接口。
临时换模型不用改配置，起一个自己的沙盒：`apps/api/scripts/dev.sh --sandbox <名字> --var SOFY_MODEL:服务商:模型名`。

开发时不想花钱，可以用本机的 OpenAI 兼容服务：`local:模型名`，默认连 Ollama（`http://127.0.0.1:11434/v1`），
别的地址用 `LOCAL_LLM_BASE_URL` 指定。临时切换不用改配置：

```bash
apps/api/scripts/dev.sh --sandbox <名字> --var SOFY_MODEL:local:qwen3 --var LOCAL_LLM_BASE_URL:http://127.0.0.1:1234/v1
```

## Sofy 能做的事

工具在 `src/tools/`，按模块放，说明、参数校验和执行都在模块里，注册表是 `src/domains/tools/index.ts` 的 `REALITY_TOOLS`；记忆工具来自 `@sofy/memory`，由 SofyAgent 的 `executeMemory` 交给 `runMemoryTool`。每轮回复最多来回调用 4 次工具。
系统提示（`src/domains/conversation/persona.ts`）是人设加记忆画像，一段对话内不变；几点了、未到点的提醒、这一轮相关的记忆放在他最后一句话前面。

## 记忆

记忆在 `packages/memory`，表都在 SofyAgent 自己的 SQLite 里，以 `memory_` 开头。SofyAgent 里接了这些：

- 他每说一句话，记一份副本；空闲 30 分钟或跨过本地凌晨 4 点，这段对话收尾，交给 `MEMORY_MODEL` 提取。一段超过 30 句时中途先提取一次。
- 每天本地凌晨 4:05 夜间整理，有改动就在对话里留一行小字。
- 记忆工具（`remember`、`forget`、`recall`、`pause_memory`、`handled_intent`）由 `@sofy/memory` 提供。
- 语义检索用 Workers AI 的 `@cf/baai/bge-m3`，本地开发时也连线上的 Workers AI（要登录 wrangler）。嵌入出错时只走全文检索，不影响回话。

本地验证不想等 30 分钟，可以把收尾时间调短：

```bash
apps/api/scripts/dev.sh --sandbox <名字> --var MEMORY_IDLE_SECONDS:20
```

## 改协议

改 `packages/protocol/schema/protocol.schema.json`，跑 `pnpm gen`：TypeScript 类型和 App 的 Swift 类型
（本地 Swift 包 SofyWire：`apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift`）一起生成，Swift 那边的类型名和宽松解法写在 schema 的 `x-swift` 注解里。
新的消息、条目、卡片零件要在 `packages/protocol/samples` 补样本，`pnpm --filter @sofy/protocol test` 和 SofyWire 的 `ProtocolSamplesTests`（`swift test --package-path apps/apple/Packages/SofyWire`）各解一遍。

## 世界

世界系统（题材、种子表、Skill、主持人的提示词和工具）在 `packages/world`，纯 TypeScript，`pnpm --filter @sofy/world test` 跑测试。
- 每个世界一个 `WorldAgent`（`src/durable/world-agent.ts`），客户端进世界时另开一条 WebSocket：`/worlds/<id>/connect`，只有成员能连。
- 开世界、接受邀请、回到现实都经过 Sofy（`open_world`、`accept_invite`、`returned`），世界开始生成后 Sofy 回 `world_opened`。
- 主持人（含开世界和导演）用 `HOST_MODEL`，Sofy 日常对话用 `SOFY_MODEL`，线上都是 DeepSeek。临时换模型起自己的沙盒：`apps/api/scripts/dev.sh --sandbox <名字> --var HOST_MODEL:服务商:模型名`。
- 改了 `packages/world/skills/` 里的 Skill 原文后跑 `pnpm --filter @sofy/world gen`。

## 主动找他

代码在 `src/domains/proactive/proactive.ts`（线头、待办、作息、计划的提示词、克制）和 `SofyAgent` 里的「线头和日程」一节。
`POST /admin/plan?user=<id>`（带 x-admin-token）让这个人的 Sofy 马上重想一遍，返回想完的线头和待办；`/admin/snapshot` 里也有。
正式版用户（从 App Store 正式版连上过的号）只回几条、看不到内容，见下面「管理口能看什么」。

## 零成本回放（提速的尺子）

回放名单上的号（`wrangler.jsonc` 的 `REPLAY_ACCOUNTS`）每次模型调用的输入和输出原样留 14 天（`src/domains/ops/replay.ts`），在他自己的 SofyAgent 里算数用。
`GET /admin/replay-metrics?user=<id>&days=7`（带 x-admin-token，只读）在实例里算好只交数字（`src/domains/ops/replay-metrics.ts` 的 `replayReport`）：首字拆解、开口前调工具的比例、思考 token、查资料占比、前缀稳定（预期缓存命中，首轮没命中最多的几次只给从第几段第几个字开始不一样）、卡参数长度、每种调用每天花多少。
`GET /admin/replay?user=<id>&days=7` 还能拉原文，只对测试包的号开。

## 管理口能看什么

能看到用户内容的口只对测试包的号开：测试号、审核号，和只在 TestFlight、调试包上连过的号（老包 hello 里不报 `client.channel`，也算测试包）。
一个号只要有一次从 App Store 正式版连上（`channel: "appstore"`），他的 SofyAgent 就永久记成正式版用户（`appStoreSince`，清空数据也带着），下面这些对它回 403「正式版用户的内容不能看」或者只回个数：
`/admin/snapshot`、`/admin/replay`（原文）、`/admin/spend/chat`、`/admin/damaged-cards`、`/admin/restore-card`、`/admin/plan`（只回几条）、`/admin/traces`（去掉主动开口的理由、后台搜的词）、看板上「想要」的原话（只算进个数）。
只有数字的照旧对所有号开：花费、回话速度、崩溃和卡顿、模型错误、告警、开关、审计、`/admin/replay-metrics`。新加的口照这条来（规矩写在 `src/routes/admin.ts` 开头）。

编一期走流水线（`src/domains/edition/edition-pipeline.ts`）：代码出候选（主控台上今明两天的事、替他留意的事一天半里查到的每一条，给过他的不要，一件事最多三条，留一个探索位）→ 模型挑一次（中等思考）→ 挑中的每张卡并行单独写（低思考，卡上一定带原文的图）→ 代码排。兴趣强弱由 `src/domains/edition/interest-score.ts` 按反馈算（Beta 后验，半衰期 14 天），「已经给过他」的账在 `src/domains/edition/given.ts`（同一篇原文 30 天内不再端上来，这一周讲过的东西再出现时打折、挑的时候标着）。看出来的兴趣反馈一直差（两张刚划掉，或十来张没反应）由代码收掉（`shouldRetire`），他说过的不收。
卡的报告在后台提前写（走 `proactive-budget.ts` 的 report，记成 prewrite）：一期编好，最多写两篇完整版，头一张加上按兴趣后验他最可能点开的一张（`prewritePicks`，试用只写头一张）；计划放上主控台的卡、对话里递出带 key 的卡马上写。没提前写的被点开时现写，材料够就不再补、不开思考，边写边推（`card_report` 带 `delta`、`offset`）。

验卡面：`POST /admin/test-card`（带 x-admin-token，body 是一张 show_card 的参数，比如 `{"title":"…","layout":{"t":"news","kind":"study","slots":{…}}}`）
往测试号的近期放一张卡，和 Sofy 在后台写卡走同一条路（校验、取真东西的图），返回放进去的卡。模拟器里登测试号看，不花模型的钱。

