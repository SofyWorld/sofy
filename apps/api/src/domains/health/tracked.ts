import type { Lang } from "@sofy/i18n/lang";
import { defineMigrations } from "@sofy/sql";
import type { TrackedMessage, TrackedMetricView } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import type { DailyType, HealthStore, HealthType } from "./health.ts";
import { addDays, customFigures, CustomStore, dailyValues, isCustomId, withSeedDays, type CustomDef, type CustomEntry } from "./custom-metrics.ts";
import { labeled, period, t, type MessageId } from "../../platform/messages.ts";
import { amountText, dayLabel, LONG_VERSION, longInput, modelLayout, ruleLayout, type LongChoice, type LongFacts, type LongLayout } from "../shelf/cards/compose-long.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { longEnvelope } from "../shelf/cards/long-envelope.ts";

/**
 * 他在长期里看的数：睡眠、步数、心率这些，一个数一块方块。
 * 看哪些、什么时候算不对劲，他跟 Sofy 说（track_metric），存在 health_tracked；没说过就按手上有的数据给默认的三块。
 * 数据都来自 health_daily（手表、手机推上来按天汇总好的那份）；他自己在对话里报的数（读书、花钱、心情）在 custom-metrics.ts，
 * 和手表的数排在同一组里、同一套规矩。
 */

export const TRACKABLE = ["sleep", "steps", "resting_heart_rate", "heart_rate", "active_energy", "distance", "floors", "hrv", "spo2", "weight", "workout"] as const;
export type TrackableId = (typeof TRACKABLE)[number];

interface Catalog {
  /** 名字，按语言取（messages 里的 metric.*）。 */
  name: MessageId;
  /** 数的单位，App 按它排版：minutes 写成几时几分，meters 写成公里。 */
  unit: TrackedMetricView["unit"];
  /**
   * 这是哪一种数据（不是怎么画）：total 一天累加、今天还在涨；level 一段时间的平均，有高有低；
   * reading 隔一阵量一次；session 一天一整段、能拆成几部分；activity 做没做、做了多久。
   * App 按它和数据本身（密不密、能不能拆、越没越线）挑信息形状，新接的数只要说清是哪种就有合适的样子。
   */
  kind: TrackedMetricView["kind"];
  /** 一天能拆成的几部分（detail 里的键 → 名字）。 */
  parts?: [key: string, name: MessageId][];
  /** 这件事属于哪一类，和事卡的五个类型色同一套：rest 作息、sport 运动、life 生活。App 按它配色、挑贴纸。 */
  tone: TrackedMetricView["tone"];
}

const CATALOG: Record<TrackableId, Catalog> = {
  sleep: {
    name: "metric.sleep", unit: "minutes", kind: "session", tone: "rest",
    parts: [["deep", "metric.sleepDeep"], ["light", "metric.sleepLight"], ["rem", "metric.sleepRem"], ["awake", "metric.sleepAwake"]],
  },
  steps: { name: "metric.steps", unit: "steps", kind: "total", tone: "sport" },
  resting_heart_rate: { name: "metric.restingHeartRate", unit: "bpm", kind: "level", tone: "life" },
  heart_rate: { name: "metric.heartRate", unit: "bpm", kind: "level", tone: "life" },
  active_energy: { name: "metric.activeEnergy", unit: "kcal", kind: "total", tone: "sport" },
  distance: { name: "metric.distance", unit: "meters", kind: "total", tone: "sport" },
  floors: { name: "metric.floors", unit: "floors", kind: "total", tone: "sport" },
  hrv: { name: "metric.hrv", unit: "ms", kind: "level", tone: "rest" },
  spo2: { name: "metric.spo2", unit: "percent", kind: "level", tone: "life" },
  weight: { name: "metric.weight", unit: "kg", kind: "reading", tone: "life" },
  workout: { name: "metric.workout", unit: "minutes", kind: "activity", tone: "sport" },
};

/**
 * 没跟 Sofy 说过要看什么时摆哪几块：
 * 最近两周真有数据的才摆；睡眠、步数是大多数人会回来看的，排在前面；最近一天明显离开平常的往前提。最多 DEFAULT_COUNT 块。
 * 睡眠少于 6 小时算不对劲。
 */
const DEFAULT_COUNT = 4;
const DEFAULT_WEIGHT: Partial<Record<TrackableId, number>> = { sleep: 3, steps: 2.5, workout: 1.5, resting_heart_rate: 1.2, weight: 1, active_energy: 0.8, hrv: 0.6, distance: 0.5 };
const DEFAULT_ALERT: Partial<Record<TrackableId, number>> = { sleep: 360 };
const DEFAULT_LOOKBACK_DAYS = 14;

/** 一个数的每天的值挑默认时怎么打分：有没有、密不密、最近一天离平常多远。 */
export function defaultScore(id: TrackableId, days: { day: string; value: number }[], today: string): number {
  // 只有大多数人会回来看的那几样能被默认挑上；爬楼、血氧这类他说要看才摆
  const weight = DEFAULT_WEIGHT[id];
  if (weight === undefined) return 0;
  const recent = days.filter((day) => day.day >= addDays(today, -DEFAULT_LOOKBACK_DAYS));
  if (!recent.length) return 0;
  let score = weight + Math.min(recent.length, 7) / 7;
  const last = recent.at(-1)!;
  const before = recent.filter((day) => day !== last).map((day) => day.value).sort((a, b) => a - b);
  // 今天还在涨的累加数（步数）不和平常比，免得每天早上都显得「偏少」。
  const comparable = CATALOG[id].kind !== "total" || last.day < today;
  if (comparable && before.length >= 3 && last.day >= addDays(today, -1)) {
    const usual = before[Math.floor(before.length / 2)]!;
    if (usual > 0 && Math.abs(last.value - usual) / usual >= 0.2) score += 1;
  }
  return score;
}

/** 一页最多几块（瞥一眼的方块一屏 4 到 6 个）。 */
export const MAX_TRACKED = 6;

/** 同一块的信息变了，最快隔多久重排一次（他提了要求不等）。 */
const LAYOUT_EVERY_MS = 3 * 3_600_000;

/** 往回看几天：方块上的小柱图 7 天，点开的走势页一个月。 */
const HISTORY_DAYS = 30;

export interface TrackedRow {
  /** 目录里的数（TrackableId），或者他自己报的数（c_ 开头）。 */
  id: string;
  below: number | null;
  above: number | null;
}

/** 长期页：他要看哪几块、按什么顺序、每块的样子。 */
export const TRACKED_MIGRATIONS = defineMigrations("health_tracked", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS health_tracked (id TEXT PRIMARY KEY, position INTEGER NOT NULL, below REAL, above REAL)`;
      // 他说过一次要看什么，就只按他的来，哪怕后来全删了。
      sql`CREATE TABLE IF NOT EXISTS health_tracked_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
      // 每块的样子（见 cards/compose-long.ts）：他提的要求、模型排好的排版、排的时候交给模型的信息（basis，变了才重排）。
      // 不看这块了也留着：再加回来还是他要的样子。
      sql`CREATE TABLE IF NOT EXISTS health_tracked_layout (id TEXT PRIMARY KEY, request TEXT, layout TEXT, basis TEXT, at TEXT)`;
    },
  },
]);

export class TrackedStore {
  private readonly sql: SqlStorage;
  /** 他自己报的数的定义和一笔笔记录。 */
  readonly custom: CustomStore;

  constructor(sql: SqlStorage) {
    this.sql = sql;
    this.custom = new CustomStore(sql);
  }

  /** 他对这一块的样子提的要求（「步数做详细点，看几点走得多」）。null 是撤掉，回到默认的样子。排版跟着作废，下次马上重排。 */
  setRequest(id: string, request: string | null): void {
    this.sql.exec(
      "INSERT INTO health_tracked_layout (id, request, layout, basis, at) VALUES (?, ?, NULL, NULL, NULL) ON CONFLICT(id) DO UPDATE SET request = excluded.request, basis = NULL",
      id, request);
  }

  private layoutRow(id: string): { request: string | null; layout: string | null; basis: string | null; at: string | null } | undefined {
    return this.sql.exec<{ request: string | null; layout: string | null; basis: string | null; at: string | null }>("SELECT request, layout, basis, at FROM health_tracked_layout WHERE id = ?", id).toArray()[0];
  }

  /**
   * 要重排的几块：从没排过的、他刚提了要求的、交给模型的信息变了而且离上次排过了 LAYOUT_EVERY_MS 或者过了一天的。
   * 步数一天里一直在涨，每次手表推都重排太费，隔几个小时排一次。input 是交给模型的那串（见 longInput），也是 basis。
   */
  layoutJobs(health: HealthStore, now: Date, timezone: string, lang: Lang): { view: TrackedMetricView; facts: LongFacts; input: string; basis: string }[] {
    const today = localDay(now, timezone);
    const from = addDays(today, -(HISTORY_DAYS - 1));
    return this.list(health, today).flatMap((row) => {
      const view = this.view(health, row, from, today, lang);
      if (view.latest === null) return [];
      const stored = this.layoutRow(row.id);
      const facts = this.facts(health, view, now, timezone);
      const input = longInput(view, facts, stored?.request ?? null);
      const basis = `v${LONG_VERSION}|${input}`;
      if (stored?.basis === basis) return [];
      // 规矩换了版本：不等隔几个小时，马上重排。
      const outdated = !stored?.basis?.startsWith(`v${LONG_VERSION}|`);
      const fresh = !outdated && stored?.at && now.getTime() - Date.parse(stored.at) < LAYOUT_EVERY_MS && stored.at.slice(0, 10) === now.toISOString().slice(0, 10);
      return fresh ? [] : [{ view, facts, input, basis }];
    });
  }

  /** 模型挑的问题和写的字过了检查才存（layout 列存的是 LongChoice）；没过的也记下 basis，同样的信息不再白排一次。 */
  saveLayout(id: string, choice: LongChoice | null, basis: string, at: Date): void {
    this.sql.exec(
      "INSERT INTO health_tracked_layout (id, request, layout, basis, at) VALUES (?, NULL, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET layout = COALESCE(excluded.layout, health_tracked_layout.layout), basis = excluded.basis, at = excluded.at",
      id, choice ? JSON.stringify(choice) : null, basis, at.toISOString());
  }

  /** 存下的模型那一份（老版本存的是积木，不认）。 */
  private storedChoice(raw: string | null): LongChoice | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<LongChoice>;
      return parsed.question === "now" || parsed.question === "change" || parsed.question === "goal" ? (parsed as LongChoice) : null;
    } catch {
      return null;
    }
  }

  /**
   * 这一块的样子：模型挑过、而且排的时候交给它的信息和现在一样，就用它的问题和字；信息变了（步数又涨了）先照它挑的问题、
   * 用规则的字；从没挑过用规则那一份。图每次都按现在的数据现算。
   */
  private layoutFor(view: TrackedMetricView, facts: LongFacts, request: string | null): LongLayout {
    const stored = this.layoutRow(view.id);
    const choice = this.storedChoice(stored?.layout ?? null);
    const basis = `v${LONG_VERSION}|${longInput(view, facts, request)}`;
    if (choice && stored?.basis === basis) return modelLayout(view, facts, choice);
    return ruleLayout(view, facts, choice ?? undefined);
  }

  /** 算证据要用的：他那边几点、累加的数最新那天按钟点分和平常同一时段、一次性目标从哪天起。 */
  private facts(health: HealthStore, view: TrackedMetricView, now: Date, timezone: string): LongFacts {
    const local = formatLocalISO(now, timezone);
    const facts: LongFacts = { today: local.slice(0, 10), hour: Number(local.slice(11, 13)) + Number(local.slice(14, 16)) / 60 };
    if (view.kind === "total" && !isCustomId(view.id) && view.latestDay) {
      facts.hours = health.hourly(view.id as HealthType, view.latestDay, timezone);
      // 之前 7 天同一个钟点的平均（有数据的那几天）。
      const before = Array.from({ length: 7 }, (_, index) => health.hourly(view.id as HealthType, addDays(view.latestDay!, -(index + 1)), timezone)).filter((day) => day.length > 0);
      if (before.length >= 3) {
        facts.usualHours = Array.from({ length: 24 }, (_, hour) => ({ hour, value: Math.round(before.reduce((sum, day) => sum + (day.find((entry) => entry.hour === hour)?.value ?? 0), 0) / before.length) }))
          .filter((entry) => entry.value > 0);
      }
    }
    const def = isCustomId(view.id) ? this.custom.get(view.id) : undefined;
    if (def) facts.since = def.createdAt.slice(0, 10);
    return facts;
  }

  private get customized(): boolean {
    return this.sql.exec<{ value: string }>("SELECT value FROM health_tracked_meta WHERE key = 'customized'").toArray()[0]?.value === "1";
  }

  /** 他在看的数，按摆放顺序。没说过就是默认的三块；静息心率没有数据而平均心率有时，换成平均心率。 */
  list(health: HealthStore, today: string): TrackedRow[] {
    if (this.customized) {
      this.seedHealthDefaults(health, today);
      return this.sql
        .exec<{ id: string; below: number | null; above: number | null }>("SELECT id, below, above FROM health_tracked ORDER BY position")
        .toArray()
        .filter((row) => (TRACKABLE as readonly string[]).includes(row.id) || (isCustomId(row.id) && this.custom.get(row.id) !== undefined));
    }
    const from = addDays(today, -HISTORY_DAYS);
    // 没连手表、也没收到过数据：默认的三块不占位置，长期留给他自己报的数（没连手表时睡眠、步数、心率占了一半，
    // 喝水放不进去，Sofy 只好问他撤哪个）。
    if (!health.status().connected && !health.hasData()) return [];
    return this.defaults(health, from, today);
  }

  /** 按手上有的数据挑默认的几块（见 DEFAULT_WEIGHT）。静息心率没有、平均心率有的，拿平均心率顶上。 */
  private defaults(health: HealthStore, from: string, today: string): TrackedRow[] {
    const daily = health.daily([...TRACKABLE], from, today);
    const byId = new Map<string, { day: string; value: number }[]>();
    for (const row of daily) byId.set(row.type, [...(byId.get(row.type) ?? []), { day: row.day, value: row.value }]);
    const scored = TRACKABLE.filter((id) => id !== "heart_rate" || !byId.has("resting_heart_rate"))
      .map((id) => ({ id, score: defaultScore(id === "heart_rate" ? "resting_heart_rate" : id, (byId.get(id) ?? []).sort((a, b) => a.day.localeCompare(b.day)), today) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, DEFAULT_COUNT);
    return scored.map(({ id }) => ({ id, below: DEFAULT_ALERT[id] ?? null, above: null }));
  }

  /**
   * 先记了自己报的数、后来才连上手表：手表的默认几块补到最前面（空位够的话），只补一次，之后按他说的来。
   * 先连手表的人，默认几块在第一次改动时已经落下了，这里也记成补过。
   */
  private seedHealthDefaults(health: HealthStore, today: string) {
    const seeded = this.sql.exec<{ value: string }>("SELECT value FROM health_tracked_meta WHERE key = 'health_seeded'").toArray().length > 0;
    if (seeded || (!health.status().connected && !health.hasData())) return;
    this.sql.exec("INSERT OR REPLACE INTO health_tracked_meta (key, value) VALUES ('health_seeded', '1')");
    const rows = this.sql.exec<{ id: string }>("SELECT id FROM health_tracked ORDER BY position").toArray();
    if (rows.some((row) => (TRACKABLE as readonly string[]).includes(row.id))) return;
    const room = Math.max(0, MAX_TRACKED - rows.length);
    const defaults = this.defaults(health, addDays(today, -(HISTORY_DAYS - 1)), today).slice(0, room);
    rows.forEach((row, index) => this.sql.exec("UPDATE health_tracked SET position = ? WHERE id = ?", index + defaults.length, row.id));
    defaults.forEach(({ id, below }, position) => this.sql.exec("INSERT OR REPLACE INTO health_tracked (id, position, below, above) VALUES (?, ?, ?, NULL)", id, position, below));
  }

  /** 改之前把默认的那几块落成他自己的，之后只按存下的来。 */
  private materialize(health: HealthStore, today: string) {
    if (this.customized) return;
    const rows = this.list(health, today);
    rows.forEach((row, position) => this.sql.exec("INSERT OR REPLACE INTO health_tracked (id, position, below, above) VALUES (?, ?, ?, ?)", row.id, position, row.below, row.above));
    this.sql.exec("INSERT OR REPLACE INTO health_tracked_meta (key, value) VALUES ('customized', '1')");
    if (rows.length) this.sql.exec("INSERT OR REPLACE INTO health_tracked_meta (key, value) VALUES ('health_seeded', '1')");
  }

  /**
   * 加一块，放在最后。已经在看就不动。满了先让他自己报的数里两周没记过的那块退下去（定义和记录都留着，再说起就回来），
   * 还是满的返回 false。
   */
  add(health: HealthStore, today: string, id: string): boolean {
    this.materialize(health, today);
    const rows = this.list(health, today);
    if (rows.some((row) => row.id === id)) return true;
    if (rows.length >= MAX_TRACKED) {
      const stale = rows
        .filter((row) => isCustomId(row.id))
        .map((row) => ({ id: row.id, last: this.custom.lastDay(row.id) ?? "" }))
        .filter((row) => row.last < addDays(today, -14))
        .sort((a, b) => a.last.localeCompare(b.last))[0];
      if (!stale) return false;
      this.sql.exec("DELETE FROM health_tracked WHERE id = ?", stale.id);
    }
    this.sql.exec("INSERT INTO health_tracked (id, position, below, above) VALUES (?, ?, NULL, NULL)", id, rows.length);
    return true;
  }

  /** 不看了。数据照样记，以后问还能答。 */
  remove(health: HealthStore, today: string, id: string): boolean {
    this.materialize(health, today);
    return this.sql.exec("DELETE FROM health_tracked WHERE id = ?", id).rowsWritten > 0;
  }

  /** 什么时候算不对劲：低于 below 或高于 above。两个都给 null 是不再提醒。没在看的先加上。 */
  setAlert(health: HealthStore, today: string, id: string, below: number | null, above: number | null): boolean {
    if (!this.add(health, today, id)) return false;
    this.sql.exec("UPDATE health_tracked SET below = ?, above = ? WHERE id = ?", below, above, id);
    return true;
  }

  /**
   * 今天刚越过线、还没告诉过他的数（一个数一天最多一次），说一句人话（推送，用他说话的语言）。只看今天的：
   * 第一次连手表补传的旧数据不推。返回的同时记下"告诉过了"。
   */
  newAlerts(health: HealthStore, now: Date, timezone: string, lang: Lang): { id: string; text: string }[] {
    const today = localDay(now, timezone);
    const from = addDays(today, -(HISTORY_DAYS - 1));
    const alerts: { id: string; text: string }[] = [];
    for (const row of this.list(health, today)) {
      const view = this.view(health, row, from, today, lang);
      if (view.status === "normal" || view.latestDay !== today || view.latest === null) continue;
      const key = `alerted:${row.id}:${today}`;
      if (this.sql.exec<{ value: string }>("SELECT value FROM health_tracked_meta WHERE key = ?", key).toArray().length) continue;
      this.sql.exec("INSERT OR REPLACE INTO health_tracked_meta (key, value) VALUES (?, '1')", key);
      alerts.push({ id: row.id, text: isCustomId(row.id) ? `${labeled(lang, view.title, view.line ?? "")}${period(lang)}` : alertText(row.id as TrackableId, view.latest, view.usual, view.status, lang) });
    }
    return alerts;
  }

  /** 给 App 的那条 tracked：每块的最新值、平常的样子、近 30 天每天的值、算不算不对劲。名字和那句话用 lang 写。 */
  message(health: HealthStore, now: Date, timezone: string, lang: Lang): TrackedMessage {
    const today = localDay(now, timezone);
    const status = health.status();
    const rows = this.list(health, today);
    const from = addDays(today, -(HISTORY_DAYS - 1));
    const views = rows.map((row) => this.view(health, row, from, today, lang));
    // 每块的样子；一屏只有一处大声：越过线、落后或快超、他提过要求的，排在最前的那一块是宽块。
    const facts = views.map((view) => this.facts(health, view, now, timezone));
    const layouts = views.map((view, index) => (view.latest === null ? null : this.layoutFor(view, facts[index]!, view.request ?? null)));
    const loud = views.findIndex((view, index) => {
      const layout = layouts[index];
      if (!layout) return false;
      if (view.status !== "normal" || view.request) return true;
      const figure = layout.figure;
      return layout.question === "goal" && figure?.type === "pace" && figure.expected !== null && (figure.better === "down" ? figure.actual > figure.expected * 1.1 : figure.actual < figure.expected * 0.85);
    });
    const metrics = views.map((view, index) => {
      const layout = layouts[index];
      if (!layout) return view;
      // 按数据的形状定的图表样子（long-envelope.ts），App 有这个样子就照它画。
      const envelope = longEnvelope(view, layout, facts[index]!);
      return { ...view, compose: { layout: { ...layout, size: index === loud ? "wide" : "square", ...(envelope ?? {}) } as unknown as Record<string, unknown>, at: now.toISOString() } };
    });
    return { type: "tracked", connected: status.connected, lastSyncAt: status.lastSyncAt, metrics };
  }

  /** 一块数给 App 的样子：目录里的数从 health_daily 算，他自己报的数从 custom_log 算。 */
  view(health: HealthStore, row: TrackedRow, from: string, today: string, lang: Lang): TrackedMetricView {
    const def = isCustomId(row.id) ? this.custom.get(row.id) : undefined;
    const view = def ? customView(this.custom, def, row, from, today, lang) : metricView(health, row, from, today, lang);
    const stored = this.layoutRow(row.id);
    return { ...view, ...(stored?.request ? { request: stored.request } : {}) };
  }

  /**
   * 他自己的数账上现在是多少：每块最近七天每天的值和分项（写卡时用，卡上讲他的数只认这里）。
   * 写卡原来只看对话里他说过的，账后来改了（吃饭 16.8 改成 16.9、日子挪了）卡上还是老数。
   */
  ledger(health: HealthStore, today: string): string {
    return this.ledgerEntries(health, today).map((entry) => entry.line).join("\n");
  }

  /**
   * 账上每一块：最近七天每天的值和那天各类的分项，和给模型看的那一行（ledger）。卡引用了哪块、账变没变按它比（edition/ledger-refs.ts）。
   * 他自己记的数照原值给（49.08 不说成 49.1）：模型拿显示值加出来的合计和账对不上。
   * 分项按每一天给：原来只给最近一天，那天全是买东西，模型把两天都说成「全归买东西」。
   */
  ledgerEntries(health: HealthStore, today: string): LedgerEntry[] {
    const from = addDays(today, -(HISTORY_DAYS - 1));
    return this.list(health, today).flatMap((row) => {
      const view = this.view(health, row, from, today, "zh-Hans");
      if (view.latest === null || !view.days.length) return [];
      // 好几天没有新数（没戴表、没记账）的这块不给写卡、写报告的看：不然每天拿一周前的数再讲一遍
      // 卡上讲成他的数要在账上找得到，所以旧数也写不进卡。
      if (view.days.at(-1)!.day < addDays(today, -LEDGER_FRESH_DAYS)) return [];
      const recent = view.days.slice(-7);
      const def = isCustomId(row.id) ? this.custom.get(row.id) : undefined;
      const text = (value: number) => (def ? `${exactNumber(value)}${def.unit}` : amountText(view, value));
      const logged = def?.split ? this.custom.entries(def.id, recent[0]!.day, today) : [];
      const days = recent.map((day) => {
        const parts = dayParts(logged.filter((entry) => entry.day === day.day), day.value);
        return { day: day.day, value: day.value, text: text(day.value), ...(parts.length ? { parts: parts.map((part) => ({ ...part, text: text(part.value) })) } : {}) };
      });
      const shown = days.map((day) => `${dayLabel(day.day)} ${day.text}${day.parts ? `（${day.parts.map((part) => `${part.label} ${part.text}`).join("、")}）` : ""}`).join("、");
      return [{ id: view.id, title: view.title, exact: Boolean(def), days, line: `- ${view.title}：${shown}` }];
    });
  }

  /** 给 Sofy 看的：他现在在看哪几块、今天各是多少，他自己报的数带上 id 和单位，好往里记。 */
  describe(health: HealthStore, today: string): string {
    const rows = this.list(health, today);
    if (!rows.length) return "他现在没在长期里看任何数。";
    const from = addDays(today, -(HISTORY_DAYS - 1));
    return rows
      .map((row) => {
        const def = isCustomId(row.id) ? this.custom.get(row.id) : undefined;
        if (!def) return describeTracked([row]);
        const view = customView(this.custom, def, row, from, today, "zh-Hans");
        const todayValue = view.latestDay === today && view.latest !== null ? `，今天 ${view.latest}` : "，今天还没记";
        const target = def.target ? `，目标 ${def.target.value}${def.unit}/${def.target.per}${def.target.by ? ` 到 ${def.target.by}` : ""}` : "";
        return `${def.name}（${def.id}，${def.kind}，单位 ${def.unit}${target}${todayValue}；${view.line}）`;
      })
      .join("；");
  }
}

/** 账上的一块（TrackedStore.ledgerEntries）。 */
/** 写卡用的账只给最近这么多天里还有新数的那几块。 */
export const LEDGER_FRESH_DAYS = 2;

export interface LedgerEntry {
  id: string;
  title: string;
  /** 他自己记的数（照原值写，卡上的数只认原值）；目录里的数（睡眠、步数）按显示的取整也算对。 */
  exact: boolean;
  /** 每天的值；分开记类别的，带上那天各类各多少。 */
  days: { day: string; value: number; text: string; parts?: LedgerPart[] }[];
  line: string;
}

export interface LedgerPart {
  label: string;
  value: number;
  text: string;
}

/** 原值，最多两位小数（浮点加出来的 51.080000001 收掉）。 */
function exactNumber(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 一天里各类各多少，大的在前；有一部分没写类别的，记成「没写类别」，免得几类加起来比那天少、看着像全归了一类。 */
function dayParts(entries: CustomEntry[], total: number): { label: string; value: number }[] {
  const sums = new Map<string, number>();
  for (const entry of entries) if (entry.label) sums.set(entry.label, (sums.get(entry.label) ?? 0) + entry.value);
  if (!sums.size) return [];
  const rest = exactNumber(total - [...sums.values()].reduce((sum, value) => sum + value, 0));
  if (rest > 0) sums.set("没写类别", rest);
  return [...sums.entries()].map(([label, value]) => ({ label, value: exactNumber(value) })).sort((a, b) => b.value - a.value);
}

/** 他自己报的数：每天的值从一笔笔记录汇出来，进度、连续天数、分项和那句话见 custom-metrics.ts。 */
function customView(store: CustomStore, def: CustomDef, row: TrackedRow, from: string, today: string, lang: Lang): TrackedMetricView {
  // 一次性的目标（存到 3 万）从记下那天算起，可能早于 30 天前。
  const start = def.target?.per === "once" && def.createdAt.slice(0, 10) < from ? def.createdAt.slice(0, 10) : from;
  const entries = store.entries(def.id, start, today);
  const all = dailyValues(def, entries);
  const days = withSeedDays(def, all.filter((day) => day.day >= from), from);
  const figures = customFigures(def, all, entries, today, lang);
  const last = days.at(-1);
  const before = days.filter((day) => day.day !== last?.day).map((day) => day.value).sort((a, b) => a - b);
  const usual = before.length >= 3 ? before[Math.floor(before.length / 2)]! : null;
  const latest = last?.value ?? null;
  let status: TrackedMetricView["status"] = figures.over ? "high" : "normal";
  if (latest !== null && last && last.day >= addDays(today, -1)) {
    if (row.below !== null && latest < row.below) status = "low";
    else if (row.above !== null && latest > row.above) status = "high";
  }
  const quartile = (q: number) => before[Math.min(before.length - 1, Math.floor(before.length * q))]!;
  const band = def.kind === "level" && before.length >= 4 ? { low: quartile(0.2), high: quartile(0.8) } : null;
  return {
    id: def.id,
    title: def.name,
    unit: "custom",
    unitLabel: def.unit,
    kind: def.kind,
    tone: def.tone,
    better: def.better,
    latest,
    latestDay: last?.day ?? null,
    usual,
    days,
    alert: row.below === null && row.above === null ? null : { ...(row.below !== null ? { below: row.below } : {}), ...(row.above !== null ? { above: row.above } : {}) },
    status,
    line: figures.line,
    ...(figures.target ? { target: figures.target } : {}),
    ...(figures.streak !== undefined ? { streak: figures.streak } : {}),
    ...(figures.parts ? { parts: figures.parts } : {}),
    ...(band ? { band } : {}),
    ...(def.object ? { object: def.object } : {}),
  };
}

function metricView(health: HealthStore, row: TrackedRow, from: string, today: string, lang: Lang): TrackedMetricView {
  const catalog = CATALOG[row.id as TrackableId];
  const all = health.daily([row.id as DailyType], from, today).sort((a, b) => a.day.localeCompare(b.day));
  // 平均类的数（心率、HRV）一天过完才有意义：今天早上几个小时的平均拿去和平常一整天比，结论是错的（早上 10 点心率 60「比平常少 8 次」）。
  // 今天还没过完就看到昨天为止；只有今天的数时照样给今天。
  const rows = catalog.kind === "level" && all.length > 1 && all.at(-1)?.day === today ? all.slice(0, -1) : all;
  const days = rows.map((daily) => ({ day: daily.day, value: daily.value }));
  const last = days.at(-1);
  const lastRow = rows.at(-1);
  // 平常：最新那天之前的中位数，少于 3 天不算。最新那天（今天的步数还在涨）不算进去。
  const before = days.filter((day) => day.day !== last?.day).map((day) => day.value).sort((a, b) => a - b);
  const usual = before.length >= 3 ? before[Math.floor(before.length / 2)]! : null;
  const latest = last?.value ?? null;
  const fresh = last ? last.day >= addDays(today, -1) : false;
  let state: TrackedMetricView["status"] = "normal";
  if (latest !== null && fresh) {
    if (row.below !== null && latest < row.below) state = "low";
    else if (row.above !== null && latest > row.above) state = "high";
  }
  const detail = row.id === "sleep" && last ? health.daily(["sleep"], last.day, last.day)[0]?.detail ?? null : null;
  // 能拆成几部分的（睡眠分期）：最新那天每部分多少，没有的部分不给。
  const parts = (catalog.parts ?? [])
    .map(([key, name]) => ({ label: t(lang, name), value: typeof lastRow?.detail?.[key] === "number" ? (lastRow.detail[key] as number) : 0 }))
    .filter((part) => part.value > 0);
  // 平均类的数：最新那天的最低最高，和平常的区间（之前每天从低往高数的两成到八成）。
  const quartile = (q: number) => before[Math.min(before.length - 1, Math.floor(before.length * q))]!;
  const band = catalog.kind === "level" && before.length >= 4 ? { low: quartile(0.2), high: quartile(0.8) } : null;
  const range = catalog.kind === "level" && lastRow && lastRow.min !== null && lastRow.max !== null ? { low: lastRow.min, high: lastRow.max } : null;
  return {
    kind: catalog.kind,
    tone: catalog.tone,
    ...(parts.length ? { parts } : {}),
    ...(band ? { band } : {}),
    ...(range ? { range } : {}),
    id: row.id,
    title: t(lang, catalog.name),
    unit: catalog.unit,
    latest,
    latestDay: last?.day ?? null,
    usual,
    days,
    alert: row.below === null && row.above === null ? null : { ...(row.below !== null ? { below: row.below } : {}), ...(row.above !== null ? { above: row.above } : {}) },
    status: state,
    ...(detail ? { detail } : {}),
  };
}

/**
 * 推送里那句话：「昨晚只睡了 5 小时 15 分，比平常少 1 小时 50 分。」
 * 和平常比只在同一个方向时才说（低于线又比平常多，说出来自相矛盾）。
 */
function alertText(id: TrackableId, latest: number, usual: number | null, status: TrackedMetricView["status"], lang: Lang): string {
  const minutes = CATALOG[id].unit === "minutes";
  const amount = (value: number) => (minutes ? durationText(value, lang) : Math.round(value * 10) / 10);
  const low = status === "low";
  const gap = usual !== null && Math.abs(latest - usual) >= 1 && latest < usual === low ? amount(Math.abs(latest - usual)) : undefined;
  if (id === "sleep") {
    const duration = durationText(latest, lang);
    if (low) return gap === undefined ? t(lang, "alert.sleepLow", { duration }) : t(lang, "alert.sleepLowGap", { duration, gap });
    return gap === undefined ? t(lang, "alert.sleepHigh", { duration }) : t(lang, "alert.sleepHighGap", { duration, gap });
  }
  const values = { name: t(lang, CATALOG[id].name), value: amount(latest) };
  if (low) return gap === undefined ? t(lang, "alert.low", values) : t(lang, "alert.lowGap", { ...values, gap });
  return gap === undefined ? t(lang, "alert.high", values) : t(lang, "alert.highGap", { ...values, gap });
}

/** 「45 分钟」「5 小时」「5 小时 15 分」，各语言照 messages 里的说法。 */
function durationText(minutes: number, lang: Lang): string {
  const total = Math.round(minutes);
  if (total < 60) return t(lang, "duration.minutes", { minutes: total });
  const hours = Math.floor(total / 60);
  return total % 60 ? t(lang, "duration.hoursMinutes", { hours, minutes: total % 60 }) : t(lang, "duration.hours", { hours });
}

/** 给 Sofy 看的：他现在在看哪几块、什么时候算不对劲。 */
export function describeTracked(rows: TrackedRow[]): string {
  if (!rows.length) return "他现在没在长期里看任何数。";
  return rows
    .map((row) => {
      const catalog = CATALOG[row.id as TrackableId];
      const name = catalog ? t("zh-Hans", catalog.name) : row.id;
      const rule = [row.below !== null ? `低于 ${row.below}` : "", row.above !== null ? `高于 ${row.above}` : ""].filter(Boolean).join("、");
      return rule ? `${name}（${rule}算不对劲）` : name;
    })
    .join("，");
}

/** 目录里的数叫什么，按语言（系统小字里用他说话的语言）。 */
export function trackableName(id: TrackableId, lang: Lang): string {
  return t(lang, CATALOG[id].name);
}
