import assert from "node:assert/strict";
import { test } from "node:test";
import { editionCandidates, editionDraft, foundCandidate, foundKey, foundSince, parseFoundLine, parsePick, pickMessages, toldEntity, withSourcePicture, writeCardMessages, type Candidate } from "./edition-pipeline.ts";
import { imagesIn, slotDefaults } from "../shelf/cards/template/inputs.ts";
import type { Thread } from "../proactive/proactive.ts";

const now = new Date("2026-11-05T00:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const thread = (id: string, kind: Thread["kind"], notes: { at: string; text: string }[], extra: Partial<Thread> = {}): Thread => ({ id, kind, title: id, notes, status: "open", updatedAt: hoursAgo(1), ...extra });
const note = (at: string, lines: string[]) => ({ at, text: `查了「x」：\n${lines.map((line) => `  ${line}`).join("\n")}` });

test("拆一行查到的：标题、来源、摘录、原文网址", () => {
  const line = parseFoundLine("RED 3-1 KT 晋级四强（虎扑，今天）：Wei 拿下系列赛 MVP，四强对手待定 原文 https://bbs.hupu.com/123");
  assert.deepEqual(line, { title: "RED 3-1 KT 晋级四强", source: "虎扑，今天", excerpt: "Wei 拿下系列赛 MVP，四强对手待定", url: "https://bbs.hupu.com/123", raw: "RED 3-1 KT 晋级四强（虎扑，今天）：Wei 拿下系列赛 MVP，四强对手待定 原文 https://bbs.hupu.com/123" });
  assert.equal(parseFoundLine("   "), undefined);
});

test("一个线头新查到的：只看 since 以后的笔记，同一个网址只算一次", () => {
  const lol = thread("bad", "watch", [
    note(hoursAgo(2), ["A（虎扑）：a 原文 https://a.com/1", "B（虎扑）：b 原文 https://a.com/2"]),
    note(hoursAgo(5), ["A（虎扑）：a 原文 https://a.com/1"]),
    note(hoursAgo(50), ["Old（虎扑）：old 原文 https://a.com/0"]),
    { at: hoursAgo(1), text: "他说支持 RED" },
  ]);
  assert.deepEqual(foundSince(lol, new Date(now.getTime() - 36 * 3_600_000)).map((entry) => entry.line.title), ["A", "B"]);
});

test("候选：替他盯着的事比兴趣重、新的比旧的重；给过的、主控台上已经有的不要；留一个探索位；到点的事排在前面", () => {
  const threads = [
    thread("bad", "watch", [note(hoursAgo(3), ["RED 进四强（虎扑）：… 原文 https://a.com/red", "给过的那篇（虎扑）：… 原文 https://a.com/given"])]),
    thread("design", "interest", [note(hoursAgo(1), ["包豪斯展（展讯）：… 原文 https://b.com/bauhaus"])], { strength: 4 }),
    thread("jazz", "interest", [note(hoursAgo(20), ["新唱片店开张（店讯）：… 原文 https://c.com/shop", "已经在主控台（店讯）：… 原文 https://c.com/x"])], { strength: 1 }),
  ];
  const candidates = editionCandidates({
    threads,
    since: new Date(now.getTime() - 36 * 3_600_000),
    now,
    interest: (entry) => (entry.id === "design" ? 0.7 : 0.2),
    sample: (entry) => (entry.id === "jazz" ? 0.9 : 0.1),
    givenUrls: new Set(["https://a.com/given"]),
    shelfTitles: ["已经在主控台"],
    due: [{ key: "dentist", title: "明天 14:00 牙医", at: hoursAgo(-20) }],
    normalizeUrl: (url) => url,
  });
  assert.deepEqual(candidates.map((candidate) => [candidate.id, candidate.kind, candidate.title]), [
    ["c1", "due", "明天 14:00 牙医"],
    ["c2", "found", "RED 进四强"],
    ["c3", "found", "包豪斯展"],
    ["c4", "found", "新唱片店开张"],
  ]);
  // 只有十条以内时所有都在前排，探索位不另外加：这里三条都进了 top。
  assert.ok(!candidates.some((candidate) => candidate.explore));
});

test("一件事最多三条候选；前排满了的时候，探索位给 Thompson 抽到最高、前排没有的那个兴趣", () => {
  const busy = Array.from({ length: 4 }, (_, index) => thread(`watch-${index}`, "watch", [note(hoursAgo(1), Array.from({ length: 5 }, (_, item) => `第 ${index}-${item} 条（虎扑）：… 原文 https://a.com/${index}/${item}`))]));
  const quiet = thread("tea", "interest", [note(hoursAgo(10), ["新茶上市（茶讯）：… 原文 https://t.com/1"])], { strength: 2 });
  const candidates = editionCandidates({ threads: [...busy, quiet], since: new Date(now.getTime() - 36 * 3_600_000), now, interest: () => 0.3, sample: () => 0.5, givenUrls: new Set(), shelfTitles: [], due: [], normalizeUrl: (url) => url });
  assert.equal(candidates.length, 11);
  for (const index of [0, 1, 2]) assert.ok(candidates.filter((candidate) => candidate.thread === `watch-${index}`).length <= 3);
  assert.deepEqual(candidates.filter((candidate) => candidate.explore).map((candidate) => candidate.title), ["新茶上市"]);
});

test("挑的结果：编号对不上的、重复的丢掉，最多六件；开头截到上限", () => {
  const candidates = Array.from({ length: 8 }, (_, index) => ({ id: `c${index + 1}`, kind: "found", title: `t${index + 1}`, line: "", score: 1 }) as Candidate);
  const pick = parsePick(JSON.stringify({ lead: "RED 进四强了，晚上还有一场", picks: [{ id: "c2", angle: "四强对手" }, { id: "c2" }, { id: "c9" }, ...candidates.map((candidate) => ({ id: candidate.id }))] }), candidates);
  assert.equal(pick.lead, "RED 进四强了，晚上还有一场");
  assert.deepEqual(pick.picks.map((entry) => entry.candidate.id), ["c2", "c1", "c3", "c4", "c5", "c6"]);
  assert.equal(pick.picks[0]!.angle, "四强对手");
});

test("挑的提示词：探索位标着「试试」，到点的事标着，最上面的在追的事列出来不用挑", () => {
  const [, user] = pickMessages({ aboutHim: "爱看羽毛球", transcript: "他：RED 加油", goals: ["N2 听力 3 套"], previous: "", candidates: [{ id: "c1", kind: "due", title: "牙医", line: "", score: 2 }, { id: "c2", kind: "found", title: "新茶上市", line: "（茶讯）", score: 1, explore: true, threadTitle: "喝茶" }], nowText: "11-05 08:00", slot: "morning" });
  const text = String(user?.content);
  assert.ok(text.includes("c1. [到点的事] 牙医"));
  assert.ok(text.includes("c2. [试试，喝茶] 新茶上市（茶讯）"));
  assert.ok(text.includes("- N2 听力 3 套"));
});

test("卡一定配上原文的图；一期里到点的事在前、找来的在后，picks 只算找来的", () => {
  const card = withSourcePicture({ face: { finds: [{ find: "org", q: "Red Club", name: "RED" }] } }, "https://a.com/red", "虎扑");
  assert.deepEqual(card.face.finds.map((find) => find.find), ["org", "page"]);
  assert.equal(withSourcePicture(card, "https://a.com/red").face.finds.length, 2);
  const draft = editionDraft("开头", [{ key: "n-bad-1", found: true }, { key: "dentist", found: false }, { key: "n-tea-2", found: true }]);
  assert.deepEqual(draft, { lead: "开头", keys: ["dentist", "n-bad-1", "n-tea-2"], picks: ["n-bad-1", "n-tea-2"] });
  const key = foundKey({ id: "c1", kind: "found", thread: "bad", title: "x", line: "", url: "https://a.com/red", score: 1 });
  assert.match(key, /^n-bad-[0-9a-f]{10}$/);
  assert.equal(key, foundKey({ id: "c9", kind: "found", thread: "bad", title: "y", line: "", url: "https://a.com/red", score: 1 }));
});

test("这几天讲过的东西再出现：分数打折、排到新东西后面，挑的时候标着；一个字的名字不算", () => {
  const threads = [
    thread("bad", "watch", [note(hoursAgo(1), ["RED 晋级决赛（虎扑）：… 原文 https://a.com/final"]), note(hoursAgo(6), ["T1 夺冠热门（虎扑）：… 原文 https://a.com/t1"])]),
  ];
  const input = { threads, since: new Date(now.getTime() - 36 * 3_600_000), now, interest: () => 0.5, sample: () => 0.5, givenUrls: new Set<string>(), shelfTitles: [], due: [], normalizeUrl: (url: string) => url };
  const fresh = editionCandidates(input);
  assert.deepEqual(fresh.map((candidate) => candidate.title), ["RED 晋级决赛", "T1 夺冠热门"]);
  const told = editionCandidates({ ...input, givenEntities: ["red", "t"] });
  assert.deepEqual(told.map((candidate) => [candidate.title, candidate.told]), [["T1 夺冠热门", undefined], ["RED 晋级决赛", "red"]]);
  assert.equal(toldEntity("Red Club 赢了", ["redclub"]), "redclub");
  const [, user] = pickMessages({ aboutHim: "", transcript: "", goals: [], previous: "", candidates: told, nowText: "11-05 08:00", slot: "morning" });
  assert.ok(String(user?.content).includes("RED 晋级决赛（虎扑）…（这几天讲过「red」）"));
});


test("每个图格都一起找的：原文的图和点名的产品、公司；原文这一条、找视频的不算", () => {
  assert.deepEqual(slotDefaults([{ find: "page", q: "https://a.example/x" }, { find: "product", q: "Apple Watch Ultra 3" }, { find: "video", q: "x" }, { find: "org", q: "Apple" }, { find: "app", q: "Keep" }], "https://a.example/x"), {
    page: true,
    also: [{ find: "product", q: "Apple Watch Ultra 3" }, { find: "org", q: "Apple" }, { find: "screen", q: "Apple" }, { find: "screen", q: "Keep" }],
  });
  // 讲 App 新功能的卡：官方界面截图也是候选。
  assert.deepEqual(slotDefaults([], undefined, [], ["飞书"]), { also: [{ find: "screen", q: "飞书" }] });
  assert.equal(slotDefaults(undefined, undefined), undefined);
});

test("正文里写着的图：Markdown 的和裸写的网址，图标、头像不要", () => {
  assert.deepEqual(imagesIn("开头 ![图](http://img.example.com/a.jpg) 中间 https://cdn.example.com/b.png?x=1 还有 https://cdn.example.com/logo.png"), ["https://img.example.com/a.jpg", "https://cdn.example.com/b.png?x=1"]);
});

test("写卡时带上他账上的数：讲他自己的数只照账写，不照对话、不把原文的例子当他的", () => {
  const candidate = { id: "c1", kind: "found", title: "睡眠分期怎么看", line: "深睡 44 分钟算少吗", url: "https://x.com/a", thread: "t1", threadTitle: "睡眠" } as never;
  const messages = writeCardMessages({ candidate, context: "他说过的：吃饭 16.8", ledger: "- 睡眠：11/7 周五 6时20分", nowText: "11-08 09:00" });
  const user = String(messages[1]!.content);
  assert.ok(user.includes("他账上记着的"));
  assert.ok(user.includes("11/7 周五 6时20分"));
  assert.ok(String(messages[0]!.content).includes("文章里举的例子不是他的数"));
  assert.ok(!String(writeCardMessages({ candidate, context: "", nowText: "x" })[1]!.content).includes("他账上记着的"), "没在看的数就不写这一段");
});

test("线头查到的一条变成候选，key 和编一期时一样（管理口重写找得回同一张卡）", () => {
  const line = parseFoundLine("- 睡眠分期怎么看（少数派）：深睡 44 分钟算少吗 https://sspai.com/post/1")!;
  const candidate = foundCandidate({ id: "sleep-schedule-xyz", title: "睡眠" }, line);
  assert.equal(candidate.thread, "sleep-schedule-xyz");
  assert.equal(foundKey(candidate), foundKey({ ...candidate, id: "c3", score: 0.7 }));
});
