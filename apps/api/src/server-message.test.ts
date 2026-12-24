import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** 仓库里的文件（相对仓库根目录）。 */
const repoFile = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url).href), "utf8");
const schema = JSON.parse(repoFile("packages/protocol/schema/protocol.schema.json")) as {
  $defs: Record<string, { oneOf?: { $ref: string }[]; properties?: { type?: { const?: string } } }>;
};
const swift = repoFile("apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift");

/**
 * 后端发给 App、按 type 分种类的几组东西：协议里的名字 → App 里解它的 enum。App 的这几个 enum 由 pnpm gen 从 schema 生成
 * （SofyWire 包里的 SofyProtocol.generated.swift），schema 里标了 skip 的成员不生成：消息解成 unknown 跳过，同步里的那一条丢掉。这里查生成的结果。
 * 卡片里的块认不出只丢那一块，不在这里查。
 * 后端不用查：消息都经 send / broadcastMessage 发出，参数类型是 @sofy/protocol 生成的 ServerMessage / WorldServerMessage，
 * 写协议里没有的 type 编译不过；SDK 自己的 cf_agent_* 消息由 shouldSendProtocolMessages 关掉了。
 */
const DECODERS: Record<string, string> = {
  ServerMessage: "ServerMessage",
  WorldServerMessage: "WorldServerMessage",
  FeedBody: "WireBody",
  Block: "WireBlock",
};

/**
 * App 故意不解的：notify 只发给报了 notify 的新客户端（网页版、安卓、Windows 版），iPhone、Mac 的 App 收不到。
 */
const NOT_DECODED: Record<string, string[]> = { ServerMessage: ["notify"] };

const schemaTypes = (union: string) => schema.$defs[union]!.oneOf!.map((ref) => schema.$defs[ref.$ref.split("/").pop()!]!.properties!.type!.const!);

/** Swift 里这个 enum 解码时认的 type：`case "sync":`、`case "rows", "times":` 这样的分支。 */
function swiftTypes(name: string): string[] {
  const body = new RegExp(`\\n(?:[a-z]+ )*enum ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(swift)?.[1] ?? "";
  const types = [...body.matchAll(/^\s*case ((?:"[a-z_]+"(?:, )?)+):/gm)].flatMap((match) => match[1]!.split(", ").map((label) => label.slice(1, -1)));
  assert.ok(types.length > 0, `SofyProtocol.generated.swift 里没找到 enum ${name} 按 type 解码的分支`);
  return types;
}

test("协议里后端会发的每一种消息和条目，App 都解得开", () => {
  for (const [union, decoder] of Object.entries(DECODERS)) {
    const known = swiftTypes(decoder);
    const types = schemaTypes(union);
    const skipped = NOT_DECODED[union] ?? [];
    for (const type of skipped) assert.ok(types.includes(type) && !known.includes(type), `${union} 的 ${type} 已经不用跳过了，把它从 NOT_DECODED 里拿掉`);
    for (const type of types) if (!skipped.includes(type)) assert.ok(known.includes(type), `${union} 里的 ${type}，App 的 ${decoder} 不认，收到会悄悄丢掉`);
  }
});

test("App 解的消息和条目种类都在协议里", () => {
  for (const [union, decoder] of Object.entries(DECODERS)) {
    const types = schemaTypes(union);
    for (const type of swiftTypes(decoder)) assert.ok(types.includes(type), `App 的 ${decoder} 认 ${type}，协议的 ${union} 里没有`);
  }
});
