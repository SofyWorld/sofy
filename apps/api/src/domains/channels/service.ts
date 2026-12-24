import type { ScreenActivityState } from "@sofy/protocol";
import type { LiveActivityPush } from "../../platform/apns.ts";
import { log } from "../../platform/log.ts";
import type { ScreenActivity, ScreenAsk } from "../conversation/client-message.ts";
import type { TurnController } from "../conversation/turn.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { ScreenResult } from "../tools/screen.ts";
import type { ChannelId, ChannelReply } from "./index.ts";

/**
 * 回话送去哪儿。
 * 一句回话平常只进对话流；他人不在 App 里的时候，这一轮还有人在等：
 * - 他在 Telegram、Discord、Slack 里说的（channel）：回话送回那边，前面几句 Discord 留着的「正在想」撤掉；
 * - 他在别的 App 里按操作按钮交过来一屏（screen）：回话写到灵动岛上那个实时活动里，没有活动或推不上去就推一条通知。
 * 谁在等记在 TurnController 上（这一轮的状态只在那一处），这里管谁能进来、回完怎么送。
 * 以后再有「回话送到别处」的入口（手表、车机……），在 AnswerWaiter 加一种，在 answer 里接上，别再往 SofyAgent 上加字段。
 */

/** 灵动岛上「交给 Sofy」的回话最多显示几个字（展开的灵动岛四行左右）。 */
export const SCREEN_REPLY_LIMIT = 160;
/** 回话显示在灵动岛上以后留多久再收（秒）。 */
export const SCREEN_ACTIVITY_LINGER_SECONDS = 4 * 60;
/** 交过来以后一直没回上来（模型出错、实例被逐出）最多留多久就收掉，免得岛一直停在「正在看」（秒）。 */
export const SCREEN_ACTIVITY_MAX_SECONDS = 10 * 60;

/** 这一轮回完还要送去的地方。 */
export type AnswerWaiter =
  | { kind: "channel"; reply: ChannelReply }
  | { kind: "screen"; itemId: string; activity?: ScreenActivity; ask?: ScreenAsk; result?: ScreenResult };

type ScreenWaiter = Extract<AnswerWaiter, { kind: "screen" }>;

export interface OutboundNeighbours {
  /** 这一轮的状态（turn.ts），谁在等回话记在它上面。 */
  turns: TurnController;
  /** 把回话送回那个聊天软件（channels/index.ts 的 deliver，带上他连着的账号）。 */
  deliver(reply: ChannelReply, text: string): Promise<void>;
  /** 撤掉那边留着的「正在想」（Discord 的延迟回应）。 */
  dropPending(reply: ChannelReply): Promise<void>;
  /** 给灵动岛上的实时活动推一次更新（platform/push.ts 的 sendLiveActivityPush）。推出去了返回 true。 */
  liveActivity(target: ScreenActivity, update: LiveActivityPush): Promise<boolean>;
}

type OutboundContext = Pick<AgentContext, "userId" | "clock" | "push" | "scheduler" | "waitUntil">;

export class OutboundService {
  readonly #context: OutboundContext;
  readonly #neighbours: OutboundNeighbours;

  constructor(context: OutboundContext, neighbours: OutboundNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /** 他在别的聊天软件里说了一句：这一轮的回话送回那边。 */
  awaitChannel(reply: ChannelReply): void {
    this.#neighbours.turns.wait({ kind: "channel", reply });
  }

  /**
   * 他交过来一屏：这一轮的回话送到灵动岛。同一时间只等最新的一屏（App 按第二下时已经收掉了上一个活动）。
   * 带着活动的，排一个最晚收掉的时刻：一直没回上来也不会停在「正在看」。
   */
  async awaitScreen(itemId: string, activity?: ScreenActivity, ask?: ScreenAsk): Promise<void> {
    this.#neighbours.turns.keepWaiting((waiter) => waiter.kind !== "screen");
    this.#neighbours.turns.wait({ kind: "screen", itemId, ...(activity ? { activity } : {}), ...(ask ? { ask } : {}) });
    if (activity) await this.#context.scheduler.at(this.secondsFromNow(SCREEN_ACTIVITY_MAX_SECONDS), "endScreenActivity", activity);
  }

  /** 他回到 App 里说话了：之后的回话不再送去别的聊天软件（灵动岛那一屏照旧等）。 */
  returnedToApp(): void {
    this.#neighbours.turns.keepWaiting((waiter) => waiter.kind !== "channel");
  }

  /** 这一轮从哪个聊天软件来（最后说的那一句），回话的写法跟着那边走；不是就是 null。 */
  replyChannel(): ChannelId | null {
    const last = this.channelWaiters().at(-1);
    return last ? last.reply.channel : null;
  }

  /** 这一轮在回他交过来的一屏（才给 screen_result）。 */
  screenTurn(): boolean {
    return this.screenWaiter() !== undefined;
  }

  /** 他在快捷指令里给这一屏挑的用法；不是还在等的那一屏就没有。 */
  screenAsk(itemId: string): ScreenAsk | undefined {
    const screen = this.screenWaiter();
    return screen?.itemId === itemId ? screen.ask : undefined;
  }

  /** screen_result：把结果记到在等的那一屏上，回完一起推。不是交过来的一屏返回 false。 */
  screenResult(result: ScreenResult): boolean {
    const screen = this.screenWaiter();
    if (!screen) return false;
    this.#neighbours.turns.keepWaiting((waiter) => waiter !== screen);
    this.#neighbours.turns.wait({ ...screen, result });
    return true;
  }

  /** 回完了：送到在等的每一处，送完这一轮就没人等了。空话不送（还在等下一句真说出来的）。 */
  answer(text: string): void {
    const said = text.trim();
    if (!said) return;
    const waiting = this.#neighbours.turns.takeWaiting();
    const screen = waiting.find((waiter): waiter is ScreenWaiter => waiter.kind === "screen");
    if (screen) this.#context.waitUntil(this.answerScreen(screen, said));
    const channels = waiting.flatMap((waiter) => (waiter.kind === "channel" ? [waiter.reply] : []));
    const last = channels.at(-1);
    if (!last) return;
    // 几句是一起回的：回话送给最后说话的那一句，前面几句 Discord 留着的「正在想」撤掉。
    this.#context.waitUntil(Promise.all([this.#neighbours.deliver(last, said), ...channels.slice(0, -1).map((reply) => (reply.channel === "discord" ? this.#neighbours.dropPending(reply) : Promise.resolve()))]));
  }

  /** 定时回调 endScreenActivity 转过来的：收掉灵动岛上那个活动。已经收了的再收一次也没事。 */
  async endScreenActivity(activity: ScreenActivity): Promise<void> {
    const ended: ScreenActivityState = { phase: "answered", reply: "" };
    await this.#neighbours.liveActivity(activity, { event: "end", contentState: ended, dismissalDate: Math.floor(this.#context.clock.now().getTime() / 1000) });
  }

  /**
   * 交过来的那一屏回完了：灵动岛上那个活动换成办完的结果、展开一下，SCREEN_ACTIVITY_LINGER_SECONDS 后收掉。
   * Sofy 调了 screen_result 的，岛上是场景图标、一个大字和一句标题；没调的只有回话。itemId 是对话里那一条。
   * 没有活动（他关了实时活动、旧版本）或推不上去，就照常推一条通知。
   */
  private async answerScreen(screen: ScreenWaiter, text: string): Promise<void> {
    const reply = text.length > SCREEN_REPLY_LIMIT ? `${text.slice(0, SCREEN_REPLY_LIMIT - 1)}…` : text;
    const result = screen.result;
    if (screen.activity) {
      const answered: ScreenActivityState = { phase: "answered", reply, ...(result ?? {}), itemId: screen.itemId };
      const shown = await this.#neighbours.liveActivity(screen.activity, {
        event: "update",
        contentState: answered,
        alert: { title: result?.headline ?? "Sofy", body: result?.value ? [result.value, result.detail].filter(Boolean).join("\n") : reply },
      });
      if (shown) {
        await this.#context.scheduler.at(this.secondsFromNow(SCREEN_ACTIVITY_LINGER_SECONDS), "endScreenActivity", screen.activity);
        return;
      }
      log.warn("handoff.island_unreachable", { user: this.#context.userId, scene: result?.scene ?? "none" });
    }
    await this.#context.push(text, { open: "chat" });
  }

  private channelWaiters(): Extract<AnswerWaiter, { kind: "channel" }>[] {
    return this.#neighbours.turns.waiting.flatMap((waiter) => (waiter.kind === "channel" ? [waiter] : []));
  }

  private screenWaiter(): ScreenWaiter | undefined {
    return this.#neighbours.turns.waiting.find((waiter): waiter is ScreenWaiter => waiter.kind === "screen");
  }

  private secondsFromNow(seconds: number): Date {
    return new Date(this.#context.clock.now().getTime() + seconds * 1000);
  }
}
