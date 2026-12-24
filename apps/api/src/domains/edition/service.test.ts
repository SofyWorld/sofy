import assert from "node:assert/strict";
import { test } from "node:test";
import { Memory } from "@sofy/memory";
import { EditionStore } from "./edition.ts";
import { editionDraft } from "./edition-pipeline.ts";
import { effectivePace } from "../pace/pace.ts";
import { rhythmOf } from "../proactive/proactive.ts";
import type { Card } from "../shelf/shelf.ts";
import type { AgendaItem, Thread } from "../proactive/proactive.ts";
import { fakeContext } from "../kernel/testing.ts";
import { EditionService, type EditionNeighbours } from "./service.ts";

const NOW = new Date("2026-10-26T00:30:00Z"); // 北京 8:30

function setup(over: Partial<EditionNeighbours> = {}) {
  const fake = fakeContext({ now: NOW });
  const store = new EditionStore(fake.context.sql);
  const calls: string[] = [];
  const shelf: Card[] = [];
  const neighbours: EditionNeighbours = {
    store: () => store,
    editionsMessage: () => ({ type: "editions", editions: store.recent(NOW), watching: [], interests: [] }),
    shelfCards: () => shelf,
    putCard: (card) => void shelf.push(card),
    cardByKey: (key) => shelf.find((card) => card.key === key),
    rewriteCard: () => false,
    threads: () => [],
    thread: () => undefined,
    recentAgenda: () => [],
    opens: () => [],
    dismissals: () => [],
    told: () => {},
    attention: () => undefined,
    opensSince: () => [],
    rhythm: (now) => rhythmOf([], now, "Asia/Shanghai"),
    pace: () => effectivePace({}, undefined),
    pushedToday: () => 0,
    lastUserAt: () => undefined,
    inApp: () => false,
    reachable: () => true,
    active: () => true,
    memory: () => new Memory(fake.context.sql),
    recentTranscript: () => "",
    ledgerEntries: () => [],
    knownUrls: () => [],
    spoken: () => "zh-Hans",
    writeCardTool: { type: "function", function: { name: "write_card", description: "", parameters: { type: "object" } } },
    materialize: async () => { throw new Error("测试里不写卡"); },
    template: async (card) => card,
    refillCards: async () => ({ tried: 0, templated: 0 }),
    plan: async (trigger, slot, deep, beat) => void calls.push(`plan ${trigger} ${slot} ${deep} ${beat}`),
    quietCheck: async () => void calls.push("quiet"),
    prewrite: () => void calls.push("prewrite"),
    ...over,
  };
  return { edition: new EditionService(fake.context, neighbours), fake, store, shelf, calls };
}

test("定一期：没有草稿不动；有草稿就按主控台上的卡定下来、发给 App、提前写报告，再推开头", async () => {
  const { edition, fake, store, shelf, calls } = setup();
  await edition.publish();
  assert.equal(store.latest(), undefined);
  shelf.push({ type: "card", key: "news-1", title: "苹果发布会定在下周二", shelf: "now" } as Card);
  edition.setDraft(editionDraft("早上好，有一条你在等的", [{ key: "news-1", found: true }]), "morning");
  await edition.publish();
  assert.deepEqual(store.latest()?.items.map((item) => item.key), ["news-1"]);
  assert.equal(fake.record.broadcasts.at(0)?.type, "editions");
  assert.ok(calls.includes("prewrite"));
  // 草稿用过就没了：再定一次不重复发。
  const sent = fake.record.broadcasts.length;
  await edition.publish();
  assert.equal(fake.record.broadcasts.length, sent);
});

test("一期里每件带上它来自哪条线头：写这张卡的待办记着线头，认最近那次；对话里给的卡、线头没了的不带", async () => {
  const threads = { "ai-industry-news": { id: "ai-industry-news", kind: "interest", title: "AI 行业新闻", notes: [], status: "open" } } as unknown as Record<string, Thread>;
  const done = (key: string, thread: string, at: string) => ({ id: `${key}-${at}`, at, until: at, kind: "card", why: "编一期", thread, card: { key, title: key }, status: "done", createdAt: at }) as AgendaItem;
  const { edition, store, shelf } = setup({
    thread: (id) => threads[id],
    // 新的在前（ProactiveStore.recent 的顺序）。
    recentAgenda: () => [done("n-ai-1", "ai-industry-news", "2026-10-26T00:20:00Z"), done("n-ai-1", "gone-thread", "2026-10-25T12:00:00Z"), done("n-old", "gone-thread", "2026-10-25T12:00:00Z")],
  });
  for (const key of ["n-ai-1", "n-old", "chat-card"]) shelf.push({ type: "card", key, title: key, shelf: "now" } as Card);
  edition.setDraft(editionDraft("早上好", [{ key: "chat-card", found: false }, { key: "n-ai-1", found: true }, { key: "n-old", found: true }]), "morning");
  await edition.publish();
  assert.deepEqual(
    store.latest()?.items.map((item) => [item.key, item.thread]),
    [
      ["chat-card", undefined],
      ["n-ai-1", { id: "ai-industry-news", name: "AI 行业新闻" }],
      ["n-old", undefined],
    ],
  );
});

test("没有线头的时候，一张卡被点开的估计按一半算", () => {
  const { edition } = setup();
  assert.equal(edition.openChance(NOW)("whatever"), 0.5);
});

test("到点理主控台：他在用就交给计划那一步；他安静了，早上那次换成想想要不要找他；都排好下一次", async () => {
  const active = setup();
  await active.edition.tidy({ slot: "morning" });
  assert.deepEqual(active.calls, ["plan tidy morning false false"]);
  assert.equal(active.fake.tasks.filter((task) => task.callback === "tidyHub").length, 1);

  const quiet = setup({ active: () => false });
  await quiet.edition.tidy({ slot: "morning" });
  await quiet.edition.tidy({ slot: "evening" });
  assert.deepEqual(quiet.calls, ["quiet"]);
  assert.equal(quiet.fake.tasks.filter((task) => task.callback === "tidyHub").length, 1);
});
