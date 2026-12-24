import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS } from "@sofy/i18n/lang";
import source from "../../../messages/zh-Hans.json" with { type: "json" };
import { SofyT, type ShelfRecord } from "../shelf/cards/skill.generated.js";
import { tasteView } from "./learned.ts";

test("每个库模板在字表里都有名字，中文和模板库里的一样", () => {
  const catalog: Record<string, string | { text: string } | undefined> = source;
  for (const [id, template] of Object.entries(SofyT.T as Record<string, { zh: string }>)) {
    const entry = catalog[`card.template.${id}`];
    assert.ok(entry, `字表里没有 card.template.${id}`);
    assert.equal(typeof entry === "string" ? entry : entry.text, template.zh);
  }
});

test("卡片口味按他的语言写，模型写的类别标签只在简体中文里显示", () => {
  const pref: ShelfRecord = { id: "p1", type: "pref", base: "poster", tags: ["出门"], from: "周五去机场", score: 2, uses: 1 };
  assert.deepEqual([tasteView(pref, "zh-Hans").text, tasteView(pref, "zh-Hans").detail], ["喜欢「到点海报」这种排法", "看出门这类事的时候"]);
  assert.deepEqual([tasteView(pref, "en").text, tasteView(pref, "en").detail], ["You like the “Go-Time Poster” layout", "A card you liked: “周五去机场”"]);
  assert.equal(tasteView({ ...pref, base: "nope", from: "" }, "ja").text, "このレイアウトが好き");

  const skel: ShelfRecord = { id: "u1", type: "skel", slots: [{ id: "s1", role: "title", ex: "" }], score: 2, uses: 0 };
  assert.deepEqual([tasteView(skel, "en").text, tasteView(skel, "en").detail], ["Lay out like the card you liked", "A card you liked, turned into a template with 1 slot"]);
  assert.equal(tasteView({ ...skel, slots: [] }, "zh-Hans").detail, "你说好看的卡，抽成了 0 个空位的模板");
  for (const lang of LANGS) assert.ok(!tasteView({ ...skel, type: "avoid", base: "grid" }, lang).text.includes("{"));
});
