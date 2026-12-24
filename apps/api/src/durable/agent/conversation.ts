import type { Connection } from "agents";
import type { Choice, ClientMessage, FeedItem } from "@sofy/protocol";
import type { ChannelId, ChannelReply } from "../../domains/channels/index.ts";
import { typing as channelTyping, deliver as deliverToChannel } from "../../domains/channels/index.ts";
import type { ScreenHandoff } from "../../domains/conversation/client-message.ts";
import { mayBeCloser } from "../../domains/conversation/closer.ts";
import { crisisReply, crisisSignal } from "../../domains/conversation/crisis.ts";
import type { SofyContext } from "../../domains/conversation/persona.ts";
import { findCutReply, RECOVER_WITHIN_MS } from "../../domains/conversation/recovery.ts";
import { PROACTIVE_RULES } from "../../domains/proactive/proactive.ts";
import { log } from "../../platform/log.ts";
import { CHOICE_LOOKBACK, type Initiative } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/** 断掉的回话：补答过的他那句的序号（只补一次，起来又断也不来回补），和撤掉的空气泡（重连时告诉 App 也撤掉）。 */
const RECOVERED_SEQ_KEY = "reply-recovered-seq";
const CUT_ORPHANS_KEY = "reply-cut-orphans";
/** 认重发往回看多少条：补发最晚是下次打开 App，中间隔不了几十条。 */
const RESEND_LOOKBACK = 60;

/** Sofy 自己决定开口的几种（proactive 熔断管的）：他打开时先说、意图到点、后台想好的到点说。 */
const SOFY_INITIATED = new Set<Initiative["kind"]>(["open", "intent", "agenda"]);

type SayMessage = Extract<ClientMessage, { type: "say" }>;

/**
 * 他说的话从哪儿进来、怎么排进回话：App 里说的、点的选项、别的 App 交过来的一屏、
 * 别的聊天软件里说的，和被部署切断的那句补答。回话本身在 domains/conversation/reply.ts，这一轮的状态在 turns。
 */
export class AgentConversation {
  constructor(private readonly wiring: SofyWiring) {}

  /** 他在 App 里说了一句（say）。 */
  say(connection: Connection, message: SayMessage): void {
    const { devices, outbound, stores, pages, profile } = this.wiring;
    devices.activate(connection);
    // 同一句发了两遍（「交给 Sofy」后台已经传上来、打开 App 又补发了一次，或者断线重发）：不再进一次对话，
    // 把已有的那条回给这台设备，App 按 clientId 换掉自己先摆的那条。
    const already = this.posted(message.clientId);
    if (already) {
      this.wiring.host.send(connection, { type: "item", item: already });
      if (!this.wiring.turns.replying && this.wiring.turns.queued === 0) this.wiring.host.send(connection, { type: "state", state: { mode: "reality", replying: false } });
      return;
    }
    // 他回到 App 里说话了：之后的回话不再送去别的聊天软件。
    outbound.returnedToApp();
    devices.patch(connection, { presence: "foreground", activeAt: new Date().toISOString() });
    devices.notePushDeviceActive(connection);
    const images = (message.images ?? []).slice(0, 4).map((image) => ({ id: stores.saveImage(image.data), width: image.width, height: image.height }));
    // 文件已经先传上来了，这里只认这个账号里有的 id。
    const files = (message.files ?? []).flatMap((id) => stores.files.info(id) ?? []);
    if (!message.text && !images.length && !files.length) {
      this.wiring.host.send(connection, { type: "error", code: "bad_message", message: profile.uiMsg("error.fileMissing") });
      return;
    }
    const item = pages.post({ type: "user", text: message.text, clientId: message.clientId, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(message.card ? { card: message.card } : {}), ...(message.voiceSeconds ? { voiceSeconds: message.voiceSeconds } : {}), ...(message.via ? { via: message.via } : {}) });
    // 想伤害自己的话：先发一条固定的话和求助热线，再照常回话（见 crisis.ts）。这时不贴表情。
    const crisis = crisisSignal(message.text);
    if (crisis) pages.post({ type: "sofy", blocks: crisisReply(profile.textLang, profile.get("locale")).map((text) => ({ type: "paragraph" as const, text })) });
    // 记进他说过的话的索引（给记忆检索用，他看不到），和模型读的其余东西一样用中文写。
    const attached = [images.length ? `发了 ${images.length} 张照片` : "", files.length ? `发了文件 ${files.map((file) => `《${file.name}》`).join("")}` : ""].filter(Boolean).join("，");
    this.wiring.meter.replied(new Date(item.at));
    this.wiring.memory.heard(item, [message.text, attached ? `（${attached}）` : ""].filter(Boolean).join(" "), false);
    // 像「好」「收到」这样收尾的短句先问一下要不要回（见 closer.ts）；她正在回或排着回话时，那一句会一起看到，不另问。
    // 想伤害自己的话一律正常回：「我想死」也很短，不能只点个表情了事。
    const { turns, gestures } = this.wiring;
    const closing = !crisis && !turns.replying && !turns.scheduled && mayBeCloser(message.text, { attachments: Boolean(attached), card: Boolean(message.card), voice: Boolean(message.voiceSeconds) });
    if (closing) this.background("reply.closer_failed", gestures.answerCloser(item));
    else this.replyToLatest();
    this.wiring.agenda.markSeen();
    this.planAfterChat();
    if (!closing && !crisis) this.background("reactions.failed", gestures.maybeReact(item, attached));
  }

  /**
   * 点选项等于用他的名义说出那句话。只认最近一组、而且之后他还没说过话的选项，
   * 过期的（他已经点过或者另外回了话）一律拒绝，客户端那边也会把它们藏起来。
   */
  choose(connection: Connection, choiceId: string): void {
    this.wiring.devices.activate(connection);
    let picked: Choice | undefined;
    for (const item of this.wiring.stores.feed.recent(CHOICE_LOOKBACK).reverse()) {
      if (item.body.type === "user") break;
      if (item.body.type === "choices") {
        picked = item.body.choices.find((choice) => choice.id === choiceId);
        break;
      }
    }
    if (!picked) {
      this.wiring.host.send(connection, { type: "error", code: "bad_message", message: this.wiring.profile.uiMsg("error.choiceExpired") });
      return;
    }
    const item = this.wiring.pages.post({ type: "user", text: picked.title });
    this.wiring.memory.heard(item, picked.title, true);
    this.replyToLatest();
    this.planAfterChat();
  }

  /**
   * 他在别的 App 里按了操作按钮，把那一屏交过来（POST /handoff/screen，App 不用打开）。
   * 和对话里发一张照片一样进对话流，带 via: screen；回话照常出，另外送到灵动岛或推到手机上（domains/channels/service.ts）。
   */
  async handoffScreen({ image, activity, ask, id }: ScreenHandoff): Promise<{ itemId: string }> {
    const already = this.posted(id);
    if (already) return { itemId: already.id };
    const images = [{ id: this.wiring.stores.saveImage(image.data), width: image.width, height: image.height }];
    const item = this.wiring.pages.post({ type: "user", text: "", images, via: "screen", ...(id ? { clientId: id } : {}) });
    this.wiring.meter.replied(new Date(item.at));
    this.wiring.memory.heard(item, "（从别的 App 交过来一张屏幕截图）", false);
    await this.wiring.outbound.awaitScreen(item.id, activity, ask);
    this.replyToLatest();
    this.planAfterChat();
    return { itemId: item.id };
  }

  /**
   * 他在那边说了一句：和在 App 里说的一样进对话、照常回，回话送回那边（outbound.answer）。
   * 只认文字；他在工具页断开过的（目录里还留着）返回 not_linked。
   */
  async channelSay(channel: ChannelId, externalId: string, text: string, reply: ChannelReply): Promise<"ok" | "not_linked"> {
    const { env } = this.wiring.host;
    const bindings = this.wiring.toolkit.channelBindings;
    if (bindings[channel]?.externalId !== externalId) return "not_linked";
    const said = text.slice(0, 4000);
    const item = this.wiring.pages.post({ type: "user", text: said, clientId: crypto.randomUUID() });
    void channelTyping(env, reply);
    if (crisisSignal(said)) {
      const { profile } = this.wiring;
      const lines = crisisReply(profile.textLang, profile.get("locale"));
      this.wiring.pages.post({ type: "sofy", blocks: lines.map((line) => ({ type: "paragraph" as const, text: line })) });
      await deliverToChannel(env, reply, bindings[channel] ?? null, lines.join("\n\n"));
    }
    this.wiring.meter.replied(new Date(item.at));
    this.wiring.memory.heard(item, said, false);
    // 不走「好」「收到」那种只点个表情的路：那边看不到表情，每句都回。
    this.wiring.outbound.awaitChannel(reply);
    this.replyToLatest();
    this.wiring.agenda.markSeen();
    this.planAfterChat();
    return "ok";
  }

  /** 最近已经进了对话的、带这个 clientId 的那句（重发的同一句只认一次）。 */
  private posted(clientId: string | undefined): FeedItem | undefined {
    if (!clientId) return undefined;
    return this.wiring.stores.feed.recent(RESEND_LOOKBACK).find((item) => item.body.type === "user" && item.body.clientId === clientId);
  }

  replyToLatest(): void {
    const { turns, budget, profile, pages, outbound } = this.wiring;
    if (turns.scheduled) return;
    // 用量用完了：不调模型，Sofy 用一句固定的话说明，App 据此弹付费墙（见 wallet-book.ts）。
    // 试用用完或者订阅停了，引他去订阅；订阅用户这个月的用完了，引他买加量包。App 看到余量为零会弹对应的那一页。
    if (budget.usedUp) {
      const text = profile.msg(quotaMessage(budget.held, budget.unpaid));
      pages.post({ type: "sofy", blocks: [{ type: "paragraph", text }] });
      outbound.answer(text);
      return;
    }
    // 全站或者免费用户今天踩了刹车、拉了免费用户的总闸：没付钱的号先停一天。
    if (budget.freeStopped) {
      pages.post({ type: "sofy", blocks: [{ type: "paragraph", text: profile.msg("quota.busy") }] });
      outbound.answer(profile.msg("quota.busy"));
      return;
    }
    turns.schedule();
    this.queueReply();
  }

  queueReply(homecoming?: SofyContext["homecoming"], initiative?: Initiative): void {
    // 熔断（运行时开关 proactive，见 flags.ts）：Sofy 自己开口的这几种关着就不说；他设的提醒、约好的练习、技能照常。
    if (initiative && SOFY_INITIATED.has(initiative.kind) && !initiative.skill && !this.wiring.flags.on("proactive")) {
      log.warn("breaker.held", { user: this.wiring.host.name, breaker: "proactive", kind: initiative.kind });
      return;
    }
    // 排着的都回完了：明说一声，App 据此收起停止键和正在输入，不靠自己数。
    this.wiring.turns.enqueue(
      () => this.wiring.reply.reply(homecoming, initiative),
      () => this.wiring.host.broadcast({ type: "state", state: { mode: "reality", replying: false } }),
    );
  }

  /** 他点了重试：最后一条是他的话、又没在回，就再回一次；不然告诉 App 没在回。 */
  retry(connection: Connection): void {
    const { turns } = this.wiring;
    const last = this.wiring.stores.feed.recent(1)[0];
    if (last?.body.type === "user" && !turns.replying) this.queueReply();
    else if (turns.queued === 0) this.wiring.host.send(connection, { type: "state", state: { mode: "reality", replying: false } });
  }

  /** 撤掉断在半路的空气泡；断的是在回他、而且是刚才的事，就按现在的对话补答一次（见 domains/conversation/recovery.ts）。 */
  async recoverCutReply(): Promise<void> {
    const { ctx, name } = this.wiring.host;
    const now = Date.now();
    const cut = findCutReply(this.wiring.stores.feed.recent(8), now);
    if (cut.orphans.length === 0) return;
    for (const id of cut.orphans) this.wiring.stores.feed.remove(id);
    // 部署后这时多半还没人连着：记下来，连上时 hello 里再叫 App 撤掉它手里说了一半的那条。
    await ctx.storage.put(CUT_ORPHANS_KEY, { ids: cut.orphans, at: now });
    const answered = await ctx.storage.get<number>(RECOVERED_SEQ_KEY);
    const answer = cut.answerSeq !== undefined && (answered === undefined || answered < cut.answerSeq);
    log.warn("reply.cut_recovered", { user: name, orphans: cut.orphans.length, answer });
    if (!answer) return;
    await ctx.storage.put(RECOVERED_SEQ_KEY, cut.answerSeq);
    this.replyToLatest();
  }

  /** 刚撤掉的空气泡：重连的 App 手里可能还挂着说了一半的那条，叫它撤掉（过了补答的时限就不用了）。 */
  async sendCutOrphans(connection: Connection): Promise<void> {
    const { ctx } = this.wiring.host;
    const cut = await ctx.storage.get<{ ids: string[]; at: number }>(CUT_ORPHANS_KEY);
    if (!cut) return;
    if (Date.now() - cut.at > RECOVER_WITHIN_MS) {
      await ctx.storage.delete(CUT_ORPHANS_KEY);
      return;
    }
    for (const itemId of cut.ids) this.wiring.host.send(connection, { type: "remove", itemId });
  }

  /** 他聊完 20 分钟跳一次心跳（防抖：连着说话只在最后一句之后跳）。 */
  private planAfterChat(): void {
    this.background("plan.schedule_failed", this.wiring.planner.schedulePlan("chat", PROACTIVE_RULES.planAfterChatMs));
  }

  private background(event: string, work: Promise<unknown>): void {
    work.catch((error: unknown) => log.error(event, { user: this.wiring.host.name }, error));
  }
}

/**
 * 用完了说哪一句：碰到今天的硬上限说明天接着聊（不提钱）；这个月的硬上限、额度用完，没付钱的引去订阅，付过钱的引去加量包。
 */
export function quotaMessage(held: "day" | "month" | null, unpaid: boolean): "quota.restToday" | "quota.trialUsedUp" | "quota.monthUsedUp" {
  if (held === "day") return "quota.restToday";
  return unpaid ? "quota.trialUsedUp" : "quota.monthUsedUp";
}
