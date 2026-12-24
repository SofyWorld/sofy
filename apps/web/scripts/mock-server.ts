import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { CONSENT_VERSION, type CardReportMessage, type ClientMessage, type DeviceTokenView, type FeedBody, type FeedItem, type FileKind, type FileRef, type ProfileMessage, type ServerMessage } from "@sofy/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { blocksOf, MOCK_PROFILE, NOTES_MARKDOWN, photoSVG, replyTo, sampleFeed, SAMPLE_NOTES, SAMPLE_PDF, SAMPLE_PDF_BYTES, SAMPLE_PHOTO } from "./mock-feed.ts";
import { composeCard } from "../../api/src/domains/shelf/cards/compose.ts";
import type { Card as ShelfCard } from "../../api/src/domains/shelf/shelf.ts";
import { HUB_MOCKS } from "./mock-hub/index.ts";
import { accountConnected } from "./mock-hub/tools.ts";

/**
 * 网页版的模拟后端：不连线上、不花钱，本地看界面、截图自查用。
 *   pnpm --filter @sofy/web mock                                    起在 127.0.0.1:8796
 *   VITE_API_BASE=http://127.0.0.1:8796 pnpm --filter @sofy/web dev   网页连它
 * 随便填个邮箱、验证码就能登进去；对话里各种消息都有一条（见 mock-feed.ts）。
 * 发的话里带「练」「题」会先查一下再回一题，带「卡」会多一张卡，/long 回一段很长的，/fail 回话失败（看重试），
 * /notify 四秒后来一条通知（切到别的标签页看系统通知）。卡片运行时、书的封面从线上拿（云端要 NODE_USE_ENV_PROXY=1）。
 * 主控台四页的样张各在 mock-hub/ 里一份。
 */

const PORT = Number(process.env.MOCK_PORT ?? 8796);
const PRODUCTION = "https://api.example.com";
const PAGE = 40;
const USER_ID = "mock-user";
const started = Date.now();
const TOKEN = ["e30", Buffer.from(JSON.stringify({ sub: USER_ID, kind: "user", exp: Math.floor(started / 1000) + 30 * 86_400 })).toString("base64url"), "mock"].join(".");

const feed: FeedItem[] = withHubCards(sampleFeed(started)).map(withFace);
let lastSeq = feed.length;
let profile: ProfileMessage = { type: "profile", ...MOCK_PROFILE };
const images = new Map<string, Buffer>();
const uploads = new Map<string, { ref: FileRef; data: Buffer }>([
  [SAMPLE_PDF.id, { ref: SAMPLE_PDF, data: Buffer.from(SAMPLE_PDF_BYTES) }],
  [SAMPLE_NOTES.id, { ref: SAMPLE_NOTES, data: Buffer.from(NOTES_MARKDOWN) }],
]);
const sockets = new Set<WebSocket>();
/** 写过报告的卡：再点开直接给全文。 */
const reports = new Set<string>();
const SAMPLE_REPORT = JSON.parse(readFileSync(new URL("./fixtures/sample-report.json", import.meta.url), "utf8")) as { markdown: string; sources: CardReportMessage["sources"]; plates: CardReportMessage["plates"] };
/** 扫码登录：另一个已经登录的标签页认领了这个码，电脑那页下次问就登上。 */
let pairClaimed = false;
/** 推健康数据的设备（手表配对页）：开头一块也没连，输码连上一块。 */
const healthDevices: DeviceTokenView[] = [];

/** 主控台各页的卡按时间插进样张对话里，seq 重新从 1 排。 */
function withHubCards(items: FeedItem[]): FeedItem[] {
  const cards = HUB_MOCKS.flatMap((mock) => mock.feedCards?.(started) ?? []).map(
    ({ at, body }): FeedItem => ({ id: `hub-${randomUUID().slice(0, 8)}`, seq: 0, at: new Date(at).toISOString(), body }),
  );
  return [...items, ...cards].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((item, index) => ({ ...item, seq: index + 1 }));
}

/** 和线上 putCard 一样：写卡时就按卡上的字段排好卡面（compose），已经排过的（近期一期里的）不再排。 */
function withFace(item: FeedItem): FeedItem {
  if (item.body.type !== "card" || item.body.compose) return item;
  const layout = composeCard(item.body as unknown as ShelfCard, "Asia/Shanghai");
  return layout ? { ...item, body: { ...item.body, compose: { layout, at: item.body.updatedAt ?? item.at } } } : item;
}

function append(body: FeedBody): FeedItem {
  const item: FeedItem = withFace({ id: `mock-${randomUUID().slice(0, 8)}`, seq: ++lastSeq, at: new Date().toISOString(), body });
  feed.push(item);
  return item;
}

function replace(item: FeedItem): void {
  const index = feed.findIndex((existing) => existing.id === item.id);
  if (index >= 0) feed[index] = item;
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function broadcast(message: ServerMessage): void {
  for (const socket of sockets) send(socket, message);
}

function publish(body: FeedBody): FeedItem {
  const item = append(body);
  broadcast({ type: "item", item });
  return item;
}

// ---- 回话：先想一下，查资料的小字，空气泡，一点一点出字，完了可能跟一张卡 ----

let timers: NodeJS.Timeout[] = [];
let streaming: { item: FeedItem; text: string; sent: number } | null = null;

function later(ms: number, run: () => void): void {
  timers.push(setTimeout(run, ms));
}

function cancel(): void {
  for (const timer of timers) clearTimeout(timer);
  timers = [];
}

function setState(thinking: boolean, replying: boolean): void {
  broadcast({ type: "state", state: { mode: "reality", thinking, replying } });
}

function reply(said: string): void {
  cancel();
  streaming = null;
  const plan = replyTo(said);
  setState(true, true);
  let delay = 500;
  for (const step of plan.steps) {
    later(delay, () => publish({ type: "note", symbol: step.symbol, text: step.text }));
    delay += 700;
  }
  later(delay + 500, () => {
    const item = publish({ type: "sofy", blocks: [] });
    if (said.includes("/fail")) {
      feed.splice(feed.indexOf(item), 1);
      broadcast({ type: "error", code: "model_unavailable", message: "Sofy 这会儿有点忙，过一会儿再试", itemId: item.id });
      setState(false, false);
      return;
    }
    setState(false, true);
    streaming = { item, text: plan.text, sent: 0 };
    const characters = [...plan.text];
    const tick = () => {
      if (!streaming) return;
      const size = 2 + Math.floor(Math.random() * 4);
      const chunk = characters.slice(streaming.sent, streaming.sent + size).join("");
      streaming.sent += size;
      broadcast({ type: "delta", itemId: item.id, text: chunk });
      if (streaming.sent < characters.length) later(35, tick);
      else finish(plan.card ? () => publish(plan.card!) : undefined);
    };
    later(60, tick);
  });
}

/** 字出完了（或者他按了停）：把这条定下来，回到空闲。 */
function finish(then?: () => void): void {
  if (!streaming) return;
  const { item, text, sent } = streaming;
  streaming = null;
  const final: FeedItem = { ...item, body: { type: "sofy", blocks: blocksOf([...text].slice(0, sent).join("")) } };
  replace(final);
  broadcast({ type: "done", item: final });
  then?.();
  setState(false, false);
}

function lastSaid(): string | null {
  for (let index = feed.length - 1; index >= 0; index--) {
    const body = feed[index]!.body;
    if (body.type === "user") return body.text;
  }
  return null;
}

// ---- 长连接 ----

function handle(socket: WebSocket, message: ClientMessage): void {
  if (message.type !== "hello") {
    for (const mock of HUB_MOCKS) {
      const replies = mock.handle?.(message, Date.now());
      if (!replies) continue;
      for (const reply of replies) send(socket, reply);
      return;
    }
  }
  switch (message.type) {
    case "read_card": {
      // 卡的详情报告：照线上边写边发到目前为止的全文，写完带出处（样张是线上真写出来的一篇，fixtures/sample-report.json）。
      const key = message.key;
      const { markdown, sources, plates } = SAMPLE_REPORT;
      if (reports.has(key)) {
        send(socket, { type: "card_report", key, markdown, sources, plates, done: true });
        return;
      }
      const steps = 24;
      for (let step = 1; step <= steps; step++) {
        // 图跟着正文走：写到第几块，就带上前几块排好的（线上是图一写完就去取图，下一次推送带上）。
        const partial = markdown.slice(0, Math.round((markdown.length * step) / steps));
        const ready = (partial.match(/\n```[^\S\n]*(?:\n|$)/g) ?? []).length;
        later(1200 + step * 250, () => broadcast({ type: "card_report", key, markdown: partial, sources: [], plates: (plates ?? []).slice(0, ready), done: false }));
      }
      later(1200 + (steps + 1) * 250, () => {
        reports.add(key);
        broadcast({ type: "card_report", key, markdown, sources, plates, done: true });
      });
      return;
    }
    case "hello":
      send(socket, profile);
      // 和线上一样先发主控台上所有还摆着的卡（每个 key 最新那张），再发对话那一页。
      send(socket, { type: "shelf", items: [...new Map(feed.filter((item) => item.body.type === "card" && item.body.shelf).map((item) => [(item.body as { key?: string }).key ?? item.id, item])).values()] });
      send(socket, { type: "sync", items: feed.slice(-PAGE), state: { mode: "reality", thinking: false, replying: streaming !== null }, replace: true, hasMore: feed.length > PAGE });
      for (const mock of HUB_MOCKS) for (const pushed of mock.onHello?.(Date.now()) ?? []) send(socket, pushed);
      return;
    case "set_profile": {
      // 和线上一样：空串是清掉；换的照片存起来，按新的 id 出图。
      const next: ProfileMessage = { ...profile };
      if (message.name !== undefined) {
        if (message.name.trim()) next.name = message.name.trim();
        else delete next.name;
      }
      if (message.sofyName !== undefined) {
        if (message.sofyName.trim()) next.sofyName = message.sofyName.trim();
        else delete next.sofyName;
      }
      if (message.avatar?.photo) {
        const id = `avatar-${randomUUID().slice(0, 8)}`;
        images.set(id, Buffer.from(message.avatar.photo, "base64"));
        next.avatar = { photo: id };
      }
      profile = next;
      broadcast(profile);
      return;
    }
    case "history": {
      const older = feed.filter((item) => item.seq < message.beforeSeq);
      send(socket, { type: "history", items: older.slice(-PAGE), hasMore: older.length > PAGE });
      return;
    }
    case "say": {
      const sentImages = (message.images ?? []).map((image) => {
        const id = `img-${randomUUID().slice(0, 8)}`;
        images.set(id, Buffer.from(image.data, "base64"));
        return { id, width: image.width, height: image.height };
      });
      const files = (message.files ?? []).flatMap((id) => {
        const upload = uploads.get(id);
        return upload ? [upload.ref] : [];
      });
      publish({
        type: "user",
        text: message.text,
        clientId: message.clientId,
        ...(sentImages.length > 0 ? { images: sentImages } : {}),
        ...(files.length > 0 ? { files } : {}),
        ...(message.card ? { card: message.card } : {}),
        ...(message.voiceSeconds ? { voiceSeconds: message.voiceSeconds } : {}),
      });
      if (message.text.includes("/notify")) {
        later(4_000, () => broadcast({ type: "notify", title: MOCK_PROFILE.sofyName, body: "该练今天的口语了，十分钟就够。", open: "/" }));
      }
      reply(message.text);
      return;
    }
    case "choose": {
      const choices = feed.findLast((item) => item.body.type === "choices")?.body;
      const picked = choices?.type === "choices" ? choices.choices.find((choice) => choice.id === message.choiceId) : undefined;
      if (!picked) {
        send(socket, { type: "error", code: "bad_message", message: "这个选项已经过期了" });
        return;
      }
      publish({ type: "user", text: picked.title });
      reply(picked.title);
      return;
    }
    case "react": {
      const item = feed.find((existing) => existing.id === message.itemId);
      if (item?.body.type !== "sofy") return;
      const { userReaction: _previous, ...body } = item.body;
      const reacted: FeedItem = { ...item, body: message.emoji ? { ...body, userReaction: message.emoji } : body };
      replace(reacted);
      broadcast({ type: "item", item: reacted });
      return;
    }
    case "nudge":
      publish({ type: "nudge", from: "user" });
      later(1_200, () => publish({ type: "nudge", from: "sofy" }));
      return;
    case "stop":
      cancel();
      if (streaming) finish();
      else setState(false, false);
      return;
    case "retry": {
      const said = lastSaid();
      if (said !== null) reply(said.replace("/fail", ""));
      return;
    }
    case "event_added": {
      const item = feed.find((existing) => existing.id === message.itemId);
      if (item?.body.type !== "card" || !item.body.event) return;
      const added: FeedItem = { ...item, body: { ...item.body, event: { ...item.body.event, added: true } } };
      replace(added);
      broadcast({ type: "item", item: added });
      return;
    }
    default:
      console.log("[mock] ←", JSON.stringify(message).slice(0, 160));
  }
}

// ---- HTTP ----

function json(response: ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function bytes(response: ServerResponse, type: string, data: Buffer | string): void {
  response.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  response.end(data);
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const KINDS: Record<string, FileKind> = { pdf: "pdf", md: "markdown", markdown: "markdown", html: "html", htm: "html", txt: "text", csv: "csv", rtf: "rtf", doc: "word", docx: "word", xls: "excel", xlsx: "excel", ppt: "powerpoint", pptx: "powerpoint", epub: "epub", js: "code", ts: "code", py: "code", swift: "code", json: "code" };

const TYPES: Partial<Record<FileKind, string>> = { pdf: "application/pdf", markdown: "text/markdown; charset=utf-8", text: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", html: "text/html; charset=utf-8", code: "text/plain; charset=utf-8" };

let runtime: string | null = null;

/** 卡片运行时、封面这类公开的东西：照线上的拿，拿不到给空的（卡片退回原生样子）。 */
async function fromProduction(path: string): Promise<Response | null> {
  try {
    const response = await fetch(`${PRODUCTION}${path}`);
    return response.ok ? response : null;
  } catch {
    return null;
  }
}

async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://mock");
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-headers", "authorization, content-type, x-file-name, accept-language");
  response.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }
  if (request.method === "DELETE" && url.pathname.startsWith("/v1/health/tokens/")) {
    const id = decodeURIComponent(url.pathname.slice("/v1/health/tokens/".length));
    healthDevices.splice(0, healthDevices.length, ...healthDevices.filter((device) => device.id !== id));
    return json(response, { ok: true });
  }
  // 模拟账号插件（Notion）的授权页：点「允许」就算连上，接着和线上回调页（account-connectors.ts 的 connectedPage）一样写一句话。
  if (request.method === "GET" && url.pathname === "/mock/account-login") {
    const connector = url.searchParams.get("connector") ?? "";
    if (url.searchParams.get("allow") === "1") {
      accountConnected(connector);
      return bytes(response, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>Sofy</title><body style="font:17px -apple-system,sans-serif;display:grid;place-items:center;height:90vh">连上了，回到 Sofy 就行。</body>`);
    }
    return bytes(
      response,
      "text/html; charset=utf-8",
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>模拟授权</title><body style="font:17px -apple-system,sans-serif;display:grid;place-items:center;height:90vh"><a href="?connector=${encodeURIComponent(connector)}&allow=1" style="padding:12px 28px;border-radius:24px;background:#111;color:#fff;text-decoration:none">允许 Sofy 访问 ${connector}</a></body>`,
    );
  }
  switch (`${request.method} ${url.pathname}`) {
    case "POST /auth/code":
    case "POST /me/consent":
      return json(response, { ok: true });
    case "POST /auth/verify":
    case "POST /auth/apple":
    case "POST /auth/google":
    case "POST /auth/confirm":
      return json(response, { token: TOKEN, userId: USER_ID, switched: false, returning: true });
    case "POST /auth/ticket":
      return json(response, { ticket: "mock-ticket" });
    case "POST /auth/pair/start":
      pairClaimed = false;
      return json(response, { code: "K7Q2MP", secret: "mock-secret", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), pollIntervalSeconds: 2 });
    case "GET /auth/pair/poll":
      return json(response, pairClaimed ? { status: "bound", token: TOKEN, userId: USER_ID } : { status: "pending" });
    case "POST /auth/pair/claim":
      pairClaimed = true;
      return json(response, { device: "Windows 上的 Edge" });
    case "GET /me/consent":
      return json(response, { version: CONSENT_VERSION });
    case "GET /me/wallet":
      return json(response, { canChat: true, tier: "trial" });
    case "POST /auth/delete":
      console.log("[mock] 删号");
      return json(response, { ok: true });
    case "POST /me/wipe":
      // 清空数据：对话从头开始，账号留着。
      feed.splice(0, feed.length);
      lastSeq = 0;
      profile = { type: "profile" };
      return json(response, { ok: true });
    case "GET /v1/health/status":
      return json(response, { connected: healthDevices.length > 0, tokens: healthDevices, sources: [], lastSyncAt: null, counts: {} });
    case "POST /v1/health/pair/claim": {
      const device: DeviceTokenView = { id: `watch-${randomUUID().slice(0, 8)}`, label: "Galaxy Watch7", createdAt: new Date().toISOString(), lastUsedAt: null };
      healthDevices.push(device);
      return json(response, { device });
    }
    case "POST /me/report":
      console.log("[mock] report", (await readBody(request)).toString().slice(0, 300));
      return json(response, { ok: true });
    case "GET /push/vapid":
      return json(response, { error: "not configured" }, 404);
    case "GET /cards/runtime": {
      runtime ??= (await (await fromProduction("/cards/runtime"))?.text()) ?? null;
      return runtime ? bytes(response, "application/json; charset=utf-8", runtime) : json(response, { version: "mock", js: "", css: "" });
    }
    case "POST /files": {
      const name = decodeURIComponent(String(request.headers["x-file-name"] ?? "file"));
      const data = await readBody(request);
      const ref: FileRef = { id: `file-${randomUUID().slice(0, 8)}`, name, kind: KINDS[name.split(".").pop()?.toLowerCase() ?? ""] ?? "other", size: data.length };
      uploads.set(ref.id, { ref, data });
      return json(response, ref);
    }
  }
  const [, folder, id] = /^\/(images|files)\/([^/]+)$/.exec(url.pathname) ?? [];
  if (request.method === "GET" && folder === "images" && id) {
    const sent = images.get(decodeURIComponent(id));
    if (sent) return bytes(response, "image/jpeg", sent);
    const size = id === SAMPLE_PHOTO.id ? SAMPLE_PHOTO : { width: 900, height: 900 };
    return bytes(response, "image/svg+xml", photoSVG(size.width, size.height));
  }
  if (request.method === "GET" && folder === "files" && id) {
    const upload = uploads.get(decodeURIComponent(id));
    if (!upload) return json(response, { error: "not found" }, 404);
    return bytes(response, TYPES[upload.ref.kind] ?? "application/octet-stream", upload.data);
  }
  if (request.method === "GET" && /^\/(covers|media)\//.test(url.pathname)) {
    const upstream = await fromProduction(url.pathname + url.search);
    if (upstream) return bytes(response, upstream.headers.get("content-type") ?? "application/octet-stream", Buffer.from(await upstream.arrayBuffer()));
  }
  json(response, { error: "not found" }, 404);
}

const server = createServer((request, response) => {
  route(request, response).catch((error: unknown) => {
    console.error("[mock]", error);
    if (!response.headersSent) json(response, { error: "mock failed" }, 500);
  });
});

new WebSocketServer({ server, path: "/connect" }).on("connection", (socket) => {
  sockets.add(socket);
  socket.on("message", (data) => {
    try {
      handle(socket, JSON.parse(String(data)) as ClientMessage);
    } catch (error) {
      console.error("[mock] bad message", error);
    }
  });
  socket.on("close", () => sockets.delete(socket));
});

server.listen(PORT, "127.0.0.1", () => console.log(`[mock] Sofy 模拟后端在 http://127.0.0.1:${PORT}`));
