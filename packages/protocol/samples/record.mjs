// 从一个本地沙盒后端录真的帧，放进样本库（samples/server/）。不在检查里跑，手动用：
//
//   apps/api/scripts/dev.sh --sandbox <名字> --var TEST_LOGIN_CODE:<暗号>       # 起一个沙盒后端
//   node packages/protocol/samples/record.mjs http://127.0.0.1:<端口> <暗号> [要说的话…]
//
// 登进沙盒的测试号，连上以后把各页要的列表都要一遍（不调模型、不花钱），再把给的每句话说一遍（每句调一次模型）。
// 每种消息留几条（delta 留三条），写成 samples/server/<type>-<序号>.json。录完自己看一眼，别把真人的话录进来。
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [base, code, ...lines] = process.argv.slice(2);
if (!base || !code) {
  console.error("用法：node record.mjs <后端地址> <测试号暗号> [要说的话…]");
  process.exit(2);
}

const folder = fileURLToPath(new URL("./server/", import.meta.url));
mkdirSync(folder, { recursive: true });

async function post(path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  if (!response.ok) throw new Error(`${path} ${response.status}`);
  return response.json();
}

const { token } = await post("/auth/test", { code });
const { ticket } = await post("/auth/ticket", {}, token);
const socket = new WebSocket(`${base.replace(/^http/, "ws")}/connect?ticket=${encodeURIComponent(ticket)}`);

const frames = [];
let replying = false;
socket.onmessage = (event) => {
  const frame = JSON.parse(event.data);
  frames.push(frame);
  if (frame.type === "state" && frame.state?.replying === false) replying = false;
};

await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = () => reject(new Error("连不上 WebSocket"));
});

const send = (message) => socket.send(JSON.stringify(message));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

send({ type: "hello", lastSeq: 0, timezone: "Asia/Shanghai", locale: "zh-Hans-CN", tools: ["calendar.add", "calendar.remove", "location.here"] });
await wait(1500);
for (const type of ["list_upcoming", "list_memories", "list_tools", "list_learned", "list_skills", "list_tracked", "list_worlds"]) send({ type });
await wait(2000);

for (const [index, text] of lines.entries()) {
  replying = true;
  send({ type: "say", text, clientId: `record-${Date.now()}-${index}` });
  const started = Date.now();
  while (replying && Date.now() - started < 90_000) await wait(500);
  // 回完以后卡面、详情这些还会陆续到一会儿。
  await wait(8000);
}
socket.close();

// 每种样子留几条：同一种消息、同一种条目（卡还按内容块）只留一两条，delta 留三条。已经有的序号接着往后编。
/** 一帧的样子：消息的 type，条目的 type，卡上有哪几种内容块。 */
const shape = (frame) => {
  const body = frame.item?.body;
  if (!body) return frame.type;
  const blocks = body.type === "card" ? (body.blocks ?? []).map((block) => block.type).sort().join("+") : "";
  return `${frame.type}:${body.type}:${blocks}:${body.compose ? "compose" : ""}`;
};
const existing = readdirSync(folder);
const counts = new Map();
const typeCounts = new Map();
for (const frame of frames) {
  const type = frame.type;
  const key = shape(frame);
  const limit = type === "delta" ? 3 : 2;
  const count = counts.get(key) ?? 0;
  if (count >= limit) continue;
  counts.set(key, count + 1);
  typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
  let index = 1;
  while (existing.includes(`${type}-${index}.json`)) index += 1;
  existing.push(`${type}-${index}.json`);
  writeFileSync(`${folder}${type}-${index}.json`, `${JSON.stringify(frame, null, 2)}\n`);
}
console.log(`录了 ${frames.length} 帧，存下：${[...typeCounts.entries()].map(([type, count]) => `${type}×${count}`).join("、")}`);
