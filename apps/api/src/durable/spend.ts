import { DurableObject } from "cloudflare:workers";
import { USD_TO_CNY } from "@sofy/memory";
import { AppStoreUsers } from "../domains/billing/appstore-users.ts";
import { type AdminAccess, AuditBook, type AuditReport } from "../domains/ops/audit-book.ts";
import type { ParsedDiagnostics } from "../domains/ops/diagnostics.ts";
import { DiagnosticsBook, type DiagnosticsReport } from "../domains/ops/diagnostics-book.ts";
import { FlagBook, type FlagChange, type FlagRule, type FlagSnapshot } from "../platform/flags.ts";
import type { Meter, Usage } from "../platform/llm.ts";
import { LatencyBook, type LatencyReport, type LatencySample } from "../domains/ops/latency-book.ts";
import { log, userHash, useLog } from "../platform/log.ts";
import { runMigrations } from "@sofy/sql";
import { storageDb } from "../platform/migrations.ts";
import { checkOps, ModelErrorBook, modelErrorReason, type ModelErrorReport } from "../domains/ops/ops-book.ts";
import { ReportBook, type Report } from "../domains/ops/reports.ts";
import { SPEND_LEDGER_MIGRATIONS } from "./schemas.ts";
import { WishBook, type Wish, type WishReport } from "../domains/ops/wishes.ts";
import { siteCapAlerts, siteCaps, siteCapsFrom, type SiteCaps, type SiteSpend } from "../domains/billing/site-caps.ts";
import { entryFromUsage, limitsFrom, SpendBook, type SpendEntry, type SpendKind, type SpendReport, type UserSpendDetail } from "../domains/billing/spend-book.ts";

/** 花费账本的 Durable Object：全局一个实例，账怎么记、怎么汇总见 spend-book.ts。表由迁移建（schemas.ts）。 */

/** DeepSeek 的余额（人民币）。 */
export async function fetchDeepSeekBalance(apiKey: string): Promise<{ cny: number; available: boolean }> {
  const response = await fetch("https://api.deepseek.com/user/balance", { headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`DeepSeek 余额接口 ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}`);
  const body = (await response.json()) as { is_available?: boolean; balance_infos?: { currency?: string; total_balance?: string }[] };
  const info = body.balance_infos?.find((entry) => entry.currency === "CNY") ?? body.balance_infos?.[0];
  const cny = Number(info?.total_balance);
  if (!Number.isFinite(cny)) throw new Error(`DeepSeek 余额接口返回看不懂：${JSON.stringify(body).slice(0, 200)}`);
  return { cny: info?.currency === "USD" ? cny * USD_TO_CNY : cny, available: body.is_available !== false };
}

export class SpendLedger extends DurableObject<Env> {
  #book: SpendBook;
  /** 「想要」也是全局一本，跟账本放在同一个实例里（见 wishes.ts）。 */
  #wishes: WishBook;
  /** 回话快慢也是全局一本（见 latency-book.ts）。 */
  #latency: LatencyBook;
  /** 举报也是全局一本（见 reports.ts）。 */
  #reports: ReportBook;
  /** 崩溃和卡顿（见 diagnostics-book.ts）、模型出错（见 ops-book.ts）也是全局一本。 */
  #diagnostics: DiagnosticsBook;
  #modelErrors: ModelErrorBook;
  /** 运行时开关也是全局一份（见 flags.ts）。 */
  #flags: FlagBook;
  /** 管理口的审计（见 audit-book.ts）。 */
  #audit: AuditBook;
  /** 正式版用户的名单（见 appstore-users.ts）。 */
  #appStore: AppStoreUsers;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    useLog(env);
    const db = storageDb(ctx.storage);
    runMigrations(db, SPEND_LEDGER_MIGRATIONS);
    const sql = db.sql;
    this.#book = new SpendBook(sql);
    this.#wishes = new WishBook(sql);
    this.#latency = new LatencyBook(sql);
    this.#reports = new ReportBook(sql);
    this.#diagnostics = new DiagnosticsBook(sql);
    this.#modelErrors = new ModelErrorBook(sql);
    this.#flags = new FlagBook(sql);
    this.#audit = new AuditBook(sql);
    this.#appStore = new AppStoreUsers(sql);
  }

  /** SofyAgent 认出他从 App Store 正式版连上过（见 sofy-agent.ts 的 noteBuildChannel）。 */
  markAppStoreUser(user: string, since: string) {
    this.#appStore.mark(user, since);
  }

  /** 管理口的一次请求（routes/admin.ts 在回完以后记）。 */
  recordAdminAccess(access: AdminAccess) {
    this.#audit.record(access);
  }

  adminAccess(days: number, target?: string): AuditReport {
    return this.#audit.report(days, target);
  }

  /** 给一个号用的开关快照（全部规则，加他自己的单独设置）；不给号就只有规则。 */
  flagSnapshot(user?: string): FlagSnapshot {
    return this.#flags.snapshot(user);
  }

  /** /admin/flags：改一个开关。名字、比例、版本不对抛 FlagInputError。 */
  changeFlag(change: FlagChange): FlagRule | null {
    const rule = this.#flags.change(change);
    log.warn("flags.changed", { name: change.name, ...(change.reset ? { reset: true } : {}), ...(rule?.enabled !== undefined ? { enabled: rule.enabled } : {}), ...(rule?.percent !== undefined ? { percent: rule.percent } : {}) });
    return rule;
  }

  overrideFlag(name: string, user: string, enabled: boolean | null): void {
    this.#flags.override(name, user, enabled);
    log.warn("flags.override", { name, user, enabled: enabled ?? "cleared" });
  }

  flagTable(): { rules: FlagRule[]; overrides: { name: string; user: string; enabled: boolean; updatedAt: string }[] } {
    return { rules: this.#flags.rules(), overrides: this.#flags.overrides() };
  }

  /** iPhone 交上来的崩溃、卡顿和每天的指标（见 diagnostics.ts），按账号 id 的哈希记，返回新记了几条。 */
  recordDiagnostics(userId: string, parsed: ParsedDiagnostics): { reports: number; days: number } {
    return this.#diagnostics.record(userHash(userId, this.env.AUTH_SECRET), parsed);
  }

  diagnostics(days: number): DiagnosticsReport {
    return this.#diagnostics.report(days);
  }

  /** 一次模型调用失败了（重试完还是不行），记一笔：种类（回话、计划……）和原因（见 ops-book.ts 的 modelErrorReason）。 */
  recordModelError(kind: string, reason: string) {
    this.#modelErrors.record(kind, reason);
  }

  modelErrors(days: number): ModelErrorReport {
    return this.#modelErrors.report(days);
  }

  recordReport(report: Report) {
    this.#reports.record(report);
  }

  reports(): Report[] {
    return this.#reports.recent();
  }

  /**
   * 删号、清空数据时，全局几本里记着他的都删掉：举报、「想要」（他的原话）、回话耗时、他手机交上来的崩溃和指标（按哈希）、按号单独设的开关、
   * 正式版用户名单上的那一行（清空数据以后他从正式版一连上就再记）。
   * 管理口的审计不删，对着他的那几行改成 id 的哈希。花费账本只记用量，归收费那边管。
   */
  forgetUser(user: string) {
    const hash = userHash(user, this.env.AUTH_SECRET);
    this.#reports.forget(user);
    this.#wishes.forget(user);
    this.#latency.forget(user);
    this.#diagnostics.forget(hash);
    this.#flags.forget(user);
    this.#audit.forget(user, `hash:${hash}`);
    this.#appStore.forget(user);
  }

  recordLatency(sample: LatencySample) {
    this.#latency.record(sample);
  }

  latency(days: number): LatencyReport {
    return this.#latency.report(days);
  }

  recordWish(wish: Wish) {
    this.#wishes.record(wish);
  }

  /** 正式版用户的原话不列，只算进个数；shared 是测试号、审核号，从哪个包连都照样列。 */
  wishes(days: number, shared: readonly string[] = []): WishReport {
    return this.#wishes.report(days, new Date(), (users) => {
      const hidden = this.#appStore.among(users);
      for (const user of shared) hidden.delete(user);
      return hidden;
    });
  }

  /**
   * 记账，顺便回答今天全站、免费用户踩没踩刹车（见 site-caps.ts）：全站到了顶 Sofy 对所有人都不再主动、没付钱的号不能再聊；
   * 免费用户到了顶只停没付钱的号。第二天北京时间零点恢复，余额的那两条充值后恢复。free：这几笔是没付钱的号花的。
   */
  record(entries: SpendEntry[], free = false): SiteCaps {
    this.#book.record(entries);
    if (free) this.#book.recordFree(entries.reduce((sum, entry) => sum + entry.cny, 0));
    return this.caps();
  }

  caps(): SiteCaps {
    return siteCaps(this.#siteSpend(), siteCapsFrom(this.env));
  }

  #siteSpend(): SiteSpend {
    return { recorded: this.#book.spentToday(), balanceDrop: this.#book.balanceDropToday(), free: this.#book.freeSpentToday(), balance: this.#book.latestBalance() };
  }

  report(days: number): SpendReport {
    return this.#book.report(days, limitsFrom(this.env));
  }

  userDetail(user: string, days: number): UserSpendDetail {
    return this.#book.userDetail(user, days);
  }

  /** 定时任务：查余额、记下来、看该不该提醒（花费的几种，加上服务的几种，见 opsAlerts）。返回这次新出的提醒。 */
  async tick(now = new Date()): Promise<string[]> {
    try {
      const balance = await fetchDeepSeekBalance(this.env.DEEPSEEK_API_KEY);
      this.#book.recordBalance(balance.cny, balance.available);
    } catch (error) {
      log.error("spend.balance", {}, error);
    }
    return [...this.#book.checkAlerts(limitsFrom(this.env), now), ...this.#capAlerts(now), ...this.#opsAlerts(now)];
  }

  /** 刹车的提醒（见 site-caps.ts）：同一件事六小时推一次。 */
  #capAlerts(now: Date): string[] {
    const fired: string[] = [];
    for (const alert of siteCapAlerts(this.#siteSpend(), siteCapsFrom(this.env), this.#book.topUserToday(now))) {
      if (!this.#book.raiseEvery(alert.key, alert.message, 6 * 3_600_000, now)) continue;
      fired.push(alert.message);
      log.warn("spend.cap_alert", { key: alert.key });
    }
    return fired;
  }

  /**
   * 服务的告警（见 ops-book.ts）：最近一小时的回话失败率、首字 90 分位、模型错误率，和还没推过的新崩溃签名。
   * 同一件事一小时只推一次；新崩溃推出去了才算推过，这一小时里被压下的下次接着推。
   */
  #opsAlerts(now: Date): string[] {
    const since = new Date(now.getTime() - 3_600_000);
    const errors = this.#modelErrors.since(since);
    const newCrashes = this.#diagnostics.newSignatures(["crash"]);
    const fired: string[] = [];
    for (const alert of checkOps({ replies: this.#latency.window(since), model: { calls: this.#book.callsSince(since), errors: errors.total, byReason: errors.byReason }, newCrashes })) {
      if (!this.#book.raiseEvery(alert.key, alert.message, 3_600_000, now)) continue;
      fired.push(alert.message);
      if (alert.key === "ops:new-crash") this.#diagnostics.markAlerted(newCrashes.map((crash) => crash.signature), now);
      log.warn("ops.alert", { key: alert.key });
    }
    return fired;
  }
}

export function spendLedger(env: Env) {
  return env.SpendLedger.get(env.SpendLedger.idFromName("ledger"));
}

/**
 * 给没进 trace 的调用（世界、识菜、黏土物件）用的用量回调：记一笔进账本。记账失败不影响调用本身。
 * waitUntil 是调用方的 ctx.waitUntil，没有就直接发出去不等。
 */
export function spendMeter(env: Env, kind: SpendKind, user: string, waitUntil?: (promise: Promise<unknown>) => void): Meter {
  const meter = (usage: Usage) => {
    const entry = entryFromUsage(kind, user, usage, undefined, new Date(Date.now() - usage.ms));
    if (!entry) return;
    const sent = spendLedger(env)
      .record([entry])
      .catch((error: unknown) => log.error("spend.record", {}, error));
    waitUntil?.(sent);
  };
  const failed = (error: Error) => {
    const sent = noteModelFailure(env, kind, user, error);
    waitUntil?.(sent);
  };
  return Object.assign(meter, { failed });
}

/** 一次模型调用重试完还是失败：打一条结构化日志，记进全局的模型出错账（告警按它算错误率）。记账失败不影响别的。 */
export function noteModelFailure(env: Env, kind: string, user: string, error: Error): Promise<void> {
  const reason = modelErrorReason(error);
  log.warn("model.failed", { kind, reason, ...(user ? { user } : {}) }, error);
  return spendLedger(env)
    .recordModelError(kind, reason)
    .catch((recordError: unknown) => log.error("spend.model_error", {}, recordError));
}
