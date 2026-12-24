// 从 schema/protocol.schema.json 生成两份：TypeScript（src/protocol.generated.ts）和 App 的 Swift
// （本地 Swift 包 SofyWire：apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift，规则见 swift.mjs 开头）。改了 schema 之后跑 `pnpm gen`。
// 加 --check 只比对不写（pnpm check 用）：生成的文件没跟上 schema 就报错。
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";
import { project, ProjectionError, readSamples, ROOTS, stableJSON } from "./samples.mjs";
import { buildModel, renderSwift, SchemaError } from "./swift.mjs";

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const check = process.argv.includes("--check");
const schema = JSON.parse(readFileSync(file("schema/protocol.schema.json"), "utf8"));

/** TypeScript 那边看不到 x-swift：$ref 旁边多一个键，json-schema-to-typescript 会把引用的类型就地展开。 */
const withoutSwift = (value) => {
  if (Array.isArray(value)) return value.map(withoutSwift);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "x-swift").map(([key, inner]) => [key, withoutSwift(inner)]));
};

const plain = withoutSwift(schema);
const typescript = await compile(plain, plain.title, { unreachableDefinitions: true, additionalProperties: false, cwd: file("schema") });

let model;
let swift;
try {
  model = buildModel(schema);
  swift = renderSwift(model);
} catch (error) {
  if (!(error instanceof SchemaError)) throw error;
  console.error(`schema 的 x-swift 有问题：${error.message}`);
  process.exit(1);
}

// 样本库：按 x-swift 的解法推出 App 解完、编回去的样子（client/ 的由 App 自己编，不用推）。
const expectedFolder = file("samples/expected");
const expected = [];
for (const sample of readSamples(file("samples"))) {
  if (sample.kind === "client") continue;
  try {
    expected.push({ path: `${expectedFolder}/${sample.kind}/${sample.name}`, text: stableJSON(project(model, ROOTS[sample.kind], sample.value)) });
  } catch (error) {
    if (!(error instanceof ProjectionError)) throw error;
    console.error(`样本 samples/${sample.kind}/${sample.name} App 解不开：${error.message}`);
    process.exit(1);
  }
}

const outputs = [
  { path: file("src/protocol.generated.ts"), label: "packages/protocol/src/protocol.generated.ts", text: typescript },
  { path: file("../../apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift"), label: "apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift", text: swift },
  ...expected.map((entry) => ({ ...entry, label: `packages/protocol/${relative(file("."), entry.path)}` })),
];

/** expected/ 里现在有的文件（样本删了，对照也要跟着删）。 */
const listExpected = () => {
  const found = [];
  for (const kind of Object.keys(ROOTS)) {
    try {
      for (const name of readdirSync(`${expectedFolder}/${kind}`)) found.push(`${expectedFolder}/${kind}/${name}`);
    } catch {
      // 这一类还没有样本。
    }
  }
  return found;
};

if (!check) rmSync(expectedFolder, { recursive: true, force: true });

let stale = false;
for (const output of outputs) {
  if (!check) {
    mkdirSync(dirname(output.path), { recursive: true });
    writeFileSync(output.path, output.text);
    continue;
  }
  let current = "";
  try {
    current = readFileSync(output.path, "utf8");
  } catch {
    // 还没生成过：下面当成没跟上。
  }
  if (current !== output.text) {
    console.error(`${output.label} 没跟上 schema，跑 pnpm gen 再提交`);
    stale = true;
  }
}
if (check) {
  const wanted = new Set(expected.map((entry) => entry.path));
  for (const path of listExpected()) {
    if (!wanted.has(path)) {
      console.error(`packages/protocol/${relative(file("."), path)} 的样本已经没了，跑 pnpm gen 再提交`);
      stale = true;
    }
  }
}
if (stale) process.exit(1);
