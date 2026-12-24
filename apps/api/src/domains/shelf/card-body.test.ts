import assert from "node:assert/strict";
import { test } from "node:test";
import { cardBodyMessages, cardBodyTool, faceForBody, needsBody } from "./card-body.ts";

test("要另写正文的卡：点开没有报告、没内容、不是自己的数和在追的事", () => {
  assert.equal(needsBody({ face: { job: "decide" } }), true);
  assert.equal(needsBody({ key: "izakaya", report: true, face: { job: "decide" } }), false);
  assert.equal(needsBody({ face: { job: "do" }, blocks: [{}] }), false);
  assert.equal(needsBody({ face: { job: "track" } }), false);
  assert.equal(needsBody({ key: "goal-n2", face: { job: "do" } }), false);
});

test("写正文的那次只有一张卡、他那几句和这一轮查到的原件；材料太多就截，没查就照实说", () => {
  const finds = Array.from({ length: 20 }, (_, index) => ({ id: `f${index}`, name: `第 ${index} 家店`, source: "食べログ", fields: { 评分: "3.6" }, excerpt: "安".repeat(400), url: `https://tabelog.com/${index}`, at: "2026-11-05T00:00:00Z" }));
  const [system, user] = cardBodyMessages({ card: { title: "惠比寿两家安静的居酒屋", face: { items: { list: [{ label: "とよかつ" }] } } }, said: "惠比寿有没有安静的居酒屋", finds, language: "简体中文", nowText: "2026-11-05 20:00" });
  assert.ok(String(system?.content).includes("用简体中文写"));
  const content = String(user?.content);
  assert.ok(content.includes("他刚说：惠比寿有没有安静的居酒屋"));
  assert.ok(content.includes("第 0 家店（食べログ）") && content.includes("评分：3.6") && content.includes("https://tabelog.com/0"));
  assert.ok(!content.includes("第 19 家店"), "材料截在六千字以内");
  const bare = String(cardBodyMessages({ card: { title: "三部电影" }, finds: [], language: "简体中文", nowText: "2026-11-05 20:00" })[1]?.content);
  assert.ok(bare.includes("这一轮没查资料"));
});

test("写正文的工具只有 blocks；卡面原料去掉取到的图", () => {
  const tool = cardBodyTool({ type: "array" });
  assert.deepEqual(Object.keys((tool.function.parameters as { properties: Record<string, unknown> }).properties), ["blocks"]);
  assert.deepEqual(faceForBody({ place: "惠比寿", assets: [{ src: "x" }] }), { place: "惠比寿" });
});
