import type { ClientMessage, FeedItem, Presence, ServerMessage } from "@sofy/protocol";
import type { MessageValues } from "@sofy/i18n/format";
import { realClock, type Clock } from "./clock.ts";
import type { ConnectionStatus } from "./connection.ts";
import { isProcessNote, reportContext, speakerOf, visibleRows, type Entry, type Row } from "./feed.ts";
import { Drafts } from "./home-drafts.ts";
import { HubState } from "./home-hub.ts";
import { Notices } from "./home-notices.ts";
import { ReplyWatch } from "./home-reply.ts";
import { WireLog } from "./home-wire.ts";
import type { DraftPhoto, HomeDeps, HomeSnapshot, HomeText, HubData } from "./home-types.ts";
import { StreamPacer } from "./pacer.ts";

export * from "./home-types.ts";

/**
 * 首页的状态和对话逻辑（照 iPhone 的 HomeModel 里和 Sofy 对话的那部分）。界面只读 snapshot、调这里的方法；
 * 连接由外面接上：服务端的消息交给 handle，连接状态交给 connectionChanged。
 */
export class HomeStore {
  static readonly quietMs = ReplyWatch.quietMs;
  static readonly giveUpMs = ReplyWatch.giveUpMs;
  static readonly watchEveryMs = ReplyWatch.watchEveryMs;
  static readonly troubleAfterMs = Notices.troubleAfterMs;
  static readonly cacheDelayMs = WireLog.cacheDelayMs;
  static readonly nudgeGapMs = 1_500;
  static readonly buttonGapMs = 2_000;

  private readonly deps: HomeDeps;
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly pacer: StreamPacer;
  private readonly listeners = new Set<() => void>();

  private entries: Entry[] = [];
  private readonly wire: WireLog;
  private answered = new Set<string>();
  /** Sofy 说话期间到的卡片和小字，等她说完再放出来。 */
  private held: FeedItem[] = [];
  private status: ConnectionStatus = "offline";
  private synced = false;
  private restored = false;
  private olderAvailable = false;
  private loadingOlder = false;
  private readonly reply: ReplyWatch;
  private readonly hub: HubState;
  private replyFailed = false;
  private readonly notices: Notices;
  private readonly drafts: Drafts;
  private presenceValue: Presence = "foreground";
  private arrivalTick = 0;
  private revealTick = 0;
  private landingTick = 0;
  private nudgeTick = 0;
  private lastNudgeAt = Number.NEGATIVE_INFINITY;
  private lastButton: { tap: string; at: number } | null = null;


  private snapshot: HomeSnapshot;
  private rowsFor: { entries: Entry[]; answered: Set<string>; rows: Row[] } | null = null;

  constructor(deps: HomeDeps) {
    this.deps = deps;
    this.clock = deps.clock ?? realClock;
    this.newId = deps.newId ?? (() => crypto.randomUUID());
    this.wire = new WireLog(this.clock, deps.cache);
    this.pacer = new StreamPacer((itemId, text) => this.reveal(itemId, text), this.clock);
    this.reply = new ReplyWatch(this.clock, {
      streaming: () => this.pacer.isStreaming,
      giveUp: () => this.giveUp(),
      settled: () => this.releaseHeld(),
      changed: () => this.emit(),
    });
    this.hub = new HubState(deps.send, () => this.emit(), deps.keep);
    this.things = this.hub;
    this.notices = new Notices(this.clock, () => this.emit());
    this.drafts = new Drafts({ newId: this.newId, upload: deps.upload, online: () => this.status === "online", changed: () => this.emit() });
    // 打开页面先把本机存的那一页摆出来。序号不跟着动：hello 照样报 0，服务端给最新的一页来换。
    const cached = this.wire.restore();
    if (cached.length > 0) {
      this.entries = cached;
      this.restored = true;
      this.landingTick++;
    }
    this.notices.disconnected(() => this.status !== "online");
    this.snapshot = this.build();
  }

  // MARK: 给界面的

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): HomeSnapshot => this.snapshot;

  /** 重连时报给服务端的最后一条序号。 */
  get lastSeq(): number {
    return this.wire.lastSeq;
  }

  /** 他在不在看：hello 里报，变了单独报。 */
  get presence(): Presence {
    return this.presenceValue;
  }

  /** 说一句。带着输入框上方待发的照片和文件。发出去了返回 true，输入框清空；没发出去字留在框里。 */
  say(text: string, options: { card?: string } = {}): boolean {
    const trimmed = text.trim();
    const { photos, files } = this.drafts;
    if (!trimmed && photos.length === 0 && files.length === 0) return false;
    const blocked = this.drafts.blocked();
    if (blocked) return this.refuse(blocked);
    const refs = files.flatMap((file) => (file.ref ? [file.ref] : []));
    const clientId = this.newId();
    const entry: Entry = {
      id: clientId,
      seq: 0,
      at: new Date(this.clock.now()).toISOString(),
      body: { type: "user", text: trimmed, clientId, ...(refs.length > 0 ? { files: refs } : {}), ...(options.card ? { card: options.card } : {}) },
      ...(photos.length > 0 ? { localPhotos: photos.map(({ url, width, height }) => ({ url, width, height })) } : {}),
    };
    this.entries = [...this.entries, entry];
    this.arrivalTick++;
    this.replyFailed = false;
    this.reply.begin();
    const sent = this.deps.send({
      type: "say",
      text: trimmed,
      clientId,
      ...(photos.length > 0 ? { images: photos.map(({ data, width, height }) => ({ data, width, height })) } : {}),
      ...(refs.length > 0 ? { files: refs.map((ref) => ref.id) } : {}),
      ...(options.card ? { card: options.card } : {}),
    });
    if (!sent) {
      this.entries = this.entries.filter((item) => item.id !== clientId);
      this.showToast("chat.notSent");
      this.reply.finish();
      this.emit();
      return false;
    }
    this.drafts.clear();
    this.emit();
    return true;
  }

  /** 卡片上的按钮：当作他说了这句话，带上是哪张卡，Sofy 在那张卡上接着办。同一个按钮两秒内连点只算一次。 */
  tap(text: string, card?: string): void {
    const tap = `${card ?? ""}|${text}`;
    const now = this.clock.now();
    if (this.lastButton?.tap === tap && now - this.lastButton.at < HomeStore.buttonGapMs) return;
    this.lastButton = { tap, at: now };
    this.say(text, card ? { card } : {});
  }

  /** 点选项等于说出那句话：选项先收起，服务端把那句话作为他说的回显过来，然后 Sofy 接着回。 */
  choose(choiceId: string): void {
    if (this.reply.replying) return;
    const item = this.entries.findLast((entry) => entry.body.type === "choices" && entry.body.choices.some((choice) => choice.id === choiceId));
    if (!item) return;
    this.answered = new Set(this.answered).add(item.id);
    this.reply.begin();
    if (!this.deps.send({ type: "choose", choiceId })) {
      const answered = new Set(this.answered);
      answered.delete(item.id);
      this.answered = answered;
      this.showToast("chat.choiceNotSent");
      this.reply.finish();
    }
    this.emit();
  }

  /** 停下 Sofy 正在说的这一句：已经收到的字马上全贴出来，正在输入收起，后端停下生成后发 done 定稿。 */
  stop(): void {
    if (!this.reply.replying) return;
    this.pacer.flushAll();
    this.reply.abandon();
    this.deps.send({ type: "stop" });
    this.emit();
  }

  /** 上一句没回上来，原样再要一遍。 */
  retry(): void {
    if (!this.replyFailed || this.reply.replying) return;
    this.replyFailed = false;
    this.reply.begin();
    if (!this.deps.send({ type: "retry" })) {
      this.replyFailed = true;
      this.showToast("chat.offlineRetry");
      this.reply.finish();
    }
    this.emit();
  }

  /** 长按 Sofy 的一条点个表情，点同一个是取消。 */
  react(itemId: string, emoji: string): void {
    const index = this.entries.findIndex((entry) => entry.id === itemId);
    const entry = this.entries[index];
    if (!entry || entry.body.type !== "sofy") return;
    const chosen = entry.body.userReaction === emoji ? undefined : emoji;
    const { userReaction: _, ...body } = entry.body;
    this.replace(index, { ...entry, body: chosen ? { ...body, userReaction: chosen } : body });
    this.deps.send({ type: "react", itemId, ...(chosen ? { emoji: chosen } : {}) });
    this.emit();
  }

  /** 他拍了拍 Sofy：对话里先出一行，她晃一下。回不回、怎么回是服务端那边 Sofy 自己定。 */
  nudge(): void {
    const now = this.clock.now();
    if (now - this.lastNudgeAt <= HomeStore.nudgeGapMs) return;
    this.lastNudgeAt = now;
    this.nudgeTick++;
    const local: Entry = { id: this.newId(), seq: 0, at: new Date(now).toISOString(), body: { type: "nudge", from: "user" } };
    this.entries = [...this.entries, local];
    if (!this.deps.send({ type: "nudge" })) this.entries = this.entries.filter((entry) => entry !== local);
    this.emit();
  }

  /** 往上翻到顶了：要更早的一页。 */
  loadOlder(): void {
    if (!this.olderAvailable || this.loadingOlder) return;
    const oldest = this.wire.oldestSeq();
    if (oldest === undefined) return;
    this.loadingOlder = this.deps.send({ type: "history", beforeSeq: oldest });
    this.emit();
  }

  /** 他切走或切回这个页面。 */
  setPresence(state: Presence): void {
    if (state === this.presenceValue) return;
    this.presenceValue = state;
    this.deps.send({ type: "presence", state });
    // 他走开了：最后一页现在就存下，等不到去抖的那一下了。
    if (state === "background") this.wire.save(true);
  }

  /** 待发的照片、文件，说明在 Drafts。加不进去弹一句。 */
  addPhoto(photo: DraftPhoto): boolean {
    const refused = this.drafts.addPhoto(photo);
    return refused ? this.refuse(refused) : true;
  }

  removePhoto(id: string): void {
    this.drafts.removePhoto(id);
  }

  addFile(file: Blob, name: string): void {
    const refused = this.drafts.addFile(file, name);
    if (refused) this.refuse(refused);
  }

  removeFile(id: string): void {
    this.drafts.removeFile(id);
  }

  /** 举报时带上的上下文：那条和它前面几句（他说的和 Sofy 说的）。 */
  reportContext(itemId: string, plain: (entry: Entry) => string): { from: "user" | "sofy"; text: string }[] {
    return reportContext(this.entries, itemId, plain);
  }

  showToast(id: HomeText, values?: MessageValues): void {
    this.notices.show(this.deps.text(id, values));
  }

  /** 界面自己要挂的一句（复制好了、举报发出去了），已经按他的语言写好。 */
  toast(text: string): void {
    this.notices.show(text);
    this.emit();
  }

  // MARK: 主控台（照 iPhone HomeModel 里主控台那部分）

  // 下面几样照原样转给 HubState，说明在那边。
  requestHub(): void {
    this.hub.request();
  }

  sendHub(message: ClientMessage): boolean {
    return this.hub.send(message);
  }

  readCard(key: string): boolean {
    return this.hub.readCard(key);
  }

  updateHub<K extends keyof HubData>(key: K, update: (value: HubData[K]) => HubData[K]): void {
    this.hub.update(key, update);
  }

  startWith(prompt: string): void {
    this.hub.startWith(prompt);
  }

  cardOpened(key: string): void {
    this.hub.cardOpened(key);
  }

  editionSeen(id: string): void {
    this.hub.editionSeen(id);
  }

  hideEdition(id: string): void {
    this.hub.hideEdition(id);
  }

  /** 置顶、改在追的事和在看的数，说明在 HubState。 */
  readonly things: Pick<HubState, "togglePin" | "editGoal" | "editMetric">;

  /**
   * 他在主控台收起一张卡：先在这里拿掉（过期时间改成现在），再告诉 Sofy，她记下来，当天不再出、以后少给这类。
   * 不给撤销：收起要先拖开或者长按再点一下，点了就是他确认过了。
   */
  dismissCard(key: string): void {
    const now = new Date(this.clock.now()).toISOString();
    const expire = <T extends FeedItem>(entry: T): T => (entry.body.type === "card" && entry.body.key === key ? { ...entry, body: { ...entry.body, keepUntil: now } } : entry);
    this.entries = this.entries.map(expire);
    this.wire.map(expire);
    this.deps.send({ type: "dismiss_card", key });
    this.emit();
  }

  setProfile(patch: { name?: string; sofyName?: string; photo?: string }): boolean {
    return this.hub.setProfile(patch);
  }

  /** 不用了（退出登录、换号）：停掉所有定时器，最后一页存下。 */
  dispose(): void {
    this.wire.dispose();
    this.pacer.reset();
    this.reply.dispose();
    this.notices.dispose();
    this.listeners.clear();
  }

  // MARK: 连接接进来的

  connectionChanged(status: ConnectionStatus): void {
    if (status === "offline" && this.status === "online") {
      if (this.reply.replying) this.reply.abandon();
      this.notices.disconnected(() => this.status !== "online");
    }
    if (status === "online") this.notices.connected();
    this.status = status;
    this.emit();
  }

  handle(message: ServerMessage): void {
    if (this.hub.handle(message)) return this.emit();
    switch (message.type) {
      case "sync": {
        this.synced = true;
        const landing = this.entries.length === 0 || this.restored;
        this.restored = false;
        if (message.replace) {
          this.entries = this.wire.replaceAll(message.items, this.entries);
          this.olderAvailable = message.hasMore ?? false;
          if (landing) this.landingTick++;
        } else {
          for (const item of message.items) this.upsert(item);
        }
        break;
      }
      case "history":
        {
        const older = this.wire.addOlder(message.items, this.entries);
        if (older.length > 0) this.entries = [...older, ...this.entries];
      }
        this.olderAvailable = message.hasMore;
        this.loadingOlder = false;
        break;
      case "item":
        this.received(message.item);
        break;
      case "delta":
        this.pacer.push(message.text, message.itemId);
        break;
      case "done": {
        const item = message.item;
        this.wire.saw(item.seq);
        this.pacer.finish(item.id, () => {
          this.upsert(item);
          this.releaseHeld();
          this.reply.finish();
          this.emit();
        });
        break;
      }
      case "remove":
        this.pacer.cancel(message.itemId);
        this.entries = this.entries.filter((entry) => entry.id !== message.itemId);
        this.hub.remove(message.itemId);
        this.wire.delete(message.itemId);
        this.wire.save();
        this.releaseHeld();
        this.reply.finish();
        break;
      case "state":
        if (message.state.thinking) this.reply.think();
        if (message.state.replying === false) this.reply.serverIdle();
        break;
      case "error":
        if (message.itemId) {
          this.pacer.cancel(message.itemId);
          this.wire.delete(message.itemId);
          this.entries = this.entries.filter((entry) => entry.id !== message.itemId);
          // 回话失败：最后一句是他说的，就在底下给个重试，不只弹一下就没了。
          if (this.lastSaidIsUser()) this.replyFailed = true;
          this.releaseHeld();
        }
        if (!this.replyFailed || !message.itemId) this.notices.show(message.message);
        // 只有某一句回话失败才带 itemId；别的错和回话无关。
        if (message.itemId) this.reply.finish();
        break;
      case "notify":
        this.deps.notify?.(message);
        break;
      case "account_auth":
        this.deps.accountAuth?.(message);
        return;
      case "device_call":
        // 网页做不了手机上的事（写日历这类）。hello 里没报这些工具，正常不会来；来了照实回，Sofy 按真实结果说话。
        this.deps.send({ type: "device_result", callId: message.callId, ok: false, error: "unsupported" });
        break;
      default:
        // 故事（世界）还没上网页版；新版服务端多出来的消息也走这里，跳过。
        return;
    }
    this.emit();
  }

  // MARK: 对话内部

  private received(item: FeedItem): void {
    const body = item.body;
    const shown = this.wire.get(item.id)?.body;
    // 他点的表情回来了：只换角标，不算 Sofy 有动静（不碰正在输入、压着的卡片）。
    if (body.type === "sofy" && shown?.type === "sofy" && body.userReaction !== shown.userReaction && JSON.stringify(body.blocks) === JSON.stringify(shown.blocks)) {
      this.upsert(item);
      return;
    }
    // 拍一拍不是回话：不碰正在输入，也不压着。
    if (body.type === "nudge") {
      if (!this.receivedNudge(item)) this.upsert(item);
      return;
    }
    const fromUser = body.type === "user";
    if (!fromUser) this.reply.activity();
    // Sofy 这一轮还没说完（还没出字，或者字还在吐），同一轮里工具做出来的卡片、小字先压着，等这句话说完再从下面滑进来；
    // 不然卡片先冒出来，上面的气泡后长出字来。她那条气泡本身不压；查资料的小字也不压，它收在她那句话上面。
    if (!fromUser && body.type !== "sofy" && !isProcessNote(body) && (this.pacer.isStreaming || this.reply.replying)) {
      this.wire.saw(item.seq);
      this.held.push(item);
      return;
    }
    this.upsert(item);
  }

  private upsert(item: FeedItem): void {
    const previous = this.wire.get(item.id);
    // 同一条换了更大的序号：后端把它挪到了对话最后（他说过话以后才更新的卡），这边也挪过去，不在原地改。
    const movedToEnd = previous !== undefined && previous.seq < item.seq;
    this.wire.put(item);
    const clientId = item.body.type === "user" ? item.body.clientId : undefined;
    const mine = clientId ? this.entries.findIndex((entry) => entry.id === clientId) : -1;
    if (mine >= 0) {
      // 服务端确认了他刚说的那句：沿用乐观插入时的 id，只换内容，列表不会当成删一条、插一条闪一下。刚发的照片手里就有，不用再下一遍。
      const local = this.entries[mine]!;
      this.replace(mine, { ...item, id: local.id, ...(local.localPhotos ? { localPhotos: local.localPhotos } : {}) });
      return;
    }
    const index = this.entries.findIndex((entry) => entry.id === item.id);
    if (index < 0) {
      this.entries = [...this.entries, item];
      this.arrivalTick++;
    } else if (movedToEnd) {
      this.entries = [...this.entries.slice(0, index), ...this.entries.slice(index + 1), item];
      this.arrivalTick++;
    } else {
      this.replace(index, item);
    }
  }

  private replace(index: number, entry: Entry): void {
    const next = this.entries.slice();
    next[index] = entry;
    this.entries = next;
  }

  /** 节奏器吐出来的一小段字贴进气泡。 */
  private reveal(itemId: string, text: string): void {
    const index = this.entries.findIndex((entry) => entry.id === itemId);
    const entry = this.entries[index];
    if (!entry) return;
    this.reply.activity();
    const body = entry.body;
    if (body.type === "sofy") {
      const blocks = body.blocks.slice();
      const last = blocks[blocks.length - 1];
      if (last?.type === "paragraph") blocks[blocks.length - 1] = { ...last, text: last.text + text };
      else blocks.push({ type: "paragraph", text });
      this.replace(index, { ...entry, body: { ...body, blocks } });
    } else if (body.type === "host") {
      this.replace(index, { ...entry, body: { ...body, text: body.text + text } });
    } else {
      return;
    }
    this.revealTick++;
    this.emit();
  }

  /** 说话期间压着的卡片和小字，按到达的先后放出来。 */
  private releaseHeld(): void {
    if (this.held.length === 0 || this.pacer.isStreaming || this.reply.replying) return;
    const items = this.held;
    this.held = [];
    for (const item of items) this.upsert(item);
  }

  /** 对话里最后一句是他说的（查资料的小字不算：查完没答上来，照样算没回上）。 */
  private lastSaidIsUser(): boolean {
    const last = this.entries.findLast((entry) => !isProcessNote(entry.body));
    return last?.body.type === "user";
  }

  private giveUp(): void {
    this.pacer.flushAll();
    this.reply.abandon();
    if (this.lastSaidIsUser()) this.replyFailed = true;
    else this.showToast("chat.unfinished");
    this.emit();
  }

  /** 服务端回来的拍一拍：他自己那一下换掉本地先插的那行；Sofy 拍回来的，她晃一下。 */
  private receivedNudge(item: FeedItem): boolean {
    if (item.body.type !== "nudge" || this.wire.has(item.id)) return false;
    if (item.body.from === "sofy") {
      this.nudgeTick++;
      return false;
    }
    const index = this.entries.findLastIndex((entry) => entry.body.type === "nudge" && entry.body.from === "user" && entry.seq === 0);
    if (index < 0) return false;
    this.wire.put(item);
    this.replace(index, { ...item, id: this.entries[index]!.id });
    return true;
  }

  private refuse(id: HomeText): false {
    this.showToast(id);
    this.emit();
    return false;
  }

  // MARK: 一帧

  private emit(): void {
    this.snapshot = this.build();
    for (const listener of this.listeners) listener();
  }

  private build(): HomeSnapshot {
    if (this.rowsFor?.entries !== this.entries || this.rowsFor.answered !== this.answered) {
      this.rowsFor = { entries: this.entries, answered: this.answered, rows: visibleRows(this.entries, this.answered) };
    }
    const rows = this.rowsFor.rows;
    const last = rows[rows.length - 1];
    const replying = this.reply.replying;
    const showsTyping = replying && (!last || (last.kind === "entry" && last.entry.body.type === "user") || last.kind === "steps" || this.reply.quiet);
    return {
      entries: this.entries,
      hubEntries: this.hub.merged(this.entries),
      rows,
      status: this.status,
      synced: this.synced,
      restored: this.restored,
      olderAvailable: this.olderAvailable,
      loadingOlder: this.loadingOlder,
      networkTrouble: this.notices.networkTrouble,
      replying,
      showsTyping,
      typingFollowsSofy: last !== undefined && speakerOf(last) === "sofy",
      thinking: this.reply.thinking,
      replyFailed: this.replyFailed,
      showsSkeleton: !this.synced && this.entries.length === 0,
      toast: this.notices.toast,
      draftPhotos: this.drafts.photos,
      draftFiles: this.drafts.files,
      profile: this.hub.profile,
      hub: this.hub.data,
      hiddenEditions: this.hub.hiddenEditions,
      ...this.hub.kept(),
      prefill: this.hub.prefill,
      arrivalTick: this.arrivalTick,
      revealTick: this.revealTick,
      landingTick: this.landingTick,
      nudgeTick: this.nudgeTick,
    };
  }
}

