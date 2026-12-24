# @sofy/memory

Sofy 本体（现实这一半）的记忆。

纯 TypeScript，不依赖 Cloudflare：存储只认 Agent 的 `this.sql` 这个形状，模型和嵌入都由调用方传入。测试在 Node 里用 `node:sqlite` 跑，不需要模拟器。

```bash
pnpm --filter @sofy/memory test
pnpm --filter @sofy/memory typecheck
```

## 接进 SofyAgent

已经接好，代码在 `apps/api/src/sofy-agent.ts` 的"记忆"一节和 `apps/api/src/memory-adapters.ts`。接入方式：

1. **建实例**：`onStart` 里 `this.memory = new Memory(this.sql)`，再调一次 `memory.migrateLegacy(new Date())` 把旧的 `memory` 表转过来。
2. **记下他说的话**：每写一条 `user` 类型的 feed，调 `memory.segments.indexUtterance(seq, at, text, fromChoice)`。
3. **排收尾**：每收到他一句话，用 `segmentCloseAt(now, timezone)` 算出这段对话的收尾时间，重排一个定时任务；到点时从 feed 里读出 `memory.segments.lastSeqTo()` 之后的全部条目，转成 `TranscriptLine[]`，调 `extractSegment(..., { final: true })`。当前段他说的话超过 `INCREMENTAL_EXTRACTION_TURNS` 句时，先调一次 `final: false` 做增量提取。他说"这段别记"时模型调 `pause_memory`，收尾时自动只留占位。
4. **夜间整理**：每天本地凌晨 4 点左右调 `runNightly`，返回的 `note` 在他第二天第一次打开时作为一行小字出现。
5. **每轮上下文**：回话前调 `buildTurnContext`。`portrait` 接在人设后面，`recentSegments` 接在当前段原文前面，`dynamic` 放在最后、紧挨他这句话。新会话开始时传 `newSession: true`，换一份画像快照；会话中途不换，保住前缀缓存。回复写进 feed 后调 `recordReplyContext(memory, seq, context.used)`。
6. **工具**：`MEMORY_TOOLS` 由 SofyAgent 每轮拼进 Sofy 的工具列表，调用由 `executeMemory` 交给 `runMemoryTool`；返回的 `note` 在对话里出一行小字，抛出的 `MemoryInputError` 写成「没做成：…」交回给模型。
7. **意图到点**：用 `memory.intents.nextFireAt()` 排定时任务，到点调 `memory.intents.tick(now)`。接了推送之后，`armed` 的意图在 `canReachOut` 允许时可以直接生成一条短消息推给他。
8. **模型**：`JsonModel` 让模型调用一个工具交回 JSON（工具名和参数格式都在请求里）。Opus 5.5 和 DeepSeek 的思考模式都不支持强制调用工具，所以靠提示词要求，没调用就再催一次。提取和整理用 `MEMORY_MODEL`。
9. **嵌入**：`Embedder` 用 Workers AI 的多语言嵌入模型实现，传给上面几个函数；不传就只走全文和人名两条检索道。

## 已验证的

- 本地 `wrangler dev` 里 Durable Object 的 SQLite 支持 FTS5，中文按字切分检索可用；Workers AI 的 bge-m3 能算出向量。
- 记忆的各个写入都是同步 SQL，在 Durable Object 里是单线程执行；模型调用期间他又说了话，新消息会进下一段，不会丢。

## 评测

`runScenario` 按"生活剧本"喂对话、整理、遗忘，然后在指定时刻检查记忆层送到 Sofy 眼前的内容。`src/scenarios/job-hunt.ts` 是示例剧本，用假模型在单测里跑。
