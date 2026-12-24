import { Agent, type Connection, type WSMessage } from "agents";
import type { Lang } from "@sofy/i18n/lang";
import type { FileRef, ScanDishInfo, ScanDishLookupRequest, ScanRequest, ServerMessage, WorldSummary } from "@sofy/protocol";
import type { ChannelBinding, ChannelId, ChannelReply } from "../domains/channels/index.ts";
import type { ScreenActivity, ScreenHandoff } from "../domains/conversation/client-message.ts";
import type { Intro } from "../domains/conversation/intro.ts";
import type { DeviceTokenView, HealthIngestResult, HealthStatus, IngestBatch, RejectedSample } from "../domains/health/health.ts";
import type { PlanTrigger } from "../domains/proactive/proactive.ts";
import type { AgentAdmin } from "./agent/admin.ts";
import type { AgentGoals } from "./agent/goals.ts";
import type { AgentCallback } from "./agent/host.ts";
import { refreshHub } from "./agent/neighbours.ts";
import type { Recap, ReminderPayload, SkillRunPayload } from "./agent/shared.ts";
import { SofyWiring } from "./agent/wiring.ts";

export type { Recap } from "./agent/shared.ts";

/**
 * 每个用户一个实例：他的 Sofy。现实的对话流、记忆、提醒、世界索引和旅行志都存在自己的 SQLite 里，
 * 所有设备连到同一个实例，一台设备上说的话会推给其他设备。世界本身存在各自的 WorldAgent 里。
 *
 * 直接 extends Agent，只做门面：路由、别的实例调的 RPC、定时任务到点的回调，每个方法一行转出去。
 * 做事的在 domains/<域>/ 的服务里，实例里的部件在 durable/agent/（组合根是 wiring.ts）。
 * 定时任务按方法名回调：这里的方法名一个都不能改（名字表见 agent/host.ts 的 AgentCallback，文件末尾在编译时查过都在）。
 */
export class SofyAgent extends Agent<Env> {
  private readonly agentWiring: SofyWiring;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const agent = this;
    this.agentWiring = new SofyWiring({
      get name() {
        return agent.name;
      },
      env,
      ctx,
      sql: this.sql.bind(this),
      agent: this,
      schedule: async (when, callback, payload) => (await this.schedule(when, callback as keyof this, payload)).id,
      connections: () => [...this.getConnections()],
      send: (connection, message) => connection.send(JSON.stringify(message)),
      broadcast: (message) => this.broadcast(JSON.stringify(message)),
    });
    // 领域服务之间谁听谁的事（domains/kernel/events.ts）。
    const w = this.agentWiring;
    w.events.on("health.devices_changed", () => w.toolkit.broadcast());
    w.events.on("health.ingested", (event) => w.lifecycle.healthIngested(event));
    w.events.on("skills.changed", () => refreshHub(w));
    // Sofy 主动开口一轮（到点的技能、提醒……，领域服务经 context.conversation 发的）：排进回话队列。
    w.events.on("conversation.initiate", ({ initiative }) => w.conversation.queueReply(undefined, initiative));
    // 回话里递出了点开有报告的卡：报告在后台提前写。
    w.events.on("cards.handed", ({ keys }) => w.reports.prewriteCards(keys));
    // 凌晨整理完：在追的事结账（过了那天没做的、周一的小结）。
    w.events.on("memory.nightly", ({ at }) => w.goals.settle(at));
    // 有意图到点了：他这阵子在用，就交给计划那一步认真想一次要不要找他。
    w.events.on("memory.intents_armed", (event) => w.lifecycle.intentsArmed(event));
  }

  // MARK: 实例的生命周期和 WebSocket

  async onStart() {
    await this.agentWiring.lifecycle.start();
  }

  /** 连上时记下这条连接是用哪个版本号的 token 连的。 */
  onConnect(connection: Connection) {
    this.agentWiring.account.connected(connection);
  }

  onMessage(connection: Connection, raw: WSMessage) {
    this.agentWiring.messages.handle(connection, raw);
  }

  /** 我们有自己的协议，不要 SDK 发它自己的身份、状态同步消息。 */
  shouldSendProtocolMessages() {
    return false;
  }

  // MARK: 定时任务到点（Agents SDK 按方法名调，改名要兼容旧数据）

  /** 技能自己跑一次（domains/skills）。 */
  async runSkill(payload: SkillRunPayload) {
    await this.agentWiring.skills.run(payload);
  }

  /** 到点说一句提醒（domains/reminders）。 */
  async remind(payload: ReminderPayload) {
    this.agentWiring.reminders.remind(payload);
  }

  /** 重写记忆页各类的概述（domains/memory）。 */
  async refreshMemorySections() {
    this.agentWiring.memory.refreshSections();
  }

  /** 这段对话结束了，整理进记忆。 */
  async closeSegment() {
    this.agentWiring.memory.closeSegment();
  }

  /** 本地凌晨的记忆整理。 */
  async nightly() {
    this.agentWiring.memory.nightly();
  }

  /** 到点的意图改成 armed，交给计划那一步想一次（见构造函数里接的 memory.intents_armed）。 */
  async intentTick() {
    await this.agentWiring.memory.intentTick();
  }

  /** 约好的下一次到了（track_goal 的 nextAt）：Sofy 主动说第一句，带他开始（domains/proactive/agenda.ts）。 */
  async checkin(payload: { goalId: string; at: string }) {
    await this.agentWiring.agenda.checkin(payload);
  }

  /** 跳一次心跳（domains/proactive/planner.ts，方法名沿用以前的）。 */
  async planAgenda(payload: { trigger: PlanTrigger }) {
    await this.agentWiring.planner.planAgenda(payload);
  }

  /** 午间那一跳，再排明天的。 */
  async middayBeat(payload?: { due?: string }) {
    await this.agentWiring.planner.middayBeat(payload);
  }

  /** 有待办到时间了。 */
  async agendaTick() {
    await this.agentWiring.agenda.agendaTick();
  }

  /** 提前编好的一期，到他平时的钟点推开头（domains/edition）。 */
  async pushEdition(payload: { id: string }) {
    await this.agentWiring.edition.pushDue(payload);
  }

  /** 账变了十分钟后对一次账：引用的值真变了的卡按原文重写（domains/edition/ledger-refs.ts）。 */
  async syncLedgerCards() {
    await this.agentWiring.edition.syncLedgerCards();
  }

  /** 他常用手机的早上和晚上，理一遍主控台，再排下一次。 */
  async tidyHub(payload: { slot: "morning" | "evening"; due?: string }) {
    await this.agentWiring.edition.tidy(payload);
  }

  /** 收掉灵动岛上「交给 Sofy」那个活动（domains/channels/service.ts）。 */
  async endScreenActivity(activity: ScreenActivity) {
    await this.agentWiring.outbound.endScreenActivity(activity);
  }

  /** 断开用作废的 token 连上的那些（bumpTokenEpoch 排的）。 */
  async closeRevokedConnections(): Promise<void> {
    this.agentWiring.account.closeRevokedConnections();
  }

  /** 清空数据（eraseAccount 排的）。 */
  async destroySelf(): Promise<void> {
    await this.destroy();
  }

  // MARK: 健康数据（经 /v1/health/*，见 routes/health.ts）

  /** 工具页上点"生成令牌"：发一个设备令牌给手表。满了返回 null。 */
  createHealthToken(userId: string, label: string): Promise<{ token: string; view: DeviceTokenView } | null> {
    return this.agentWiring.health.createToken(userId, label);
  }

  /** 断开健康数据：作废所有设备令牌。收到的数据留着（清空数据时一起清）。 */
  unlinkAllHealthDevices(): void {
    this.agentWiring.health.revokeAll();
  }

  revokeHealthToken(id: string): boolean {
    return this.agentWiring.health.revokeToken(id);
  }

  /** 手表自己断开（换账号重新配对前）：拿令牌本身作废，不用登录。 */
  unlinkHealthDevice(token: string): Promise<boolean> {
    return this.agentWiring.health.revokeByToken(token);
  }

  healthStatus(): HealthStatus {
    return this.agentWiring.health.status();
  }

  /** 手表推上来的一批（已经在 routes/health.ts 里校验过）。令牌不对返回 null。 */
  ingestHealth(token: string, batch: IngestBatch, rejected: RejectedSample[]): Promise<HealthIngestResult | null> {
    return this.agentWiring.health.ingest(token, batch, rejected);
  }

  // MARK: 账号（token 的版本号见 token-epoch.ts，清空数据见 erase.ts）

  /** 清空数据（POST /me/wipe）和删号（POST /auth/delete）共用：先拆掉他的世界，几秒后清空这个实例。 */
  async eraseAccount(): Promise<void> {
    await this.agentWiring.account.erase();
  }

  /** 还没清完：旧实例里有标记，清完后新起的实例里没有。 */
  async erasing(): Promise<boolean> {
    return this.agentWiring.account.erasing();
  }

  /** 他现在的 token 版本号，没退出过所有设备是 0。 */
  tokenEpoch(): number {
    return this.agentWiring.account.tokenEpoch();
  }

  /** 退出所有设备、删号：版本号加一，之前发出的 token 和手表的设备令牌全部作废。 */
  async bumpTokenEpoch(): Promise<number> {
    return this.agentWiring.account.bumpTokenEpoch();
  }

  /** 清空数据以后的新实例：接着用原来的版本号，只往上不往下。 */
  restoreTokenEpoch(epoch: number): void {
    this.agentWiring.account.restoreTokenEpoch(epoch);
  }

  /** 第一次从 App Store 正式版连上的时间；只在 TestFlight、调试包上连过（或者老包没报）是 null。 */
  appStoreSince(): string | null {
    return this.agentWiring.account.appStoreSince();
  }

  /** 清空数据以后的新实例：接着记成正式版用户（只会从测试变正式，不会反过来）。 */
  restoreAppStoreSince(since: string): void {
    this.agentWiring.account.restoreAppStoreSince(since);
  }

  /** 这台设备换到了别的号上（Accounts.claimPushToken 说的）：忘掉它，不再往那台推这个号的事。 */
  releasePushToken(token: string): void {
    this.agentWiring.devices.forgetPushToken(token);
  }

  // MARK: App 经 HTTP 调的

  /** POST /files：存他传上来的一个文件，返回对话里显示用的信息。发消息时带上这个 id。 */
  async saveFile(name: string, bytes: Uint8Array): Promise<FileRef> {
    return this.agentWiring.stores.files.save(name, bytes);
  }

  /** 一个文件的原件，给 GET /files/<id> 用。 */
  file(id: string): { name: string; mime: string; bytes: Uint8Array } | null {
    return this.agentWiring.stores.files.original(id) ?? null;
  }

  /** 他发的一张照片（base64 的 JPEG），给 /images/<id> 用。 */
  image(id: string): string | null {
    return this.agentWiring.stores.image(id);
  }

  /** 引导页的回答：直接记进记忆（经 POST /me/intro），用他 App 界面的语言。 */
  async saveIntro(intro: Intro, lang: Lang): Promise<void> {
    await this.agentWiring.goals.saveIntro(intro, lang);
  }

  /** 付费墙顶上「这些天 Sofy 替你做了什么」（/me/recap）。 */
  async recap(now = new Date()): Promise<Recap> {
    return this.agentWiring.admin.recap(now);
  }

  /** 拍照翻译的流式版（POST /scan/stream）。 */
  scanStream(request: ScanRequest): ReadableStream<Uint8Array> {
    return this.agentWiring.scan.stream(request);
  }

  /** 他点了照片上的一道菜（POST /scan/dish）。 */
  async lookupDish(request: ScanDishLookupRequest): Promise<ScanDishInfo | null> {
    return this.agentWiring.scan.lookupDish(request);
  }

  /** 他在别的 App 里按了操作按钮，把那一屏交过来（POST /handoff/screen，App 不用打开）。 */
  async handoffScreen(handoff: ScreenHandoff): Promise<{ itemId: string }> {
    return this.agentWiring.conversation.handoffScreen(handoff);
  }

  // MARK: 别的聊天软件（routes/channels.ts）

  /** 那边认出了他（Telegram 点了「开始」、Discord 和 Slack 授权完）：记下回话往哪儿送。 */
  async channelLinked(binding: ChannelBinding): Promise<void> {
    this.agentWiring.toolkit.channelLinked(binding);
  }

  /** 他在那边说了一句：和在 App 里说的一样进对话、照常回，回话送回那边。 */
  async channelSay(channel: ChannelId, externalId: string, text: string, reply: ChannelReply): Promise<"ok" | "not_linked"> {
    return this.agentWiring.conversation.channelSay(channel, externalId, text, reply);
  }

  // MARK: 故事世界（WorldAgent 调的）

  /** WorldAgent 在世界有变化时调用，更新世界页"继续"里的那一项。 */
  async worldUpdated(summary: WorldSummary) {
    this.agentWiring.worlds.updated(summary);
  }

  // MARK: 管理口（经 /admin 带 ADMIN_TOKEN，见 routes/admin.ts 和 agent/admin.ts）

  adminName(): string | null {
    return this.agentWiring.admin.name();
  }

  adminTranscript(limit = 30): ReturnType<AgentAdmin["transcript"]> {
    return this.agentWiring.admin.transcript(limit);
  }

  adminCostly(days = 7, limit = 15): ReturnType<AgentAdmin["costly"]> {
    return this.agentWiring.admin.costly(days, limit);
  }

  /** 花费看板的提醒推到这个人手机上。 */
  async adminAlert(text: string): Promise<void> {
    await this.agentWiring.devices.push(text);
  }

  adminPushTokens(): ReturnType<SofyWiring["devices"]["pushTokens"]> {
    return this.agentWiring.devices.pushTokens();
  }

  adminReplay(options: Parameters<AgentAdmin["replay"]>[0] = {}): ReturnType<AgentAdmin["replay"]> {
    return this.agentWiring.admin.replay(options);
  }

  adminTraces(limit = 50, days = 7, withText = true): ReturnType<AgentAdmin["traces"]> {
    return this.agentWiring.admin.traces(limit, days, withText);
  }

  adminReplayMetrics(options: Parameters<AgentAdmin["replayMetrics"]>[0] = {}): ReturnType<AgentAdmin["replayMetrics"]> {
    return this.agentWiring.admin.replayMetrics(options);
  }

  async adminSnapshot(limit = 120): ReturnType<AgentAdmin["snapshot"]> {
    return this.agentWiring.admin.snapshot(limit);
  }

  /** 同步起一次名（/admin/name-things），连同起完以后长期页收到的列表一起交回。 */
  async adminNameThings(force: boolean): Promise<Awaited<ReturnType<AgentGoals["nameThings"]>> & { goals: ServerMessage }> {
    const result = await this.agentWiring.goals.nameThings(force);
    return { ...result, goals: this.agentWiring.pages.goalsMessage() };
  }

  async adminReopenThread(id: string, force: boolean): Promise<ReturnType<AgentAdmin["reopenThread"]>> {
    return this.agentWiring.admin.reopenThread(id, force);
  }

  async adminTestCard(args: unknown): ReturnType<AgentAdmin["testCard"]> {
    return this.agentWiring.admin.testCard(args);
  }

  adminDamagedCards(): ReturnType<AgentAdmin["damagedCards"]> {
    return this.agentWiring.admin.damagedCards();
  }

  adminRestoreCard(itemId: string, body: unknown): boolean {
    return this.agentWiring.admin.restoreCard(itemId, body);
  }

  async adminEdition(slot: "morning" | "evening"): ReturnType<AgentAdmin["edition"]> {
    return this.agentWiring.admin.edition(slot);
  }

  async adminCardReport(key: string | undefined, fresh: boolean): ReturnType<AgentAdmin["cardReport"]> {
    return this.agentWiring.admin.cardReport(key, fresh);
  }

  async adminLedger(): Promise<ReturnType<AgentAdmin["ledger"]>> {
    return this.agentWiring.admin.ledger();
  }

  async adminSeedLedger(args: unknown): ReturnType<AgentAdmin["seedLedger"]> {
    return this.agentWiring.admin.seedLedger(args);
  }

  /** 只回长期页那份列表（类型过 DO 的 RPC 会变成 never，见 adminNameThings）。 */
  async adminSeedThread(args: unknown): Promise<{ error: string } | { goals: ServerMessage }> {
    const result = this.agentWiring.admin.seedThread(args);
    return "error" in result ? result : { goals: result.goals };
  }

  async adminSyncLedgerCards(): ReturnType<AgentAdmin["syncLedgerCards"]> {
    return this.agentWiring.admin.syncLedgerCards();
  }

  async adminRewriteCard(key: string): ReturnType<AgentAdmin["rewriteCard"]> {
    return this.agentWiring.admin.rewriteCard(key);
  }

  async adminRetemplate(force = false, keys?: string[]): ReturnType<AgentAdmin["retemplate"]> {
    return this.agentWiring.admin.retemplate(force, keys);
  }

  async adminPlan(withContent = true): ReturnType<AgentAdmin["plan"]> {
    return this.agentWiring.admin.plan(withContent);
  }
}

/** 定时任务的回调名（agent/host.ts 的 AgentCallback）每一个都得是上面的方法：少了一个这里编不过。 */
type Assert<T extends true> = T;
export type ScheduledCallbacksExist = Assert<[Exclude<AgentCallback, keyof SofyAgent>] extends [never] ? true : false>;
