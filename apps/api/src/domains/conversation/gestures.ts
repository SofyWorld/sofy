import type { Spoken } from "@sofy/i18n/lang";
import type { FeedItem } from "@sofy/protocol";
import { log } from "../../platform/log.ts";
import type { AgentContext } from "../kernel/context.ts";
import { asksBack } from "./closer.ts";
import { blockText } from "./feed-text.ts";
import { chooseNudgeResponse } from "./nudge.ts";
import { chooseCloser, chooseReaction, mayReact } from "./reaction.ts";
import type { TurnController } from "./turn.ts";

/**
 * 不排回话的那几种轻回应：他点个表情、拍一拍 Sofy，Sofy 在他那条上点个表情，
 * 他说「好」「收到」这种收尾的短句时先问一下要不要回。上一次拍的时间以前是 SofyAgent 上的 lastNudgeAt，现在只在这里。
 */

/** 他连着双击好几下只算拍了一次。 */
export const NUDGE_DEBOUNCE_MS = 1_500;
/** Sofy 拍回去或回一句之前停多久（再加上至多同样长的随机一段）。 */
export const NUDGE_PAUSE_MS = 900;

export interface GestureNeighbours {
  /** 这一轮的状态（turn.ts）：正在回、排着几句。 */
  turns: TurnController;
  /** 他说话用的语言。 */
  spoken(): Spoken;
  /** 照常排一轮回话（收尾的短句问下来要回时）。 */
  replyToLatest(): void;
}

type GestureContext = Pick<AgentContext, "userId" | "env" | "clock" | "feed" | "feedLog" | "broadcast" | "budget" | "llm">;

export class GestureService {
  readonly #context: GestureContext;
  readonly #neighbours: GestureNeighbours;
  /** 上一次他拍 Sofy 的时间：连着双击好几下只算一次。 */
  #lastNudgeAt = 0;

  constructor(context: GestureContext, neighbours: GestureNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /**
   * 他在 Sofy 的一条上点了个表情（或者取消）。只是个轻回应，像朋友在微信里点个赞：记在那条上，
   * 之后回话和记忆整理时看得到（history、transcriptSince 里那一行），但不回话、不排队、不发 state。
   */
  react(itemId: string, emoji: string | undefined): void {
    const item = this.#context.feedLog.get(itemId);
    if (item?.body.type !== "sofy" || item.body.userReaction === emoji) return;
    const { userReaction: _previous, ...body } = item.body;
    this.#context.feed.update({ ...item, body: emoji ? { ...body, userReaction: emoji } : body });
    log.info("reactions.his", { user: this.#context.userId, removed: !emoji, item: itemId });
  }

  /** 他拍了拍 Sofy（见 nudge.ts）。记一行小灰字，不回话、不排队、不发 state；Sofy 另外看着办，多数时候不出声。 */
  nudge(): void {
    const now = this.#context.clock.now().getTime();
    if (now - this.#lastNudgeAt < NUDGE_DEBOUNCE_MS) return;
    this.#lastNudgeAt = now;
    this.#context.feed.post({ type: "nudge", from: "user" });
    log.info("nudge.his", { user: this.#context.userId });
    void this.answerNudge().catch((error: unknown) => log.error("nudge.answer_failed", { user: this.#context.userId }, error));
  }

  /** 她正在回话就不另外接（回话本身就是回应）；拍回去或回一句之前停一下，像人看到了才反应。 */
  async answerNudge(): Promise<void> {
    const { turns } = this.#neighbours;
    if (turns.busy || this.#context.budget.overSoftCap()) return;
    const lines = this.#context.feedLog.recent(16).flatMap((item) => {
      const body = item.body;
      if (body.type === "user") return body.text ? [`他：${body.text.slice(0, 200)}`] : [];
      if (body.type === "sofy") {
        const text = body.blocks.map(blockText).join(" ").trim();
        return text ? [`你：${text.slice(0, 200)}`] : [];
      }
      if (body.type === "nudge") return [body.from === "user" ? "（他拍了拍你）" : "（你拍了拍他）"];
      return [];
    });
    let response = await chooseNudgeResponse(this.#context.env.SOFY_MODEL, this.#context.env, lines, this.#neighbours.spoken(), this.#context.llm.meter("nudge"));
    if (!response) return;
    // 同一句话不说第二遍（模型偏爱"在呢"）：换成拍回去。
    if (response.kind === "line" && lines.includes(`你：${response.text}`)) response = { kind: "back" };
    await new Promise((resolve) => setTimeout(resolve, NUDGE_PAUSE_MS + Math.random() * NUDGE_PAUSE_MS));
    // 等的这会儿他说了话，回话会接住，这一下就不要了。
    if (turns.busy || this.#context.feedLog.recent(1)[0]?.body.type !== "nudge") return;
    if (response.kind === "back") {
      this.#context.feed.post({ type: "nudge", from: "sofy" });
      log.info("nudge.back", { user: this.#context.userId });
    } else {
      this.#context.feed.post({ type: "sofy", blocks: [{ type: "paragraph", text: response.text }] });
      log.info("nudge.answered", { user: this.#context.userId, chars: response.text.length });
    }
  }

  /** 偶尔在他这条上点个表情（见 reaction.ts）。和回话并行，不等、不挡，失败就当没点。 */
  async maybeReact(item: FeedItem, attached: string): Promise<void> {
    const recent = this.#context.feedLog.recent(12);
    if (!mayReact(recent, item) || this.#context.budget.overSoftCap()) return;
    const reaction = await chooseReaction(this.#context.env.SOFY_MODEL, this.#context.env, recent, item, this.#context.llm.meter("reaction"), (entry) => {
      if (entry.body.type === "user") return entry.id === item.id && attached ? `${entry.body.text}（${attached}）` : entry.body.text;
      if (entry.body.type === "sofy") return entry.body.blocks.map(blockText).join("\n");
      return undefined;
    });
    if (reaction) this.reactTo(item.id, reaction);
  }

  /** Sofy 在他那条上点一个表情。等结果的时候这条可能被删了（清空对话），重新取一次再贴。 */
  reactTo(itemId: string, reaction: string): void {
    const current = this.#context.feedLog.get(itemId);
    if (current?.body.type !== "user") return;
    this.#context.feed.update({ ...current, body: { ...current.body, reaction } });
    log.info("reactions.sofy", { user: this.#context.userId });
  }

  /**
   * 他发了一句像收尾的短句：先问要不要回（见 closer.ts）。要回就照常排回话；不回就在他那条上点个表情，
   * 再告诉 App 这句不会有回话了，收起停止键和正在输入。问的这一会儿他又说了话，就交给那一句，这里只管点表情。
   */
  async answerCloser(item: FeedItem): Promise<void> {
    const lines = this.#context.feedLog.recent(8).flatMap((entry) => {
      const body = entry.body;
      if (body.type === "user") return body.text ? [`${entry.id === item.id ? "他刚发的" : "他"}：${body.text.slice(0, 300)}`] : [];
      if (body.type === "sofy") {
        const text = body.blocks.map(blockText).join(" ").trim();
        return text ? [`你：${text.slice(0, 300)}`] : [];
      }
      return [];
    });
    // 前面没有她说的话（开场第一句就是「好」），或者她上一条在问他：没有可收的尾，照常回。
    const lastSofy = lines.filter((line) => line.startsWith("你：")).at(-1);
    const decision = this.#context.budget.overSoftCap() || !lastSofy || asksBack(lastSofy) ? { kind: "reply" as const } : await chooseCloser(this.#context.env.SOFY_MODEL, this.#context.env, lines, this.#context.llm.meter("closer"));
    const { turns } = this.#neighbours;
    const latestUser = this.#context.feedLog.recent(12).filter((entry) => entry.body.type === "user").at(-1);
    const overtaken = latestUser?.id !== item.id || turns.replying || turns.scheduled;
    if (decision.kind === "quiet") this.reactTo(item.id, decision.emoji);
    if (overtaken) return;
    if (decision.kind === "reply") {
      this.#neighbours.replyToLatest();
      return;
    }
    log.info("reply.closer_reacted", { user: this.#context.userId });
    if (turns.queued === 0) this.#context.broadcast({ type: "state", state: { mode: "reality", replying: false } });
  }
}
