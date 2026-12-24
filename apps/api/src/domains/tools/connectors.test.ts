import assert from "node:assert/strict";
import { test } from "node:test";
import { connectorViews, disabledConnectorTitles } from "./connectors.ts";

test("工具页的能力目录用手机的语言，品牌名原样写", () => {
  const en = connectorViews({}, "en");
  const web = en.find((connector) => connector.id === "web");
  assert.equal(web?.title, "Web Search");
  assert.equal(web?.by, "DeepSeek");
  assert.equal(web?.abilities.length, 2);
  assert.equal(en.find((connector) => connector.id === "health")?.by, "Watch");
  assert.equal(connectorViews({}, "ja").find((connector) => connector.id === "places")?.by, "Appleマップ");
  // 写进系统提示的关掉的能力，用他工具页上看到的名字。
  assert.deepEqual(disabledConnectorTitles({ web: false }, "zh-Hans"), ["上网查"]);
  assert.deepEqual(disabledConnectorTitles({ web: false, location: false }, "ko"), ["웹 검색", "대략적인 위치"]);
});

test("自带的插件一直开着、断不开，按组排", async () => {
  const views = connectorViews({ days: false, dictionary: false }, "zh-Hans");
  const days = views.find((connector) => connector.id === "days");
  assert.equal(days?.status, "builtin");
  assert.equal(days?.group, "time");
  assert.equal(days?.groupTitle, "时间和安排");
  assert.equal(views.find((connector) => connector.id === "dictionary")?.status, "builtin");
  // 他存过的「关掉」不算数：自带的工具照样交给模型。
  const { disabledToolNames } = await import("./connectors.ts");
  assert.equal(disabledToolNames({ days: false, dictionary: false }).has("look_up_days"), false);
  // 同一组的挨在一起：组的先后照目录。
  const order = views.map((connector) => connector.group);
  const firstSeen = order.filter((group, index) => order.indexOf(group) === index);
  assert.deepEqual(firstSeen, ["time", "lookup", "around", "accounts"]);
  for (const group of firstSeen) {
    const indexes = order.flatMap((value, index) => (value === group ? [index] : []));
    assert.equal(indexes.at(-1)! - indexes[0]! + 1, indexes.length, `${group} 没挨在一起`);
  }
});

test("每个插件的物件都是 App 认得的黏土物件", () => {
  // 照 apps/apple/Sofy/Home/ClayObject.swift 的 ClayObject 写；App 认不出的名字会退回按 id 挑。
  const known = new Set("book camera cards clock cup dumbbell gift headphones moon pencil plane plant ramen shoe ticket umbrella bulb calendar checklist coins document envelope globe pin folder photos phone heart battery bell laptop gradcap gamepad football guitar clapper trophy house bottle apple yogamat piggy wallet calculator barchart safe briefcase easel".split(" "));
  for (const connector of connectorViews({}, "zh-Hans")) assert.ok(known.has(connector.object ?? ""), `${connector.id} 的物件 ${connector.object} App 不认得`);
});
