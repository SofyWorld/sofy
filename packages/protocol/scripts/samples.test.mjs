// 样本库的 TypeScript 一半（Swift 一半是 apps/apple/Packages/SofyWire/Tests/SofyWireTests/ProtocolSamplesTests.swift）：
// 样本要符合 schema，每种消息、每种条目和卡片零件都要有样本，pnpm gen 推出来的 expected/ 要跟得上。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { project, readSamples, ROOTS, stableJSON, validate } from "./samples.mjs";
import { buildModel } from "./swift.mjs";

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const schema = JSON.parse(readFileSync(file("schema/protocol.schema.json"), "utf8"));
const samples = readSamples(file("samples"));
const model = buildModel(schema);

test("server、world、client 的样本都符合 schema", () => {
  for (const sample of samples.filter((candidate) => candidate.kind !== "tolerance")) {
    const errors = validate(schema, schema.$defs[ROOTS[sample.kind]], sample.value);
    assert.deepEqual(errors, [], `samples/${sample.kind}/${sample.name} 不符合 schema：${errors.slice(0, 5).join("；")}`);
  }
});

test("tolerance 的样本确实不合 schema（合了就挪到 server）", () => {
  for (const sample of samples.filter((candidate) => candidate.kind === "tolerance")) {
    assert.notDeepEqual(validate(schema, schema.$defs.ServerMessage, sample.value), [], `samples/tolerance/${sample.name} 其实符合 schema，挪到 samples/server/`);
  }
});

/** 一个联合里每个成员的 type（或 kind），App 不解的（skip）不算。 */
function memberTags(union) {
  const node = schema.$defs[union];
  return node.oneOf.flatMap((member) => {
    const target = member.$ref ? schema.$defs[member.$ref.split("/").pop()] : member;
    if (target["x-swift"]?.skip) return [];
    const [, tag] = Object.entries(target.properties).find(([, prop]) => prop.const !== undefined);
    return [tag.const];
  });
}

/** 样本里出现过的某个联合的 type：按 schema 走一遍，碰到这个联合就记下它的 type。 */
function seenTags(union) {
  const seen = new Set();
  const visit = (node, value) => {
    if (value === null || value === undefined) return;
    if (node.$ref) {
      const name = node.$ref.split("/").pop();
      if (name === union && typeof value === "object") {
        const target = schema.$defs[name];
        const member = target.oneOf.find((candidate) => validate(schema, candidate, value).length === 0);
        if (member) {
          const resolved = member.$ref ? schema.$defs[member.$ref.split("/").pop()] : member;
          seen.add(Object.entries(resolved.properties).find(([, prop]) => prop.const !== undefined)[1].const);
        }
      }
      return visit(schema.$defs[name], value);
    }
    if (node.oneOf) {
      const member = node.oneOf.find((candidate) => validate(schema, candidate, value).length === 0);
      if (member) {
        if (node === schema.$defs[union]) {
          const resolved = member.$ref ? schema.$defs[member.$ref.split("/").pop()] : member;
          seen.add(Object.entries(resolved.properties).find(([, prop]) => prop.const !== undefined)[1].const);
        }
        visit(member, value);
      }
      return;
    }
    if (Array.isArray(value) && node.items) value.forEach((item) => visit(node.items, item));
    else if (typeof value === "object" && node.properties) {
      for (const [key, inner] of Object.entries(value)) if (node.properties[key]) visit(node.properties[key], inner);
    }
  };
  for (const sample of samples.filter((candidate) => candidate.kind !== "tolerance")) visit(schema.$defs[ROOTS[sample.kind]], sample.value);
  return seen;
}

test("每种消息、每种条目和卡片零件都有样本", () => {
  for (const union of ["ServerMessage", "WorldServerMessage", "ClientMessage", "FeedBody", "Block", "CardBlock", "CardSticker"]) {
    const seen = seenTags(union);
    const missing = memberTags(union).filter((tag) => !seen.has(tag));
    assert.deepEqual(missing, [], `${union} 里这些还没有样本：${missing.join("、")}`);
  }
});

test("expected/ 跟得上 schema（pnpm gen 推的）", () => {
  for (const sample of samples.filter((candidate) => candidate.kind !== "client")) {
    const path = file(`samples/expected/${sample.kind}/${sample.name}`);
    let current = "";
    try {
      current = readFileSync(path, "utf8");
    } catch {
      // 下面报没跟上。
    }
    assert.equal(current, stableJSON(project(model, ROOTS[sample.kind], sample.value)), `samples/expected/${sample.kind}/${sample.name} 没跟上，跑 pnpm gen`);
  }
});
