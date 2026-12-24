import type { FeedBody, FeedItem } from "@sofy/protocol";
import { withReportFlag } from "../reports/card-report.ts";
import { describeCard } from "./card-text.ts";
import { COMPOSE_VERSION, composeCard } from "./cards/compose.ts";
import { guessObject } from "./cards/layout.ts";
import { type Card, endOfLocalDay, generatedKey, isGoalCard, placeOnShelf, thingSignature, sameTopic, shelfKeepUntil } from "./shelf.ts";
import { formatLocalISO } from "../../platform/time.ts";
import type { AgentContext } from "../kernel/context.ts";
import { sameEventTime } from "./rules.ts";

/** 主控台往回看多少条找卡。 */
const SHELF_LOOKBACK = 500;

type ShelfContext = Pick<AgentContext, "clock" | "timezone" | "feedLog" | "broadcast" | "profile">;

/**
 * 卡和主控台：卡都在对话流里
 * （对话里递出去的，和只在主控台的 hubOnly），这里管一张卡是哪张（同一个 key、同一件事）、放上主控台哪一栏、什么时候收、
 * 排好卡面，和主控台现在摆着哪些。规则本身在 shelf.ts、cards/。
 */
export class ShelfService {
  readonly #context: ShelfContext;
  /** 卡放上以后（wiring 接上 CardTemplater.schedule：没套模板的在后台套）。 */
  readonly #placed?: (card: Card) => void;

  constructor(context: ShelfContext, placed?: (card: Card) => void) {
    this.#context = context;
    this.#placed = placed;
  }

  /** 现在还摆在他主控台上的卡：同一个 key 只算最新那张，过期和撤掉的不算，新的在前。 */
  cards(now: Date): Card[] {
    return this.items(now).flatMap((item) => (item.body.type === "card" && item.body.shelf !== "memory" ? [item.body] : []));
  }

  /** 主控台上还摆着的卡（每个 key 只留最新那张，新的在前），连着它在对话流里的那一条：App 冷启动靠它摆主控台。 */
  items(now: Date): FeedItem[] {
    const seen = new Set<string>();
    // 讲同一组东西的卡只留最新那张（shelf.ts 的 thingSignature）：同一件事有了新消息，旧的就下去。
    const pairs = new Set<string>();
    const items: FeedItem[] = [];
    const timezone = this.#context.timezone();
    for (const item of this.#context.feedLog.recent(SHELF_LOOKBACK).reverse()) {
      if (item.body.type !== "card") continue;
      const card = item.body;
      if (card.key) {
        if (seen.has(card.key)) continue;
        seen.add(card.key);
      }
      if (!card.shelf) continue;
      const keepUntil = card.keepUntil ?? shelfKeepUntil(card, new Date(card.updatedAt ?? item.at), now, timezone);
      if (keepUntil && new Date(keepUntil) <= now) continue;
      if (card.event && new Date(card.event.end) <= now && !card.event.allDay) continue;
      const signature = thingSignature(card);
      if (signature) {
        if (pairs.has(signature)) continue;
        pairs.add(signature);
      }
      items.push(item);
    }
    return items;
  }

  /** 每轮给模型看的主控台：有哪些卡、key 是什么、多久没动了，好让它更新或撤掉旧卡，不再为同一件事开新卡。 */
  describe(now: Date): string {
    const timezone = this.#context.timezone();
    const cards = this.cards(now).filter((card) => card.key && !isGoalCard(card)).slice(0, 12);
    if (cards.length === 0) return "";
    const lines = cards.map((card) => {
      const when = card.event?.start ?? card.at;
      const updated = card.updatedAt ? `，${formatLocalISO(new Date(card.updatedAt), timezone).slice(5, 16).replace("T", " ")} 更新` : "";
      // 你在后台放的卡对话里看不到，内容写在这里（他问起卡上的事时照着说，不用再查一遍）。
      const content = card.hubOnly ? `\n  ${describeCard(card).slice(0, 300)}` : "";
      return `- [key ${card.key}] ${card.title}${when ? `，${formatLocalISO(new Date(when), timezone)}` : ""}${card.shelf === "tools" ? "（理好的资料）" : ""}${updated}${content}`;
    });
    return `对方主控台上现在的卡（标着内容的是你在后台放的，对话里看不到，卡上外面的消息是你查过的。一件事一张卡：再说起其中一件就用它的 key 更新，办完、取消、过时就 remove_card）：\n${lines.join("\n")}`;
  }

  /**
   * 发一张卡。先定它是哪张（规则见 shelf.ts）：
   * - 没给 key：这一轮是点某张卡上的按钮说的，就是那张；放上主控台的，和一张开着的卡是同一件事就是那张，否则起一个新 key。
   * - 给了个没用过的 key，但和一张开着的卡是同一件事：还是那张。
   * 之前发过同一个 key 的卡，就原地更新那一条（日程已经加进日历的状态保留），updated 是 true；否则追加一条新的。
   * 放上主控台的卡每次都写上 updatedAt，并按规则算出收起的时间。交回放进去的那一条（对话流里的 id、最后的样子）。
   */
  place(input: Card, fromCard?: string): { updated: boolean; item: FeedItem } {
    const placed = this.#place(input, fromCard);
    if (placed.item.body.type === "card") this.#placed?.(placed.item.body);
    return placed;
  }

  #place(input: Card, fromCard?: string): { updated: boolean; item: FeedItem } {
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    const feed = this.#context.feedLog;
    const findByKey = (key: string) => feed.recent(SHELF_LOOKBACK).reverse().find((item) => item.body.type === "card" && item.body.key === key);
    let card = input;
    // Sofy 在后台写的卡只改她后台写的卡：对话里递出去的卡是他看过的记录，不能被改掉。key 撞上了就另起一个。
    if (input.hubOnly && input.key) {
      const clash = findByKey(input.key);
      if (clash?.body.type === "card" && clash.body.hubOnly !== true) card = { ...card, key: `s-${input.key}`.slice(0, 40) };
    }
    if (!isGoalCard(card)) {
      const sameKind = (candidate: Card) => !isGoalCard(candidate) && candidate.key !== undefined && Boolean(candidate.event) === Boolean(card.event) && sameTopic(candidate.title, card.title) && (card.hubOnly !== true || candidate.hubOnly === true);
      const buttonCard = fromCard && !fromCard.startsWith("goal-") && findByKey(fromCard) ? fromCard : undefined;
      if (!card.key && buttonCard) {
        card = { ...card, key: buttonCard };
      } else if (card.shelf && card.shelf !== "memory" && (!card.key || !findByKey(card.key))) {
        const match = this.cards(now).find(sameKind);
        card = { ...card, key: match?.key ?? card.key ?? generatedKey() };
      }
    }
    const existing = card.key ? findByKey(card.key) : undefined;
    let body: Card = card;
    if (existing && existing.body.type === "card") {
      const previous = existing.body;
      // 模型更新一张卡时常常只重发内容，忘了它放在哪、排在哪天：没给的摆放字段沿用旧卡的，免得卡从近期里掉出去。
      const placement = {
        ...(previous.shelf ? { shelf: previous.shelf } : {}),
        ...(previous.at ? { at: previous.at } : {}),
        ...(previous.rank !== undefined ? { rank: previous.rank } : {}),
        ...(previous.keepUntil ? { keepUntil: previous.keepUntil } : {}),
        ...(previous.event && !card.event ? { event: previous.event } : {}),
      };
      // 内容没变（标题、说明一样）的重发：套好的模板（和套的经过）留着，不用再套一遍。
      const { template, templateTrail } = (previous.face ?? {}) as { template?: unknown; templateTrail?: unknown };
      const sameContent = (template || templateTrail) && card.face && previous.title === card.title && previous.detail === card.detail && !(card.face as { template?: unknown }).template;
      const merged: Card = { ...placement, ...card, ...(sameContent && card.face ? { face: { ...card.face, ...(template ? { template } : {}), ...(templateTrail ? { templateTrail } : {}) } } : {}) };
      // Sofy 在后台更新一张对话里递出来的卡：它还留在对话里，不变成只在主控台的。
      if (previous.hubOnly !== true) delete merged.hubOnly;
      // 已经加进他日历的日程，模型只改了别的（备注、地点）还算加过，那条的标识也留着；改了时间就不算了，新的时间还没进日历。
      const kept = previous.event?.added && merged.event && sameEventTime(previous.event, merged.event) ? previous.event : undefined;
      body = merged.event && kept ? { ...merged, event: { ...merged.event, added: true, ...(kept.eventId && !merged.event.eventId ? { eventId: kept.eventId } : {}) } } : merged;
    }
    body = placeOnShelf(body, now, timezone);
    // 每张卡写上就排好卡面（按写卡时交的内容，不调模型）：对话、近期、详情、小组件画的都是它。
    const face = composeCard(body, timezone);
    if (face) body = { ...body, compose: { layout: face, at: now.toISOString() } };
    body = withReportFlag(body, timezone);
    if (body.shelf && body.shelf !== "memory") {
      // 这次明说的 keepUntil 照它；没说就按规则重算（更新过的卡重新起算"多久没动静"）。
      let keepUntil = shelfKeepUntil(body, now, now, timezone, input.keepUntil);
      // 刚写上、刚更新的卡至少留到今天结束：沿用旧卡的日子算出来的收起时间可能已经过了，卡一写上就看不见。
      if (keepUntil && !input.keepUntil && new Date(keepUntil) <= now) keepUntil = new Date(Math.max(endOfLocalDay(now, timezone).getTime(), now.getTime() + 3_600_000)).toISOString();
      body = { ...body, updatedAt: now.toISOString(), ...(keepUntil ? { keepUntil } : {}) };
    }
    if (existing) {
      // 对话里的卡在他又说过话以后才更新：
      // 挪到对话最后，跟着这次的回答出现。只在主控台的卡不在对话里，位置无所谓，原地改。
      if (body.hubOnly !== true && feed.hasUserSince(existing.seq)) {
        const moved = feed.moveToEnd({ ...existing, body });
        this.#context.broadcast({ type: "item", item: moved });
        return { updated: true, item: moved };
      }
      const updated: FeedItem = { ...existing, body };
      feed.update(updated);
      this.#context.broadcast({ type: "item", item: updated });
      return { updated: true, item: updated };
    }
    const appended = feed.append(body);
    this.#context.broadcast({ type: "item", item: appended });
    return { updated: false, item: appended };
  }

  /** place，只回是不是更新了一张发过的。 */
  put(input: Card, fromCard?: string): boolean {
    return this.place(input, fromCard).updated;
  }

  /** 按 key 找最近那张卡，过期的、撤下的、不在主控台的都算（管理口重写一张卡用）。 */
  byKey(key: string): Card | undefined {
    const item = this.#context.feedLog.recent(SHELF_LOOKBACK).reverse().find((entry) => entry.body.type === "card" && entry.body.key === key);
    return item?.body.type === "card" ? item.body : undefined;
  }

  /**
   * 重写一张发过的卡的内容（管理口 rewrite-card、账改了重写引用账的卡）：原地换掉标题、说明、卡面，摆在哪、排在哪、留到什么时候都不变，
   * 不挪到对话最后。过期的卡重写了还是过期，不会因为 updatedAt 变新又回到今天。
   * updatedAt 换新的：点开的详情报告按它认版本，旧内容写的那篇不再用。没这张卡就是 false。
   */
  rewrite(card: Card): boolean {
    const feed = this.#context.feedLog;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    const existing = feed.recent(SHELF_LOOKBACK).reverse().find((item) => item.body.type === "card" && item.body.key === card.key);
    if (!existing || existing.body.type !== "card") return false;
    const previous = existing.body;
    const keepUntil = previous.keepUntil ?? (previous.shelf ? shelfKeepUntil(previous, new Date(previous.updatedAt ?? existing.at), now, timezone) : undefined);
    const { compose: _compose, shelf: _shelf, at: _at, rank: _rank, event: _event, hubOnly: _hubOnly, keepUntil: _keepUntil, ...content } = card;
    const { shelf, at, rank, event, hubOnly } = previous;
    let body: Card = {
      ...content,
      key: previous.key,
      ...(shelf ? { shelf } : {}),
      ...(at ? { at } : {}),
      ...(rank !== undefined ? { rank } : {}),
      ...(event ? { event } : {}),
      ...(hubOnly !== undefined ? { hubOnly } : {}),
      updatedAt: now.toISOString(),
      ...(keepUntil ? { keepUntil } : {}),
    };
    const face = composeCard(body, timezone);
    if (face) body = { ...body, compose: { layout: face, at: now.toISOString() } };
    body = withReportFlag(body, timezone);
    const updated: FeedItem = { ...existing, body };
    feed.update(updated);
    this.#context.broadcast({ type: "item", item: updated });
    return true;
  }

  /** 后台刷新一张发过的卡：原地换内容，不像 put 那样挪到对话最后，没发过就不发。 */
  refresh(card: Card): void {
    const feed = this.#context.feedLog;
    const existing = feed.recent(SHELF_LOOKBACK).reverse().find((item) => item.body.type === "card" && item.body.key === card.key);
    if (!existing || existing.body.type !== "card") return;
    const updated: FeedItem = { ...existing, body: { ...existing.body, ...card } };
    feed.update(updated);
    this.#context.broadcast({ type: "item", item: updated });
  }

  /** 他在设备上把日程加进了日历：卡片标成已添加，所有设备一起变。第一版的日程条目（type: event）照样认。没有这一条返回 false。 */
  eventAdded(itemId: string): boolean {
    const feed = this.#context.feedLog;
    const item = feed.get(itemId);
    let updated: FeedItem | undefined;
    if (item?.body.type === "event") {
      if (item.body.added) return true;
      updated = { ...item, body: { ...item.body, added: true } };
    } else if (item?.body.type === "card" && item.body.event) {
      if (item.body.event.added) return true;
      updated = { ...item, body: { ...item.body, event: { ...item.body.event, added: true } } };
    }
    if (!updated) return false;
    feed.update(updated);
    this.#context.broadcast({ type: "item", item: updated });
    return true;
  }

  /** 给模型和记忆看的日程：用绝对的本地时间，"周三"这种说法过几天就不对了。 */
  describeEvent(event: Extract<FeedBody, { type: "event" }>): string {
    const start = formatLocalISO(new Date(event.start), this.#context.timezone());
    const when = event.allDay ? `${start.slice(0, 10)}（全天）` : start;
    return `${event.title}，${when}${event.location ? `，在${event.location}` : ""}，${event.added ? "他已经加进日历" : "他还没加进日历"}`;
  }

  /** 开机时：主控台的几次数据补齐（各只跑一次，标记在 profile 里），和排卡面规则改了以后重排还摆着的卡。 */
  migrate(): void {
    this.migrateKeys();
    this.migrateLastDay();
    this.migrateOverview();
    this.recompose();
  }

  /** 以前的卡没有 key 和 updatedAt：补上，收起时间按规则算。只跑一次（shelf_v2）。 */
  migrateKeys(): void {
    const { profile, feedLog: feed } = this.#context;
    if (profile.get("shelf_v2")) return;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    for (const item of feed.recent(SHELF_LOOKBACK)) {
      const card = item.body;
      if (card.type !== "card" || !card.shelf || card.shelf === "memory" || isGoalCard(card) || card.updatedAt) continue;
      const updatedAt = new Date(item.at);
      const keepUntil = shelfKeepUntil(card, updatedAt, now, timezone, card.keepUntil);
      feed.update({ ...item, body: { ...card, key: card.key ?? generatedKey(), updatedAt: item.at, ...(keepUntil ? { keepUntil } : {}) } });
    }
    profile.set("shelf_v2", now.toISOString());
  }

  /**
   * 之前，跨好几天的卡按 at 那天就收（规则见 shelf.ts 的 lastDayOf）：还开着、贴纸日期比收起时间晚的，
   * 按新规则延到贴纸那天。只往后延，不提前收任何卡，只跑一次（shelf_v3）。
   */
  migrateLastDay(): void {
    const { profile, feedLog: feed } = this.#context;
    if (profile.get("shelf_v3")) return;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    for (const item of feed.recent(SHELF_LOOKBACK)) {
      const card = item.body;
      if (card.type !== "card" || !card.shelf || card.shelf === "memory" || isGoalCard(card) || card.sticker?.kind !== "calendar" || !card.keepUntil) continue;
      if (new Date(card.keepUntil) <= now) continue;
      const keepUntil = shelfKeepUntil({ ...card, keepUntil: undefined }, new Date(card.updatedAt ?? item.at), now, timezone);
      if (keepUntil && keepUntil > card.keepUntil) feed.update({ ...item, body: { ...card, keepUntil } });
    }
    profile.set("shelf_v3", now.toISOString());
  }

  /** 之前，一段日子的总览卡（赛程、安排表）会放在近期（见 shelf.ts 的 isSpanOverview）：还开着的挪到理好的资料，只跑一次（shelf_v4）。 */
  migrateOverview(): void {
    const { profile, feedLog: feed } = this.#context;
    if (profile.get("shelf_v4")) return;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    const seen = new Set<string>();
    for (const item of feed.recent(SHELF_LOOKBACK).reverse()) {
      const card = item.body;
      if (card.type !== "card") continue;
      if (card.key) {
        if (seen.has(card.key)) continue;
        seen.add(card.key);
      }
      if (card.keepUntil && new Date(card.keepUntil) <= now) continue;
      const placed = placeOnShelf(card, now, timezone);
      if (placed.shelf !== card.shelf) feed.update({ ...item, body: placed });
    }
    profile.set("shelf_v4", now.toISOString());
  }

  /**
   * 排卡面的规则改了（COMPOSE_VERSION）：还摆着的卡按新规则重排，旧卡不再顶着当时排的样子（截掉半句的标题、配错的物件）。
   * 卡角物件是写卡时按字猜的（face 里没配）就重猜一次。不调模型，每个版本只跑一次。
   */
  recompose(): void {
    const { profile, feedLog: feed } = this.#context;
    if (profile.get("compose_version") === COMPOSE_VERSION) return;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    for (const item of feed.recent(SHELF_LOOKBACK)) {
      const card = item.body;
      if (card.type !== "card" || !card.compose || (card.keepUntil && new Date(card.keepUntil) <= now)) continue;
      const guessed = card.face && !(card.face as { object?: string }).object ? guessObject(`${card.title} ${card.detail ?? ""}`) : card.object?.name;
      const { object: _old, ...rest } = card;
      const body: Card = { ...rest, ...(guessed ? { object: { name: guessed } } : {}) };
      const face = composeCard(body, timezone);
      if (!face) continue;
      feed.update({ ...item, body: withReportFlag({ ...body, compose: { layout: face, at: now.toISOString() } }, timezone) });
    }
    profile.set("compose_version", COMPOSE_VERSION);
  }
}
