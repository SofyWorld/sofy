// 协议的样本库（packages/protocol/samples/）：
//   server/     后端发来的真帧（record.mjs 从沙盒录的）和补的各种样子，要符合 schema，App 用 ServerMessage 解
//   world/      世界那条连接发来的，要符合 schema，App 用 WorldServerMessage 解
//   tolerance/  故意不合 schema 的（新版后端多出来的种类、坏掉的字段），App 要照样解开、跳过坏的那部分
//   client/     App 发出去的（ProtocolSamplesTests 里按固定的输入编出来），要符合 schema
//   expected/   pnpm gen 按 x-swift 的解法算的「App 解完再编回去是什么样」，App 的测试解一遍、编回去，和它对上
//
// 这样两边各解一遍：TypeScript 这边按 schema 和 x-swift 推出结果，Swift 那边跑生成的解码，结果一样才算对。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** 每个目录的样本按哪个 schema 定义解。activity 是灵动岛实时活动推送里的 content-state（不走 WebSocket）。 */
export const ROOTS = { server: "ServerMessage", world: "WorldServerMessage", tolerance: "ServerMessage", client: "ClientMessage", activity: "ScreenActivityState" };

/** 只用于对照：App 手写在别处的类型怎么解（和 Files/FileModels.swift 一样）。 */
const EXTERNAL = {
  FileKind: (value) => {
    if (typeof value !== "string") throw new ProjectionError("FileKind 要是字符串");
    const known = ["pdf", "markdown", "html", "text", "code", "csv", "rtf", "word", "excel", "powerpoint", "epub", "other"];
    return known.includes(value) ? value : "other";
  },
  WireFile: (value) => {
    if (!isObject(value)) throw new ProjectionError("WireFile 要是对象");
    const out = {};
    for (const [key, check] of [["id", "string"], ["name", "string"], ["size", "integer"]]) {
      if (!matchesPrimitive(value[key], check)) throw new ProjectionError(`WireFile.${key} 不对`);
      out[key] = value[key];
    }
    out.kind = EXTERNAL.FileKind(value.kind);
    if (value.pages !== undefined && value.pages !== null) {
      if (!Number.isInteger(value.pages)) throw new ProjectionError("WireFile.pages 不对");
      out.pages = value.pages;
    }
    return out;
  },
};

export class ProjectionError extends Error {}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function matchesPrimitive(value, type) {
  switch (type) {
    case "string": return typeof value === "string";
    case "integer": return Number.isInteger(value);
    case "number": return typeof value === "number";
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    case "object": return isObject(value);
    case "array": return Array.isArray(value);
    default: return false;
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** 和 App 的 wireDate 一样：ISO 8601，带不带毫秒都行；编回去一律带毫秒、UTC。 */
function normalizeDate(value) {
  if (typeof value !== "string" || !ISO.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// MARK: 照 schema 检查（只认 protocol.schema.json 用到的那几个关键字）

export function validate(schema, node, value, path = "$") {
  const errors = [];
  const defs = schema.$defs;
  const check = (inner, current, where) => {
    if (inner.$ref) return check(defs[inner.$ref.split("/").pop()], current, where);
    if (inner.const !== undefined && current !== inner.const) errors.push(`${where} 应该是 ${JSON.stringify(inner.const)}`);
    if (inner.enum && !inner.enum.includes(current)) errors.push(`${where} 不在 ${JSON.stringify(inner.enum)} 里`);
    if (inner.oneOf) {
      const matches = inner.oneOf.filter((member) => validate(schema, member, current, where).length === 0).length;
      if (matches !== 1) errors.push(`${where} 应该正好对上 oneOf 里的一个（对上了 ${matches} 个）`);
    }
    if (inner.anyOf && !inner.anyOf.some((member) => validate(schema, member, current, where).length === 0)) errors.push(`${where} 一个 anyOf 都对不上`);
    if (inner.type) {
      const types = Array.isArray(inner.type) ? inner.type : [inner.type];
      if (!types.some((type) => matchesPrimitive(current, type))) {
        errors.push(`${where} 应该是 ${types.join(" 或 ")}`);
        return;
      }
    }
    if (inner.format === "date-time" && typeof current === "string" && !normalizeDate(current)) errors.push(`${where} 不是 ISO 时间`);
    if (inner.format === "date" && typeof current === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(current)) errors.push(`${where} 不是 YYYY-MM-DD`);
    if (typeof current === "number") {
      if (inner.minimum !== undefined && current < inner.minimum) errors.push(`${where} 小于 ${inner.minimum}`);
      if (inner.maximum !== undefined && current > inner.maximum) errors.push(`${where} 大于 ${inner.maximum}`);
    }
    if (Array.isArray(current)) {
      if (inner.minItems !== undefined && current.length < inner.minItems) errors.push(`${where} 少于 ${inner.minItems} 项`);
      if (inner.maxItems !== undefined && current.length > inner.maxItems) errors.push(`${where} 多于 ${inner.maxItems} 项`);
      if (inner.items) current.forEach((item, index) => check(inner.items, item, `${where}[${index}]`));
    }
    if (isObject(current)) {
      for (const key of inner.required ?? []) if (current[key] === undefined) errors.push(`${where}.${key} 没有`);
      for (const [key, inner2] of Object.entries(current)) {
        const property = inner.properties?.[key];
        if (property) check(property, inner2, `${where}.${key}`);
        else if (inner.additionalProperties === false) errors.push(`${where}.${key} schema 里没有`);
        else if (isObject(inner.additionalProperties)) check(inner.additionalProperties, inner2, `${where}.${key}`);
      }
    }
  };
  check(node, value, path);
  return errors;
}

// MARK: 推 App 解完、编回去的样子

/** typeName 是生成的 Swift 类型名（ServerMessage）。App 会解不开的抛 ProjectionError。 */
export function project(model, typeName, value) {
  return projectRef(model, { kind: "named", name: typeName }, value, typeName);
}

function projectRef(model, ref, value, where) {
  if (ref.kind === "array") {
    if (!Array.isArray(value)) throw new ProjectionError(`${where} 要是数组`);
    return value.map((item, index) => projectRef(model, ref.item, item, `${where}[${index}]`));
  }
  const name = ref.kind === "prim" ? ref.swift : ref.name;
  const type = model.types.get(name);
  if (type) return projectType(model, type, value, where);
  if (EXTERNAL[name]) return EXTERNAL[name](value);
  switch (name) {
    case "String":
      if (typeof value !== "string") throw new ProjectionError(`${where} 要是字符串`);
      return value;
    case "Int":
      if (!Number.isInteger(value)) throw new ProjectionError(`${where} 要是整数`);
      return value;
    case "Double":
      if (typeof value !== "number") throw new ProjectionError(`${where} 要是数`);
      return value;
    case "Bool":
      if (typeof value !== "boolean") throw new ProjectionError(`${where} 要是 true、false`);
      return value;
    case "Date": {
      const date = normalizeDate(value);
      if (!date) throw new ProjectionError(`${where} 不是时间`);
      return date;
    }
    case "URL":
      if (typeof value !== "string" || /\s/.test(value) || !value) throw new ProjectionError(`${where} 不是地址`);
      return value;
    case "JSONValue":
      return value;
    default: {
      const dictionary = /^\[String: (\w+)\]$/.exec(name);
      if (dictionary) {
        if (!isObject(value)) throw new ProjectionError(`${where} 要是对象`);
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, projectRef(model, { kind: "prim", swift: dictionary[1] }, inner, `${where}.${key}`)]));
      }
      throw new ProjectionError(`${where}：对照不知道怎么解 ${name}`);
    }
  }
}

function projectType(model, type, value, where) {
  if (type.kind === "enum") {
    if (!type.cases.some((entry) => entry.raw === value)) throw new ProjectionError(`${where} 不是 ${type.name} 的值`);
    return value;
  }
  if (!isObject(value)) throw new ProjectionError(`${where} 要是对象`);
  if (type.kind === "struct") {
    const out = {};
    for (const field of type.fields) {
      if (field.extra || field.decodeWith) continue;
      projectField(model, field, value, out, `${where}.${field.key}`);
    }
    return out;
  }
  const tag = value[type.tagKey];
  if (typeof tag !== "string") throw new ProjectionError(`${where}.${type.tagKey} 要是字符串`);
  const entry = type.cases.find((candidate) => candidate.tags.includes(tag));
  if (!entry) {
    if (type.unknown) return { [type.tagKey]: tag };
    throw new ProjectionError(`${where}：${type.name} 不认识 ${tag}`);
  }
  const out = { [type.tagKey]: entry.tags[0] };
  if (entry.payload) return { ...out, ...projectRef(model, entry.payload, value, where) };
  for (const field of entry.values) {
    if (field.decodeWith || field.value !== undefined) continue;
    projectField(model, field, value, out, `${where}.${field.key}`);
  }
  return out;
}

/** 一个字段：和生成的 decodeExpr 一样的规则。 */
function projectField(model, field, value, out, where) {
  const name = field.type.kind === "prim" ? field.type.swift : null;
  // 可选的时间、可选的地址在 App 里本来就宽容（解不出来当没有）。
  const lenient = field.lenient || (field.optional && (name === "Date" || name === "URL"));
  let raw = value[field.key];
  let present = raw !== undefined && raw !== null;
  if (!present && field.fallback) {
    raw = value[field.fallback];
    present = raw !== undefined && raw !== null;
  }
  const absent = () => {
    if (field.default !== undefined) {
      out[field.key] = field.equals !== undefined ? (field.default ? field.equals : field.equalsOther) : field.default;
      return;
    }
    if (field.optional) return;
    throw new ProjectionError(`${where} 没有`);
  };
  if (!present) return absent();
  if (field.equals !== undefined) {
    if (typeof raw !== "string") {
      if (lenient) return absent();
      throw new ProjectionError(`${where} 要是字符串`);
    }
    out[field.key] = raw === field.equals ? field.equals : field.equalsOther;
    return;
  }
  if (field.lossy) {
    if (!Array.isArray(raw)) {
      if (lenient) return absent();
      throw new ProjectionError(`${where} 要是数组`);
    }
    const kept = [];
    for (const [index, item] of raw.entries()) {
      try {
        kept.push(projectRef(model, field.type.item, item, `${where}[${index}]`));
      } catch (error) {
        if (!(error instanceof ProjectionError)) throw error;
      }
    }
    out[field.key] = kept;
    return;
  }
  if (name === "URL" && field.optional) {
    // App：有就要是字符串（不宽容时），不是地址的当没有。
    if (typeof raw !== "string") {
      if (lenient && field.lenient) return absent();
      throw new ProjectionError(`${where} 要是字符串`);
    }
    if (/\s/.test(raw) || !raw) return absent();
    out[field.key] = raw;
    return;
  }
  try {
    out[field.key] = projectRef(model, field.type, raw, where);
  } catch (error) {
    if (!(error instanceof ProjectionError) || !lenient) throw error;
    absent();
  }
}

/** samples/ 下每一个样本：{ folder, name, value }。 */
export function readSamples(folder) {
  const samples = [];
  for (const kind of Object.keys(ROOTS)) {
    let names = [];
    try {
      names = readdirSync(join(folder, kind)).filter((name) => name.endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const name of names) samples.push({ kind, name, value: JSON.parse(readFileSync(join(folder, kind, name), "utf8")) });
  }
  return samples;
}

/** 按键排好的 JSON，两份能逐字比。 */
export function stableJSON(value) {
  const sort = (inner) => {
    if (Array.isArray(inner)) return inner.map(sort);
    if (!isObject(inner)) return inner;
    return Object.fromEntries(Object.keys(inner).sort().map((key) => [key, sort(inner[key])]));
  };
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}
