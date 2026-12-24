import { Agent, getAgentByName, type Connection, type WSMessage } from "agents";
import type { Choice, FeedBody, FeedItem, WorldServerMessage, WorldSummary } from "@sofy/protocol";
import {
  buildDirectorRequest,
  buildDirectorSystemPrompt,
  buildGenesisRequest,
  buildGenesisSystemPrompt,
  drawSeeds,
  GenesisError,
  getGenre,
  HOST_KICKOFF,
  HOST_RETURN_KICKOFF,
  HOST_TOOLS,
  HostToolError,
  parseDesign,
  parseWorldSkeleton,
  runHostTool,
  seedsUsed,
  SUBMIT_DESIGN_TOOL,
  SUBMIT_WORLD_TOOL,
  type EpisodeDesign,
  type Genre,
  type HostEffect,
  type WorldSession,
} from "@sofy/world";
import { parseClientMessage } from "../domains/conversation/client-message.ts";
import { FeedStore } from "../domains/conversation/feed.ts";
import { ModelRequestError, ModelUnavailableError, requestToolCall, streamChat, type ChatMessage, type StreamEvent } from "../platform/llm.ts";
import { ERASE_DELAY_SECONDS } from "./erase.ts";
import { runMigrations } from "@sofy/sql";
import { storageDb } from "../platform/migrations.ts";
import { WORLD_AGENT_MIGRATIONS } from "./schemas.ts";
import { accountMeter } from "./spend-gate.ts";
import { log } from "../platform/log.ts";
import { EMPTY_SCENARIO, genreOf, guessGenre, hostContext, hostView, worldView, type CreateWorldInput, type JourneyReport, type WorldDoc } from "../domains/world/world-doc.ts";

export type { CreateWorldInput, JourneyReport };

/** 喂给主持人的最近对话条数。更早的靠 GM 笔记。 */
const CONTEXT_ITEMS = 50;
/** 主持人一回合里最多来回调用几次工具。 */
const MAX_TOOL_ROUNDS = 6;
/** 一集计划的回合数。为现实而去的短一点。 */
const TARGET_TURNS = { fun: 14, reality: 10 } as const;
/** 胶囊动态显示几秒。 */
const ACTIVITY_SECONDS = { status: 3, event: 4, place: 3 } as const;

/**
 * 一个世界。世界的设定、状态、角色、故事进度和完整的对话记录都存在这里，一直自动保存。
 * 第一版单人，但数据按多人存：成员列表、每人一个角色。
 */
export class WorldAgent extends Agent<Env> {
  /** 世界里的模型调用算在世界主人头上：照他的额度和硬上限拦，扣他的钱包（见 spend-gate.ts）。 */
  private meterFor(ownerId: string) {
    return accountMeter(this.env, "world", ownerId, (promise) => this.ctx.waitUntil(promise));
  }

  private feedStore?: FeedStore;
  /** 主持人的回合按顺序一个个跑，不并发调用模型。 */
  private turnQueue: Promise<void> = Promise.resolve();

  private get feed(): FeedStore {
    this.feedStore ??= new FeedStore(this.sql.bind(this));
    return this.feedStore;
  }

  onStart() {
    // 表都由迁移建（schemas.ts 的 WORLD_AGENT_MIGRATIONS）：doc 和对话流。
    runMigrations(storageDb(this.ctx.storage), WORLD_AGENT_MIGRATIONS);
  }

  shouldSendProtocolMessages() {
    return false;
  }

  // MARK: 存取

  private load(): WorldDoc | undefined {
    const [row] = this.sql<{ value: string }>`SELECT value FROM doc WHERE key = 'world'`;
    return row ? (JSON.parse(row.value) as WorldDoc) : undefined;
  }

  private save(doc: WorldDoc) {
    doc.updatedAt = new Date().toISOString();
    this.sql`INSERT INTO doc (key, value) VALUES ('world', ${JSON.stringify(doc)})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  }

  // MARK: 给 Sofy 和 Worker 调用的方法

  /** 开一个新世界：先存下"正在生成"，再在后台跑导演和开世界。返回这次用掉的种子。 */
  async create(input: CreateWorldInput): Promise<{ seedsUsed: string[] }> {
    if (this.load()) throw new Error("这个世界已经存在");
    const genre = input.genreId ? (getGenre(input.genreId) ?? guessGenre(input.wish)) : guessGenre(input.wish);
    const preset = input.presetTitle ? genre.presetScenarios.find((candidate) => candidate.title === input.presetTitle) : undefined;
    const seeds = drawSeeds(genre.seeds, new Set(input.seenSeeds));
    const now = new Date().toISOString();
    const doc: WorldDoc = {
      id: input.worldId,
      ownerId: input.ownerId,
      members: [input.ownerId],
      status: "creating",
      genreId: genre.id,
      ...(preset ? { presetTitle: preset.title } : {}),
      scenario: { ...EMPTY_SCENARIO, title: preset?.title ?? genre.name, logline: preset?.description ?? genre.description },
      state: { scene: genre.worldSetting.defaultLocation, time: { day: 1, period: "morning", label: "" }, notes: [] },
      characters: {},
      episode: { index: 1, title: "第一集", phase: "setup", purpose: input.purpose, turns: 0, targetTurns: TARGET_TURNS[input.purpose], startedAt: now },
      createdAt: now,
      updatedAt: now,
      visitStartedAt: now,
    };
    this.save(doc);
    this.enqueue(() => this.genesis(input, genre, seeds, preset));
    return { seedsUsed: seedsUsed(seeds) };
  }

  /**
   * 主人清空数据或删号：拆掉这个世界（状态、故事、对话记录都清掉）。别人的世界不动。
   * destroy 会结束实例本身，和 SofyAgent 一样隔几秒再做，免得抢在这次 RPC 回完之前把调用方断掉。
   */
  async eraseFor(ownerId: string): Promise<void> {
    const doc = this.load();
    if (doc && doc.ownerId !== ownerId) return;
    await this.schedule(ERASE_DELAY_SECONDS, "destroySelf");
  }

  async destroySelf(): Promise<void> {
    await this.destroy();
  }

  isMember(userId: string): boolean {
    return this.load()?.members.includes(userId) ?? false;
  }

  summary(): WorldSummary | undefined {
    const doc = this.load();
    if (!doc) return undefined;
    const genre = genreOf(doc);
    const character = doc.characters[doc.ownerId];
    return {
      id: doc.id,
      title: doc.scenario.title,
      logline: doc.scenario.logline,
      genreName: genre.name,
      host: hostView(genre),
      ...(character ? { characterName: character.name } : {}),
      scene: doc.state.scene,
      episodeIndex: doc.episode.index,
      phase: doc.episode.phase,
      lastVisitedAt: doc.visitStartedAt,
    };
  }

  /** 玩家回到现实时，把这一趟交给 Sofy。 */
  journey(): JourneyReport | undefined {
    const doc = this.load();
    if (!doc) return undefined;
    const genre = genreOf(doc);
    const ending = doc.episode.ending;
    const character = doc.characters[doc.ownerId];
    const minutes = Math.max(1, Math.round((Date.now() - Date.parse(doc.visitStartedAt)) / 60_000));
    return {
      worldId: doc.id,
      title: doc.scenario.title,
      host: hostView(genre),
      episodeIndex: doc.episode.index,
      ended: doc.episode.phase === "ended",
      // 没走完时不用 GM 笔记（里面有玩家不该知道的秘密），只说停在哪。
      summary: ending?.summary ?? `还没走完。${character ? `你是${character.name}，` : ""}停在${doc.state.scene}。`,
      highlights: ending?.highlights ?? [],
      observations: ending?.observations ?? "",
      minutes,
      scene: doc.state.scene,
      ...(doc.episode.design ? { practice: doc.episode.design.practice } : {}),
    };
  }

  // MARK: 连接

  onMessage(connection: Connection, raw: WSMessage) {
    const message = parseClientMessage(raw);
    if (!message) {
      this.send(connection, { type: "error", code: "bad_message", message: "看不懂这条消息" });
      return;
    }
    switch (message.type) {
      case "hello":
        this.hello(connection, message.lastSeq);
        return;
      case "say":
        this.playerActs(connection, message.text, message.clientId);
        return;
      case "choose":
        this.choose(connection, message.choiceId);
        return;
      default:
        this.send(connection, { type: "error", code: "bad_message", message: "世界里不支持这条消息" });
    }
  }

  private hello(connection: Connection, lastSeq: number) {
    const doc = this.load();
    if (!doc) {
      this.send(connection, { type: "error", code: "internal", message: "这个世界不存在" });
      return;
    }
    // 新的一趟：从这一刻开始算时间；上一集已经结束的话，开始新的一集。
    doc.visitStartedAt = new Date().toISOString();
    const startsNewEpisode = doc.status === "ready" && doc.episode.phase === "ended" && lastSeq > 0;
    if (startsNewEpisode) {
      doc.episode = {
        index: doc.episode.index + 1,
        title: `第${doc.episode.index + 1}集`,
        phase: doc.characters[doc.ownerId] ? "playing" : "setup",
        purpose: "fun",
        turns: 0,
        targetTurns: TARGET_TURNS.fun,
        startedAt: doc.visitStartedAt,
      };
    }
    this.save(doc);
    this.send(connection, { type: "sync", items: this.feed.since(lastSeq), world: worldView(doc) });
    if (startsNewEpisode) {
      this.append({ type: "scene", text: doc.episode.title });
      this.enqueue(() => this.hostTurn(HOST_RETURN_KICKOFF));
    }
    void this.reportToSofy(doc);
  }

  private playerActs(connection: Connection, text: string, clientId?: string) {
    const doc = this.load();
    if (!doc || doc.status !== "ready") {
      this.send(connection, { type: "error", code: "busy", message: "世界还没准备好" });
      return;
    }
    this.publish(this.append({ type: "user", text, ...(clientId ? { clientId } : {}) }));
    this.enqueue(() => this.hostTurn());
  }

  private choose(connection: Connection, choiceId: string) {
    let picked: Choice | undefined;
    for (const item of this.feed.recent(20).reverse()) {
      if (item.body.type === "user") break;
      if (item.body.type === "choices") {
        picked = item.body.choices.find((choice) => choice.id === choiceId);
        break;
      }
    }
    if (!picked) {
      this.send(connection, { type: "error", code: "bad_message", message: "这个选项已经过期了" });
      return;
    }
    this.playerActs(connection, picked.title);
  }

  // MARK: 开世界

  private async genesis(input: CreateWorldInput, genre: Genre, seeds: ReturnType<typeof drawSeeds>, preset: Genre["presetScenarios"][number] | undefined) {
    const doc = this.load();
    if (!doc) return;
    const model = this.env.HOST_MODEL || this.env.SOFY_MODEL;
    try {
      const meter = await this.meterFor(doc.ownerId);
      let design: EpisodeDesign | undefined;
      if (input.purpose === "reality" && input.reality) {
        design = parseDesign(await requestToolCall(model, this.env, {
          messages: [
            { role: "system", content: buildDirectorSystemPrompt(genre) },
            { role: "user", content: buildDirectorRequest(input.reality) },
          ],
          tools: [SUBMIT_DESIGN_TOOL],
          effort: "low",
          noThinking: true,
          meter,
        }, SUBMIT_DESIGN_TOOL.function.name));
      }

      const messages: ChatMessage[] = [
        { role: "system", content: buildGenesisSystemPrompt(genre) },
        { role: "user", content: buildGenesisRequest({ genre, seeds, ...(input.wish ? { wish: input.wish } : {}), ...(preset ? { preset } : {}), ...(design ? { design } : {}) }) },
      ];
      let skeleton: ReturnType<typeof parseWorldSkeleton> | undefined;
      for (let attempt = 0; attempt < 2 && !skeleton; attempt++) {
        const raw = await requestToolCall(model, this.env, { messages, tools: [SUBMIT_WORLD_TOOL], effort: "low", noThinking: true, meter }, SUBMIT_WORLD_TOOL.function.name);
        try {
          skeleton = parseWorldSkeleton(raw);
        } catch (error) {
          if (!(error instanceof GenesisError) || attempt === 1) throw error;
          messages.push({ role: "user", content: `上一次交回的骨架不合格：${error.message}。请补全后重新调用 submit_world。` });
        }
      }
      if (!skeleton) throw new GenesisError("没有生成出世界骨架");

      doc.scenario = skeleton.scenario;
      doc.state = {
        scene: skeleton.scenario.startLocation,
        time: { day: 1, period: "morning", label: skeleton.timeLabel },
        notes: [{ title: "主线进展", entries: [`开局：${skeleton.scenario.initialHook}`] }],
      };
      if (design) doc.episode.design = design;
      doc.status = "ready";
      this.save(doc);
      this.broadcastMessage({ type: "world", world: worldView(doc) });
      void this.reportToSofy(doc);
      await this.hostTurn(HOST_KICKOFF);
    } catch (error) {
      log.error("world.genesis_failed", {}, error);
      doc.status = "failed";
      doc.error = error instanceof Error ? error.message : String(error);
      this.save(doc);
      this.broadcastMessage({ type: "world", world: worldView(doc) });
      this.broadcastMessage({
        type: "error",
        code: error instanceof ModelUnavailableError ? "model_unavailable" : "internal",
        message: "这个世界没能打开，回去再试一次",
      });
    }
  }

  // MARK: 主持人回合

  private enqueue(task: () => Promise<void>) {
    this.turnQueue = this.turnQueue.then(task).catch((error: unknown) => log.error("world.turn_queue", {}, error));
  }

  /** 主持人说一回合。kickoff 是对话里还没有玩家的话时用来代替的一句，不进记录。 */
  private async hostTurn(kickoff?: string) {
    const doc = this.load();
    if (!doc || doc.status !== "ready") return;
    const genre = genreOf(doc);
    const session: WorldSession = {
      genre,
      scenario: doc.scenario,
      state: doc.state,
      character: doc.characters[doc.ownerId] ?? null,
      episode: doc.episode,
      ownerId: doc.ownerId,
    };

    const history = this.feed.recent(CONTEXT_ITEMS);
    const lastPlayerAction = [...history].reverse().find((item) => item.body.type === "user");
    const playerAction = lastPlayerAction?.body.type === "user" ? lastPlayerAction.body.text : "";
    if (!kickoff && session.episode.phase === "playing") session.episode.turns += 1;

    const messages = hostContext(session, history, playerAction, kickoff);
    const pending = this.append({ type: "host", host: genre.host.name, text: "" });
    this.publish(pending);

    let text = "";
    let acted = false;
    const sceneBefore = session.state.scene;
    try {
      const meter = await this.meterFor(doc.ownerId);
      for (let round = 0; ; round++) {
        let roundText = "";
        let end: Extract<StreamEvent, { type: "end" }> | undefined;
        const tools = round < MAX_TOOL_ROUNDS ? HOST_TOOLS : undefined;
        for await (const event of streamChat(this.env.HOST_MODEL || this.env.SOFY_MODEL, this.env, { messages, tools, effort: "low", meter })) {
          if (event.type === "text") {
            roundText += event.text;
            this.broadcastMessage({ type: "delta", itemId: pending.id, text: event.text });
          } else if (event.type === "end") {
            end = event;
          }
        }
        text += roundText;
        if (!end || end.toolCalls.length === 0) break;
        messages.push({
          role: "assistant",
          content: roundText || null,
          tool_calls: end.toolCalls,
          ...(end.reasoning ? { reasoning_content: end.reasoning } : {}),
          ...(end.native ? { native: end.native } : {}),
        });
        for (const call of end.toolCalls) {
          let result: string;
          try {
            const outcome = runHostTool(session, call.function.name, call.function.arguments);
            result = outcome.result;
            this.applyEffects(outcome.effects, session);
            acted = true;
          } catch (error) {
            if (!(error instanceof HostToolError)) throw error;
            result = `没做成：${error.message}`;
          }
          messages.push({ role: "tool", tool_call_id: call.id, content: result });
        }
        // 工具改了世界，马上存，即使后面生成失败也不丢。
        this.persistSession(doc, session);
      }

      if (text.trim().length === 0) {
        if (!acted) throw new ModelRequestError(200, "主持人没有说话");
        this.feed.remove(pending.id);
        this.broadcastMessage({ type: "remove", itemId: pending.id });
      } else {
        const finished: FeedItem = { ...pending, body: { type: "host", host: genre.host.name, text: text.trim() } };
        this.feed.update(finished);
        this.broadcastMessage({ type: "done", item: finished });
      }
      this.persistSession(doc, session);
      if (session.state.scene !== sceneBefore || acted) this.broadcastMessage({ type: "world", world: worldView(doc) });
      void this.reportToSofy(doc);
    } catch (error) {
      this.feed.remove(pending.id);
      log.error("world.host_turn_failed", {}, error);
      this.broadcastMessage({
        type: "error",
        code: error instanceof ModelUnavailableError ? "model_unavailable" : "internal",
        message: error instanceof ModelUnavailableError ? `${genre.host.name}暂时联系不上` : "这一段没讲出来，再说一次试试",
        itemId: pending.id,
      });
    }
  }

  private persistSession(doc: WorldDoc, session: WorldSession) {
    doc.scenario = session.scenario;
    doc.state = session.state;
    doc.episode = session.episode;
    if (session.character) doc.characters[doc.ownerId] = session.character;
    this.save(doc);
  }

  private applyEffects(effects: HostEffect[], session: WorldSession) {
    for (const effect of effects) {
      switch (effect.type) {
        case "scene":
          this.publish(this.append({ type: "scene", text: effect.place }));
          this.broadcastMessage({ type: "activity", kind: "place", symbol: "mappin.and.ellipse", text: effect.place, seconds: ACTIVITY_SECONDS.place });
          break;
        case "note":
          this.publish(this.append({ type: "note", symbol: effect.symbol, text: effect.text }));
          break;
        case "choices":
          this.publish(this.append({
            type: "choices",
            choices: effect.options.map((title, index) => ({ id: crypto.randomUUID(), title, emphasis: index === 0 ? "primary" : "secondary" })),
          }));
          break;
        case "activity":
          this.broadcastMessage({ type: "activity", kind: effect.kind, symbol: effect.symbol, text: effect.text, seconds: ACTIVITY_SECONDS[effect.kind] });
          break;
        case "character":
          break;
        case "ended":
          this.publish(this.append({ type: "scene", text: `${session.episode.title}（完）` }));
          break;
      }
    }
  }

  // MARK: 对外

  /** 把这个世界的最新概况告诉主人的 Sofy，世界页"继续"里用。 */
  private async reportToSofy(doc: WorldDoc) {
    const summary = this.summary();
    if (!summary) return;
    try {
      const sofy = await getAgentByName(this.env.SofyAgent, doc.ownerId);
      await sofy.worldUpdated(summary);
    } catch (error) {
      log.error("world.report_to_sofy_failed", {}, error);
    }
  }

  private append(body: FeedBody): FeedItem {
    return this.feed.append(body);
  }

  private publish(item: FeedItem) {
    this.broadcastMessage({ type: "item", item });
  }

  private send(connection: Connection, message: WorldServerMessage) {
    connection.send(JSON.stringify(message));
  }

  private broadcastMessage(message: WorldServerMessage) {
    this.broadcast(JSON.stringify(message));
  }
}
