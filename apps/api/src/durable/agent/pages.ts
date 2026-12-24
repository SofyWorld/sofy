import type { Connection } from "agents";
import type { AgentState, FeedBody, FeedItem, ServerMessage } from "@sofy/protocol";
import { goalView } from "../../domains/goals/goals.ts";
import { threadThings } from "../../domains/proactive/threads.ts";
import { log } from "../../platform/log.ts";
import { HISTORY_PAGE, isSeededGreeting, SYNC_PAGE } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 发给 App 的对话流和几页：往对话流里放一条并推给所有设备、打开 App 时的那一页、
 * 往上翻的历史，他的名字头像、在追的事、近期。
 */
export class AgentPages {
  constructor(private readonly wiring: SofyWiring) {}

  /** 记进对话流、推给他所有设备，交回记好的那条。 */
  post(body: FeedBody): FeedItem {
    const item = this.wiring.stores.feed.append(body);
    this.publish(item);
    return item;
  }

  publish(item: FeedItem): void {
    this.wiring.host.broadcast({ type: "item", item });
  }

  /** 改一条已经发过的，推给他所有设备。 */
  update(item: FeedItem): void {
    this.wiring.stores.feed.update(item);
    this.publish(item);
  }

  /** 一行系统小字。同一句小字连着出两遍（模型重复调了工具）只留一条。 */
  note(symbol: string, text: string): void {
    const last = this.wiring.stores.feed.recent(1)[0];
    if (last?.body.type === "note" && last.body.text === text) return;
    this.post({ type: "note", symbol, text });
  }

  sync(connection: Connection, lastSeq: number): void {
    const { feed } = this.wiring.stores;
    const state: AgentState = { mode: "reality" };
    const flags = this.wiring.flags.forClient(this.wiring.devices.state(connection).client?.app);
    // 刚打开（手里没有）或者落下太多：只给最近一页，往上翻再用 history 取。以前一次把全部记录发过去，
    // 聊久了冷启动要等好几秒才铺满首页。
    if (lastSeq === 0 || feed.countSince(lastSeq) > SYNC_PAGE) {
      const page = feed.recent(SYNC_PAGE);
      const hasMore = page.length > 0 && feed.hasBefore(page[0]!.seq);
      this.wiring.host.send(connection, { type: "sync", items: page.filter((item) => !isSeededGreeting(item)), state, replace: true, hasMore, flags });
      return;
    }
    // 不再先放一句开场白：首页的问候和那手牌就是开场，聊天的第一条是他自己说的话
    // 以前种下的那句开场白也不再发给 App。
    this.wiring.host.send(connection, { type: "sync", items: feed.since(lastSeq), state, flags });
  }

  /** 往上翻到头了：beforeSeq 之前的一页。 */
  sendHistory(connection: Connection, beforeSeq: number): void {
    const { feed } = this.wiring.stores;
    const page = feed.before(beforeSeq, HISTORY_PAGE);
    const hasMore = page.length > 0 && feed.hasBefore(page[0]!.seq);
    this.wiring.host.send(connection, { type: "history", items: page.filter((item) => !isSeededGreeting(item)), hasMore });
  }

  /** 他的名字、头像、给 Sofy 起的名字（每台设备看到的一样；原来只存在那台手机上）。 */
  profileMessage(): ServerMessage {
    const { profile } = this.wiring;
    const name = profile.get("user_name");
    const sofyName = profile.get("sofy_name");
    const avatar = this.avatar();
    return { type: "profile", ...(name ? { name } : {}), ...(sofyName ? { sofyName } : {}), ...(avatar ? { avatar } : {}) };
  }

  avatar(): { preset: string } | { photo: string } | undefined {
    const saved = this.wiring.profile.get("avatar");
    if (!saved) return undefined;
    try {
      const avatar = JSON.parse(saved) as { preset?: unknown; photo?: unknown };
      if (typeof avatar.photo === "string") return { photo: avatar.photo };
      if (typeof avatar.preset === "string") return { preset: avatar.preset };
    } catch (error) {
      log.error("profile.saved_avatar_unreadable", {}, error);
    }
    return undefined;
  }

  /** 他在哪台设备上改了名字、头像、给 Sofy 起的名字：存下来（换掉的照片删掉），发给每台连着的设备。 */
  updateProfile(change: { name?: string; sofyName?: string; avatar?: { preset?: string; photo?: string } }): void {
    const { profile, stores } = this.wiring;
    if (change.name !== undefined) profile.set("user_name", change.name);
    if (change.sofyName !== undefined) profile.set("sofy_name", change.sofyName);
    if (change.avatar) {
      const old = this.avatar();
      const avatar = change.avatar.photo ? { photo: stores.saveImage(change.avatar.photo) } : change.avatar.preset ? { preset: change.avatar.preset } : undefined;
      profile.set("avatar", avatar ? JSON.stringify(avatar) : "");
      if (old && "photo" in old) stores.deleteImage(old.photo);
    }
    this.wiring.host.broadcast(this.profileMessage());
  }

  /** 近期：一期一期的，加上他的兴趣。 */
  editionsMessage(): ServerMessage {
    const { proactive, editions } = this.wiring.stores;
    // 只列兴趣（他会想看到的那几类东西），强的在前；具体盯着的一场比赛、一个结果是线头，不列。
    const interests = proactive.threads().filter((thread) => thread.kind === "interest").sort((a, b) => (b.strength ?? 2) - (a.strength ?? 2));
    return {
      type: "editions",
      editions: editions.recent(new Date()).filter((edition) => !edition.hidden),
      watching: interests.map((thread) => thread.title).slice(0, 6),
      interests: interests.map((thread) => ({ id: thread.id, title: thread.title, ...(thread.why ? { why: thread.why } : {}), ...(thread.origin ? { origin: thread.origin } : {}) })),
    };
  }

  /** 他在追的事，长期页读这份：goals 表里的，加上线头里他自己在追的（threadThings）。同名的只留 goals 那条。 */
  goalsMessage(): ServerMessage {
    const { goals, proactive, feed } = this.wiring.stores;
    const own = goals.active().map(goalView);
    const titles = new Set(own.map((goal) => goal.title.trim()));
    // 和目标、在看的数是同一件事的线头不摆（thing-names.ts 起名时认的 sameAs）。
    const tracked = this.wiring.tracked.message();
    const live = new Set([...own.map((goal) => `goal:${goal.id}`), ...(tracked.type === "tracked" ? tracked.metrics.map((metric) => `metric:${metric.id}`) : [])]);
    // 卡面的进展、详情的相关卡：线头写过的卡（待办记着归属；对话流里还在的才算）。
    const cards = feed.recent(500).flatMap((item) => (item.body.type === "card" && item.body.key ? [{ key: item.body.key, title: item.body.title, at: item.at }] : []));
    const fromThreads = threadThings(proactive.threads(), new Date(), live, { agenda: proactive.recent(200), feed: cards }).filter((thing) => !titles.has(thing.title.trim()));
    return { type: "goals", goals: [...own, ...fromThreads] };
  }

  /** 在追的事改了（Sofy 记下的、他在页面上改的）：开着的 App 都换上新的列表。 */
  broadcastGoals(): void {
    this.wiring.host.broadcast(this.goalsMessage());
  }
}
