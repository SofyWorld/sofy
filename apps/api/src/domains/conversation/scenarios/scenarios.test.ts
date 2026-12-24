import assert from "node:assert/strict";
import { test } from "node:test";
import { isChildRelation, selectScenarios, type ScenarioSignal } from "./index.ts";

const ids = (signal: Partial<ScenarioSignal>) => selectScenarios({ hasImages: false, ...signal }).map((scenario) => scenario.id);

test("平常一轮不带任何场景（不按他说的话切，信号里也没有他说的话）", () => {
  assert.deepEqual(ids({}), []);
});

test("按状态带：照片、文件", () => {
  assert.deepEqual(ids({ hasImages: true }), ["photo"]);
  assert.deepEqual(ids({ hasFiles: true }), ["file"]);
});

test("刚认识：他开口的那几轮才带，Sofy 主动开口的一轮不带", () => {
  assert.deepEqual(ids({ newcomer: true }), ["newcomer"]);
  assert.deepEqual(ids({ newcomer: true, initiative: "到点了" }), []);
});

test("家长：记忆里有孩子、或在替孩子追一件事，才带「替孩子」", () => {
  assert.deepEqual(ids({ parent: true }), ["parent"]);
  assert.deepEqual(ids({ parent: true, hasImages: true }), ["parent", "photo"]);
  assert.equal(isChildRelation("大女儿"), true);
  assert.equal(isChildRelation("儿子"), true);
  assert.equal(isChildRelation("女朋友"), false);
  assert.equal(isChildRelation(null), false);
});
