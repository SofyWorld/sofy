import type { Connection, WSMessage } from "agents";
import type { ClientMessage } from "@sofy/protocol";
import { parseClientMessage } from "../../domains/conversation/client-message.ts";
import { DEVICE_ADD_EVENT } from "../../domains/tools/calendar.ts";
import { DEVICE_TOOLS } from "../../domains/tools/index.ts";
import { log } from "../../platform/log.ts";
import { catalog, REOPEN_AFTER_MS, SECTIONS_EDIT_MS } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

type Message<Type extends ClientMessage["type"]> = Extract<ClientMessage, { type: Type }>;

/**
 * App 发来的 WebSocket 消息：先限流，再按种类交给管它的那一块。
 * 这里只分发；连上时（hello）和回到前台时（presence）要一起做的几样写在下面。
 */
export class ClientMessages {
  constructor(private readonly wiring: SofyWiring) {}

  handle(connection: Connection, raw: WSMessage): void {
    const { host, devices, profile } = this.wiring;
    // 心跳平常由运行时自己回（见 lifecycle.ts）；漏到这里也回一个，别当成看不懂的消息弹给他。
    if (raw === "ping") {
      connection.send("pong");
      return;
    }
    const message = parseClientMessage(raw);
    if (!devices.admit(connection, message?.type)) return;
    if (!message) {
      host.send(connection, { type: "error", code: "bad_message", message: profile.uiMsg("error.badMessage") });
      return;
    }
    this.route(connection, message);
  }

  private route(connection: Connection, message: ClientMessage): void {
    const w = this.wiring;
    const { host, stores } = w;
    const send = (reply: Parameters<typeof host.send>[1]) => host.send(connection, reply);
    const background = (event: string, work: Promise<unknown>) => void work.catch((error: unknown) => log.error(event, { user: host.name }, error));
    switch (message.type) {
      case "hello":
        return this.hello(connection, message);
      case "presence":
        return this.presence(connection, message);
      case "say":
        return w.conversation.say(connection, message);
      case "choose":
        return w.conversation.choose(connection, message.choiceId);
      case "list_worlds":
        return send({ type: "worlds", worlds: w.worlds.list(), catalog: catalog() });
      case "list_upcoming":
        return background("upcoming.send_failed", this.sendUpcoming(connection));
      case "list_memories":
        return send(w.memory.memoriesMessage());
      case "list_tracked":
        send(w.tracked.message());
        // 第一次上这一版的、隔了几个小时才打开的：要重排的方块在后台排，排好再发。
        host.ctx.waitUntil(w.tracked.layout(new Date()));
        return;
      case "list_goals":
        send(w.pages.goalsMessage());
        // 从线头来的事还没起名、分话题的，在后台起好再发一次（thing-names.ts）。
        host.ctx.waitUntil(w.goals.nameThings());
        return;
      case "edit_goal":
        return background("goals.edit_failed", w.goals.editFromPage(connection, message));
      case "edit_metric":
        if (w.tracked.edit(message)) send(w.tracked.message());
        return;
      case "history":
        return w.pages.sendHistory(connection, message.beforeSeq);
      case "list_tools":
        return w.toolkit.send(connection);
      case "set_tool":
        return w.toolkit.set(connection, message.id, message.enabled);
      case "open_world":
        return background("sofy.open_world_failed", w.worlds.open(connection, message.requestId, { ...message.request, purpose: "fun" }));
      case "accept_invite":
        return background("sofy.accept_invite_failed", w.worlds.acceptInvite(connection, message.inviteId, message.requestId));
      case "returned":
        return background("sofy.world_returned_failed", w.worlds.returned(message.worldId));
      case "event_added":
        if (!w.shelf.eventAdded(message.itemId)) send({ type: "error", code: "bad_message", message: w.profile.uiMsg("error.eventMissing") });
        return;
      case "list_skills":
        return background("skills.send_failed", w.skills.message().then(send));
      case "set_skill":
      case "remove_skill": {
        const refused = w.skills.edit(message);
        if (refused) send({ type: "error", code: "bad_message", message: refused });
        return;
      }
      case "remove_skill_note":
        return background("skills.remove_note_failed", w.skills.removeNote(message.skillId, message.noteId));
      case "list_learned":
        return send(w.memory.learnedMessage());
      case "edit_memory":
        return background("memory.edit", w.memory.editMemory(message.id, message.action, message.text).then(() => w.memory.scheduleSectionsRefresh(SECTIONS_EDIT_MS)));
      case "edit_learned":
        w.memory.editLearned(message.id, message.action, message.text);
        host.broadcast(w.memory.learnedMessage());
        return;
      case "set_learning":
        return this.setLearning(message);
      case "react":
        return w.gestures.react(message.itemId, message.emoji);
      case "nudge":
        return w.gestures.nudge();
      case "dismiss_card":
        return w.agenda.dismissCard(message.key);
      case "media_gone":
        return background("card.media_gone_failed", w.templater.mediaGone(message.key, message.ids));
      case "drop_interest":
        return this.dropInterest(message.id);
      case "open_card":
        return stores.proactive.opened(message.key.slice(0, 40), new Date());
      case "read_card":
        return w.reports.read(message.key);
      case "edition_seen":
        // 报过一次就说明这台 App 会报：以后看没看只认报上来的（见 editionRead）。
        w.profile.set("edition_seen", "1");
        if (stores.editions.markSeen(message.id.slice(0, 40))) log.info("edition.seen", { user: host.name, edition: message.id.slice(0, 40) });
        return;
      case "card_attention":
        return stores.attention.save(message, new Date());
      case "device_context":
        return this.deviceContext(message);
      case "page_signal": {
        const note = stores.taste.signal(message.itemId, message.signal, message.distilled, new Date(), w.mind.learningPaused);
        log.info("cards.signal", { user: host.name, signal: message.signal, item: message.itemId, noteChars: note.length });
        return;
      }
      case "device_result":
        return w.devices.answer(message.callId, message.ok ? { ok: true, ...(message.detail ? { detail: message.detail } : {}) } : { ok: false, error: message.error ?? "failed" });
      case "stop":
        // 只停正在说的这一句；排在后面的照常回。
        return w.turns.requestStop();
      case "retry":
        return w.conversation.retry(connection);
      case "push_token":
        // 每次连上都报一次：记下这台设备，算它刚刚在用；token 记在连接上，他在这台上说话时也算在用。
        return w.devices.rememberPushDevice(connection, { channel: "apns", token: message.token, environment: message.environment, platform: message.platform ?? "ios" });
      case "push_register":
        // 安卓（FCM）、浏览器（Web Push）的推送，和上面一样每次连上报一次。
        return w.devices.rememberPushDevice(connection, { channel: message.channel, token: message.token, ...(message.keys ? { keys: message.keys } : {}), platform: message.platform });
      case "notifications":
        // 他在这台设备上关掉、打开了 Sofy 的通知。推送 token 回来走上面两条。
        return w.devices.setNotifications(connection, message.on, message.token);
      case "set_profile":
        return w.pages.updateProfile(message);
    }
  }

  /** 连上了：记下这台设备，主控台、对话、各页一起推下去，他在看就算打开了 App。 */
  private hello(connection: Connection, message: Message<"hello">): void {
    const w = this.wiring;
    const { host, devices, profile } = w;
    const send = (reply: Parameters<typeof host.send>[1]) => host.send(connection, reply);
    // 这台设备会执行哪些工具、是什么设备、他在不在看，记在连接上（休眠醒来也还在）。
    const now = new Date();
    const presence = message.presence ?? "foreground";
    w.account.noteBuildChannel(message.client?.channel, now);
    devices.patch(connection, {
      tools: (message.tools ?? []).filter((tool) => (DEVICE_TOOLS as readonly string[]).includes(tool)),
      ...(message.client ? { client: message.client } : {}),
      presence,
      ...(presence === "foreground" ? { activeAt: now.toISOString() } : { awayAt: now.toISOString() }),
    });
    // 打开 App 时把钱包重取一次：刚买了订阅、加量包，或者管理口调过，马上生效。
    void w.budget.refresh();
    if (message.timezone) {
      w.stores.surroundings.noteTimezone(profile.get("timezone"), message.timezone, now);
      profile.set("timezone", message.timezone);
    }
    if (message.locale) profile.set("locale", message.locale);
    // 主控台先到（还摆着的卡、近期一期），再是对话那一页：打开主控台不用等对话。
    send({ type: "shelf", items: w.shelf.items(now) });
    send(w.pages.editionsMessage());
    w.pages.sync(connection, message.lastSeq);
    void w.conversation.sendCutOrphans(connection).catch((error: unknown) => log.warn("hello.cut_orphans_failed", { user: host.name }, error));
    send(w.pages.profileMessage());
    // 记忆、学到的、工具页、接下来（P 线）：连上就一起推下去，App 不用再一样一样要（省一次来回，三四百毫秒）。
    // 排在对话后面，不挡第一屏；老的 App 照旧会再要（list_memories 这些），多收一份不打紧。
    send(w.memory.memoriesMessage());
    send(w.memory.learnedMessage());
    w.toolkit.send(connection);
    void this.sendUpcoming(connection).catch((error: unknown) => log.warn("hello.upcoming_failed", { user: host.name }, error));
    // 在后台连上的（浏览器启动时恢复的标签页）不算他打开了 App：等他真的切过来（presence）再算。
    if (presence === "foreground") this.opened(connection, now);
    // 能改日历的设备（手机）连上了：记下他有这样一台，手机没连着时记下的日历补上。
    if (devices.state(connection).tools?.includes(DEVICE_ADD_EVENT)) {
      devices.noteCalendarDevice(now);
      void w.calendar.replay().catch((error: unknown) => log.error("calendar.replay", {}, error));
    }
  }

  /** 网页、电脑版切到后台、回到前台。 */
  private presence(connection: Connection, message: Message<"presence">): void {
    const w = this.wiring;
    const { devices } = w;
    const now = new Date();
    const state = devices.state(connection);
    if (message.state === "background") {
      if (state.presence !== "background") devices.patch(connection, { presence: "background", awayAt: now.toISOString() });
      return;
    }
    if (state.presence !== "background") return;
    const away = Date.parse(state.awayAt ?? "");
    devices.patch(connection, { presence: "foreground", activeAt: now.toISOString() });
    devices.notePushDeviceActive(connection);
    // 切走一小会儿又回来不算；离开一阵了再回来，和 iPhone 重新打开一样：重取钱包、更新近期、想想要不要先开口。
    if (Number.isFinite(away) && now.getTime() - away < REOPEN_AFTER_MS) {
      devices.activate(connection);
      return;
    }
    void w.budget.refresh();
    w.host.send(connection, w.pages.editionsMessage());
    this.opened(connection, now);
  }

  /** 他打开了 App（或者回到了在后台待了一阵的网页、电脑版）：这台成了他正在用的，记进作息，想想要不要先开口。 */
  private opened(connection: Connection, now: Date): void {
    const w = this.wiring;
    w.devices.activate(connection);
    // 时区变了多半是出门了，打开的时刻算进作息（见 surroundings.ts）。
    w.stores.surroundings.noteOpen(now);
    w.planner.onOpen(w.agenda.markSeen());
  }

  /** "接下来"那一页要的提醒：绝对时间，客户端自己按今天、明天分组。 */
  private async sendUpcoming(connection: Connection): Promise<void> {
    this.wiring.host.send(connection, await this.wiring.reminders.message());
  }

  private setLearning(message: Message<"set_learning">): void {
    const w = this.wiring;
    if (message.reset) {
      w.mind.forgetPreferences(new Date());
      w.stores.taste.reset();
    }
    if (message.paused !== undefined) w.mind.setLearningPaused(message.paused);
    w.host.broadcast(w.memory.learnedMessage());
  }

  /** 他在记忆页说不感兴趣了：关掉这个兴趣、记成划掉，下次想兴趣时不再加回来。 */
  private dropInterest(id: string): void {
    const { proactive } = this.wiring.stores;
    const thread = proactive.thread(id);
    if (thread?.kind !== "interest") return;
    proactive.applyThreads([{ id: thread.id, close: true }], new Date());
    proactive.dismiss(`interest-${thread.id}`.slice(0, 40), `兴趣「${thread.title}」（他说不感兴趣了）`, new Date());
    this.wiring.host.broadcast(this.wiring.pages.editionsMessage());
  }

  /** 设备报上来身边的情况：位置、天气、日历里明早的事。 */
  private deviceContext(message: Message<"device_context">): void {
    const w = this.wiring;
    const now = new Date();
    w.stores.surroundings.saveContext(message, now);
    if (message.place) void w.stores.surroundings.refreshWeather(now, w.profile.timezone);
    // 日历里明早多了一件早的事：早上那期跟着提前。
    if (message.calendar) void w.edition.retimeTidy();
  }
}
