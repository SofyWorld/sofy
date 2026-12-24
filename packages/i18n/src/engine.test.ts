import assert from "node:assert/strict";
import { test } from "node:test";
import { translateUnits, type Unit } from "./engine.ts";
import { loadGlossary } from "./glossary.ts";
import { toTaiwan } from "./hant.ts";
import type { JsonModel } from "./model.ts";

interface Call {
  system: string;
  items: Record<string, unknown>[];
}

/** 按提示词种类回话的假模型，记下每次调用。 */
function fakeModel(answer: (kind: string, item: Record<string, unknown>) => Record<string, unknown>): { model: JsonModel; calls: Call[] } {
  const calls: Call[] = [];
  const model: JsonModel = {
    async json(system, user) {
      const items = (JSON.parse(user) as { items: Record<string, unknown>[] }).items;
      calls.push({ system, items });
      const kind = system.startsWith("You localize") ? "translate" : system.startsWith("You are a senior") ? "edit" : system.startsWith("You fix") ? "repair" : "hant";
      return { items: items.map((item) => ({ id: item.id, ...answer(kind, item) })) };
    },
  };
  return { model, calls };
}

const terms = loadGlossary();
const voice = () => "(voice)";

test("先翻再让母语编辑改，写回苹果的占位符", async () => {
  const { model, calls } = fakeModel((kind, item) => {
    if (kind === "translate") return { text: item.zh === "跟 %@ 说" ? "" : "Talk to {1}" };
    return { text: "Tell {1}", changed: true, why: "shorter" };
  });
  const units: Unit[] = [{ id: "a", source: "跟 %@ 说", style: "apple", context: "输入框的占位文字" }];
  const [result] = await translateUnits(units, ["en"], { model, terms, voice });
  assert.deepEqual(result?.output, { text: "Tell %@" });
  assert.equal(result?.ok, true);
  assert.equal(result?.edited, "shorter");
  assert.deepEqual(
    calls.map((call) => call.items[0]?.zh),
    ["跟 {1} 说", "跟 {1} 说"],
  );
  assert.equal(calls[1]?.items[0]?.draft, "Talk to {1}");
});

test("没过检查的回去修一次；修完还不过就标成待复查", async () => {
  let repairs = 0;
  const { model } = fakeModel((kind) => {
    if (kind === "repair") {
      repairs += 1;
      return { text: "Buy a usage pack" };
    }
    return { text: "Buy a top-up" };
  });
  const [fixed] = await translateUnits([{ id: "a", source: "买加量包", style: "apple" }], ["en"], { model, terms, voice });
  assert.equal(repairs, 1);
  assert.equal(fixed?.ok, true);
  assert.equal(fixed?.repaired, true);
  assert.deepEqual(fixed?.output, { text: "Buy a usage pack" });

  const { model: stubborn } = fakeModel(() => ({ text: "Buy a top-up" }));
  const [failed] = await translateUnits([{ id: "a", source: "买加量包", style: "apple" }], ["en"], { model: stubborn, terms, voice });
  assert.equal(failed?.ok, false);
  assert.match(failed?.issues.map((issue) => issue.message).join() ?? "", /usage pack/);
});

test("英文给数量交单复数两种，写回 %lld", async () => {
  const { model, calls } = fakeModel((kind, item) => (kind === "translate" || kind === "edit" ? { one: "One day left", other: `{1} days left` } : { text: String(item.zh) }));
  const [result] = await translateUnits([{ id: "a", source: "还有 %lld 天", style: "apple" }], ["en"], { model, terms, voice });
  assert.deepEqual(result?.output, { one: "One day left", other: "%lld days left" });
  assert.equal(calls[0]?.items[0]?.plural, "{1}");
});

test("日文不分单复数，不要求 plural", async () => {
  const { model, calls } = fakeModel(() => ({ text: "あと{1}日" }));
  const [result] = await translateUnits([{ id: "a", source: "还有 %lld 天", style: "apple" }], ["ja"], { model, terms, voice });
  assert.deepEqual(result?.output, { text: "あと%lld日" });
  assert.equal(calls[0]?.items[0]?.plural, undefined);
});

test("繁中先用 OpenCC 打底，模型只在底稿上修", async () => {
  const { model, calls } = fakeModel((_kind, item) => ({ text: String(item.draft).replace("帐号", "帳號"), changed: false }));
  const [result] = await translateUnits([{ id: "a", source: "设置里的视频和软件", style: "apple" }], ["zh-Hant"], { model, terms, voice });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.items[0]?.draft, toTaiwan("设置里的视频和软件"));
  assert.equal(result?.ok, true);
  assert.match((result?.output as { text: string }).text, /設定/);
});

test("模型漏交的句子不会丢：用上一遍的稿子，还是空的就标成待复查", async () => {
  const model: JsonModel = {
    async json() {
      return { items: [] };
    },
  };
  const [result] = await translateUnits([{ id: "a", source: "收起", style: "apple" }], ["ko"], { model, terms, voice });
  assert.equal(result?.ok, false);
});
