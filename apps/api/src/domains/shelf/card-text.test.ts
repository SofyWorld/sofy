import assert from "node:assert/strict";
import { test } from "node:test";
import { describeCard } from "./card-text.ts";

test("书单卡：每本书的书名、作者和那句推荐都写给模型，他问「第二本讲什么」时看得到", () => {
  const text = describeCard({
    type: "card",
    key: "books-sleep",
    title: "睡前读的三本",
    blocks: [{ type: "books", items: [{ title: "我们为什么要睡觉", author: "马修·沃克", note: "讲睡眠怎么影响记忆" }, { title: "睡眠革命" }, { title: "深度休息", author: "亚历克斯", cover: "https://x/c.jpg", rating: 8.1 }] }],
  });
  assert.equal(text, "[key books-sleep] 睡前读的三本。1.《我们为什么要睡觉》 马修·沃克：讲睡眠怎么影响记忆；2.《睡眠革命》；3.《深度休息》 亚历克斯");
});

test("在追的事的卡：截止、还剩几天、现在到哪、卡在哪、下一次都写给模型；没有的项不写", () => {
  const card = (goal: Record<string, unknown>) => describeCard({ type: "card", title: "雅思口语 6.5", blocks: [{ type: "goal", ...goal }] } as Parameters<typeof describeCard>[0]);
  assert.equal(
    card({ daysLeft: 44, deadline: "12月6日 周六", elapsed: 0.38, level: "5.5", sticking: "Part 2 说不满两分钟", next: { when: "明晚 8:00", what: "练两道 Part 2" } }),
    "雅思口语 6.5。截止 12月6日 周六，还有 44 天，现在：5.5，卡在：Part 2 说不满两分钟，下一次 明晚 8:00 练两道 Part 2",
  );
  assert.equal(card({ daysLeft: -2 }), "雅思口语 6.5。已经过了 2 天");
  assert.equal(card({ elapsed: 0.5 }), "雅思口语 6.5");
});

test("近期的消息卡：出处和日子在版式里，也写给回话模型，它不用为提一句再查一遍", () => {
  const text = describeCard({ type: "card", key: "figma-ai", title: "Figma 出了 AI 原型", updatedAt: "2026-10-29T00:10:00Z", layout: { t: "news", kind: "work", slots: { source: "Figma 博客", when: "10月28日", head: "一句话生成可点原型", points: [] } } } as Parameters<typeof describeCard>[0]);
  assert.equal(text, "[key figma-ai] Figma 出了 AI 原型。一句话生成可点原型。出处：Figma 博客，10月28日（2026-10-29 查到）");
});
