import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { unstable_startWorker } from "wrangler";

/**
 * SofyAgent 的集成测试。用真的 workerd 跑整个后端（wrangler 的 unstable_startWorker，
 * 和本地沙盒一样：真的 Durable Object、真的 SQLite、真的定时任务），存储放在内存里，跑完就扔。
 * 模型换成本机一个照剧本回答的假服务（不花钱），从外面像 App 一样开号、连 WebSocket、说话，看回来的是什么：
 * 连上收到同步、说一句收到回话、出一张卡、到点提醒、删号清空。
 *
 * 配置照 wrangler.jsonc 生成一份：去掉要连 Cloudflare 的绑定（Workers AI 的嵌入、远程的 D1），模型指到假服务，
 * 密钥、口令都是这里随手起的。跑：pnpm --filter @sofy/api test:do。
 */

const API = decodeURIComponent(new URL("../", import.meta.url).pathname);
const ADMIN = "do-test-admin-token";
const TIMEZONE = "Asia/Shanghai";

/** 假模型：OpenAI 兼容的流式接口，按这一轮的输入照剧本回。 */
interface ChatBody {
  messages: { role: string; content: unknown; tool_calls?: unknown }[];
  tools?: { function: { name: string } }[];
}

const sse = (chunks: unknown[]) => `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
const usage = { prompt_tokens: 100, completion_tokens: 10, prompt_cache_hit_tokens: 0 };
const say = (text: string) => sse([{ choices: [{ index: 0, delta: { content: text } }] }, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage }]);
const call = (name: string, args: unknown) =>
  sse([{ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] }, { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage }]);

/** 他所在时区几秒以后的本地时间，set_reminder 认的格式（带秒）。 */
function localSoon(seconds: number): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(Date.now() + seconds * 1000))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

/** 剧本：回话那一轮（带着 set_reminder、show_card 这些工具）按他这句里的记号回；工具做完了说一句收尾；别的调用（表情、记忆、计划）回一个字。 */
export function script(body: ChatBody): string {
  const text = JSON.stringify(body.messages);
  const tools = new Set((body.tools ?? []).map((tool) => tool.function.name));
  const lastUser = [...body.messages].reverse().find((message) => message.role === "user");
  const lastUserText = typeof lastUser?.content === "string" ? lastUser.content : JSON.stringify(lastUser?.content ?? "");
  const toolDone = body.messages.at(-1)?.role === "tool";
  if (text.includes("他让你提醒的事到点了")) return say("到点了：该喝水了。");
  if (!tools.has("set_reminder")) return say("好");
  if (toolDone) return say("弄好了。");
  if (lastUserText.includes("【测试：卡】")) return call("show_card", { title: "今晚河边跑步", detail: "七点出发，五公里，带水" });
  if (lastUserText.includes("【测试：提醒】")) return call("set_reminder", { text: "喝水", at: localSoon(6) });
  return say("收到，这是假的模型说的。");
}

let fakeModel: Server;
/** 假模型被调了几次。 */
let modelCalls = 0;
let worker: Awaited<ReturnType<typeof unstable_startWorker>>;
let base: URL;
let configDir: string;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

before(async () => {
  fakeModel = createServer(async (request, response) => {
    const body = JSON.parse(await readBody(request)) as ChatBody;
    modelCalls += 1;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(script(body));
  });
  await new Promise<void>((resolve) => fakeModel.listen(0, "127.0.0.1", resolve));
  const modelPort = (fakeModel.address() as { port: number }).port;

  const raw = readFileSync(join(API, "wrangler.jsonc"), "utf8");
  // JSONC：去掉整行的 // 注释和结尾多出来的逗号。
  const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as Record<string, unknown> & { vars: Record<string, string>; d1_databases: Record<string, unknown>[] };
  delete config.$schema;
  delete config.routes;
  delete config.ai;
  config.main = join(API, "src/index.ts");
  config.d1_databases = config.d1_databases.map((database) => ({ ...database, remote: false }));
  config.vars = {
    ...config.vars,
    SOFY_MODEL: "local:fake",
    HOST_MODEL: "local:fake",
    MEMORY_MODEL: "local:fake",
    CARD_MODEL: "local:fake",
    LOCAL_LLM_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
    AUTH_SECRET: `do-test-auth-secret-${"x".repeat(32)}`,
    ADMIN_TOKEN: ADMIN,
    DEEPSEEK_API_KEY: "do-test-no-key",
  };
  configDir = mkdtempSync(join(tmpdir(), "sofy-do-test-"));
  writeFileSync(join(configDir, "wrangler.json"), JSON.stringify(config));
  // 后端自己打的日志（没有 Workers AI，嵌入一律报错；表情、计划这些拿到的不是工具调用也报错）默认不打出来，
  // 排查时 SOFY_DO_LOGS=1 再跑一遍。
  const logs: string[] = [];
  const structuredLogsHandler = (log: { level: string; message: string }) => {
    logs.push(`[${log.level}] ${log.message}`);
    if (process.env.SOFY_DO_LOGS) console.log(`[${log.level}] ${log.message}`);
  };
  // watch: false：跑的时候不盯源文件。盯着的话，中途有文件变了（别的会话、pnpm 动了依赖）就重新打包、重启 Worker，
  // 正在发的 POST 被开发代理回 503「Your worker restarted mid-request」，连着的 WebSocket 断掉，测试偶发失败。
  worker = await unstable_startWorker({
    config: join(configDir, "wrangler.json"),
    dev: { server: { hostname: "127.0.0.1", port: 0 }, inspector: false, persist: false, watch: false, logLevel: "error", structuredLogsHandler },
  } as Parameters<typeof unstable_startWorker>[0]);
  await worker.ready;
  base = await worker.url;
});

after(async () => {
  await worker?.dispose();
  await new Promise((resolve) => fakeModel?.close(resolve));
  if (configDir) rmSync(configDir, { recursive: true, force: true });
});

type Message = { type: string; [key: string]: unknown };

/** 回的不是 expected 就报错，带上回来的字（偶发的失败能看出是谁回的、为什么）。 */
async function expectStatus(response: Response, expected: number, label: string): Promise<Response> {
  if (response.status !== expected) assert.fail(`${label}：要 ${expected}，回了 ${response.status} ${await response.text()}`);
  return response;
}

/** 像 App 一样：开一个匿名号，连上、报 hello，收下所有消息。channel：hello 里报这个包从哪来（不给就像老包一样不报）。 */
async function connectNewUser(channel?: string): Promise<{ userId: string; token: string; app: App }> {
  const response = await expectStatus(await fetch(new URL("/auth/anonymous", base), { method: "POST" }), 200, "开匿名号");
  const { userId, token } = (await response.json()) as { userId: string; token: string };
  return { userId, token, app: await App.connect(token, channel) };
}

class App {
  readonly messages: Message[] = [];
  readonly #socket: WebSocket;
  #waiters: { test: (message: Message) => boolean; resolve: (message: Message) => void }[] = [];

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as Message;
      this.messages.push(message);
      this.#waiters = this.#waiters.filter((waiter) => {
        if (!waiter.test(message)) return true;
        waiter.resolve(message);
        return false;
      });
    });
  }

  static connect(token: string, channel?: string): Promise<App> {
    const socket = new WebSocket(new URL("/connect", base).href.replace(/^http/, "ws"), { headers: { authorization: `Bearer ${token}` } } as unknown as string[]);
    return new Promise((resolve, reject) => {
      socket.addEventListener("open", () => {
        const app = new App(socket);
        socket.send(JSON.stringify({ type: "hello", lastSeq: 0, timezone: TIMEZONE, locale: "zh-Hans-CN", client: { platform: "ios", app: "0.1.0 (57)", ...(channel ? { channel } : {}) } }));
        resolve(app);
      });
      socket.addEventListener("error", () => reject(new Error("WebSocket 连不上")));
    });
  }

  send(message: object) {
    this.#socket.send(JSON.stringify(message));
  }

  /** 等一条合 test 的消息（已经到了的也算），最多等 timeoutMs。 */
  waitFor(test: (message: Message) => boolean, label: string, timeoutMs = 15_000): Promise<Message> {
    const seen = this.messages.find(test);
    if (seen) return Promise.resolve(seen);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`等了 ${timeoutMs / 1000} 秒没等到：${label}（收到了 ${this.messages.map((message) => message.type).join("、")}）`)), timeoutMs);
      this.#waiters.push({ test, resolve: (message) => (clearTimeout(timer), resolve(message)) });
    });
  }

  close() {
    this.#socket.close();
  }
}

/** Sofy 说完的那一句（done 消息里那条的字）。 */
const sofySaid = (message: Message): string => {
  const item = message.item as { body?: { type?: string; blocks?: { text?: string }[] } } | undefined;
  return item?.body?.type === "sofy" ? (item.body.blocks ?? []).map((block) => block.text ?? "").join("") : "";
};

test("连上：先到主控台和近期，再是同步（带着对这台设备生效的开关）、资料，记忆、学到的、工具页、接下来不用要也一起到", async () => {
  const { app } = await connectNewUser();
  const sync = await app.waitFor((message) => message.type === "sync", "sync");
  assert.deepEqual(sync.items, []);
  assert.equal(typeof sync.flags, "object");
  await app.waitFor((message) => message.type === "profile", "profile");
  for (const type of ["memories", "learned", "toolkit", "upcoming"]) await app.waitFor((message) => message.type === type, type);
  const order = app.messages.map((message) => message.type);
  assert.ok(order.indexOf("shelf") < order.indexOf("sync") && order.indexOf("editions") < order.indexOf("sync"), order.join(","));
  assert.ok(["memories", "learned", "toolkit", "upcoming"].every((type) => order.indexOf(type) > order.indexOf("sync")), order.join(","));
  app.close();
});

test("说一句：他那条先回来，Sofy 的回话流式到、说完", async () => {
  const { app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  const clientId = crypto.randomUUID();
  app.send({ type: "say", text: "今天下午想把那份季度报告写完，你觉得先写哪部分好", clientId });
  await app.waitFor((message) => message.type === "item" && (message.item as { body?: { clientId?: string } }).body?.clientId === clientId, "他那条");
  const done = await app.waitFor((message) => message.type === "done" && sofySaid(message).length > 0, "Sofy 说完");
  assert.equal(sofySaid(done), "收到，这是假的模型说的。");
  assert.ok(app.messages.some((message) => message.type === "delta"), "回话是流式的");
  await app.waitFor((message) => message.type === "state" && (message.state as { replying?: boolean }).replying === false, "回完了");
  app.close();
});

test("同一句发了两遍（交给 Sofy 后台传过、打开 App 又补发）：只进一次对话、只回一次，第二遍把那条回给他", async () => {
  const { app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  const clientId = crypto.randomUUID();
  const mine = (message: Message) => message.type === "item" && (message.item as { body?: { clientId?: string } }).body?.clientId === clientId;
  app.send({ type: "say", text: "记住我周五要交报告", clientId });
  await app.waitFor((message) => message.type === "done" && sofySaid(message).length > 0, "Sofy 说完");
  await app.waitFor((message) => message.type === "state" && (message.state as { replying?: boolean }).replying === false, "回完了");
  const first = app.messages.find(mine)!;
  const before = app.messages.length;
  app.send({ type: "say", text: "记住我周五要交报告", clientId });
  await app.waitFor((message) => app.messages.indexOf(message) >= before && mine(message), "第二遍回来的还是那条");
  await new Promise((resolve) => setTimeout(resolve, 800));
  const after = app.messages.slice(before);
  assert.equal((after.find(mine)!.item as { id: string }).id, (first.item as { id: string }).id);
  assert.ok(!after.some((message) => message.type === "delta" || message.type === "done"), after.map((message) => message.type).join(","));
  app.close();
});

test("出一张卡：模型调 show_card，卡出现在对话里、摆上主控台，Sofy 再说一句收尾", async () => {
  const { app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  app.send({ type: "say", text: "【测试：卡】帮我把今晚跑步的安排记成一张卡", clientId: crypto.randomUUID() });
  const card = await app.waitFor((message) => message.type === "item" && (message.item as { body?: { type?: string } }).body?.type === "card", "卡");
  const body = (card.item as { body: { title: string; detail?: string } }).body;
  assert.equal(body.title, "今晚河边跑步");
  assert.equal(body.detail, "七点出发，五公里，带水");
  const done = await app.waitFor((message) => message.type === "done" && sofySaid(message).length > 0, "收尾的那句");
  assert.equal(sofySaid(done), "弄好了。");
  app.close();
});

test("到点提醒：设好以后有一行小字，到点 Sofy 主动说一句", async () => {
  const { app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  app.send({ type: "say", text: "【测试：提醒】过一会儿提醒我喝水", clientId: crypto.randomUUID() });
  await app.waitFor((message) => message.type === "item" && (message.item as { body?: { type?: string; symbol?: string } }).body?.type === "note", "设好提醒的小字");
  // 这一轮设了提醒：「接下来」当场推过来（domains/reminders 的 refresh，排着的定时任务经 scheduler 端口读）。
  await app.waitFor((message) => message.type === "upcoming" && (message.reminders as { text: string }[]).some((reminder) => reminder.text === "喝水"), "接下来里的提醒");
  const reminded = await app.waitFor((message) => message.type === "done" && sofySaid(message) === "到点了：该喝水了。", "到点说的那句", 30_000);
  assert.ok(reminded);
  app.close();
});

test("删号：清空他的一切，以前的 token 连不上也续不了", async () => {
  const { userId, token, app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  app.send({ type: "say", text: "记住我下周三要去体检", clientId: crypto.randomUUID() });
  await app.waitFor((message) => message.type === "done" && sofySaid(message).length > 0, "回话");
  app.close();
  const before = (await (await fetch(new URL(`/admin/snapshot?user=${userId}`, base), { headers: { "x-admin-token": ADMIN } })).json()) as { items: unknown[] };
  assert.ok(before.items.length >= 2, "删之前对话里有他说的和 Sofy 回的");

  await expectStatus(await fetch(new URL("/auth/delete", base), { method: "POST", headers: { authorization: `Bearer ${token}` } }), 200, "删号");
  const afterwards = (await (await fetch(new URL(`/admin/snapshot?user=${userId}`, base), { headers: { "x-admin-token": ADMIN } })).json()) as { items: unknown[]; memories: unknown[] };
  assert.deepEqual(afterwards.items, []);
  assert.deepEqual(afterwards.memories, []);
  assert.equal((await fetch(new URL("/auth/renew", base), { method: "POST", headers: { authorization: `Bearer ${token}` } })).status, 401);
  await assert.rejects(App.connect(token), /连不上/);
});

test("从 App Store 正式版连上过的号：能看到内容的管理口回 403，只有数字的照开；之后用测试包连、清空数据都不变回来", async () => {
  const admin = (path: string, init: RequestInit = {}) => fetch(new URL(path, base), { ...init, headers: { "x-admin-token": ADMIN } });
  const { userId, token, app } = await connectNewUser("testflight");
  await app.waitFor((message) => message.type === "sync", "sync");
  app.send({ type: "say", text: "我下周三去协和复查", clientId: crypto.randomUUID() });
  await app.waitFor((message) => message.type === "done" && sofySaid(message).length > 0, "回话");
  app.close();
  // 只在 TestFlight 上连过：测试包的号，照看。
  assert.equal((await admin(`/admin/snapshot?user=${userId}`)).status, 200);

  const released = await App.connect(token, "appstore");
  await released.waitFor((message) => message.type === "sync", "sync");
  released.close();
  const hidden = async (label: string) => {
    for (const path of [`/admin/snapshot?user=${userId}`, `/admin/replay?user=${userId}`, `/admin/spend/chat?user=${userId}`, `/admin/damaged-cards?user=${userId}`]) {
      const response = await admin(path);
      assert.equal(response.status, 403, `${label} ${path}`);
      assert.deepEqual(await response.json(), { error: "正式版用户的内容不能看" });
    }
  };
  await hidden("正式版连上以后");
  // 只有数字的照开：仪表（去掉带字的字段）、回放的统计、计划只回几条。
  assert.equal((await admin(`/admin/traces?user=${userId}`)).status, 200);
  const metrics = (await (await admin(`/admin/replay-metrics?user=${userId}`)).json()) as { replayEnabled: boolean; turns_user: { turns: number } };
  assert.equal(metrics.replayEnabled, false);
  assert.equal(metrics.turns_user.turns, 1);
  assert.ok(!JSON.stringify(metrics).includes("协和"));

  // 再用 TestFlight 连、清空数据：还是正式版用户。
  const back = await App.connect(token, "testflight");
  await back.waitFor((message) => message.type === "sync", "sync");
  back.close();
  await hidden("再用 TestFlight 连");
  await expectStatus(await fetch(new URL("/me/wipe", base), { method: "POST", headers: { authorization: `Bearer ${token}` } }), 200, "清空数据");
  await hidden("清空数据以后");
});

test("健康：发令牌、作废令牌时工具页重发，手表推上来一批以后长期页重发，状态里看得到", async () => {
  const { token, app } = await connectNewUser();
  // 连上时推的那份工具页先到齐，后面数的是发令牌、作废以后重发的。
  await app.waitFor((message) => message.type === "toolkit", "连上时的工具页");
  const auth = { authorization: `Bearer ${token}` };
  const toolkits = () => app.messages.filter((message) => message.type === "toolkit").length;
  const before = toolkits();
  const created = (await (await expectStatus(await fetch(new URL("/v1/health/tokens", base), { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ label: "手表" }) }), 200, "发令牌")).json()) as { token: string; device: { id: string } };
  await app.waitFor(() => toolkits() > before, "发令牌以后的工具页");

  const trackedBefore = app.messages.filter((message) => message.type === "tracked").length;
  const sample = { type: "sleep_session", start: new Date(Date.now() - 9 * 3_600_000).toISOString(), end: new Date(Date.now() - 2 * 3_600_000).toISOString() };
  const ingested = (await (await expectStatus(await fetch(new URL("/v1/health/ingest", base), { method: "POST", headers: { authorization: `Bearer ${created.token}`, "content-type": "application/json" }, body: JSON.stringify({ source: "wearos", samples: [sample] }) }), 200, "推数据")).json()) as { accepted: number };
  assert.equal(ingested.accepted, 1);
  await app.waitFor(() => app.messages.filter((message) => message.type === "tracked").length > trackedBefore, "推数据以后的长期页");
  const status = (await (await fetch(new URL("/v1/health/status", base), { headers: auth })).json()) as { tokens: unknown[]; lastSyncAt?: string };
  assert.equal(status.tokens.length, 1);
  assert.ok(status.lastSyncAt);

  const revokedBefore = toolkits();
  await expectStatus(await fetch(new URL(`/v1/health/tokens/${created.device.id}`, base), { method: "DELETE", headers: auth }), 200, "作废令牌");
  await app.waitFor(() => toolkits() > revokedBefore, "作废以后的工具页");
  assert.equal((await fetch(new URL("/v1/health/ingest", base), { method: "POST", headers: { authorization: `Bearer ${created.token}`, "content-type": "application/json" }, body: JSON.stringify({ source: "wearos", samples: [sample] }) })).status, 401);
  app.close();
});

test("世界和黏土物件跟着这个号的额度：没付钱的号被停了，写物件、开世界都不调模型；放开了照常", async () => {
  const setFreeTier = async (enabled: boolean | null) => {
    const response = await fetch(new URL("/admin/flags", base), {
      method: "POST",
      headers: { "x-admin-token": ADMIN, "content-type": "application/json" },
      body: JSON.stringify({ name: "free_tier", enabled }),
    });
    await expectStatus(response, 200, "改开关");
  };
  const { token, app } = await connectNewUser();
  await app.waitFor((message) => message.type === "sync", "sync");
  await setFreeTier(false);
  try {
    // 新开一个号：开关的快照按号缓存，没取过的号直接拿到新的。
    const blocked = await connectNewUser();
    await blocked.app.waitFor((message) => message.type === "upcoming", "upcoming");
    const before = modelCalls;
    await expectStatus(await fetch(new URL("/objects/blocked-thing", base), { headers: { authorization: `Bearer ${blocked.token}` } }), 404, "停了不写物件");
    blocked.app.send({ type: "open_world", requestId: "blocked-world", request: { wish: "去海边" } });
    await blocked.app.waitFor((message) => message.type === "world_opened", "world_opened");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    assert.equal(modelCalls, before, "一次模型都没调");
    blocked.app.close();
  } finally {
    await setFreeTier(null);
  }
  const before = modelCalls;
  await fetch(new URL("/objects/allowed-thing", base), { headers: { authorization: `Bearer ${token}` } });
  assert.ok(modelCalls > before, "没停的号照常写");
  app.close();
});
