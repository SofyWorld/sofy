// 从 protocol.schema.json 生成 App 用的 Swift（本地 Swift 包 SofyWire 里的 SofyProtocol.generated.swift，
// apps/apple/Packages/SofyWire/Sources/SofyWire/），gen.mjs 调。类型都是 public：App、Mac 版、测试从包外用它们。
//
// schema 里每个定义、每个属性可以带一个 "x-swift" 对象，说 Swift 那边怎么叫、怎么解（TypeScript 的生成不看它）：
//
//   定义 / 内联的对象、枚举、联合：
//     name       Swift 的类型名。带点的是嵌套类型（"WireEdition.Item"）；内联的不带点就嵌在外层类型里，加 "topLevel": true 放顶层
//     use        App 里手写在别处的类型，引用它、不生成（FileKind、WireFile）
//     skip       App 不用的定义，写清楚为什么（"网页、安卓才发"）；引用它的属性也得 skip
//     type       直接对应一个 Swift 类型（"String"：没取名的字符串枚举就是 String）
//     protocols  另加的协议（"Identifiable"、"Hashable"；Hashable 会顺着字段传给生成的子类型）
//     coding     "decode"（后端发来，App 解；为了样本对照也能编回去）或 "encode"（App 发出去）。顺着引用传下去
//     order      Swift 属性的先后（按 Swift 名字），决定逐一初始化器的参数顺序；不写就按 schema 的顺序
//     extra      schema 里没有、由手写函数算出来的字段：[{ name, type, decodeWith, encodeWith, doc }]
//     unknown    联合遇到不认识的 type："case" 生成 unknown(String)；不写就抛错，由外层的宽容数组跳过那一条
//   联合的成员（引用的定义上，或者内联的成员上）：
//     case       Swift 的 case 名
//     payload    true：整个成员解成一个结构体当关联值（case card(WireCard)）
//     values     平铺的关联值：[{ key, label, ...属性的选项 }]，label 是 "_" 就不带标签
//     tags       另外认的 type 值；alias：这个成员并进另一个 case（第一版的 "times" 当 "rows"）
//     cases      只用于 App 发出去的：一个消息对应几个 Swift case（set_skill 的 setSkill、toggleSkill）
//   属性：
//     field      Swift 的属性名（"repeat" → "repeats"）
//     type       换一个 Swift 类型（"String" 不解日期、"TaskTone"、"URL"）
//     optional / required   和 schema 的必填不一样时改成可选 / 必有
//     default    缺了（或者宽容时解坏了）用的值，写 JSON 的样子；有了它 Swift 属性就不是可选的
//     lenient    解不出来不报错：可选的当没有，有 default 的用 default
//     lossy      数组里解不出来的那几项跳过
//     var        要在 App 里改的字段写成 var（可选的和有 default 的本来就是 var）
//     skip       Swift 不要这个字段
//     fallback   没有时读另一个键（第一版的 subtitle 当 detail）
//     equals     Swift 是 Bool：等于这个值就是 true（nudge 的 from == "sofy"）
//     decodeWith / encodeWith   手写的静态函数（SofyWire 包里的 WireSupport.swift），解码时传 decoder，编码时传值和 encoder
//     omitWhen   编码时等于这个值就不写（say 的空 images）
//     dates      "seconds"：日期编成不带毫秒的 ISO 8601（默认带毫秒，和后端 toISOString 一样）
//     value      App 发出去时固定写的值（Swift 表达式），不是关联值
//     caseDefault  关联值的默认值（Swift 表达式）
//     compare    false：样本对照时不比这个字段（手写解码的）

const HEADER = `// 由 packages/protocol/scripts/swift.mjs 从 packages/protocol/schema/protocol.schema.json 生成，别手改：改 schema，跑 pnpm gen。
// 怎么叫、怎么解写在 schema 的 "x-swift" 里；生成不了的那几处手写解法在同一个包的 WireSupport.swift，
// 给界面的便利写法（算出来的属性、第一版卡片的换算、映射成 FeedItem）在 App 的 Sofy/Network/SofyProtocol.swift。
`;

const KEYWORDS = new Set([
  "associatedtype", "class", "deinit", "enum", "extension", "fileprivate", "func", "import", "init", "inout", "internal", "let", "open",
  "operator", "private", "protocol", "public", "rethrows", "static", "struct", "subscript", "typealias", "var", "break", "case", "continue",
  "default", "defer", "do", "else", "fallthrough", "for", "guard", "if", "in", "repeat", "return", "switch", "where", "while", "as", "Any",
  "catch", "false", "is", "nil", "super", "self", "Self", "throw", "throws", "true", "try",
]);

const ident = (name) => (KEYWORDS.has(name) ? `\`${name}\`` : name);

/** 字符串枚举值 → Swift case 名：snake_case、kebab 转成小驼峰。 */
function caseName(raw) {
  const parts = String(raw).split(/[_\-\s]+/).filter(Boolean);
  const name = parts.map((part, index) => (index === 0 ? part : part[0].toUpperCase() + part.slice(1))).join("");
  return /^[0-9]/.test(name) ? `_${name}` : name;
}

const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);

class SchemaError extends Error {}

function fail(where, message) {
  throw new SchemaError(`${where}：${message}`);
}

/** 读 schema，建出要生成的类型。strict：每个定义都要写清楚 x-swift（name、use、skip、type 之一）。 */
export function buildModel(schema, { strict = true } = {}) {
  const defs = schema.$defs;
  const types = new Map();
  const order = [];
  const unannotated = [];

  const add = (type) => {
    const existing = types.get(type.name);
    if (existing) {
      if (existing.signature !== type.signature) fail(type.where, `${type.name} 生成了两种不一样的样子（${existing.where}）`);
      return existing;
    }
    types.set(type.name, type);
    order.push(type);
    return type;
  };

  const defRefs = new Map();
  const building = new Set();

  function resolveDef(name, where) {
    const def = defs[name];
    if (!def) fail(where, `引用了不存在的定义 ${name}`);
    const x = def["x-swift"] ?? {};
    if (x.skip) fail(where, `引用了 App 不用的定义 ${name}（${x.skip}）；这个属性也要 skip`);
    if (x.use) return { kind: "named", name: x.use, external: true };
    if (x.type) return prim(x.type);
    if (!x.name) {
      // 没取名的字符串枚举当 String。
      if (def.enum && !def.properties) return prim("String");
      fail(where, `定义 ${name} 没写 x-swift 的 name / use / skip`);
    }
    if (defRefs.has(name)) return defRefs.get(name);
    const ref = { kind: "named", name: x.name };
    defRefs.set(name, ref);
    if (!building.has(name)) {
      building.add(name);
      typeOf(def, { where: `$defs.${name}`, parent: null, isDef: true });
    }
    return ref;
  }

  function prim(swift) {
    return { kind: "prim", swift };
  }

  function nestedName(x, ctx, fallback) {
    const name = x.name ?? fallback;
    if (!name) fail(ctx.where, "内联的对象、枚举、联合要写 x-swift.name");
    if (name.includes(".") || ctx.isDef || x.topLevel || !ctx.parent) return name;
    return `${ctx.parent}.${name}`;
  }

  /** schema 的一个节点 → Swift 类型。 */
  function typeOf(node, ctx) {
    if (node.$ref) return resolveDef(node.$ref.split("/").pop(), ctx.where);
    const x = node["x-swift"] ?? {};
    if (x.use) return { kind: "named", name: x.use, external: true };
    if (x.type && !ctx.isDef) return prim(x.type);
    if (node.oneOf) return { kind: "named", name: unionOf(node, nestedName(x, ctx), ctx).name };
    if (node.anyOf) {
      const nonNull = node.anyOf.filter((member) => member.type !== "null");
      if (nonNull.length !== 1) fail(ctx.where, "anyOf 只支持「某个类型或者 null」");
      return { ...typeOf(nonNull[0], ctx), nullable: node.anyOf.length > nonNull.length };
    }
    const kinds = Array.isArray(node.type) ? node.type : [node.type];
    const nullable = kinds.includes("null");
    const base = kinds.filter((kind) => kind !== "null");
    if (base.length > 1) {
      // 「字符串或数字」这种（健康样本的时间）：App 不解，原样当 JSON。
      return { ...prim("JSONValue"), nullable };
    }
    const kind = base[0];
    const wrap = (ref) => (nullable ? { ...ref, nullable } : ref);
    if (node.enum && (kind === "string" || kind === undefined)) {
      if (!x.name) return wrap(prim("String"));
      return wrap({ kind: "named", name: enumOf(node, nestedName(x, ctx), ctx).name });
    }
    switch (kind) {
      case "string":
        if (node.format === "date-time") return wrap(prim("Date"));
        return wrap(prim("String"));
      case "integer":
        return wrap(prim("Int"));
      case "number":
        return wrap(prim("Double"));
      case "boolean":
        return wrap(prim("Bool"));
      case "array":
        return wrap({ kind: "array", item: typeOf(node.items ?? {}, { ...ctx, where: `${ctx.where}[]`, isDef: false }) });
      case "object":
        if (!node.properties) {
          // 名字对值的表（健康数据的 counts、运行时开关）：值是简单类型时就是 Swift 的字典。
          const values = node.additionalProperties;
          if (values && typeof values === "object" && !Array.isArray(values.type) && values.type && values.type !== "object" && values.type !== "array") {
            return wrap(prim(`[String: ${swiftType(typeOf(values, { ...ctx, where: `${ctx.where}{}`, isDef: false }))}]`));
          }
          return wrap(prim("JSONValue"));
        }
        return wrap({ kind: "named", name: structOf(node, nestedName(x, ctx), ctx).name });
      case undefined:
        if (node.const !== undefined) return prim("String");
        return prim("JSONValue");
      default:
        fail(ctx.where, `不认识的类型 ${kind}`);
    }
  }

  function enumOf(node, name, ctx) {
    const x = node["x-swift"] ?? {};
    const cases = node.enum.map((raw) => ({ raw: String(raw), name: x.cases?.[raw] ?? caseName(raw) }));
    return add({
      kind: "enum",
      name,
      where: ctx.where,
      doc: x.doc ?? node.description,
      protocols: x.protocols ?? [],
      cases,
      coding: new Set(),
      signature: JSON.stringify(["enum", cases]),
    });
  }

  function fieldOf(key, prop, required, ctx, overrides = {}) {
    const px = { ...(prop["x-swift"] ?? {}), ...overrides };
    const where = `${ctx.where}.${key}`;
    if (px.skip) return null;
    const type = px.equals !== undefined ? prim("Bool")
      : px.type ? { ...prim(px.type), declared: true }
      : typeOf(prop, { where, parent: ctx.parent, isDef: false });
    const nullable = Boolean(type.nullable) || (Array.isArray(prop.type) && prop.type.includes("null"));
    let optional = !required || nullable;
    if (px.optional) optional = true;
    if (px.required) optional = false;
    if (px.default !== undefined) optional = false;
    return {
      key,
      name: px.field ?? key,
      type,
      optional,
      default: px.default,
      lenient: Boolean(px.lenient),
      lossy: Boolean(px.lossy),
      initDefault: px.initDefault,
      isVar: Boolean(px.var) || optional || px.default !== undefined || px.initDefault !== undefined,
      fallback: px.fallback,
      equals: px.equals,
      equalsOther: px.equals !== undefined ? otherEnumValue(prop, px.equals, where) : undefined,
      decodeWith: px.decodeWith,
      encodeWith: px.encodeWith,
      omitWhen: px.omitWhen,
      dates: px.dates,
      value: px.value,
      caseDefault: px.caseDefault,
      label: px.label,
      compare: px.compare !== false,
      doc: px.doc ?? prop.description,
      schema: prop,
      where,
    };
  }

  function otherEnumValue(prop, value, where) {
    const values = prop.enum ?? [];
    if (values.length !== 2 || !values.includes(value)) fail(where, "equals 只能用在两个值的枚举上");
    return values.find((candidate) => candidate !== value);
  }

  function structOf(node, name, ctx) {
    const x = node["x-swift"] ?? {};
    const where = ctx.where;
    const required = new Set(node.required ?? []);
    const inner = { where, parent: name, isDef: false };
    let fields = [];
    for (const [key, prop] of Object.entries(node.properties ?? {})) {
      if (prop.const !== undefined && !(prop["x-swift"]?.field)) continue;
      const field = fieldOf(key, prop, required.has(key), inner);
      if (field) fields.push(field);
    }
    for (const extra of x.extra ?? []) {
      if (!extra.decodeWith) fail(where, `extra 的 ${extra.name} 要写 decodeWith`);
      fields.push({
        key: null,
        name: extra.name,
        type: { ...prim(extra.type.replace(/\?$/, "")), declared: true },
        optional: extra.type.endsWith("?"),
        default: extra.default,
        isVar: true,
        decodeWith: extra.decodeWith,
        encodeWith: extra.encodeWith,
        extra: true,
        compare: extra.compare !== false,
        doc: extra.doc,
        where: `${where}.${extra.name}`,
      });
    }
    if (x.order) {
      const byName = new Map(fields.map((field) => [field.name, field]));
      const missing = fields.filter((field) => !x.order.includes(field.name));
      if (missing.length) fail(where, `order 里少了 ${missing.map((field) => field.name).join("、")}`);
      fields = x.order.map((fieldName) => byName.get(fieldName) ?? fail(where, `order 里的 ${fieldName} 不是字段`));
    }
    return add({
      kind: "struct",
      name,
      where,
      doc: x.doc ?? node.description,
      protocols: x.protocols ?? [],
      fields,
      coding: new Set(),
      signature: JSON.stringify(["struct", fields.map((field) => [field.key, field.name, describe(field.type), field.optional])]),
    });
  }

  function memberOf(member, ctx, index) {
    if (member.$ref) {
      const defName = member.$ref.split("/").pop();
      const def = defs[defName] ?? fail(ctx.where, `引用了不存在的定义 ${defName}`);
      return { node: def, x: def["x-swift"] ?? {}, where: `$defs.${defName}`, defName };
    }
    return { node: member, x: member["x-swift"] ?? {}, where: `${ctx.where}.oneOf[${index}]` };
  }

  function unionOf(node, name, ctx) {
    const x = node["x-swift"] ?? {};
    const members = node.oneOf.map((member, index) => memberOf(member, ctx, index));
    const tagKeys = new Set(members.map((member) => Object.entries(member.node.properties ?? {}).find(([, prop]) => prop.const !== undefined)?.[0]));
    if (tagKeys.size !== 1 || tagKeys.has(undefined)) fail(ctx.where, "联合的每个成员都要用同一个键（type、kind）区分");
    const tagKey = [...tagKeys][0];
    const cases = [];
    const byName = new Map();
    const inner = { where: ctx.where, parent: name, isDef: false };
    for (const member of members) {
      const tag = member.node.properties[tagKey].const;
      const mx = member.x;
      if (mx.skip) continue;
      if (mx.alias) {
        const target = byName.get(mx.alias) ?? fail(member.where, `alias 的 ${mx.alias} 要写在它前面`);
        target.tags.push(tag);
        continue;
      }
      const specs = mx.cases ?? [mx];
      for (const spec of specs) {
        if (!spec.case) fail(member.where, "联合的成员要写 x-swift.case（或者 skip）");
        const required = new Set(member.node.required ?? []);
        let payload;
        let values = [];
        if (spec.payload) {
          payload = member.defName ? resolveDef(member.defName, member.where) : typeOf(member.node, { ...inner, where: member.where });
        } else {
          values = (spec.values ?? []).map((value) => {
            const prop = member.node.properties[value.key];
            if (!prop && value.value === undefined) fail(member.where, `values 里的 ${value.key} 不是这个成员的字段`);
            const field = fieldOf(value.key, prop ?? {}, required.has(value.key), { where: member.where, parent: name, isDef: false }, value);
            return { ...field, label: value.label ?? value.key };
          });
        }
        const entry = { name: spec.case, tags: [tag, ...(spec.tags ?? [])], payload, values, where: member.where, doc: spec.doc ?? member.node.description };
        cases.push(entry);
        byName.set(spec.case, entry);
      }
    }
    return add({
      kind: "union",
      name,
      where: ctx.where,
      doc: x.doc ?? node.description,
      protocols: x.protocols ?? [],
      tagKey,
      cases,
      unknown: x.unknown === "case",
      coding: new Set(),
      signature: JSON.stringify(["union", cases.map((entry) => [entry.name, entry.tags, entry.payload && describe(entry.payload), entry.values.map((value) => value.key)])]),
    });
  }

  for (const [name, def] of Object.entries(defs)) {
    const x = def["x-swift"];
    // 平铺进联合的成员（case、cases、alias）没有自己的类型名。
    if (!x || !(x.name || x.use || x.skip || x.type || x.case || x.cases || x.alias)) {
      unannotated.push(name);
      continue;
    }
    if (x.name) resolveDef(name, `$defs.${name}`);
  }
  if (strict && unannotated.length) {
    throw new SchemaError(`这些定义没写 x-swift（name、use、skip、type，或者联合成员的 case）：${unannotated.join("、")}。App 用的写 name 生成 Swift，不用的写 skip 和原因`);
  }

  // 编码方向顺着引用往下传：后端发来的能解也能编回去（样本对照），App 发的只编。
  const visit = (ref, direction, seen) => {
    if (!ref) return;
    if (ref.kind === "array") return visit(ref.item, direction, seen);
    if (ref.kind !== "named" || ref.external) return;
    const type = types.get(ref.name);
    if (!type) return;
    const mark = `${type.name}:${direction}`;
    if (seen.has(mark)) return;
    seen.add(mark);
    type.coding.add(direction);
    const children = type.kind === "struct" ? type.fields.map((field) => field.type)
      : type.kind === "union" ? type.cases.flatMap((entry) => [entry.payload, ...entry.values.map((value) => value.type)])
      : [];
    children.forEach((child) => visit(child, direction, seen));
  };
  const seen = new Set();
  for (const [name, def] of Object.entries(defs)) {
    const x = def["x-swift"] ?? {};
    if (x.name && x.coding) {
      const directions = x.coding === "codable" ? ["decode", "encode"] : [x.coding];
      directions.forEach((direction) => visit({ kind: "named", name: x.name }, direction, seen));
    }
  }
  for (const type of order) {
    if (type.coding.has("decode")) type.coding.add("encode");
    if (!type.coding.size) fail(type.where, `${type.name} 没有从哪个 coding 根引用到：在用到它的消息上写 coding`);
  }

  // Hashable 顺着字段传下去。
  const hashable = (ref) => {
    if (ref?.kind === "array") return hashable(ref.item);
    if (ref?.kind !== "named" || ref.external) return;
    const type = types.get(ref.name);
    if (!type || type.protocols.includes("Hashable")) return;
    type.protocols = [...type.protocols, "Hashable"];
    const children = type.kind === "struct" ? type.fields.map((field) => field.type)
      : type.kind === "union" ? type.cases.flatMap((entry) => [entry.payload, ...entry.values.map((value) => value.type)]) : [];
    children.forEach(hashable);
  };
  for (const type of [...order]) {
    if (!type.protocols.includes("Hashable")) continue;
    const children = type.kind === "struct" ? type.fields.map((field) => field.type)
      : type.kind === "union" ? type.cases.flatMap((entry) => [entry.payload, ...entry.values.map((value) => value.type)]) : [];
    children.forEach(hashable);
  }

  return { types, order, unannotated };
}

function describe(ref) {
  if (!ref) return "";
  if (ref.kind === "array") return `[${describe(ref.item)}]`;
  return ref.kind === "prim" ? ref.swift : ref.name;
}

// MARK: 写 Swift

/** 一个字段在 Swift 里的类型（不带可选）。 */
function swiftType(ref) {
  if (ref.kind === "array") return `[${swiftType(ref.item)}${ref.item.nullable ? "?" : ""}]`;
  return ref.kind === "prim" ? ref.swift : ref.name;
}

/** 嵌套类型在它外层里的写法：WireEdition.Item 在 WireEdition 里写 Item。 */
function localName(name) {
  return name.split(".").pop();
}

/** default 的 JSON 值 → Swift 表达式。 */
function swiftValue(value, ref, model, where) {
  if (value === null) return "nil";
  if (Array.isArray(value)) {
    if (value.length) fail(where, "default 只支持空数组");
    return "[]";
  }
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (ref.kind === "named") {
      const type = model.types.get(ref.name);
      if (type?.kind === "enum") {
        const entry = type.cases.find((candidate) => candidate.raw === value) ?? fail(where, `default ${value} 不是 ${ref.name} 的值`);
        return `.${ident(entry.name)}`;
      }
      if (ref.external) return value.startsWith(".") ? value : `.${value}`;
    }
    if (ref.kind === "prim" && ref.swift !== "String") return value.startsWith(".") ? value : `.${value}`;
    return JSON.stringify(value);
  }
  if (typeof value === "object" && Object.keys(value).length === 0) return "[:]";
  fail(where, `default ${JSON.stringify(value)} 写不成 Swift`);
}

function docLines(text, indent) {
  if (!text) return [];
  return String(text).split("\n").map((line) => `${indent}/// ${line}`.trimEnd());
}

function protocolsOf(type, base) {
  const list = [...base];
  for (const protocol of type.protocols) if (!list.includes(protocol)) list.push(protocol);
  return list.join(", ");
}

function baseProtocols(type) {
  const coding = type.coding.has("decode") ? "Codable" : "Encodable";
  return [coding, "Equatable", "Sendable"];
}

function codingKeys(keys) {
  const cases = [...keys.entries()].map(([name, raw]) => (name === raw ? ident(name) : `${ident(name)} = "${raw}"`));
  return `enum CodingKeys: String, CodingKey { case ${cases.join(", ")} }`;
}

/** 字段解码的表达式。c 是容器，键是 CodingKeys 里的名字。
 * 宽容的解法都走 WireSupport.swift 里的 lenient(_:forKey:) 和 Lenient<T>：解不出来记一行日志、当没有，生成的代码里没有 try?。 */
function decodeExpr(field, model, keyName) {
  const key = `.${ident(keyName)}`;
  const T = swiftType(field.type);
  const fallbackValue = field.default !== undefined ? swiftValue(field.default, field.type, model, field.where) : undefined;
  const orDefault = (expr) => (fallbackValue !== undefined ? `${expr} ?? ${fallbackValue}` : expr);
  const strict = !field.optional && field.default === undefined && !field.lenient;
  /** 可选的读法：宽容的解不出来当没有，不宽容的有就照解、解不出来报错。 */
  const ifPresent = (type) => (field.lenient ? `c.lenient(${type}.self, forKey: ${key})` : `try c.decodeIfPresent(${type}.self, forKey: ${key})`);
  if (field.decodeWith) return `try Self.${field.decodeWith}(decoder)`;
  if (field.equals !== undefined) {
    if (strict) return `try c.decode(String.self, forKey: ${key}) == "${field.equals}"`;
    return orDefault(`${ifPresent("String")}.map { $0 == "${field.equals}" }`);
  }
  if (T === "Date") {
    if (strict) return `try c.wireDate(forKey: ${key})`;
    return orDefault(`c.wireDateIfPresent(forKey: ${key})`);
  }
  if (T === "URL" && (field.optional || field.lenient)) {
    // 可选的地址：不是地址的当没有（和原来手写的一样）。必有的照 Foundation 的 URL 解，不是地址就抛错。
    return orDefault(`${ifPresent("String")}.flatMap { URL(string: $0) }`);
  }
  if (field.lossy) {
    if (field.type.kind !== "array") fail(field.where, "lossy 只能用在数组上");
    const item = swiftType(field.type.item);
    if (strict) return `try c.decode([Lenient<${item}>].self, forKey: ${key}).compactMap(\\.value)`;
    return orDefault(`${ifPresent(`[Lenient<${item}>]`)}?.compactMap(\\.value)`);
  }
  if (field.fallback) {
    return orDefault(`try c.decodeIfPresent(${T}.self, forKey: ${key}) ?? c.decodeIfPresent(${T}.self, forKey: .${ident(field.fallbackName)})`);
  }
  if (strict) return `try c.decode(${T}.self, forKey: ${key})`;
  return orDefault(ifPresent(T));
}

/** 字段编码的语句。v 是值的表达式。 */
function encodeStatement(field, model, keyName, v) {
  const key = `.${ident(keyName)}`;
  const T = swiftType(field.type);
  if (field.encodeWith) return `try Self.${field.encodeWith}(${v}, to: encoder)`;
  if (field.decodeWith && !field.encodeWith) return `// ${field.name}：手写解码，编码时不写`;
  if (field.value !== undefined) return `try c.${field.optional ? "encodeIfPresent" : "encode"}(${field.value}, forKey: ${key})`;
  let value = v;
  if (field.equals !== undefined) {
    const map = `{ $0 ? "${field.equals}" : "${field.equalsOther}" }`;
    if (field.optional) return `try c.encodeIfPresent(${v}.map ${map}, forKey: ${key})`;
    return `try c.encode(${v} ? "${field.equals}" : "${field.equalsOther}", forKey: ${key})`;
  }
  if (T === "Date") {
    const format = field.dates === "seconds" ? "$0.ISO8601Format()" : "wireDateString($0)";
    if (field.optional) return `try c.encodeIfPresent(${v}.map { ${format} }, forKey: ${key})`;
    value = field.dates === "seconds" ? `${v}.ISO8601Format()` : `wireDateString(${v})`;
  }
  if (T === "URL") {
    if (field.optional) return `try c.encodeIfPresent(${v}?.absoluteString, forKey: ${key})`;
    value = `${v}.absoluteString`;
  }
  if (field.omitWhen !== undefined) {
    return `if ${v} != ${swiftValue(field.omitWhen, field.type, model, field.where)} { try c.encode(${value}, forKey: ${key}) }`;
  }
  if (field.optional) return `try c.encodeIfPresent(${value}, forKey: ${key})`;
  return `try c.encode(${value}, forKey: ${key})`;
}

/** 编码时 CodingKeys 里一个 wire 键对应的 Swift 名字：和属性名一样，属性改了名的用属性名。 */
function keysOf(fields) {
  const keys = new Map();
  for (const field of fields) {
    if (field.extra) continue;
    keys.set(field.name, field.key);
    if (field.fallback) {
      field.fallbackName = field.fallback;
      keys.set(field.fallback, field.fallback);
    }
  }
  return keys;
}

function renderStruct(type, model, lines) {
  lines.push(...docLines(type.doc, ""));
  lines.push(`public struct ${localName(type.name)}: ${protocolsOf(type, baseProtocols(type))} {`);
  // 逐一初始化器照 Swift 自己合成的那个写（包外看不到合成的）：let 必填；var 有初值的默认就是初值，可选的默认 nil。
  const parameters = [];
  const assignments = [];
  for (const field of type.fields) {
    lines.push(...docLines(field.doc, "    "));
    const T = swiftType(field.type) + (field.optional ? "?" : "");
    const preset = field.default !== undefined ? field.default : field.initDefault;
    const value = preset !== undefined ? swiftValue(preset, field.type, model, field.where) : undefined;
    lines.push(`    public ${field.isVar ? "var" : "let"} ${ident(field.name)}: ${T}${value !== undefined ? ` = ${value}` : ""}`);
    if (!field.isVar && value !== undefined) continue;
    const fallback = field.isVar ? (value ?? (field.optional ? "nil" : undefined)) : undefined;
    parameters.push(`${ident(field.name)}: ${T}${fallback !== undefined ? ` = ${fallback}` : ""}`);
    assignments.push(`        self.${ident(field.name)} = ${ident(field.name)}`);
  }
  lines.push("");
  lines.push(`    public init(${parameters.join(", ")}) {`);
  lines.push(...assignments);
  lines.push("    }");
  lines.push("}");
}

function renderStructCoding(type, model, lines) {
  const keys = keysOf(type.fields);
  lines.push(`extension ${type.name} {`);
  lines.push(`    ${codingKeys(keys)}`);
  if (type.coding.has("decode")) {
    lines.push("");
    lines.push("    public init(from decoder: Decoder) throws {");
    const uses = type.fields.some((field) => !field.decodeWith);
    if (uses) lines.push("        let c = try decoder.container(keyedBy: CodingKeys.self)");
    for (const field of type.fields) lines.push(`        ${ident(field.name)} = ${decodeExpr(field, model, field.name)}`);
    lines.push("    }");
  }
  lines.push("");
  lines.push("    public func encode(to encoder: Encoder) throws {");
  if (type.fields.some((field) => !field.encodeWith && !field.decodeWith)) lines.push("        var c = encoder.container(keyedBy: CodingKeys.self)");
  for (const field of type.fields) lines.push(`        ${encodeStatement(field, model, field.name, ident(field.name))}`);
  lines.push("    }");
  lines.push("}");
}

function renderEnum(type, lines) {
  lines.push(...docLines(type.doc, ""));
  const coding = type.coding.has("decode") ? "Codable" : "Encodable";
  lines.push(`public enum ${localName(type.name)}: String, ${protocolsOf(type, [coding, "Sendable"])} {`);
  for (const entry of type.cases) {
    lines.push(entry.name === entry.raw ? `    case ${ident(entry.name)}` : `    case ${ident(entry.name)} = "${entry.raw}"`);
  }
  lines.push("}");
}

function renderUnion(type, model, lines) {
  lines.push(...docLines(type.doc, ""));
  lines.push(`public enum ${localName(type.name)}: ${protocolsOf(type, baseProtocols(type))} {`);
  const keys = new Map([[type.tagKey, type.tagKey]]);
  for (const entry of type.cases) {
    for (const value of entry.values) {
      if (value.key) keys.set(value.key, value.key);
      if (value.fallback) {
        value.fallbackName = value.fallback;
        keys.set(value.fallback, value.fallback);
      }
    }
    lines.push(...docLines(entry.doc, "    "));
    const associated = entry.payload
      ? `(${swiftType(entry.payload)})`
      : entry.values.filter((value) => value.value === undefined).length
        ? `(${entry.values.filter((value) => value.value === undefined).map((value) => {
          const T = swiftType(value.type) + (value.optional ? "?" : "");
          const label = value.label === "_" ? "" : `${value.label}: `;
          return `${label}${T}${value.caseDefault !== undefined ? ` = ${value.caseDefault}` : ""}`;
        }).join(", ")})`
        : "";
    lines.push(`    case ${ident(entry.name)}${associated}`);
  }
  if (type.unknown) {
    lines.push(`    /// 新版后端多了 App 还不认识的 ${type.tagKey}：认出来的名字，交给调用的一方跳过。`);
    lines.push("    case unknown(String)");
  }
  lines.push("");
  lines.push(`    ${codingKeys(keys)}`);
  if (type.coding.has("decode")) {
    lines.push("");
    lines.push("    public init(from decoder: Decoder) throws {");
    lines.push("        let c = try decoder.container(keyedBy: CodingKeys.self)");
    lines.push(`        switch try c.decode(String.self, forKey: .${ident(type.tagKey)}) {`);
    for (const entry of type.cases) {
      const tags = entry.tags.map((tag) => `"${tag}"`).join(", ");
      let value;
      if (entry.payload) value = `.${ident(entry.name)}(try ${swiftType(entry.payload)}(from: decoder))`;
      else {
        const args = entry.values.filter((item) => item.value === undefined).map((item) => {
          const label = item.label === "_" ? "" : `${item.label}: `;
          return `${label}${decodeExpr(item, model, item.key)}`;
        });
        value = args.length ? `.${ident(entry.name)}(${args.join(", ")})` : `.${ident(entry.name)}`;
      }
      lines.push(`        case ${tags}: self = ${value}`);
    }
    if (type.unknown) lines.push("        case let other: self = .unknown(other)");
    else lines.push(`        case let other: throw DecodingError.dataCorruptedError(forKey: .${ident(type.tagKey)}, in: c, debugDescription: "不认识的 ${type.tagKey} \\(other)")`);
    lines.push("        }");
    lines.push("    }");
  }
  lines.push("");
  lines.push("    public func encode(to encoder: Encoder) throws {");
  lines.push("        var c = encoder.container(keyedBy: CodingKeys.self)");
  lines.push("        switch self {");
  for (const entry of type.cases) {
    const tag = `try c.encode("${entry.tags[0]}", forKey: .${ident(type.tagKey)})`;
    if (entry.payload) {
      lines.push(`        case .${ident(entry.name)}(let payload):`);
      lines.push(`            ${tag}`);
      lines.push("            try payload.encode(to: encoder)");
      continue;
    }
    // 手写解码、编码时不写的值不绑名字（绑了不用会报告警），一个都不写就整个不绑。
    const bound = entry.values.filter((value) => value.value === undefined);
    const binding = (value) => (isEncoded(value) ? `let ${ident(lowerFirst(bindName(value)))}` : "_");
    const pattern = bound.some(isEncoded) ? `(${bound.map(binding).join(", ")})` : "";
    lines.push(`        case .${ident(entry.name)}${pattern}:`);
    lines.push(`            ${tag}`);
    const statements = entry.values.map((value) => encodeStatement(value, model, value.key, ident(lowerFirst(bindName(value)))));
    for (const statement of new Set(statements)) lines.push(`            ${statement}`);
  }
  if (type.unknown) {
    lines.push("        case .unknown(let other):");
    lines.push(`            try c.encode(other, forKey: .${ident(type.tagKey)})`);
  }
  lines.push("        }");
  lines.push("    }");
  lines.push("}");
}

/** 编码时写不写这个值：手写解码、没给手写编码的不写。 */
function isEncoded(value) {
  return !(value.decodeWith && !value.encodeWith);
}

function bindName(value) {
  return value.label && value.label !== "_" ? value.label : value.key;
}

export function renderSwift(model) {
  const lines = [HEADER, "import Foundation", ""];
  const topLevel = model.order.filter((type) => !type.name.includes("."));
  const nested = new Map();
  for (const type of model.order) {
    if (!type.name.includes(".")) continue;
    const parent = type.name.slice(0, type.name.lastIndexOf("."));
    if (!nested.has(parent)) nested.set(parent, []);
    nested.get(parent).push(type);
  }
  const sorted = [...topLevel].sort((a, b) => a.name.localeCompare(b.name));
  const emitted = new Set();
  const emitType = (type, into) => {
    if (type.kind === "struct") renderStruct(type, model, into);
    else if (type.kind === "enum") renderEnum(type, into);
    else renderUnion(type, model, into);
  };
  const emitFamily = (type) => {
    emitted.add(type.name);
    emitType(type, lines);
    lines.push("");
    if (type.kind === "struct") {
      renderStructCoding(type, model, lines);
      lines.push("");
    }
    const children = (nested.get(type.name) ?? []).sort((a, b) => a.name.localeCompare(b.name));
    if (children.length) {
      lines.push(`extension ${type.name} {`);
      children.forEach((child, index) => {
        const block = [];
        emitType(child, block);
        if (index > 0) lines.push("");
        lines.push(...block.map((line) => (line ? `    ${line}` : line)));
      });
      lines.push("}");
      lines.push("");
      for (const child of children) {
        emitted.add(child.name);
        if (child.kind === "struct") {
          renderStructCoding(child, model, lines);
          lines.push("");
        }
        // 嵌套类型的嵌套类型（WireMetric.Target.Period）。
        const grandchildren = nested.get(child.name) ?? [];
        if (grandchildren.length) {
          lines.push(`extension ${child.name} {`);
          grandchildren.forEach((grandchild, index) => {
            const block = [];
            emitType(grandchild, block);
            if (index > 0) lines.push("");
            lines.push(...block.map((line) => (line ? `    ${line}` : line)));
          });
          lines.push("}");
          lines.push("");
          for (const grandchild of grandchildren) {
            emitted.add(grandchild.name);
            if (grandchild.kind === "struct") {
              renderStructCoding(grandchild, model, lines);
              lines.push("");
            }
          }
        }
      }
    }
  };
  for (const type of sorted) {
    lines.push(`// MARK: ${type.name}`);
    lines.push("");
    emitFamily(type);
  }
  // 外层是手写的（不在这里生成）的嵌套类型。
  for (const [parent, children] of [...nested.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const pending = children.filter((child) => !emitted.has(child.name));
    if (!pending.length) continue;
    lines.push(`// MARK: ${parent}（外层手写）`);
    lines.push("");
    lines.push(`extension ${parent} {`);
    pending.forEach((child, index) => {
      const block = [];
      emitType(child, block);
      if (index > 0) lines.push("");
      lines.push(...block.map((line) => (line ? `    ${line}` : line)));
    });
    lines.push("}");
    lines.push("");
    for (const child of pending) {
      emitted.add(child.name);
      if (child.kind === "struct") {
        renderStructCoding(child, model, lines);
        lines.push("");
      }
    }
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export { SchemaError };
