import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// index.ts 是 Worker 的入口。这里只测入口这一层：什么请求回什么状态码、交给谁。
// 手表（apps/wear）和 App 都按状态码分支：推健康数据回 401，手表扔掉令牌重新配对，iPhone 扔掉令牌重新换；回 400、413，手表扔掉这一批；
// 别的状态过会儿重试。App 传文件看到 413 说文件太大，其余非 200 显示回来的那句 error。
//
// 它调到的几块换成替身：Durable Object 只在 Workers 里跑得起来，登录、收费、清空自己的逻辑不归这里测（billing.ts 的写法 Node 也加载不了）。
// 入口这一层是 index.ts 和它按地址分出去的 routes/*.ts，替身只给这几个文件用。
// 替身照这几个文件从 STUBBED 里的模块导入的名字生成：XxxError 是能 instanceof 的错误类（给他看的那句 forPerson 在中文后面标上要的语言），别的大写开头的是空类，
// 小写开头的函数把 env 以外的参数原样转给 env.fake 里的同名函数，每个测试自己给。
// 入口这一层以后再导入只在 Workers 里跑得起来的模块，加进 STUBBED（写 src/ 下的路径，不带 .ts）。
const STUBBED = ["durable/auth", "durable/billing", "durable/erase", "durable/spend", "durable/wallet", "durable/accounts", "durable/clay-objects", "durable/sofy-agent", "durable/world-agent", "routes/channels", "durable/flag-client"];
const SRC = new URL("./", import.meta.url);
const ENTRY_FILES = ["index.ts", ...readdirSync(fileURLToPath(new URL("./routes/", SRC).href)).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => `routes/${name}`)].map(
  (file) => new URL(file, SRC).href,
);
const sources = new Map(ENTRY_FILES.map((file) => [file, readFileSync(fileURLToPath(file), "utf8")]));

/** src/ 下的模块按相对 src/ 的路径认：从 index.ts 写 ./auth、从 routes/ 写 ../auth 都是 auth。 */
function moduleId(specifier: string, parent: string): string | null {
  if (!/^\.\.?\//.test(specifier)) return specifier;
  const href = new URL(specifier, parent).href.replace(/\.ts$/, "");
  return href.startsWith(SRC.href) ? href.slice(SRC.href.length) : null;
}

function importedNames(module: string): string[] {
  const names = new Set<string>();
  for (const [file, source] of sources) {
    for (const [, list, from] of source.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
      if (moduleId(from!, file) !== module) continue;
      for (const item of list!.split(",")) {
        const name = item.trim().split(/\s+as\s+/)[0]!;
        if (name && !name.startsWith("type ")) names.add(name);
      }
    }
  }
  return [...names];
}

function stubSource(module: string): string {
  return importedNames(module)
    .map((name) =>
      name.endsWith("Error")
        ? `export class ${name} extends Error { constructor(message, status) { super(message); this.status = status; } forPerson(lang) { return lang === "zh-Hans" ? this.message : \`\${this.message} [\${lang}]\`; } }`
        : /^[A-Z]/.test(name)
          ? `export class ${name} {}`
          : `export function ${name}(env, ...args) { return env.fake.${name}(...args); }`,
    )
    .join("\n");
}

const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const stubs = new Map(STUBBED.map((module) => [module, dataUrl(stubSource(module))]));
// 和线上一样按名字找实例；测试里的命名空间记下找过谁。
stubs.set("agents", dataUrl("export async function getAgentByName(namespace, name) { return namespace.get(namespace.idFromName(name)); }"));
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL;
    const id = parent && sources.has(parent) ? moduleId(specifier, parent) : null;
    const stub = id ? stubs.get(id) : undefined;
    if (stub) return { url: stub, shortCircuit: true };
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && !parent?.includes("/node_modules/")) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

// Workers 的 crypto.subtle 比标准多一个 timingSafeEqual（/admin 比口令用），Node 没有，拿 node:crypto 的同名函数补上。
crypto.subtle.timingSafeEqual = (a, b) => timingSafeEqual(bytes(a), bytes(b));

function bytes(data: ArrayBuffer | ArrayBufferView): Uint8Array {
  return ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
}

const { default: worker } = await import("./index.ts");
const { MAX_INGEST_BYTES } = await import("./domains/health/health.ts");
const { MAX_FILE_BYTES } = await import("./domains/conversation/files.ts");
const { AuthConfigError, SignInError } = await import(stubs.get("durable/auth")!);
const { EraseTimeoutError } = await import(stubs.get("durable/erase")!);
const { t } = await import("./platform/messages.ts");

const USER = "00000002-0000-4000-8000-000000000002";
const OTHER = "00000015-0000-4000-8000-000000000015";
const ID = "00000016-0000-4000-8000-000000000016";
const LOGIN = "login-token-for-tests";
const TICKET = "ticket-for-tests";
const DEVICE_TOKEN = `sfh_${USER}_${"A".repeat(43)}`;
const ADMIN_TOKEN = "fake-admin-token-7f3a9c";

type Fake = Record<string, (...args: never[]) => unknown>;

/** Durable Object 的命名空间：按名字拿到的都是 instance，记下拿过哪些名字。 */
function namespace(instance: object) {
  const names: string[] = [];
  return { names, idFromName: (name: string) => name, get: (id: string) => (names.push(id), instance) };
}

/** 登录 token 只认 LOGIN，是 USER 的。 */
function makeEnv({ fake = {}, sofy = {}, world = {}, accounts = {}, ledger = {}, admin }: { fake?: Fake; sofy?: object; world?: object; accounts?: object; ledger?: object; admin?: string } = {}) {
  // 花费账本（spend.ts 的 spendLedger）是替身，拿它的时候也记在命名空间上，看得出碰没碰过。
  const ledgers = namespace(ledger);
  return {
    fake: {
      spendLedger: () => ledgers.get(ledgers.idFromName("ledger")),
      verifyToken: (token: string) => (token === LOGIN ? USER : null),
      verifyTicket: (ticket: string) => (ticket === TICKET ? USER : null),
      // 运行时开关（flag-client.ts）：从写死开关迁进来的几个默认关着，别的默认开。测试要别的值自己给。
      flagFor: (name: string) => !["billing", "cloud_voice", "new_client_signups", "stories"].includes(name),
      // 测试号、审核号（auth.ts）：默认没有，要的测试自己给。
      sharedAccountIds: () => [],
      ...fake,
    },
    SofyAgent: namespace(sofy),
    WorldAgent: namespace(world),
    Accounts: namespace(accounts),
    SpendLedger: ledgers,
    SOFY_MODEL: "deepseek:deepseek-flash",
    ...(admin ? { ADMIN_TOKEN: admin } : {}),
  };
}
type TestEnv = ReturnType<typeof makeEnv>;

/** 交给 waitUntil 的（管理口的审计在回完以后记），测试里要等它们跑完再看。 */
const background: Promise<unknown>[] = [];
const ctx = { waitUntil: (promise: Promise<unknown>) => void background.push(promise), passThroughOnException() {} } as unknown as ExecutionContext;
const settled = async () => void (await Promise.all(background.splice(0)));

function call(env: TestEnv, method: string, path: string, init: { token?: string; headers?: Record<string, string>; body?: string | Uint8Array; origin?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  const request = new Request(`${init.origin ?? "https://api.example.com"}${path}`, { method, headers, body: init.body ?? null });
  return worker.fetch(request as Parameters<typeof worker.fetch>[0], env as unknown as Env, ctx);
}

/** 不成的回复是 { error: 一句说明 }，App 和手表把这句原样显示出来。交回这句。 */
async function failed(response: Response, status: number, label?: string): Promise<string> {
  assert.equal(response.status, status, label);
  const body = (await response.json()) as { error?: unknown };
  assert.equal(typeof body.error, "string", label);
  return body.error as string;
}

/** 出错了只能是服务端错误：要么抛出去（Workers 回 500），要么自己回 5xx。手表和 App 碰到 5xx 都会过会儿重试。 */
async function serverError(request: Promise<Response>, label?: string) {
  const outcome = await request.then(
    (response) => response.status,
    () => 500,
  );
  assert.ok(outcome >= 500, `${label ?? ""} 回了 ${outcome}`);
}

const NEEDS_LOGIN: [method: string, path: string, headers?: Record<string, string>][] = [
  ["POST", "/auth/delete"],
  ["POST", "/me/wipe"],
  ["GET", "/me/consent"],
  ["POST", "/me/consent"],
  ["POST", "/billing/verify"],
  ["GET", "/me/wallet"],
  ["POST", "/me/report"],
  ["POST", "/me/intro"],
  ["POST", "/scan/stream"],
  ["POST", "/scan/dish"],
  ["GET", "/connect", { upgrade: "websocket" }],
  ["POST", "/tts"],
  ["GET", "/objects/teapot"],
  ["GET", `/images/${ID}`],
  ["POST", "/files"],
  ["GET", `/files/${ID}`],
  ["GET", `/worlds/${ID}/connect`, { upgrade: "websocket" }],
  ["GET", "/v1/health/status"],
  ["POST", "/v1/health/tokens"],
  ["DELETE", `/v1/health/tokens/${ID}`],
  ["POST", "/v1/health/pair/claim"],
  ["POST", "/auth/ticket"],
  ["POST", "/auth/pair/claim"],
];

test("续期：带着 token 换一张新的；没带、不对回 401", async () => {
  const env = makeEnv({ fake: { renewToken: (token: string) => (token === LOGIN ? { userId: USER, token: "fresh" } : null) } });
  assert.deepEqual(await (await call(env, "POST", "/auth/renew", { token: LOGIN })).json(), { userId: USER, token: "fresh" });
  await failed(await call(env, "POST", "/auth/renew"), 401);
  await failed(await call(env, "POST", "/auth/renew", { token: "expired-or-forged" }), 401);
});

test("退出所有设备：带着 token 换回这台设备接着用的新 token；没带、不对、已经作废回 401", async () => {
  const env = makeEnv({ fake: { signOutEverywhere: (token: string) => (token === LOGIN ? { userId: USER, token: "fresh-epoch-1" } : null) } });
  assert.deepEqual(await (await call(env, "POST", "/auth/logout-all", { token: LOGIN })).json(), { userId: USER, token: "fresh-epoch-1" });
  await failed(await call(env, "POST", "/auth/logout-all"), 401);
  await failed(await call(env, "POST", "/auth/logout-all", { token: "revoked" }), 401);
});

test("要登录的地址：没带 token、token 不对都回 401，不叫醒任何实例", async () => {
  for (const [method, path, headers] of NEEDS_LOGIN) {
    for (const token of [undefined, "expired-or-forged"]) {
      const env = makeEnv();
      await failed(await call(env, method, path, { headers, token }), 401, `${method} ${path}`);
      assert.deepEqual([env.SofyAgent.names, env.WorldAgent.names, env.Accounts.names], [[], [], []], `${method} ${path}`);
    }
  }
});

test("给他看的报错按请求头里的语言（Accept-Language 的第一个）：没带的照旧是中文，六种以外的语言用英文", async () => {
  const env = makeEnv();
  const signedOut = async (language?: string) => failed(await call(env, "POST", "/me/wipe", { headers: language ? { "accept-language": language } : {} }), 401, language);
  assert.equal(await signedOut(), "登录已失效");
  for (const [language, lang] of [
    ["ja-JP,ja;q=0.9,en;q=0.8", "ja"],
    ["zh-TW", "zh-Hant"],
    ["zh-Hans-CN", "zh-Hans"],
    ["es-419", "es"],
    ["ko", "ko"],
    ["fr-FR,fr;q=0.9,ja;q=0.8", "en"],
    ["*", "zh-Hans"],
  ] as const) {
    assert.equal(await signedOut(language), t(lang, "error.signedOut"), language);
  }
  assert.notEqual(t("ja", "error.signedOut"), t("zh-Hans", "error.signedOut"));
  assert.equal(await failed(await call(env, "POST", "/files", { token: LOGIN, headers: { "content-length": String(MAX_FILE_BYTES + 1), "x-file-name": "a.pdf", "accept-language": "en" }, body: "x" }), 413), t("en", "error.fileTooLarge", { max: 20 }));
});

test("云端的声音默认关着：登录了也回 503 和一句说明，不去请求 TTS、不叫醒实例", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("audio"));
  const env = makeEnv();
  const response = await call(env, "POST", "/tts", { token: LOGIN, body: JSON.stringify({ text: "你好" }) });
  assert.equal(await failed(response, 503), "Sofy 的声音暂时用不了");
  assert.equal(upstream.mock.callCount(), 0);
  assert.deepEqual(env.SofyAgent.names, []);
});

test("登录配置有误（比如 AUTH_SECRET 太短）回 500 和一句说明，不当成没登录", async (t) => {
  t.mock.method(console, "error", () => {});
  const env = makeEnv({
    fake: {
      verifyToken: () => {
        throw new AuthConfigError("AUTH_SECRET 太短");
      },
    },
  });
  for (const [method, path] of [["POST", "/me/wipe"], ["GET", "/v1/health/status"]] as const) {
    assert.equal(await failed(await call(env, method, path, { token: LOGIN }), 500, path), "服务端登录配置有误");
  }
});

test("没有的地址、方法不对的地址回 404 和一句说明；/health 说在用哪个模型", async () => {
  const env = makeEnv();
  for (const [method, path] of [["GET", "/nope"], ["GET", "/auth/apple"], ["DELETE", "/files"], ["GET", "/admin"], ["POST", "/admin/spend"]] as const) {
    await failed(await call(env, method, path), 404, `${method} ${path}`);
  }
  assert.deepEqual(await (await call(env, "GET", "/health")).json(), { ok: true, model: "deepseek:deepseek-flash" });
});

test("/connect 只收 WebSocket，连的是 token 里那个人的 Sofy，地址里改不了", async () => {
  const env = makeEnv({ sofy: { fetch: async () => new Response("Sofy 接上了") } });
  await failed(await call(env, "GET", "/connect", { token: LOGIN }), 426);
  const response = await call(env, "GET", `/connect?user=${OTHER}`, { token: LOGIN, headers: { upgrade: "websocket" } });
  assert.equal(await response.text(), "Sofy 接上了");
  assert.deepEqual(env.SofyAgent.names, [USER]);
});

test("进一个世界要是这个世界的成员，不是回 403", async () => {
  const members: string[] = [OTHER];
  const env = makeEnv({ world: { isMember: async (user: string) => members.includes(user), fetch: async () => new Response("进来了") } });
  const enter = () => call(env, "GET", `/worlds/${ID}/connect`, { token: LOGIN, headers: { upgrade: "websocket" } });
  await failed(await call(env, "GET", `/worlds/${ID}/connect`, { token: LOGIN }), 426);
  await failed(await enter(), 403);
  members.push(USER);
  assert.equal(await (await enter()).text(), "进来了");
  assert.deepEqual(env.WorldAgent.names, [ID, ID]);
});

const SAMPLE = { type: "heart_rate", start: new Date(Date.now() - 60_000).toISOString(), value: 62 };

test("推健康数据要设备令牌：没带、带的是登录 token、格式不对都回 401（手表重新配对）", async () => {
  for (const token of [undefined, LOGIN, `sfh_${USER}_short`]) {
    const env = makeEnv();
    await failed(await call(env, "POST", "/v1/health/ingest", { token, body: JSON.stringify({ source: "wearos", samples: [SAMPLE] }) }), 401, token);
    await failed(await call(env, "POST", "/v1/health/unlink", { token }), 401, token);
    assert.deepEqual(env.SofyAgent.names, []);
  }
});

test("推健康数据，整批不收的回 413 或 400（手表扔掉这一批，不再重试）：太大、不是 JSON、整体格式不对", async () => {
  const env = makeEnv();
  const push = (body: string, headers?: Record<string, string>) => call(env, "POST", "/v1/health/ingest", { token: DEVICE_TOKEN, body, headers });
  // 声明的大小超了，不读请求体；没声明的读完再量。
  await failed(await push("{}", { "content-length": String(MAX_INGEST_BYTES + 1) }), 413);
  await failed(await push(" ".repeat(MAX_INGEST_BYTES + 1)), 413);
  for (const body of ["{", "[]", JSON.stringify({ source: "Wear OS!", samples: [] }), JSON.stringify({ source: "wearos", samples: {} })]) {
    await failed(await push(body), 400, body);
  }
  assert.deepEqual(env.SofyAgent.names, []);
});

test("推健康数据：交给令牌里那个人的 Sofy，单条不对的一起交过去；令牌已经作废回 401", async (t) => {
  t.mock.method(console, "log", () => {});
  const received: unknown[][] = [];
  let accept = true;
  const env = makeEnv({ sofy: { ingestHealth: async (...args: unknown[]) => (received.push(args), accept ? { accepted: 1 } : null) } });
  const body = JSON.stringify({ source: "WearOS", device: "Galaxy Watch7", samples: [SAMPLE, { type: "heart_rate", start: "昨天", value: 60 }] });
  const response = await call(env, "POST", "/v1/health/ingest", { token: DEVICE_TOKEN, body });
  assert.deepEqual(await response.json(), { accepted: 1 });
  assert.deepEqual(env.SofyAgent.names, [USER]);
  const [token, batch, rejected] = received[0]!;
  assert.equal(token, DEVICE_TOKEN);
  assert.deepEqual(batch, { source: "wearos", device: "Galaxy Watch7", samples: [{ type: "heart_rate", start: SAMPLE.start, end: SAMPLE.start, value: 62 }] });
  assert.deepEqual(rejected, [{ index: 1, reason: "start、end 要是带时区的 ISO 时间或毫秒时间戳" }]);

  accept = false;
  await failed(await call(env, "POST", "/v1/health/ingest", { token: DEVICE_TOKEN, body }), 401);
});

test("推健康数据时 Sofy 那边出错，不能回 401、400、413：手表会扔掉令牌或这批数据，要让它过会儿重试", async () => {
  const env = makeEnv({
    sofy: {
      ingestHealth: async () => {
        throw new Error("实例刚好在重启");
      },
    },
  });
  await serverError(call(env, "POST", "/v1/health/ingest", { token: DEVICE_TOKEN, body: JSON.stringify({ source: "wearos", samples: [SAMPLE] }) }));
});

test("手表换账号前作废自己的令牌：作废了回 ok，已经作废回 401", async () => {
  const revoked: string[] = [];
  const env = makeEnv({ sofy: { unlinkHealthDevice: async (token: string) => !revoked.includes(token) && revoked.push(token) > 0 } });
  assert.deepEqual(await (await call(env, "POST", "/v1/health/unlink", { token: DEVICE_TOKEN })).json(), { ok: true });
  await failed(await call(env, "POST", "/v1/health/unlink", { token: DEVICE_TOKEN }), 401);
  assert.deepEqual(revoked, [DEVICE_TOKEN]);
  assert.deepEqual(env.SofyAgent.names, [USER, USER]);
});

test("手表开始配对：太频繁回 429；设备名缺省是「手表」，最多 40 个字；回给手表码、secret、过期时间和轮询间隔", async () => {
  const started: unknown[][] = [];
  const env = makeEnv({
    accounts: { startPair: async (device: string, ip: string | null) => (started.push([device, ip]), { ok: true, code: "482913", secret: "pair-secret", expiresAt: "2026-10-28T03:10:00.000Z" }) },
  });
  const response = await call(env, "POST", "/v1/health/pair/start", { headers: { "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify({ device: `  ${"表".repeat(50)}  ` }) });
  assert.deepEqual(await response.json(), { code: "482913", secret: "pair-secret", expiresAt: "2026-10-28T03:10:00.000Z", pollIntervalSeconds: 5 });
  await call(env, "POST", "/v1/health/pair/start", { body: "不是 JSON" });
  assert.deepEqual(started, [
    ["表".repeat(40), "203.0.113.7"],
    ["手表", null],
  ]);
  assert.deepEqual(env.Accounts.names, ["directory", "directory"]);

  const busy = makeEnv({ accounts: { startPair: async () => ({ ok: false, reason: "too_many" }) } });
  await failed(await call(busy, "POST", "/v1/health/pair/start", { body: "{}" }), 429);
});

test("手表轮询配对：没带 secret 回 401，过期回 404（手表重新出码），连上了交回令牌和推数据的地址，线上一律 https", async () => {
  const polled: string[] = [];
  let next: object = { status: "pending", expiresAt: "2026-10-28T03:10:00.000Z" };
  const env = makeEnv({ accounts: { pollPair: async (secret: string) => (polled.push(secret), next) } });
  const poll = (origin?: string) => call(env, "GET", "/v1/health/pair/poll", { token: "pair-secret", origin });

  await failed(await call(env, "GET", "/v1/health/pair/poll"), 401);
  assert.deepEqual(polled, []);
  assert.deepEqual(await (await poll()).json(), next);
  next = { status: "expired" };
  const expired = await poll();
  assert.equal(expired.status, 404);
  assert.deepEqual(await expired.json(), { status: "expired" });

  next = { status: "bound", token: DEVICE_TOKEN };
  for (const [origin, ingestUrl] of [
    ["https://api.example.com", "https://api.example.com/v1/health/ingest"],
    ["http://api.example.com", "https://api.example.com/v1/health/ingest"],
    ["http://127.0.0.1:8795", "http://127.0.0.1:8795/v1/health/ingest"],
    ["http://localhost:8795", "http://localhost:8795/v1/health/ingest"],
  ] as const) {
    assert.deepEqual(await (await poll(origin)).json(), { status: "bound", token: DEVICE_TOKEN, ingestUrl }, origin);
  }
  assert.ok(polled.every((secret) => secret === "pair-secret"));
});

/** App 里输手表上的码：记下按什么顺序动了哪些东西。 */
function claimEnv(claim: object, created: { token: string; view: { id: string } } | null, bound = true) {
  const log: string[] = [];
  const env = makeEnv({
    accounts: {
      claimPair: async (code: string, user: string) => (log.push(`claim ${code} ${user}`), claim),
      releasePair: async (id: string, user: string) => log.push(`release ${id} ${user}`),
      bindPair: async (id: string, user: string, token: string) => (log.push(`bind ${id} ${user} ${token}`), bound),
    },
    sofy: {
      createHealthToken: async (user: string, device: string) => (log.push(`create ${user} ${device}`), created),
      revokeHealthToken: async (id: string) => (log.push(`revoke ${id}`), true),
    },
  });
  const send = (body: unknown) => call(env, "POST", "/v1/health/pair/claim", { token: LOGIN, body: JSON.stringify(body) });
  return { send, log };
}

test("App 里输手表上的码：输错太多回 429，码不对回 404，设备满了回 409 并放回这个码，码刚好过期回 410 并作废刚发的令牌", async () => {
  const claimed = { ok: true, id: "pair-1", device: "Galaxy Watch7" };
  const created = { token: DEVICE_TOKEN, view: { id: ID } };

  let flow = claimEnv(claimed, created);
  await failed(await flow.send({}), 400);
  assert.deepEqual(flow.log, []);

  flow = claimEnv({ ok: false, reason: "too_many" }, created);
  await failed(await flow.send({ code: "482913" }), 429);
  flow = claimEnv({ ok: false, reason: "not_found" }, created);
  await failed(await flow.send({ code: "482913" }), 404);
  assert.deepEqual(flow.log, [`claim 482913 ${USER}`]);

  flow = claimEnv(claimed, null);
  await failed(await flow.send({ code: "482913" }), 409);
  assert.deepEqual(flow.log, [`claim 482913 ${USER}`, `create ${USER} Galaxy Watch7`, `release pair-1 ${USER}`]);

  flow = claimEnv(claimed, created, false);
  await failed(await flow.send({ code: "482913" }), 410);
  assert.deepEqual(flow.log, [`claim 482913 ${USER}`, `create ${USER} Galaxy Watch7`, `bind pair-1 ${USER} ${DEVICE_TOKEN}`, `revoke ${ID}`]);

  flow = claimEnv(claimed, created);
  assert.deepEqual(await (await flow.send({ code: "482913" })).json(), { device: { id: ID } });
  assert.deepEqual(flow.log, [`claim 482913 ${USER}`, `create ${USER} Galaxy Watch7`, `bind pair-1 ${USER} ${DEVICE_TOKEN}`]);
});

test("App 给新设备发令牌：设备满了回 409；断开没有的设备回 404；/v1/health 下没有的地址回 404", async () => {
  const env = makeEnv({ sofy: { createHealthToken: async () => null, revokeHealthToken: async () => false } });
  await failed(await call(env, "POST", "/v1/health/tokens", { token: LOGIN, body: "{}" }), 409);
  await failed(await call(env, "DELETE", `/v1/health/tokens/${ID}`, { token: LOGIN }), 404);
  await failed(await call(env, "GET", "/v1/health/nope", { token: LOGIN }), 404);
});

// 从入口这一层找出所有 /admin 地址，新加的忘了验口令这里会报。花费看板的页面本身不带数据，不验。
const ADMIN_PATHS = [...new Set([...sources.values()].flatMap((source) => Array.from(source.matchAll(/=== "(\/admin\/[^"]+)"/g), (match) => match[1]!)))].filter((path) => path !== "/admin/spend");

test("/admin 下的地址：没带口令、口令不对、线上没配 ADMIN_TOKEN，都当没有这个地址（404），什么都不读", async () => {
  assert.ok(ADMIN_PATHS.length >= 10, ADMIN_PATHS.join(" "));
  const attempts: [configured: string | undefined, given: string | undefined][] = [
    [ADMIN_TOKEN, undefined],
    [ADMIN_TOKEN, "wrong-token"],
    [ADMIN_TOKEN, ADMIN_TOKEN.toUpperCase()],
    [undefined, ADMIN_TOKEN],
    [undefined, ""],
  ];
  for (const path of ADMIN_PATHS) {
    for (const method of ["GET", "POST"]) {
      for (const [configured, given] of attempts) {
        const env = makeEnv({ admin: configured });
        const headers = given === undefined ? undefined : { "x-admin-token": given };
        await failed(await call(env, method, `${path}?user=${USER}`, { headers, body: method === "POST" ? "{}" : undefined }), 404, `${method} ${path}`);
        await settled();
        assert.deepEqual([env.SofyAgent.names, env.Accounts.names, env.SpendLedger.names], [[], [], []], `${method} ${path}`);
      }
    }
  }
});

test("带对口令才放行，回完记一笔审计（谁、从哪、调了什么、对着哪个号、回了什么）；花费看板的页面本身不带数据，不用口令", async () => {
  const headers = { "x-admin-token": ADMIN_TOKEN, "x-admin-actor": "owner", "cf-connecting-ip": "203.0.113.7" };
  const audited: unknown[] = [];
  const ledger = { recordAdminAccess: async (access: unknown) => void audited.push(access), overrideFlag: async () => {} };
  const users = makeEnv({ admin: ADMIN_TOKEN, ledger, accounts: { userIds: async () => [USER, OTHER] } });
  assert.deepEqual(await (await call(users, "GET", "/admin/users", { headers })).json(), [USER, OTHER]);

  const limits: unknown[] = [];
  const env = makeEnv({ admin: ADMIN_TOKEN, ledger, sofy: { appStoreSince: async () => null, adminSnapshot: async (limit?: number) => (limits.push(limit), { items: [] }) } });
  await failed(await call(env, "GET", "/admin/snapshot?user=../../etc", { headers }), 400);
  await call(env, "GET", `/admin/snapshot?user=${USER}&limit=abc`, { headers });
  await call(env, "GET", `/admin/snapshot?user=${USER}&limit=5`, { headers: { "x-admin-token": ADMIN_TOKEN, "user-agent": "curl/8.7.1" } });
  assert.deepEqual(limits, [undefined, 5]);
  // 每次先问他是不是正式版用户（appStoreSince），再取内容。
  assert.deepEqual(env.SofyAgent.names, [USER, USER, USER, USER]);
  await call(env, "POST", "/admin/flags/override", { headers, body: JSON.stringify({ name: "proactive", user: OTHER, enabled: false }) });
  await call(env, "GET", "/admin/nope", { headers });
  const broken = makeEnv({ admin: ADMIN_TOKEN, ledger, accounts: { userIds: async () => Promise.reject(new Error("目录挂了")) } });
  await assert.rejects(call(broken, "GET", "/admin/users", { headers }), /目录挂了/);
  await settled();
  assert.deepEqual(audited, [
    { actor: "owner", ip: "203.0.113.7", method: "GET", path: "/admin/users", target: null, status: 200 },
    { actor: "owner", ip: "203.0.113.7", method: "GET", path: "/admin/snapshot", target: "../../etc", status: 400 },
    { actor: "owner", ip: "203.0.113.7", method: "GET", path: "/admin/snapshot", target: USER, status: 200 },
    { actor: "ua:curl", ip: "?", method: "GET", path: "/admin/snapshot", target: USER, status: 200 },
    { actor: "owner", ip: "203.0.113.7", method: "POST", path: "/admin/flags/override", target: OTHER, status: 200 },
    { actor: "owner", ip: "203.0.113.7", method: "GET", path: "/admin/nope", target: null, status: 404 },
    { actor: "owner", ip: "203.0.113.7", method: "GET", path: "/admin/users", target: null, status: 500 },
  ]);

  const page = await call(makeEnv(), "GET", "/admin/spend");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /^text\/html/);
  assert.equal(page.headers.get("cache-control"), "no-store");
});

test("删号、清空数据：删的是 token 里那个人；没删完回 503 让 App 过会儿再试，别的错不能当成删完了", async () => {
  for (const [path, name] of [
    ["/auth/delete", "deleteAccount"],
    ["/me/wipe", "eraseUserData"],
  ] as const) {
    const erased: string[] = [];
    let outcome: Error | null = null;
    const env = makeEnv({
      fake: {
        [name]: async (user: string) => {
          erased.push(user);
          if (outcome) throw outcome;
        },
      },
    });
    assert.deepEqual(await (await call(env, "POST", path, { token: LOGIN })).json(), { ok: true }, path);
    outcome = new EraseTimeoutError("等旧实例清完超时了");
    await failed(await call(env, "POST", path, { token: LOGIN }), 503, path);
    outcome = new Error("SQLite 写不进去");
    await serverError(call(env, "POST", path, { token: LOGIN }), path);
    assert.deepEqual(erased, [USER, USER, USER], path);
  }
});

test("同意把数据交给第三方 AI：记的是 token 里那个人，版本号要是日期", async () => {
  const consents: string[][] = [];
  const env = makeEnv({ accounts: { consentVersion: async () => "2026-10-27", recordConsent: async (user: string, version: string) => consents.push([user, version]) } });
  assert.deepEqual(await (await call(env, "GET", "/me/consent", { token: LOGIN })).json(), { version: "2026-10-27" });
  for (const body of ["{}", JSON.stringify({ version: "v2" }), JSON.stringify({ version: "2026-10-27; DROP" })]) {
    await failed(await call(env, "POST", "/me/consent", { token: LOGIN, body }), 400, body);
  }
  assert.deepEqual(await (await call(env, "POST", "/me/consent", { token: LOGIN, body: JSON.stringify({ version: " 2026-10-27 " }) })).json(), { ok: true });
  assert.deepEqual(consents, [[USER, "2026-10-27"]]);
});

test("登录：缺字段回 400，登录不成回 401（发验证码不成回 400），说明按他界面的语言交回，验证码邮件也是；带上这台设备现在的 token，好接上原来的号", async () => {
  const calls: unknown[][] = [];
  let refuse: Error | null = null;
  const signIn = async (...args: unknown[]) => {
    calls.push(args);
    if (refuse) throw refuse;
    return { token: "new-login-token", userId: USER };
  };
  const env = makeEnv({ fake: { signInWithApple: signIn, signInWithGoogle: signIn, signInWithCode: signIn, sendSignInCode: signIn } });
  // 地址、请求体、交给登录的头几个参数、登录不成回几。
  const routes = [
    ["/auth/apple", { identityToken: "apple-jwt" }, ["apple-jwt", "this-device-token"], 401],
    ["/auth/google", { idToken: "google-jwt" }, ["google-jwt", "this-device-token"], 401],
    ["/auth/verify", { channel: "email", address: "alex@example.com", code: "123456" }, ["email", "alex@example.com", "123456", "this-device-token"], 401],
    ["/auth/code", { channel: "phone", address: "13800000000" }, ["phone", "13800000000", "203.0.113.7", "es"], 400],
  ] as const;
  for (const [path, body, args, refused] of routes) {
    calls.length = 0;
    for (const bad of ["{}", "不是 JSON", ...("channel" in body ? [JSON.stringify({ ...body, channel: "fax" })] : [])]) {
      await failed(await call(env, "POST", path, { body: bad }), 400, `${path} ${bad}`);
    }
    assert.equal(calls.length, 0, path);
    const ok = await call(env, "POST", path, { token: "this-device-token", headers: { "cf-connecting-ip": "203.0.113.7", "accept-language": "es-MX,es;q=0.9" }, body: JSON.stringify(body) });
    assert.equal(ok.status, 200, path);
    assert.deepEqual(calls[0]?.slice(0, args.length), args, path);
    refuse = new SignInError("验证码不对");
    assert.equal(await failed(await call(env, "POST", path, { body: JSON.stringify(body) }), refused, path), "验证码不对");
    assert.equal(await failed(await call(env, "POST", path, { headers: { "accept-language": "ja-JP" }, body: JSON.stringify(body) }), refused, path), "验证码不对 [ja]");
    refuse = null;
  }
});

test("网页版、安卓、电脑版登录带 ifNew: \"ask\" 才先问，别的值、没带都照旧开号；确认开号缺 pending 回 400，不认回 401", async () => {
  const calls: unknown[][] = [];
  const signIn = async (...args: unknown[]) => {
    calls.push(args);
    return { new: true, pending: "pending-jwt" };
  };
  let refuse: Error | null = null;
  const confirmNewAccount = async (pending: unknown) => {
    if (refuse) throw refuse;
    return { token: `token-for-${String(pending)}`, userId: USER, switched: false, returning: false };
  };
  const env = makeEnv({ fake: { signInWithApple: signIn, signInWithGoogle: signIn, signInWithCode: signIn, confirmNewAccount, flagFor: (name: string) => name === "new_client_signups" } });
  const routes = [
    ["/auth/apple", { identityToken: "apple-jwt" }],
    ["/auth/google", { idToken: "google-jwt" }],
    ["/auth/verify", { channel: "email", address: "alex@example.com", code: "123456" }],
  ] as const;
  for (const [path, body] of routes) {
    for (const [ifNew, passed] of [["ask", "ask"], [undefined, "create"], ["yes", "create"], [true, "create"]] as const) {
      calls.length = 0;
      const response = await call(env, "POST", path, { body: JSON.stringify({ ...body, ifNew }) });
      assert.deepEqual(await response.json(), { new: true, pending: "pending-jwt" }, path);
      // 苹果、谷歌后面还跟着 nonce（这里没带，是 null）。
      const oauth = path !== "/auth/verify";
      assert.equal(calls[0]?.at(oauth ? -2 : -1), passed, `${path} ${String(ifNew)}`);
      if (oauth) assert.equal(calls[0]?.at(-1), null, path);
    }
  }
  // 网页登录带的 nonce 原样交给 auth.ts 核对。
  calls.length = 0;
  await call(env, "POST", "/auth/google", { body: JSON.stringify({ idToken: "google-jwt", ifNew: "ask", nonce: "n-1" }) });
  assert.deepEqual(calls[0]?.slice(-2), ["ask", "n-1"]);
  await failed(await call(env, "POST", "/auth/confirm", { body: "{}" }), 400);
  assert.deepEqual(await (await call(env, "POST", "/auth/confirm", { body: JSON.stringify({ pending: "pending-jwt" }) })).json(), {
    token: "token-for-pending-jwt",
    userId: USER,
    switched: false,
    returning: false,
  });
  refuse = new SignInError("隔得太久了，重新登录一次");
  assert.equal(await failed(await call(env, "POST", "/auth/confirm", { body: JSON.stringify({ pending: "old" }) }), 401), "隔得太久了，重新登录一次");
});

test("上线前网页版、安卓、电脑版不开新号：没开 NEW_CLIENT_SIGNUPS 时确认开号回 403，按他的语言说清楚", async () => {
  let created = 0;
  const env = makeEnv({ fake: { confirmNewAccount: async () => (created++, { token: "t", userId: USER, switched: false, returning: false }) } });
  const body = JSON.stringify({ pending: "pending-jwt" });
  assert.equal(await failed(await call(env, "POST", "/auth/confirm", { body }), 403), "这个版本还没对新用户开放，先在 iPhone 上用 Sofy，再用同一个账号登录");
  assert.match(await failed(await call(env, "POST", "/auth/confirm", { body, headers: { "accept-language": "en-US" } }), 403), /isn’t open to new users/);
  assert.equal(created, 0);
});

test("测试号：暗号不对或者没带回 401，对了交回登录结果", async () => {
  const env = makeEnv({ fake: { signInTestAccount: async (code: string) => (code === "芝麻开门" ? { token: "test-login-token", userId: OTHER } : null) } });
  await failed(await call(env, "POST", "/auth/test", { body: "{}" }), 401);
  await failed(await call(env, "POST", "/auth/test", { body: JSON.stringify({ code: "芝麻关门" }) }), 401);
  assert.deepEqual(await (await call(env, "POST", "/auth/test", { body: JSON.stringify({ code: "芝麻开门" }) })).json(), { token: "test-login-token", userId: OTHER });
});

test("传文件：声明或读出来超过 20MB 回 413（App 说文件太大），文件名编码不对、空文件回 400；存进他自己的账号", async () => {
  const saved: unknown[][] = [];
  const env = makeEnv({ sofy: { saveFile: async (name: string, data: Uint8Array) => (saved.push([name, data.byteLength]), { id: ID, name }) } });
  const upload = (headers: Record<string, string>, body?: string | Uint8Array) => call(env, "POST", "/files", { token: LOGIN, headers, body });
  await failed(await upload({ "content-length": String(MAX_FILE_BYTES + 1), "x-file-name": "a.pdf" }, "x"), 413);
  await failed(await upload({ "x-file-name": "a.pdf" }, new Uint8Array(MAX_FILE_BYTES + 1)), 413);
  // 半个汉字：解不开。
  await failed(await upload({ "x-file-name": "%E5%91" }, "x"), 400);
  await failed(await upload({ "x-file-name": "a.pdf" }), 400);
  assert.deepEqual(env.SofyAgent.names, []);

  const response = await upload({ "x-file-name": encodeURIComponent("周报 v2.pdf") }, new Uint8Array([1, 2, 3]));
  assert.deepEqual(await response.json(), { id: ID, name: "周报 v2.pdf" });
  assert.deepEqual(saved, [["周报 v2.pdf", 3]]);
  assert.deepEqual(env.SofyAgent.names, [USER]);
});

test("取文件、照片只能取自己账号里的，没有回 404", async () => {
  const env = makeEnv({ sofy: { file: async () => null, image: async () => null } });
  await failed(await call(env, "GET", `/files/${ID}`, { token: LOGIN }), 404);
  await failed(await call(env, "GET", `/images/${ID}`, { token: LOGIN }), 404);
  assert.deepEqual(env.SofyAgent.names, [USER, USER]);
});

test("浏览器连 WebSocket：先拿 token 换入场券，地址里带着连；入场券不对、没带都回 401；带了 token 就只认 token", async () => {
  const env = makeEnv({
    fake: { issueTicket: (user: string) => ({ ticket: `ticket-of-${user}`, expiresIn: 60 }) },
    sofy: { fetch: async () => new Response("Sofy 接上了") },
    world: { isMember: async () => true, fetch: async () => new Response("进来了") },
  });
  assert.deepEqual(await (await call(env, "POST", "/auth/ticket", { token: LOGIN })).json(), { ticket: `ticket-of-${USER}`, expiresIn: 60 });

  const socket = { upgrade: "websocket" };
  assert.equal(await (await call(env, "GET", `/connect?ticket=${TICKET}`, { headers: socket })).text(), "Sofy 接上了");
  assert.equal(await (await call(env, "GET", `/worlds/${ID}/connect?ticket=${TICKET}`, { headers: socket })).text(), "进来了");
  assert.deepEqual([env.SofyAgent.names, env.WorldAgent.names], [[USER], [ID]]);
  await failed(await call(env, "GET", "/connect?ticket=forged", { headers: socket }), 401);
  await failed(await call(env, "GET", `/connect?ticket=${TICKET}`, { headers: socket, token: "expired-or-forged" }), 401);
});

test("网页版、安卓、Windows 版的页面：预检回 204，回的响应带跨域的头；别的网站的页面读不到", async () => {
  const env = makeEnv();
  const preflight = await call(env, "OPTIONS", "/me/wallet", { headers: { origin: "https://app.example.com", "access-control-request-method": "GET" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://app.example.com");
  const health = await call(env, "GET", "/health", { headers: { origin: "http://tauri.localhost" } });
  assert.equal(health.headers.get("access-control-allow-origin"), "http://tauri.localhost");
  const denied = await call(env, "GET", "/me/wallet", { headers: { origin: "https://evil.example" } });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("扫码登录电脑：开始太频繁回 429，设备名缺省是「电脑」（按浏览器的语言）；轮询没带 secret 回 401、过期回 404、扫过了交回 token 和账号", async () => {
  const started: unknown[][] = [];
  let next: object = { status: "pending", expiresAt: "2026-10-28T03:10:00.000Z" };
  const env = makeEnv({
    accounts: {
      startPair: async (device: string, ip: string | null, kind: string) => (started.push([device, ip, kind]), { ok: true, code: "K7M2QX", secret: "pair-secret", expiresAt: "2026-10-28T03:10:00.000Z" }),
      pollPair: async (secret: string, kind: string) => (assert.deepEqual([secret, kind], ["pair-secret", "login"]), next),
    },
  });
  const response = await call(env, "POST", "/auth/pair/start", { headers: { "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify({ device: "Windows 电脑" }) });
  assert.deepEqual(await response.json(), { code: "K7M2QX", secret: "pair-secret", expiresAt: "2026-10-28T03:10:00.000Z", pollIntervalSeconds: 2 });
  await call(env, "POST", "/auth/pair/start", { body: "不是 JSON" });
  await call(env, "POST", "/auth/pair/start", { headers: { "accept-language": "en-US,en;q=0.9" }, body: "{}" });
  assert.deepEqual(started, [
    ["Windows 电脑", "203.0.113.7", "login"],
    ["电脑", null, "login"],
    [t("en", "device.computer"), null, "login"],
  ]);
  const busy = makeEnv({ accounts: { startPair: async () => ({ ok: false, reason: "too_many" }) } });
  await failed(await call(busy, "POST", "/auth/pair/start", { body: "{}" }), 429);

  const poll = () => call(env, "GET", "/auth/pair/poll", { token: "pair-secret" });
  await failed(await call(env, "GET", "/auth/pair/poll"), 401);
  assert.deepEqual(await (await poll()).json(), next);
  next = { status: "expired" };
  assert.equal((await poll()).status, 404);
  next = { status: "bound", token: LOGIN };
  assert.deepEqual(await (await poll()).json(), { status: "bound", token: LOGIN, userId: USER });
});

test("手机上扫电脑的码：码不对回 404，输错太多回 429，码刚好过期回 410；扫成了说是哪台电脑，电脑拿到同一个号的 token", async () => {
  const log: string[] = [];
  const flow = (claim: object, bound = true) => {
    const env = makeEnv({
      fake: { tokenForPairedDevice: (token: string) => (token === LOGIN ? { userId: USER, token: "token-for-computer" } : null) },
      accounts: {
        claimPair: async (code: string, user: string, kind: string) => (log.push(`claim ${code} ${user} ${kind}`), claim),
        bindPair: async (id: string, user: string, token: string, kind: string) => (log.push(`bind ${id} ${user} ${token} ${kind}`), bound),
      },
    });
    return (body: unknown) => call(env, "POST", "/auth/pair/claim", { token: LOGIN, body: JSON.stringify(body) });
  };
  const claimed = { ok: true, id: "pair-1", device: "Windows 电脑" };
  await failed(await flow(claimed)({}), 400);
  await failed(await flow({ ok: false, reason: "not_found" })({ code: "K7M2QX" }), 404);
  await failed(await flow({ ok: false, reason: "too_many" })({ code: "K7M2QX" }), 429);
  await failed(await flow(claimed, false)({ code: "K7M2QX" }), 410);
  log.length = 0;
  assert.deepEqual(await (await flow(claimed)({ code: "K7M2QX" })).json(), { device: "Windows 电脑" });
  assert.deepEqual(log, [`claim K7M2QX ${USER} login`, `bind pair-1 ${USER} token-for-computer login`]);
});

test("浏览器推送的公钥：配了就给，没配回 404；不用登录", async () => {
  const env = { ...makeEnv(), VAPID_PUBLIC_KEY: "BPublicKey" };
  assert.deepEqual(await (await call(env as TestEnv, "GET", "/push/vapid")).json(), { publicKey: "BPublicKey" });
  await failed(await call(makeEnv(), "GET", "/push/vapid"), 404);
});

test("能看到内容的管理口只对测试包的号开：正式版用户回 403 或只回个数，测试号、审核号照看，只有数字的口照开", async () => {
  const headers = { "x-admin-token": ADMIN_TOKEN };
  const asked: unknown[][] = [];
  const sofy = {
    appStoreSince: async () => "2026-11-05T08:00:00.000Z",
    adminSnapshot: async () => (asked.push(["snapshot"]), { items: [] }),
    adminReplay: async () => (asked.push(["replay"]), { calls: [] }),
    adminTranscript: async () => (asked.push(["transcript"]), []),
    adminDamagedCards: async () => (asked.push(["damaged"]), []),
    adminTraces: async (...args: unknown[]) => (asked.push(["traces", ...args]), { recent: [] }),
    adminPlan: async (...args: unknown[]) => (asked.push(["plan", ...args]), { counts: { threads: 1, agenda: 2, agendaDone: 0, shelf: 3 } }),
    adminReplayMetrics: async (...args: unknown[]) => (asked.push(["metrics", ...args]), { calls: 0 }),
  };
  const released = makeEnv({ admin: ADMIN_TOKEN, sofy, ledger: { recordAdminAccess: async () => {} } });
  for (const path of ["/admin/snapshot", "/admin/replay", "/admin/spend/chat", "/admin/damaged-cards"]) {
    const response = await call(released, "GET", `${path}?user=${USER}`, { headers });
    assert.equal(response.status, 403, path);
    assert.deepEqual(await response.json(), { error: "正式版用户的内容不能看" }, path);
  }
  assert.equal((await call(released, "POST", `/admin/restore-card?user=${USER}&item=x`, { headers, body: "{}" })).status, 403);
  await call(released, "GET", `/admin/traces?user=${USER}&limit=5`, { headers });
  await call(released, "POST", `/admin/plan?user=${USER}`, { headers });
  await call(released, "GET", `/admin/replay-metrics?user=${USER}&days=3&ttl_hours=2`, { headers });
  assert.deepEqual(asked, [["traces", 5, undefined, false], ["plan", false], ["metrics", { days: 3, ttlHours: 2 }]]);

  // 测试号、审核号从正式版连上过也照看。
  asked.length = 0;
  const shared = makeEnv({ admin: ADMIN_TOKEN, sofy, fake: { sharedAccountIds: () => [USER] }, ledger: { recordAdminAccess: async () => {} } });
  assert.equal((await call(shared, "GET", `/admin/snapshot?user=${USER}`, { headers })).status, 200);
  await call(shared, "GET", `/admin/traces?user=${USER}`, { headers });
  await call(shared, "POST", `/admin/plan?user=${USER}`, { headers });
  assert.deepEqual(asked, [["snapshot"], ["traces", undefined, undefined, true], ["plan", true]]);
  await settled();
});
