import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClientMessage, FeedBody, FeedItem } from "@sofy/protocol";
import { FeedCache } from "./cache.ts";
import { FakeClock } from "./clock.ts";
import { HomeStore } from "./home.ts";
import { StreamPacer } from "./pacer.ts";
import { MemoryStorage } from "./session.ts";

function setup(options: { online?: boolean; storage?: MemoryStorage } = {}) {
  const clock = new FakeClock();
  const sent: ClientMessage[] = [];
  let connected = options.online ?? true;
  let ids = 0;
  const storage = options.storage ?? new MemoryStorage();
  const store = new HomeStore({
    send: (message) => {
      if (!connected) return false;
      sent.push(message);
      return true;
    },
    text: (id) => id,
    clock,
    cache: new FeedCache(storage, "user-1"),
    newId: () => `local-${++ids}`,
  });
  store.connectionChanged(connected ? "online" : "offline");
  return {
    clock,
    sent,
    store,
    storage,
    snap: () => store.getSnapshot(),
    setOnline(value: boolean) {
      connected = value;
      store.connectionChanged(value ? "online" : "offline");
    },
  };
}

let seq = 100;
function item(id: string, body: FeedBody, at = "2026-10-28T08:00:00Z"): FeedItem {
  return { id, seq: ++seq, at, body };
}
const sofy = (text: string): FeedBody => ({ type: "sofy", blocks: [{ type: "paragraph", text }] });
const texts = (store: HomeStore) =>
  store.getSnapshot().rows.map((row) => {
    if (row.kind === "steps") return `steps:${row.steps.map((step) => step.text).join("|")}`;
    if (row.kind === "cards") return `cards:${row.entries.length}`;
    const body = row.entry.body;
    if (body.type === "user") return `user:${body.text}`;
    if (body.type === "sofy") return `sofy:${body.blocks.map((block) => ("text" in block ? block.text : "")).join("")}`;
    if (body.type === "card") return `card:${body.title}`;
    return body.type;
  });

test("说一句：先乐观插进去，服务端回显换内容不换 id，Sofy 一边出字一边贴，说完收起正在输入", () => {
  const { clock, sent, store, snap } = setup();
  assert.equal(store.say("  在吗  "), true);
  assert.deepEqual(sent[0], { type: "say", text: "在吗", clientId: "local-1" });
  assert.equal(snap().showsTyping, true);
  assert.equal(snap().replying, true);

  store.handle({ type: "item", item: { ...item("u1", { type: "user", text: "在吗", clientId: "local-1" }) } });
  assert.deepEqual(snap().entries.map((entry) => entry.id), ["local-1"], "沿用乐观插入的 id");
  assert.equal(store.lastSeq, seq);

  store.handle({ type: "item", item: item("s1", sofy("")) });
  assert.deepEqual(texts(store), ["user:在吗"], "还没出字的气泡先不显示");
  assert.equal(snap().showsTyping, true);
  store.handle({ type: "delta", itemId: "s1", text: "在的，" });
  store.handle({ type: "delta", itemId: "s1", text: "你说。" });
  clock.advance(StreamPacer.tickMs * 20);
  assert.deepEqual(texts(store), ["user:在吗", "sofy:在的，你说。"]);
  assert.equal(snap().showsTyping, false, "出字了，正在输入收起");
  assert.equal(snap().replying, true, "还没 done，停止键还在");

  store.handle({ type: "done", item: { ...item("s1", sofy("在的，你说。")) } });
  clock.advance(StreamPacer.tickMs * 2);
  assert.equal(snap().replying, false);
  assert.deepEqual(texts(store), ["user:在吗", "sofy:在的，你说。"]);
});

test("没连上：这句收回来，字留在框里（返回 false），弹一句", () => {
  const { store, snap } = setup({ online: false });
  assert.equal(store.say("你好"), false);
  assert.equal(snap().entries.length, 0);
  assert.equal(snap().replying, false);
  assert.equal(snap().toast, "chat.notSent");
});

test("她说话时到的卡片先压着，说完从下面出来；查资料的小字不压，收在她那句话上面", () => {
  const { clock, store } = setup();
  store.say("帮我查查明天的天气");
  store.handle({ type: "item", item: item("n1", { type: "note", symbol: "magnifyingglass", text: "查了明天的天气" }) });
  assert.deepEqual(texts(store), ["user:帮我查查明天的天气", "steps:查了明天的天气"]);
  store.handle({ type: "item", item: item("s1", sofy("")) });
  store.handle({ type: "delta", itemId: "s1", text: "明天晴。" });
  store.handle({ type: "item", item: item("c1", { type: "card", title: "明天天气", blocks: [] }) });
  store.handle({ type: "item", item: item("n2", { type: "note", symbol: "doc.text", text: "看了天气预报" }) });
  clock.advance(StreamPacer.tickMs * 5);
  assert.deepEqual(texts(store), ["user:帮我查查明天的天气", "steps:查了明天的天气|看了天气预报", "sofy:明天晴。"], "卡片压着，小字并进同一组");
  store.handle({ type: "done", item: item("s1", sofy("明天晴。")) });
  clock.advance(StreamPacer.tickMs * 2);
  assert.deepEqual(texts(store), ["user:帮我查查明天的天气", "steps:查了明天的天气|看了天气预报", "sofy:明天晴。", "card:明天天气"]);
});

test("回话出错：撤掉半截那条，最后一句是他说的就给重试，点了发 retry", () => {
  const { sent, store, snap } = setup();
  store.say("讲个笑话");
  store.handle({ type: "item", item: item("s1", sofy("")) });
  store.handle({ type: "error", code: "model_unavailable", message: "模型忙", itemId: "s1" });
  assert.equal(snap().replyFailed, true);
  assert.equal(snap().replying, false);
  assert.equal(snap().toast, null, "有重试就不再弹一句");
  store.retry();
  assert.deepEqual(sent.at(-1), { type: "retry" });
  assert.equal(snap().replyFailed, false);
  assert.equal(snap().replying, true);
});

test("和回话无关的错只弹一句", () => {
  const { store, snap } = setup();
  store.handle({ type: "error", code: "bad_message", message: "这个选项已经过期了" });
  assert.equal(snap().toast, "这个选项已经过期了");
  assert.equal(snap().replyFailed, false);
});

test("回话停住一秒多再显示正在输入；一分钟没动静就不等了", () => {
  const { clock, store, snap } = setup();
  store.say("写首诗");
  store.handle({ type: "item", item: item("s1", sofy("")) });
  store.handle({ type: "delta", itemId: "s1", text: "好。" });
  clock.advance(StreamPacer.tickMs * 2);
  assert.equal(snap().showsTyping, false);
  clock.advance(HomeStore.quietMs + HomeStore.watchEveryMs);
  assert.equal(snap().showsTyping, true, "中途停住了");
  assert.equal(snap().typingFollowsSofy, true);
  store.handle({ type: "delta", itemId: "s1", text: "床前" });
  clock.advance(StreamPacer.tickMs);
  assert.equal(snap().showsTyping, false, "又出字了");
  clock.advance(HomeStore.giveUpMs + HomeStore.watchEveryMs * 2);
  assert.equal(snap().replying, false);
  assert.equal(snap().replyFailed, false, "最后一句是她说的，不给重试");
  assert.equal(snap().toast, "chat.unfinished");
});

test("后端说都回完了：字吐完就收起停止键，不管自己数到几", () => {
  const { clock, store, snap } = setup();
  store.say("一");
  store.say("二");
  store.handle({ type: "item", item: item("s1", sofy("")) });
  store.handle({ type: "delta", itemId: "s1", text: "合起来回你。" });
  store.handle({ type: "done", item: item("s1", sofy("合起来回你。")) });
  store.handle({ type: "state", state: { mode: "reality", replying: false } });
  assert.equal(snap().replying, true, "字还在吐");
  clock.advance(StreamPacer.tickMs * 10);
  assert.equal(snap().replying, false);
});

test("停下：已经收到的字马上全贴出来，发 stop", () => {
  const { sent, store, snap } = setup();
  store.say("讲讲");
  store.handle({ type: "item", item: item("s1", sofy("")) });
  store.handle({ type: "delta", itemId: "s1", text: "很长很长的一段话" });
  store.stop();
  assert.deepEqual(sent.at(-1), { type: "stop" });
  assert.equal(snap().replying, false);
  assert.deepEqual(texts(store).at(-1), "sofy:很长很长的一段话");
});

test("点选项：选项马上收起；没发出去放回来", () => {
  const { sent, store, snap, setOnline } = setup();
  store.handle({ type: "item", item: item("q1", { type: "choices", choices: [{ id: "a", title: "好", emphasis: "primary" }, { id: "b", title: "再说", emphasis: "secondary" }] }) });
  assert.deepEqual(texts(store), ["choices"]);
  setOnline(false);
  store.choose("a");
  assert.deepEqual(texts(store), ["choices"], "没发出去，选项还在");
  assert.equal(snap().toast, "chat.choiceNotSent");
  setOnline(true);
  store.choose("a");
  assert.deepEqual(sent.at(-1), { type: "choose", choiceId: "a" });
  assert.deepEqual(texts(store), []);
});

test("打开先摆本机存的那页；服务端的最近一页整页换上，没回显的那句留在最后", () => {
  const storage = new MemoryStorage();
  const first = setup({ storage });
  first.store.handle({ type: "sync", items: [item("u1", { type: "user", text: "早", clientId: "c0" }), item("s1", sofy("早呀"))], state: { mode: "reality" }, replace: true });
  first.store.dispose();

  const { store, snap } = setup({ storage });
  assert.deepEqual(texts(store), ["user:早", "sofy:早呀"]);
  assert.equal(snap().restored, true);
  assert.equal(store.lastSeq, 0, "序号不从本机来，hello 照样报 0");
  const landing = snap().landingTick;
  store.say("今天干嘛");
  store.handle({ type: "sync", items: [item("u1", { type: "user", text: "早", clientId: "c0" }), item("s1", sofy("早呀")), item("s2", sofy("记得喝水"))], state: { mode: "reality" }, replace: true, hasMore: true });
  assert.deepEqual(texts(store), ["user:早", "sofy:早呀", "sofy:记得喝水", "user:今天干嘛"]);
  assert.equal(snap().landingTick, landing + 1, "整页摆上落到最新一条");
  assert.equal(snap().olderAvailable, true);
  assert.equal(snap().restored, false);
});

test("往上翻：要最早一条之前的，接在最前面", () => {
  const { sent, store, snap } = setup();
  const s5 = { ...item("s5", sofy("五")), seq: 5 };
  store.handle({ type: "sync", items: [s5], state: { mode: "reality" }, replace: true, hasMore: true });
  store.loadOlder();
  assert.deepEqual(sent.at(-1), { type: "history", beforeSeq: 5 });
  assert.equal(snap().loadingOlder, true);
  store.loadOlder();
  assert.equal(sent.filter((message) => message.type === "history").length, 1, "在取就不重复要");
  store.handle({ type: "history", items: [{ ...item("s3", sofy("三")), seq: 3 }, { ...item("s4", sofy("四")), seq: 4 }], hasMore: false });
  assert.deepEqual(texts(store), ["sofy:三", "sofy:四", "sofy:五"]);
  assert.equal(snap().olderAvailable, false);
  assert.equal(snap().loadingOlder, false);
});

test("同一条换了更大的序号挪到最后，序号不变就原地改", () => {
  const { store } = setup();
  const card = item("c1", { type: "card", title: "跑步计划", blocks: [] });
  store.handle({ type: "sync", items: [card, item("s1", sofy("好"))], state: { mode: "reality" }, replace: true });
  store.handle({ type: "item", item: { ...card, body: { type: "card", title: "跑步计划（改）", blocks: [] } } });
  assert.deepEqual(texts(store), ["card:跑步计划（改）", "sofy:好"]);
  store.handle({ type: "item", item: { ...card, seq: card.seq + 50, body: { type: "card", title: "跑步计划（第二周）", blocks: [] } } });
  assert.deepEqual(texts(store), ["sofy:好", "card:跑步计划（第二周）"]);
});

test("点表情：先换上，发 react；点同一个取消。服务端回来的只换角标，不算她有动静", () => {
  const { sent, store, snap } = setup();
  store.handle({ type: "sync", items: [item("s1", sofy("加油"))], state: { mode: "reality" }, replace: true });
  store.react("s1", "❤️");
  assert.deepEqual(sent.at(-1), { type: "react", itemId: "s1", emoji: "❤️" });
  const body = snap().entries[0]!.body;
  assert.equal(body.type === "sofy" && body.userReaction, "❤️");
  store.react("s1", "❤️");
  assert.deepEqual(sent.at(-1), { type: "react", itemId: "s1" });
  store.say("谢谢");
  store.handle({ type: "item", item: { id: "s1", seq: seq, at: "2026-10-28T08:00:00Z", body: { type: "sofy", blocks: [{ type: "paragraph", text: "加油" }], userReaction: "👍" } } });
  assert.equal(snap().showsTyping, true, "还在等她回");
});

test("拍一拍：本地先出一行，服务端回来的那行换掉它；她拍回来头像晃一下", () => {
  const { clock, sent, store, snap } = setup();
  store.nudge();
  store.nudge();
  assert.equal(sent.filter((message) => message.type === "nudge").length, 1, "一秒半内只算一次");
  const local = snap().entries[0]!;
  store.handle({ type: "item", item: item("n1", { type: "nudge", from: "user" }) });
  assert.equal(snap().entries.length, 1);
  assert.equal(snap().entries[0]!.id, local.id, "id 不变，不闪");
  const tick = snap().nudgeTick;
  store.handle({ type: "item", item: item("n2", { type: "nudge", from: "sofy" }) });
  assert.equal(snap().nudgeTick, tick + 1);
  assert.equal(snap().entries.length, 2);
  clock.advance(HomeStore.nudgeGapMs + 1);
  store.nudge();
  assert.equal(sent.filter((message) => message.type === "nudge").length, 2);
});

test("连不上 12 秒才说网络不好；断一下马上连回来不说", () => {
  const { clock, store, snap, setOnline } = setup({ online: false });
  clock.advance(HomeStore.troubleAfterMs - 1);
  assert.equal(snap().networkTrouble, false);
  clock.advance(1);
  assert.equal(snap().networkTrouble, true);
  setOnline(true);
  assert.equal(snap().networkTrouble, false);
  setOnline(false);
  clock.advance(3_000);
  setOnline(true);
  clock.advance(HomeStore.troubleAfterMs);
  assert.equal(snap().networkTrouble, false);
  assert.equal(store.getSnapshot().status, "online");
});

test("断线时正在等的回话一笔勾销", () => {
  const { store, snap, setOnline } = setup();
  store.say("在吗");
  setOnline(false);
  assert.equal(snap().replying, false);
});

test("文件：传完才能发，传坏了要拿掉；最多 4 个，太大的不收", async () => {
  const clock = new FakeClock();
  const sent: ClientMessage[] = [];
  let finishUpload: (ok: boolean) => void = () => {};
  const store = new HomeStore({
    send: (message) => (sent.push(message), true),
    text: (id) => id,
    clock,
    newId: (() => {
      let n = 0;
      return () => `id-${++n}`;
    })(),
    upload: (_file, name) =>
      new Promise((resolve, reject) => {
        finishUpload = (ok) => (ok ? resolve({ id: `f-${name}`, name, kind: "pdf", size: 3 }) : reject(new Error("坏了")));
      }),
  });
  store.connectionChanged("online");
  store.addFile(new Blob(["abc"]), "a.pdf");
  assert.equal(store.say("看看"), false);
  assert.equal(store.getSnapshot().toast, "chat.fileUploading");
  finishUpload(true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(store.getSnapshot().draftFiles[0]!.state, "ready");
  assert.equal(store.say("看看"), true);
  assert.deepEqual(sent.at(-1), { type: "say", text: "看看", clientId: "id-2", files: ["f-a.pdf"] });
  assert.equal(store.getSnapshot().draftFiles.length, 0);

  store.addFile(new Blob(["x"]), "b.pdf");
  finishUpload(false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(store.say(""), false);
  assert.equal(store.getSnapshot().toast, "chat.fileFailed");

  store.addFile({ size: 21 * 1024 * 1024 } as Blob, "big.zip");
  assert.equal(store.getSnapshot().toast, "chat.fileTooBig");
});

test("照片随话发出，回显以后照样用本机那张", () => {
  const { sent, store, snap } = setup();
  store.addPhoto({ id: "p1", url: "blob:1", width: 1280, height: 960, data: "AAAA" });
  store.say("");
  assert.deepEqual(sent.at(-1), { type: "say", text: "", clientId: "local-1", images: [{ data: "AAAA", width: 1280, height: 960 }] });
  store.handle({ type: "item", item: item("u1", { type: "user", text: "", clientId: "local-1", images: [{ id: "img1", width: 1280, height: 960 }] }) });
  const entry = snap().entries[0]!;
  assert.deepEqual(entry.localPhotos, [{ url: "blob:1", width: 1280, height: 960 }]);
  assert.equal(entry.body.type === "user" && entry.body.images?.[0]?.id, "img1");
});

test("卡片按钮两秒内连点只算一次", () => {
  const { clock, sent, store } = setup();
  store.tap("现在就开始", "goal-run");
  store.tap("现在就开始", "goal-run");
  assert.equal(sent.filter((message) => message.type === "say").length, 1);
  assert.deepEqual(sent.at(-1), { type: "say", text: "现在就开始", clientId: "local-1", card: "goal-run" });
  clock.advance(HomeStore.buttonGapMs);
  store.tap("现在就开始", "goal-run");
  assert.equal(sent.filter((message) => message.type === "say").length, 2);
});

test("网页做不了的设备工具照实回 unsupported；主控台的数据收着", () => {
  const { sent, store, snap } = setup();
  store.handle({ type: "device_call", callId: "k1", tool: "calendar.add_event", input: {} });
  assert.deepEqual(sent.at(-1), { type: "device_result", callId: "k1", ok: false, error: "unsupported" });
  store.handle({ type: "upcoming", reminders: [] });
  assert.deepEqual(snap().hub.upcoming, { type: "upcoming", reminders: [] });
  store.handle({ type: "profile", name: "Alex", sofyName: "小索" });
  assert.deepEqual(snap().profile, { name: "Alex", sofyName: "小索" });
});

test("主控台：打开时要提醒、数、记忆和能力目录；先在本地改掉，服务端那份再整份盖上", () => {
  const { sent, store, snap } = setup();
  store.requestHub();
  assert.deepEqual(
    sent.map((message) => message.type),
    ["list_upcoming", "list_goals", "list_tracked", "list_memories", "list_tools"],
  );
  store.handle({ type: "memories", items: [{ id: 1, kind: "fact", text: "在学日语", observedAt: "2026-10-27T08:00:00Z" }] });
  store.updateHub("memories", (memories) => memories && { ...memories, items: memories.items.filter((memory) => memory.id !== 1) });
  assert.deepEqual(snap().hub.memories?.items, []);
  assert.equal(store.sendHub({ type: "edit_memory", id: 1, action: "remove" }), true);
  assert.deepEqual(sent.at(-1), { type: "edit_memory", id: 1, action: "remove" });
});

test("收起一张卡：这里先过期（存本机的那页也是），再告诉 Sofy；点开一张卡也告诉她", () => {
  const { clock, sent, store, snap, storage } = setup();
  store.handle({ type: "sync", items: [item("c1", { type: "card", title: "取快递", blocks: [], key: "parcel", shelf: "now" })], state: { mode: "reality" }, replace: true });
  store.dismissCard("parcel");
  const body = snap().entries[0]!.body;
  assert.equal(body.type === "card" && body.keepUntil, new Date(clock.now()).toISOString());
  assert.deepEqual(sent.at(-1), { type: "dismiss_card", key: "parcel" });
  clock.advance(HomeStore.cacheDelayMs);
  const cached = new FeedCache(storage, "user-1").load();
  assert.equal(cached[0]?.body.type === "card" && cached[0].body.keepUntil, body.type === "card" ? body.keepUntil : "");
  store.cardOpened("parcel");
  assert.deepEqual(sent.at(-1), { type: "open_card", key: "parcel" });
});

test("近期页摆出一期就告诉 Sofy 看过了，同一期只报一次，没连上等下次再报", () => {
  const { sent, store, setOnline } = setup();
  setOnline(false);
  store.editionSeen("2026-10-30-morning");
  setOnline(true);
  store.editionSeen("2026-10-30-morning");
  store.editionSeen("2026-10-30-morning");
  assert.equal(sent.filter((message) => message.type === "edition_seen").length, 1);
  assert.deepEqual(sent.at(-1), { type: "edition_seen", id: "2026-10-30-morning" });
});

test("收起一期的封面：马上藏住；没连上时没告诉到服务端，下次发来的各期里还有它就补发一次", () => {
  const { sent, store, snap, setOnline } = setup();
  const editions = (ids: string[]) => ({
    type: "editions" as const,
    editions: ids.map((id) => ({ id, day: "2026-10-28", slot: "morning" as const, lead: "早", items: [], publishedAt: "2026-10-28T00:00:00Z" })),
    watching: [],
  });
  setOnline(false);
  store.hideEdition("e1");
  assert.ok(snap().hiddenEditions.has("e1"));
  assert.equal(sent.length, 0);
  setOnline(true);
  store.handle(editions(["e1", "e0"]));
  assert.deepEqual(sent, [{ type: "dismiss_card", key: "edition-e1" }]);
  store.handle(editions(["e1", "e0"]));
  assert.equal(sent.length, 1, "同一回连上只补发一次");
  store.handle(editions(["e0"]));
  assert.equal(snap().hiddenEditions.has("e1"), false, "服务端已经不发它了，不用再记");
});

test("跟 Sofy 说：把开头交给输入框，每次都换一个 tick；改名字先换上，没连上就不改", () => {
  const { sent, store, snap, setOnline } = setup();
  store.startWith("帮我记一下");
  store.startWith("帮我记一下");
  assert.deepEqual(snap().prefill, { text: "帮我记一下", tick: 2 });
  assert.equal(store.setProfile({ name: " Alex " }), true);
  assert.deepEqual(sent.at(-1), { type: "set_profile", name: "Alex" });
  assert.equal(snap().profile.name, "Alex");
  store.setProfile({ sofyName: "" });
  assert.equal(snap().profile.sofyName, undefined, "空的是换回 Sofy");
  setOnline(false);
  assert.equal(store.setProfile({ name: "Max" }), false);
  assert.equal(snap().profile.name, "Alex");
});
