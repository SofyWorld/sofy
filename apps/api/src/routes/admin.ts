/**
 * 管理口的规矩：
 * - 能看到他内容的口（对话流、对话原文、回放原文、计划和卡的内容、仪表里带字的字段、「想要」的原话）只对测试包的号开：
 *   测试号、审核号，和只在 TestFlight、调试包上连过的号（老包不报从哪来，也算测试包）。一个号只要有一次从 App Store 正式版连上，
 *   他的 SofyAgent 就永久记成正式版用户（appStoreSince），这些口对它回 403「正式版用户的内容不能看」，或者只回个数。
 * - 只有数字的口（花费、速度、崩溃、模型错误、告警、开关、审计、回放的统计）照旧对所有号开。
 * - 新加的口照这条来：要回他的内容，先过 contentHidden。
 */
import { type AdminAccess, adminActor, auditTarget } from "../domains/ops/audit-book.ts";
import { sharedAccountIds, testAccountId, testAccountToken } from "../durable/auth.ts";
import { evaluate, FLAGS, parseFlagChange, parseFlagOverride, type FlagDefinition } from "../platform/flags.ts";
import { log } from "../platform/log.ts";
import { retryReset } from "../platform/retry.ts";
import { type Attempt, resolveFinds } from "../domains/shelf/cards/resolve.ts";
import { SofyT } from "../domains/shelf/cards/skill.generated.js";
import { spendLedger } from "../durable/spend.ts";
import { parseEvalSpend } from "../domains/billing/spend-book.ts";
import { webSpendEntry } from "../domains/ops/trace.ts";
import { SPEND_PAGE } from "./spend-page.ts";
import { walletOf } from "../durable/wallet.ts";
import { ACCOUNT_ID, accounts, failure, intParam, isAdmin, json, notFound, readFields, readJson, type RouteContext, sofyOf } from "./http.ts";
import { playableSubject } from "../domains/shelf/playable/rules.ts";
import { fetchPlayable } from "../domains/shelf/playable/sources.ts";
import { webSearch } from "../domains/shelf/playable/search.ts";

/**
 * 定时任务（每 10 分钟）：查 DeepSeek 余额记进花费账本，看该不该提醒；新出的提醒推到 SPEND_ALERT_USER 那个账号的手机上。
 * 看板上的「刷新」（/admin/spend/tick）也调这个。
 */
export async function spendTick(env: Env) {
  const alerts = await spendLedger(env).tick();
  if (!alerts.length) return;
  log.warn("spend.alert", { count: alerts.length });
  const user = env.SPEND_ALERT_USER;
  if (!user || !ACCOUNT_ID.test(user)) return;
  const stub = await sofyOf(env, user);
  for (const alert of alerts) await stub.adminAlert(alert);
}

/**
 * 开发者用的管理口：/admin/ 下的地址都要带 x-admin-token（见 http.ts 的 isAdmin），没带对一律当没有这个地址。
 * 只有花费看板的页面本身是公开的，页面不带数据，打开后填 ADMIN_TOKEN 再拉 /admin/spend/data。
 * 带对了口令的每个请求回完以后记进审计（audit-book.ts）：谁、从哪、调了什么、对着哪个号、回了什么。
 */
export async function adminRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env } = context;
  const path = url.pathname;
  if (!path.startsWith("/admin/")) return null;

  if (path === "/admin/spend" && request.method === "GET") {
    return new Response(SPEND_PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (!(await isAdmin(request, env))) {
    // 带了口令却不对：不记账（谁都能往这儿发），只打一行日志，看得出有人在试。
    if (request.headers.has("x-admin-token")) log.warn("admin.denied", { path, ip: request.headers.get("cf-connecting-ip") ?? "?" });
    return notFound();
  }
  const access: AdminAccess = { actor: adminActor(request.headers), ip: request.headers.get("cf-connecting-ip") ?? "?", method: request.method, path, target: auditTarget(url), status: 500 };
  try {
    const response = await adminRoute(context, access);
    access.status = response?.status ?? 404;
    return response;
  } finally {
    context.ctx.waitUntil(recordAccess(env, access));
  }
}

/** 正式版用户的内容不能看：回这一句（给开发者看的，只写中文）。 */
const CONTENT_HIDDEN = "正式版用户的内容不能看";

/** 这个号的内容管理口能不能看：测试号、审核号能看；别的号从 App Store 正式版连上过就不能看（见文件开头的规矩）。 */
async function contentHidden(env: Env, user: string): Promise<boolean> {
  if ((await sharedAccountIds(env)).includes(user)) return false;
  return (await (await sofyOf(env, user)).appStoreSince()) !== null;
}

/** 记一笔审计。账本没记上不影响这次请求，打一行错误日志。 */
async function recordAccess(env: Env, access: AdminAccess): Promise<void> {
  try {
    await spendLedger(env).recordAdminAccess(access);
  } catch (error) {
    log.error("admin.audit_failed", { path: access.path, actor: access.actor }, error);
  }
}

/** 管理口的各个地址；access 是这次的审计，对着的号不在 ?user= 里的（按号设开关）在这里补上。 */
async function adminRoute(context: RouteContext, access: AdminAccess): Promise<Response | null> {
  const { request, url, env, lang } = context;
  const path = url.pathname;
  const method = request.method;

  /** ?user= 是账号 id 才往下走；不对回 400，message 是给开发者看的那句。 */
  const account = (message = "user 不对"): { user: string } | { rejected: Response } => {
    const user = url.searchParams.get("user") ?? "";
    return ACCOUNT_ID.test(user) ? { user } : { rejected: json({ error: message }, 400) };
  };

  // 发版脚本的提醒：部署完冒烟没过、自动回滚时，一句话推到 SPEND_ALERT_USER的手机上。
  if (path === "/admin/alert" && method === "POST") {
    const text = (await readFields<"text">(request)).text;
    if (typeof text !== "string" || !text.trim()) return json({ error: "缺少 text" }, 400);
    const user = env.SPEND_ALERT_USER;
    if (!user || !ACCOUNT_ID.test(user)) return json({ error: "没配 SPEND_ALERT_USER" }, 503);
    await (await sofyOf(env, user)).adminAlert(text.trim().slice(0, 300));
    return json({ ok: true });
  }

  // 运行时开关（见 flags.ts）。GET：代码里认得的、表里设过的、按号单独设的；?user= 给了再算出这个号上每个开关开不开。
  // POST：改一个，{ name, enabled?, percent?, minApp?, note?, reset? }，字段给 null 是清掉那一项，reset 是整行删掉回到默认。
  // 熔断：proactive（Sofy 自己开口）、edition（编期）、cards（后台排卡）、models（全站模型调用）关掉一分钟内全站生效。
  if (path === "/admin/flags") {
    const ledger = spendLedger(env);
    if (method === "GET") return json(await flagsOverview(env, url.searchParams.get("user") ?? ""));
    if (method !== "POST") return null;
    const parsed = parseFlagChange(await readJson(request));
    if ("error" in parsed) return json({ error: parsed.error }, 400);
    return json({ rule: await ledger.changeFlag(parsed.change) });
  }
  if (path === "/admin/flags/override" && method === "POST") {
    const parsed = parseFlagOverride(await readJson(request), (user) => ACCOUNT_ID.test(user));
    if ("error" in parsed) return json({ error: parsed.error }, 400);
    access.target = parsed.user;
    await spendLedger(env).overrideFlag(parsed.name, parsed.user, parsed.enabled);
    return json({ ok: true });
  }

  // 开发者那边拿测试号的 token，用来复现他在测试号上遇到的问题。
  if (path === "/admin/test-token") return json(await testAccountToken(env));

  // 验卡面：往测试号的近期放一张卡，参数和 show_card 一样，和 Sofy 在后台写卡走同一条路（校验、取真东西的图）。
  // 模拟器里登测试号就看得到，不用等模型碰巧写出那种卡，也不花钱。只给测试号放，返回放进去的卡。
  if (path === "/admin/test-card" && method === "POST") {
    const placed = await (await sofyOf(env, await testAccountId(env))).adminTestCard(await readJson(request));
    return json(placed, "error" in placed ? 400 : 200);
  }

  // 查卡上的真东西为什么没图：传 {finds:[{find,q,name}]}，写法和卡里一样，返回取到的图和每个来源的结果。只查，不放卡。
  if (path === "/admin/resolve" && method === "POST") {
    const trace: Attempt[] = [];
    const assets = await resolveFinds(SofyT.finds(await readJson(request)), trace);
    return json({ assets, trace });
  }

  // 查能播的东西取不取得到：传 {kind:"video"|"podcast"|"song"|"album", q, site?, episode?, by?}，返回取到的视频、音频和每一步的短码。只查，不存。
  if (path === "/admin/playable" && method === "POST") {
    const subject = playableSubject(await readJson(request));
    if (!subject) return json({ error: "要 kind 和 q" }, 400);
    // 管理口自己查的：不算谁的，照样记进全局账本。
    const web = { env, spent: () => context.ctx.waitUntil(spendLedger(env).record([webSpendEntry("")]).catch((error: unknown) => log.error("spend.record", {}, error))) };
    return json(await fetchPlayable(subject, webSearch(web)));
  }

  // 排查线上问题：按账号 ID 只读这个人最近的对话流。
  // user：他在 App 菜单里"复制账号 ID"发过来的那个。limit 不给时用默认的 120。
  if (path === "/admin/snapshot") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    return json(await (await sofyOf(env, target.user)).adminSnapshot(intParam(url, "limit")));
  }

  // 长期页上从线头来的事起名、分话题、去重（thing-names.ts）：平时打开长期才在后台起，查线上时同步起一次、返回结果，
  // 再拉 /admin/snapshot 看 goalsMessage。force=1 连起过的也重起。花一次 flash（不开思考），写回他的线头，和他自己打开长期一样。
  if (path === "/admin/name-things" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    return json(await (await sofyOf(env, target.user)).adminNameThings(url.searchParams.get("force") === "1"));
  }

  // 把后台误收的线头重新打开：?user=&id=<线头 id>，他自己收过的（有 interest-<id> 的划掉）不开，回 dismissedAt，确定要开加 force=1。
  // 只回状态（种类、来源、开没开），不回线头里的字。
  if (path === "/admin/reopen-thread" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    const id = url.searchParams.get("id")?.trim() ?? "";
    if (!/^[a-z0-9-]{1,40}$/.test(id)) return json({ error: "id_required" }, 400);
    const result = await (await sofyOf(env, target.user)).adminReopenThread(id, url.searchParams.get("force") === "1");
    return json(result, "error" in result ? 404 : "reopened" in result && !result.reopened && result.dismissedAt ? 409 : 200);
  }

  // 仪表（见 trace.ts）：这个人最近每轮的耗时、花费和按种类的汇总。正式版用户的去掉带字的字段（主动开口的理由、后台搜的词）。
  if (path === "/admin/traces") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    const withText = !(await contentHidden(env, target.user));
    return json(await (await sofyOf(env, target.user)).adminTraces(intParam(url, "limit"), intParam(url, "days"), withText));
  }

  // 回放的统计（见 replay-metrics.ts 的 replayReport）：首字拆解、开口前调工具、想了多少、前缀命中、查资料、每种调用每天花多少。
  // 只有数字，对所有号开。
  if (path === "/admin/replay-metrics" && method === "GET") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    const since = url.searchParams.get("since");
    const ttl = Number(url.searchParams.get("ttl_hours") ?? "");
    return json(await (await sofyOf(env, target.user)).adminReplayMetrics({ days: intParam(url, "days"), ...(since ? { since } : {}), ...(Number.isFinite(ttl) && ttl > 0 ? { ttlHours: ttl } : {}) }));
  }

  // 零成本回放的原文（见 replay.ts）：回放名单上的号每次模型调用的输入和输出。只读，before 往前翻页。
  // 原文只对测试包的号开；只要数字用上面的 /admin/replay-metrics。
  if (path === "/admin/replay" && method === "GET") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    const kind = url.searchParams.get("kind");
    return json(await (await sofyOf(env, target.user)).adminReplay({ days: intParam(url, "days"), limit: intParam(url, "limit"), before: intParam(url, "before"), ...(kind ? { kind } : {}) }));
  }

  // 修卡：后台写的卡曾并进对话里的卡、把它改掉。列账号、查哪些卡被改过、用备份恢复一张。
  if (path === "/admin/users") return json(await accounts(env).userIds());
  if (path === "/admin/damaged-cards" || (path === "/admin/restore-card" && method === "POST")) {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    const stub = await sofyOf(env, target.user);
    if (path === "/admin/damaged-cards") return json(await stub.adminDamagedCards());
    const restored = await stub.adminRestoreCard(url.searchParams.get("item") ?? "", await request.json());
    return restored ? json({ ok: true }) : json({ error: "没有这张卡，或者给的不是一张卡" }, 400);
  }

  // 串号推送：以前一台设备切过号，几个号都记着它的 token，
  // 现在报 token 时会认领（Accounts.claimPushToken），这里把以前留下的清一遍：同一个 token 只留给最近在用它的号。dry=1 只看不改。
  if (path === "/admin/push-owners" && method === "POST") return json(await reassignPushOwners(env, url.searchParams.get("dry") === "1"));

  // 主动找他：让这个人的 Sofy 马上按现在的情况重想一遍待办，返回想完的线头和待办。排查和验证用。
  // 正式版用户的照样重想，只回几条（线头、待办各几个），不带内容。
  if (path === "/admin/plan" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    const withContent = !(await contentHidden(env, target.user));
    return json(await (await sofyOf(env, target.user)).adminPlan(withContent));
  }

  // 马上编一期今天（只写不推）：验收编期流水线用，不等到点。只对测试包的号开（写进他的主控台）。
  if (path === "/admin/edition" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    const slot = url.searchParams.get("slot") === "evening" ? "evening" : "morning";
    return json(await (await sofyOf(env, target.user)).adminEdition(slot));
  }

  // 今天页上没套模板的卡现在补套（写进他的主控台，不推）：只对测试包的号开。
  if (path === "/admin/retemplate" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    // force=1：已经套过模板的也重套（找图、找数的规则改了以后验收用）。key=（可以给几个）：只重套这几张，验收改到的那张不用把整页八张都重套一遍
    // （一天整页重套了二十多次，大半的钱花在这上面）。
    const keys = url.searchParams.getAll("key").filter(Boolean);
    return json(await (await sofyOf(env, target.user)).adminRetemplate(url.searchParams.get("force") === "1", keys.length ? keys : undefined));
  }

  // 查账（只读）：他自己报的每一块的定义、近 30 天一笔笔原样、写卡用的那份账、长期页那份，查「卡、账、长期页对不上」。
  if (path === "/admin/ledger" && method === "GET") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    return json(await (await sofyOf(env, target.user)).adminLedger());
  }

  // 测试号上造账：{entries:[{day,value,label}], writeCard?:true}。给的几天先清掉再记（改一笔就是同一天重给一遍），会排一次对账；
  // writeCard 照这份账写一张卡（n-test-ledger）。只写测试号。
  if (path === "/admin/seed-ledger" && method === "POST") {
    const result = await (await sofyOf(env, await testAccountId(env))).adminSeedLedger(await readJson(request));
    return json(result, "error" in result ? 400 : 200);
  }

  // 测试号上造一件从线头来的事：{id?, title?, kind?(watch|habit|ritual|interest), topic?, nextAt?(本地 YYYY-MM-DDTHH:mm，默认明天 20:00)}。
  // 长期页上就有一件带「约好的下一次」的事，验改下一次、补一项。同一个 id 再造是重写。只写测试号。
  if (path === "/admin/seed-thread" && method === "POST") {
    const result = await (await sofyOf(env, await testAccountId(env))).adminSeedThread(await readJson(request));
    return json(result, "error" in result ? 400 : 200);
  }

  // 现在就对一次账：主控台上引用了账上数的卡，引用的值变了的按原文重写（平时账变了十分钟后自动对）。只对测试包的号开。
  if (path === "/admin/sync-ledger-cards" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    return json(await (await sofyOf(env, target.user)).adminSyncLedgerCards());
  }

  // 一张找来的东西的卡照原文重写（写卡、套模板，原地换掉，不推）：写卡的规矩改了以后马上验收，不等下一期。只对测试包的号开。
  if (path === "/admin/rewrite-card" && method === "POST") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    const key = url.searchParams.get("key")?.trim();
    if (!key) return json({ error: "key_required" }, 400);
    const result = await retryReset(async () => (await sofyOf(env, target.user)).adminRewriteCard(key), path);
    // 没这张卡 404；重写被拒（账上没有的数去不掉）422；模型没答完 503，原来那张都没动。
    const status = !("error" in result) ? 200 : result.error === "not_found_card" ? 404 : result.error === "rejected" ? 422 : 503;
    return json(result, status);
  }

  // 详情报告验收：不给 key 列今天页上点开有报告的卡和写没写好；给了 key 回那一篇（正文 Markdown、图、出处），
  // 没写好就照他点开时那样现写一篇（花他的用量），fresh=1 重写。只对测试包的号开。
  if (path === "/admin/card-report" && (method === "GET" || method === "POST")) {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    const key = url.searchParams.get("key")?.trim() || undefined;
    return json(await (await sofyOf(env, target.user)).adminCardReport(key, method === "POST" && url.searchParams.get("fresh") === "1"));
  }

  // 钱包管理口：看一个号的钱包，或者调整（给朋友补试用、送加量包、设免检）。
  if (path === "/admin/wallet") {
    const target = account("user 要是账号 id");
    if ("rejected" in target) return target.rejected;
    const wallet = walletOf(env, target.user);
    if (method === "GET") return json(await wallet.status());
    if (method !== "POST") return null;
    const body = await readFields<"exempt" | "trialLeft" | "packAdd">(request);
    return json(
      await wallet.adminAdjust({
        ...(typeof body.exempt === "boolean" ? { exempt: body.exempt } : {}),
        ...(typeof body.trialLeft === "number" ? { trialLeft: body.trialLeft } : {}),
        ...(typeof body.packAdd === "number" ? { packAdd: body.packAdd } : {}),
      }),
    );
  }

  // DeepSeek 花费看板（见 spend.ts）。
  if (path === "/admin/spend/data" && method === "GET") return json(await spendDashboard(env, intParam(url, "days") ?? 14));

  // 点开一个账号：每天的花费、按种类，加上这个人最近花得最多的几次（从他自己的 traces 里取，不带对话内容）。
  // 这里的 user 也可能是评测、系统记的账，不一定是账号 id。
  if (path === "/admin/spend/user" && method === "GET") {
    const user = url.searchParams.get("user") ?? "";
    if (!user || user.length > 100) return json({ error: "user 不对" }, 400);
    return json(await spendOfUser(env, user, intParam(url, "days") ?? 14));
  }

  // 马上查一次余额（看板上的刷新），平时靠定时任务。
  if (path === "/admin/spend/tick" && method === "POST") {
    await spendTick(env);
    return json({ ok: true });
  }

  // 点开账号后再点「看对话」：最近 30 条。是对话原文，只对测试包的号开。
  if (path === "/admin/spend/chat" && method === "GET") {
    const target = account();
    if ("rejected" in target) return target.rejected;
    if (await contentHidden(env, target.user)) return json({ error: CONTENT_HIDDEN }, 403);
    return json({ lines: await (await sofyOf(env, target.user)).adminTranscript(30) });
  }

  // 本机评测跑完报一次总账。
  if (path === "/admin/spend/eval" && method === "POST") {
    const entry = parseEvalSpend(await readJson(request));
    if (!entry) return failure(lang, "error.badMessage", 400);
    await spendLedger(env).record([entry]);
    return json({ ok: true });
  }

  return null;
}

/** 运行时开关的全貌：代码里认得的（带默认）、表里设过的、按号单独设的；user 是账号 id 时再算出这个号上每个开关开不开。 */
async function flagsOverview(env: Env, user = "") {
  const ledger = spendLedger(env);
  const table = await ledger.flagTable();
  const known = Object.entries(FLAGS as Record<string, FlagDefinition>).map(([name, definition]) => ({ name, title: definition.title, defaultOn: definition.defaultOn(env), client: definition.client }));
  if (!ACCOUNT_ID.test(user)) return { known, ...table };
  const snapshot = await ledger.flagSnapshot(user);
  const names = [...new Set([...known.map((flag) => flag.name), ...table.rules.map((rule) => rule.name)])];
  return { known, ...table, effective: Object.fromEntries(names.map((name) => [name, evaluate(name, snapshot, { user }, env)])) };
}

/** 每个推送 token 只留给最近在用它的那个号，别的号上记着的放掉。dryRun 只算不改。 */
async function reassignPushOwners(env: Env, dryRun: boolean) {
  const directory = accounts(env);
  const holders = new Map<string, { user: string; platform: string; activeAt: string }[]>();
  for (const user of await directory.userIds()) {
    for (const device of await (await sofyOf(env, user)).adminPushTokens()) {
      holders.set(device.token, [...(holders.get(device.token) ?? []), { user, platform: device.platform, activeAt: device.activeAt }]);
    }
  }
  const moves: { token: string; platform: string; keptBy: string; droppedFrom: string[] }[] = [];
  for (const [token, owners] of holders) {
    const [owner, ...stale] = [...owners].sort((a, b) => Date.parse(b.activeAt) - Date.parse(a.activeAt));
    if (!owner) continue;
    if (!dryRun) await directory.claimPushToken(token, owner.user);
    if (!stale.length) continue;
    moves.push({ token: `${token.slice(0, 8)}…`, platform: owner.platform, keptBy: owner.user, droppedFrom: stale.map((entry) => entry.user) });
    if (!dryRun) for (const entry of stale) await (await sofyOf(env, entry.user)).releasePushToken(token);
  }
  return { dryRun, tokens: holders.size, moves };
}

/** 花费看板的数据：按天、按人的花费，加上「想要」、回话快慢和举报，账号 id 都换成认得出的名字。 */
async function spendDashboard(env: Env, days: number) {
  const ledger = spendLedger(env);
  const report = await ledger.report(days);
  // 管理口的审计（见 audit-book.ts）：对着的号也换成名字，删过的号是哈希，原样。
  const audit = await ledger.adminAccess(Math.max(days, 30));
  const audited = [...new Set(audit.rows.flatMap((row) => (row.target && ACCOUNT_ID.test(row.target) ? [row.target] : [])))];
  // 账号 id 换成人看得懂的名字（邮箱、打码的手机号、测试号……）。
  const labels = await accounts(env).labels([...new Set([...report.byUser.map((row) => row.user), ...audited])]);
  // 再补上他在引导页填的称呼（苹果登录不给邮箱，只有称呼认得出是谁）。只取前 40 个，多了要叫醒太多实例。
  const names = new Map(
    await Promise.all(
      report.byUser
        .slice(0, 40)
        .filter((row) => ACCOUNT_ID.test(row.user))
        .map(async (row) => [row.user, await (await sofyOf(env, row.user)).adminName().catch(() => null)] as const),
    ),
  );
  // 「想要」：Sofy 拼不出来的需求（见 wishes.ts），和花费放在一页上看。正式版用户的原话不列，只算进个数（测试号、审核号照列）。
  const wishes = await ledger.wishes(Math.max(days, 30), await sharedAccountIds(env));
  // 回话快慢（见 latency-book.ts）：按天的趋势、按版本比。
  const latency = await ledger.latency(days);
  const reports = await ledger.reports();
  // 崩溃和卡顿（见 diagnostics-book.ts）、模型出错（见 ops-book.ts）。账号只有哈希，不换名字。
  const diagnostics = await ledger.diagnostics(days);
  const modelErrors = await ledger.modelErrors(days);
  const flags = await flagsOverview(env);
  const nameOf = (user: string) => labels[user]?.label ?? names.get(user) ?? user.slice(0, 8);
  return {
    ...report,
    byUser: report.byUser.map((row) => ({
      ...row,
      ...(labels[row.user] ? { label: labels[row.user]!.label, test: labels[row.user]!.test } : {}),
      ...(names.get(row.user) ? { name: names.get(row.user)! } : {}),
    })),
    wishes: { byMissing: wishes.byMissing, recent: wishes.recent.map((wish) => ({ ...wish, user: nameOf(wish.user) })) },
    latency: { ...latency, slowest: latency.slowest.map((row) => ({ ...row, user: nameOf(row.user) })) },
    reports: reports.map((entry) => ({ ...entry, user: nameOf(entry.user) })),
    diagnostics,
    modelErrors,
    flags,
    audit: { ...audit, rows: audit.rows.map((row) => ({ ...row, ...(row.target && ACCOUNT_ID.test(row.target) ? { name: nameOf(row.target) } : {}) })) },
  };
}

/** 一个人的花费明细；是账号的再带上最贵的几次、标签和称呼。 */
async function spendOfUser(env: Env, user: string, days: number) {
  const detail = await spendLedger(env).userDetail(user, days);
  if (!ACCOUNT_ID.test(user)) return { ...detail, costly: [] };
  const stub = await sofyOf(env, user);
  const costly = await stub.adminCostly(Math.min(days, 30), 15);
  const label = (await accounts(env).labels([user]))[user];
  const name = await stub.adminName();
  return { ...detail, costly, ...(label ? { label: label.label, test: label.test } : {}), ...(name ? { name } : {}) };
}
