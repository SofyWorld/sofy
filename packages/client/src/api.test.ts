import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, SofyApi } from "./api.ts";
import { SocketDialer, type SocketLike } from "./transport.ts";

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return respond(String(input), init);
  }) as typeof fetch;
  return { calls, fetcher };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("登录：没见过的身份回 new，带上这台设备现在的 token", async () => {
  const { calls, fetcher } = fakeFetch(() => json({ new: true, pending: "p1" }));
  const api = new SofyApi("https://api.example.com/", () => "old-token", fetcher);
  assert.deepEqual(await api.verify("a@b.com", "123456"), { kind: "new", pending: "p1" });
  assert.equal(calls[0]!.url, "https://api.example.com/auth/verify");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer old-token");
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { channel: "email", address: "a@b.com", code: "123456", ifNew: "ask" });
});

test("后端写给人看的错原样带出来；没连上是 0；要登录却没有 token 不发请求", async () => {
  const { calls, fetcher } = fakeFetch((url) => {
    if (url.endsWith("/auth/code")) return json({ error: "发得太频繁了" }, 429);
    throw new TypeError("Failed to fetch");
  });
  const api = new SofyApi("https://api.example.com", () => null, fetcher);
  await assert.rejects(api.sendCode("a@b.com"), (error: unknown) => error instanceof ApiError && error.status === 429 && error.message === "发得太频繁了");
  await assert.rejects(api.pairStart("Chrome"), (error: unknown) => error instanceof ApiError && error.status === 0);
  await assert.rejects(api.ticket(), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(calls.length, 2);
});

test("扫码登录：码过期了回 expired，不抛", async () => {
  const { calls, fetcher } = fakeFetch(() => json({ status: "expired" }, 404));
  const api = new SofyApi("https://api.example.com", () => null, fetcher);
  assert.deepEqual(await api.pairPoll("s3cret"), { status: "expired" });
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer s3cret");
});

test("WebSocket 地址：http 换成 ws，入场券放进地址", () => {
  assert.equal(new SofyApi("https://api.example.com", () => null).socketURL("a b"), "wss://api.example.com/connect?ticket=a%20b");
  assert.equal(new SofyApi("http://127.0.0.1:8795", () => null).socketURL("t"), "ws://127.0.0.1:8795/connect?ticket=t");
});

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
}

test("换到入场券再连；换券 401 是登录失效，别的都当网络问题", async () => {
  let status = 200;
  const { fetcher } = fakeFetch(() => (status === 200 ? json({ ticket: "t1" }) : json({ error: "登录已失效" }, status)));
  const api = new SofyApi("https://api.example.com", () => "token", fetcher);
  const sockets: FakeSocket[] = [];
  const dialer = new SocketDialer(api, (url) => {
    const socket = new FakeSocket(url);
    sockets.push(socket);
    return socket;
  });
  const events: string[] = [];
  const channel = dialer.dial({ open: () => events.push("open"), message: (text) => events.push(`message:${text}`), closed: (reason) => events.push(`closed:${reason}`) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sockets[0]!.url, "wss://api.example.com/connect?ticket=t1");
  assert.throws(() => channel.send("x"), "还没接通发不了");
  sockets[0]!.readyState = 1;
  sockets[0]!.onopen?.({});
  sockets[0]!.onmessage?.({ data: "pong" });
  channel.send("ping");
  assert.deepEqual(sockets[0]!.sent, ["ping"]);
  sockets[0]!.onclose?.({});
  sockets[0]!.onclose?.({});
  assert.deepEqual(events, ["open", "message:pong", "closed:network"], "只收一次尾");

  status = 401;
  const denied: string[] = [];
  dialer.dial({ open() {}, message() {}, closed: (reason) => denied.push(reason) });
  status = 503;
  dialer.dial({ open() {}, message() {}, closed: (reason) => denied.push(reason) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(denied, ["auth", "network"]);
});

test("挂断以后浏览器迟到的事件不再往外报", async () => {
  const { fetcher } = fakeFetch(() => json({ ticket: "t1" }));
  const api = new SofyApi("https://api.example.com", () => "token", fetcher);
  let socket: FakeSocket | null = null;
  const dialer = new SocketDialer(api, (url) => (socket = new FakeSocket(url)));
  const events: string[] = [];
  const channel = dialer.dial({ open: () => events.push("open"), message: () => events.push("message"), closed: () => events.push("closed") });
  channel.close();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(socket, null, "还没连上就挂了：不再去连");
  const second = dialer.dial({ open: () => events.push("open"), message: () => events.push("message"), closed: () => events.push("closed") });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const opened = socket as FakeSocket | null;
  second.close();
  assert.equal(opened?.closed, true);
  assert.equal(opened?.onclose, null);
  assert.deepEqual(events, []);
});

test("同意数据说明：读到账号上同意过的版本，没同意过是 null；同意时带上版本", async () => {
  let recorded: unknown = null;
  const { calls, fetcher } = fakeFetch((_url, init) => {
    if (init.method === "POST") {
      recorded = JSON.parse(String(init.body));
      return json({ ok: true });
    }
    return json({ version: recorded === null ? null : "2026-10-28" });
  });
  const api = new SofyApi("https://api.example.com", () => "token", fetcher);
  assert.equal(await api.consentVersion(), null);
  await api.recordConsent("2026-10-28");
  assert.deepEqual(recorded, { version: "2026-10-28" });
  assert.equal(await api.consentVersion(), "2026-10-28");
  assert.ok(calls.every((call) => (call.init.headers as Record<string, string>).authorization === "Bearer token"));
});

test("帮电脑登录：带着这台的 token 交码，拿回电脑报的名字；后端的错照界面语言说", async () => {
  const { calls, fetcher } = fakeFetch(() => json({ device: "Windows 上的 Edge" }));
  const api = new SofyApi("https://api.example.com", () => "phone-token", fetcher, "ja");
  assert.equal(await api.pairClaim("ABC234"), "Windows 上的 Edge");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(calls[0]!.url, "https://api.example.com/auth/pair/claim");
  assert.equal(headers.authorization, "Bearer phone-token");
  assert.equal(headers["accept-language"], "ja");
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { code: "ABC234" });
});

test("手机推健康数据的令牌：带着登录的 token 发，设备名放在 label 里", async () => {
  const created = { token: "sfh_x", device: { id: "d1", label: "安卓手机健康", createdAt: "2026-10-28T00:00:00Z", lastUsedAt: null }, ingestUrl: "https://api.example.com/v1/health/ingest" };
  const { calls, fetcher } = fakeFetch(() => json(created));
  const api = new SofyApi("https://api.example.com", () => "login-token", fetcher);
  assert.deepEqual(await api.healthToken("安卓手机健康"), created);
  assert.equal(calls[0]!.url, "https://api.example.com/v1/health/tokens");
  assert.equal(calls[0]!.init.method, "POST");
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer login-token");
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { label: "安卓手机健康" });
});
