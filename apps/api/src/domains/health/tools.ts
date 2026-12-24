import { log } from "../../platform/log.ts";
import { describeHealth, HEALTH_METRICS, parseIngestBatch, resolveEndDay, type HealthMetric, type HealthStore } from "./health.ts";
import { BETTER, CUSTOM_KINDS, customFigures, customId, formatQuantity, isCustomId, TARGET_PERIODS, TONES, type CustomDef, type CustomKind, type CustomTarget } from "./custom-metrics.ts";
import { previewOf } from "../conversation/knowledge/presenting.ts";
import { critique } from "./present-check.ts";
import { localDay } from "@sofy/memory";
import { MAX_TRACKED, TRACKABLE, trackableName, type TrackableId, type TrackedStore } from "./tracked.ts";
import { defineTool, functionTool, optionalText, TOOL_FAILED, ToolInputError, type ToolHost } from "../tools/kit.ts";

/** 健康的工具要的：通用的那些，加上健康数据和长期里看的数。SofyAgent 实现它。 */
export interface HealthToolHost extends ToolHost {
  /** 他的健康数据（手表、手机推上来的）。 */
  readonly health: HealthStore;
  /** 他在长期里看的数（睡眠、步数这些方块）。 */
  readonly tracked: TrackedStore;
  /** 改了要看的数，开着的 App 换上新的。 */
  trackedChanged(): void;
}

/**
 * 读他的健康数据：手表、手机推上来的，按天汇总好的那份（见 health.ts）。
 * 只在他连了健康数据时交给模型。
 */
export const readHealthTool = defineTool<{ metric: HealthMetric; days: number; endDate?: string }, HealthToolHost>({
  name: "read_health",
  runsOn: "server",
  definition: () =>
    functionTool(
      "read_health",
      "读他手表、手机记的健康数据：步数、睡眠、心率、HRV、运动、体重。今天到现在和昨晚的样子每轮已经在系统说明里了（「他手表最新的样子」），直接用；要看一段时间的起伏、和他平时比、某次运动的细节时才调用。用实际的数说话，只说和话题有关的，不做医学诊断。",
      {
        type: "object",
        properties: {
          metric: { type: "string", enum: [...HEALTH_METRICS], description: "overview 是最新的样子加近几天的概况；activity 步数和运动量；sleep 睡眠；heart 心率、HRV、血氧、皮肤温度；workouts 每次运动；body 体重。" },
          days: { type: "integer", minimum: 1, maximum: 90, description: "看几天，默认 7。" },
          end_date: { type: "string", description: "可选，看到哪一天为止（YYYY-MM-DD，他的本地日期），默认今天。" },
        },
        required: ["metric"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const metric = args.metric;
    if (typeof metric !== "string" || !(HEALTH_METRICS as readonly string[]).includes(metric)) throw new ToolInputError(`metric 要是 ${HEALTH_METRICS.join("、")} 之一`);
    const days = args.days === undefined ? 7 : Number(args.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new ToolInputError("days 要是 1 到 90 的整数");
    const endDate = optionalText(args, "end_date", 10);
    return { metric: metric as HealthMetric, days, ...(endDate ? { endDate } : {}) };
  },
  async run(input, { host, now }) {
    const endDay = resolveEndDay(input.endDate, now, host.timezone);
    if (!endDay) throw new ToolInputError("end_date 要是 YYYY-MM-DD");
    if (!host.health.hasData()) return "健康数据连上了，但还没收到数据。照实说，等手表同步一次再看。";
    host.note("heart.text.square", host.msg("note.readHealth"));
    return describeHealth(host.health, input.metric, endDay, input.days, now, host.timezone);
  },
});

interface DefineFields {
  name: string;
  unit: string;
  kind: CustomKind;
  better: CustomDef["better"];
  target: CustomTarget | null;
  split: boolean;
  tone: CustomDef["tone"];
  object: string | null;
  /** 第一次说起时已经连续了几天。 */
  streak?: number;
}

type TrackInput =
  | { action: "add" | "remove"; metric: string }
  | { action: "alert"; metric: string; below: number | null; above: number | null }
  | { action: "log"; metric: string; value: number; label: string | null; date: string | null }
  | { action: "clear"; metric: string; date: string | null }
  | { action: "define"; metric: string; fields: DefineFields }
  | { action: "style"; metric: string; request: string | null }
  | { action: "list" };

/** 模型和自查给的定义字段，规整成能存的样子；不对的抛 ToolInputError 交还给模型。 */
function defineFields(args: Record<string, unknown>, base?: CustomDef): DefineFields {
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T | undefined): T => {
    const value = args[key] ?? fallback;
    if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw new ToolInputError(`${key} 要是 ${allowed.join("、")} 之一`);
    return value as T;
  };
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim().slice(0, 8) : base?.name;
  if (!name) throw new ToolInputError("name 要写他自己怎么叫它，比如读书、花钱、喝水，8 个字以内");
  const unit = typeof args.unit === "string" && args.unit.trim() ? args.unit.trim().slice(0, 4) : base?.unit;
  if (!unit) throw new ToolInputError("unit 要写他怎么数它，比如页、元、杯、分、天");
  let target = base?.target ?? null;
  if (args.target === null) target = null;
  else if (args.target !== undefined) {
    const raw = args.target as Record<string, unknown>;
    const value = Number(raw?.value);
    if (!raw || typeof raw !== "object" || !Number.isFinite(value) || value <= 0) throw new ToolInputError("target.value 要是大于 0 的数");
    const per = typeof raw.per === "string" && (TARGET_PERIODS as readonly string[]).includes(raw.per) ? (raw.per as CustomTarget["per"]) : null;
    if (!per) throw new ToolInputError(`target.per 要是 ${TARGET_PERIODS.join("、")} 之一`);
    const by = typeof raw.by === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.by) ? raw.by : undefined;
    target = { value, per, ...(by ? { by } : {}) };
  }
  const object = args.object === null ? null : typeof args.object === "string" && /^[a-z]{2,16}$/.test(args.object) ? args.object : base?.object ?? null;
  const streak = args.streak === undefined ? undefined : Number(args.streak);
  if (streak !== undefined && (!Number.isInteger(streak) || streak < 0 || streak > 10_000)) throw new ToolInputError("streak 要是连续的天数");
  return {
    name,
    unit,
    kind: pick("kind", CUSTOM_KINDS, base?.kind),
    better: pick("better", BETTER, base?.better ?? "none"),
    target,
    split: typeof args.split === "boolean" ? args.split : base?.split ?? false,
    tone: pick("tone", TONES, base?.tone ?? "life"),
    object,
    ...(streak !== undefined ? { streak } : {}),
  };
}

/**
 * 改他主控台「长期」里看的数：手表记的数（睡眠、步数……），和他在对话里报的任何一个数（读了几页、花了多少、
 * 心情几分、连续打卡几天、存了多少）。他报的新数先 define 说清带着哪些信息，再 log 一笔；怎么判断要不要记、记成什么，
 * 见 knowledge/presenting.ts 的五层。新定义的数上屏前过一道自查（critique），不对的地方当场改掉。
 */
export const trackMetricTool = defineTool<TrackInput, HealthToolHost>({
  name: "track_metric",
  runsOn: "server",
  definition: () =>
    functionTool(
      "track_metric",
      "他「长期」里看的数，一个数一块。手表记的（sleep、steps、resting_heart_rate、heart_rate、active_energy、distance、floors、hrv、spo2、weight、workout）和他自己报的（花了多少、读了几页、喝了几杯、心情、存款）。\n" +
        "他说起自己的一个数（读了几页、花了多少、喝了几杯、跑了几公里），就记下来，不用问：没在看就先 define 再 log，在看的（系统提示里有 id）直接 log；一句里几个数记几笔。话里一句带过，不念数字。\n" +
        "他嫌长期里某一块不好看、信息不够（只有数字、想按名目看、想和上周比），用 style 照他的话改那一块的看法；改名、目标、提醒线用 define、alert。不要说「页面改不了」。",
      {
        type: "object",
        properties: {
          action: { type: "string", enum: ["define", "log", "clear", "add", "remove", "alert", "style", "list"], description: "define 定义他报的数；log 记一笔；clear 撤掉记错的那天；add / remove 开始、不再看手表的数；alert 多少算不对劲；style 他要某一块换个看法；list 看有哪些。" },
          metric: { type: "string", description: "手表的数用英文名；他报的数用 c_ 开头的 id，define 时起个英文短名（reading、spending）。" },
          name: { type: "string", description: "define：他怎么叫它，8 字内。" },
          unit: { type: "string", description: "define：他怎么数它（页、元、杯、天）。" },
          kind: { type: "string", enum: [...CUSTOM_KINDS], description: "define：total 一天里累加；level 打分取平均；reading 读数取最新；activity 做没做。" },
          better: { type: "string", enum: [...BETTER], description: "define：往哪边好。" },
          target: {
            type: ["object", "null"],
            description: "define：他说了目标才给，null 撤掉。per 是每天、每周、每月，或 once 到 by 那天为止。",
            properties: { value: { type: "number" }, per: { type: "string", enum: [...TARGET_PERIODS] }, by: { type: "string", description: "YYYY-MM-DD" } },
          },
          split: { type: "boolean", description: "define：一天的几笔能按名目分（午饭、打车）。" },
          tone: { type: "string", enum: [...TONES], description: "define：颜色，study 学习、sport 运动、rest 作息心情、life 其余。" },
          object: { type: ["string", "null"], description: "define：一眼认出它的东西，一个英文小写词（book、cup、coins）。" },
          streak: { type: "integer", description: "define 做没做的数：他说已经连续几天。" },
          value: { type: "number", description: "log：这一笔，按 unit 记（打卡记 1，体重公斤）。" },
          label: { type: "string", description: "log：能拆的数这一笔的名目。" },
          date: { type: "string", description: "log、clear：哪天，YYYY-MM-DD，默认今天。" },
          below: { type: "number", description: "alert：低于多少不对劲（睡眠按分钟）。" },
          above: { type: "number", description: "alert：高于多少不对劲；两个都不给是不提醒。" },
          request: { type: ["string", "null"], description: "style：他要看什么、怎么比，照他的意思写，80 字内，之前的要求还算数就一起写；null 恢复默认。" },
        },
        required: ["action"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const action = args.action;
    if (action === "list") return { action };
    if (typeof action !== "string" || !["define", "log", "clear", "add", "remove", "alert", "style"].includes(action)) throw new ToolInputError("action 要是 define、log、clear、add、remove、alert、style、list 之一");
    const raw = typeof args.metric === "string" ? args.metric.trim() : "";
    if (!raw) throw new ToolInputError("metric 要给");
    const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : null;
    if (action === "define") {
      if ((TRACKABLE as readonly string[]).includes(raw)) throw new ToolInputError(`${raw} 是手表的数，用 add，不用 define`);
      const metric = customId(raw);
      if (!metric) throw new ToolInputError("metric 要是一个英文短名，比如 reading");
      return { action, metric, fields: defineFields(args) };
    }
    const metric = (TRACKABLE as readonly string[]).includes(raw) ? raw : customId(raw);
    if (!metric) throw new ToolInputError("metric 不认识");
    if (action === "log") {
      const value = Number(args.value);
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) throw new ToolInputError("value 要是一个数");
      const label = typeof args.label === "string" && args.label.trim() ? args.label.trim().slice(0, 8) : null;
      return { action, metric, value, label, date };
    }
    if (action === "clear") return { action, metric, date };
    if (action === "style") {
      const request = typeof args.request === "string" && args.request.trim() ? args.request.trim().slice(0, 80) : null;
      if (args.request !== null && request === null) throw new ToolInputError("style 要给 request（他想要的样子），恢复默认给 null");
      return { action, metric, request };
    }
    if (action !== "alert") return { action: action as "add" | "remove", metric };
    const bound = (key: "below" | "above") => {
      const value = args[key];
      if (value === undefined || value === null) return null;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new ToolInputError(`${key} 要是不小于 0 的数`);
      return value;
    };
    return { action, metric, below: bound("below"), above: bound("above") };
  },
  async run(input, { host, now, turn }) {
    const today = localDay(now, host.timezone);
    const tracked = host.tracked;
    if (input.action === "list") return `他在长期里看的：${tracked.describe(host.health, today)}。`;
    const custom = isCustomId(input.metric) ? tracked.custom.get(input.metric) : undefined;
    if (isCustomId(input.metric) && !custom && input.action !== "define") {
      throw new ToolInputError(`还没有 ${input.metric} 这个数，先用 define 说清它带着哪些信息`);
    }
    const name = custom?.name ?? (isCustomId(input.metric) ? input.metric : trackableName(input.metric as TrackableId, host.textLang));
    const full = `${TOOL_FAILED}长期里最多放 ${MAX_TRACKED} 块，而且都在用，先问他哪个不看了。`;
    // 对话里那行小字：一次动作只留一行，写他看得懂的结果。新定义的数不单独留一行，紧跟着的那笔记录会说
    //（"长期里放上了日语打卡"后面又跟一行"记下日语打卡 1天"）。
    let note: string | null;
    let extra = "";
    switch (input.action) {
      case "define": {
        const fields = input.fields;
        let def: CustomDef = {
          id: input.metric,
          name: fields.name,
          unit: fields.unit,
          kind: fields.kind,
          better: fields.better,
          target: fields.target,
          split: fields.split,
          tone: fields.tone,
          object: fields.object,
          ...(fields.streak !== undefined ? { seed: { streak: fields.streak, day: today } } : custom?.seed ? { seed: custom.seed } : {}),
          createdAt: custom?.createdAt ?? now.toISOString(),
        };
        // 上屏前自查：按信息推出它的样子，交给便宜模型挑毛病，不对就当场改。
        const lineFor = (candidate: CustomDef) => customFigures(candidate, [], [], today, "zh-Hans").line;
        const review = await critique(host.env, turn.said ?? "", def, previewOf(def, lineFor(def)));
        if (!review.ok) {
          try {
            const fixed = defineFields({ ...review.fix }, def);
            def = { ...def, ...fixed, ...(def.seed ? { seed: def.seed } : {}) };
            extra = `自查改了一处：${review.why}。`;
            log.info("health.presentation_fixed", { metric: def.id, fixed: Object.keys(review.fix) });
          } catch (error) {
            log.warn("present.fix_ignored", { metric: def.id }, error);
          }
        }
        tracked.custom.put(def);
        if (!tracked.add(host.health, today, def.id)) return full;
        // 说起时已经连续了几天：今天也算做了。
        const seeded = fields.streak !== undefined && fields.streak > 0 && def.kind === "activity";
        if (seeded) tracked.custom.replaceDay(def.id, today, 1, now);
        note = custom
          ? host.msg("note.trackedEdited", { name: def.name })
          : seeded ? host.msg("note.trackedSeeded", { name: def.name, days: fields.streak ?? 0 }) : null;
        extra += `\n上屏后：\n${previewOf(def, lineFor(def))}`;
        break;
      }
      case "log": {
        const day = input.date ?? today;
        if (day > today) throw new ToolInputError("不能记以后的日子");
        if (custom) {
          const alreadyDone = custom.kind === "activity" && tracked.custom.entries(custom.id, day, day).some((entry) => entry.value > 0);
          if (custom.kind === "reading") tracked.custom.replaceDay(custom.id, day, input.value, now);
          else if (custom.kind === "activity") tracked.custom.replaceDay(custom.id, day, input.value > 0 ? input.value : 0, now);
          else tracked.custom.log(custom.id, day, input.value, custom.split ? input.label : null, now);
          if (!tracked.add(host.health, today, custom.id)) return full;
          note = alreadyDone
            ? null
            : custom.kind === "activity"
              ? host.msg("note.trackedDoneToday", { name: custom.name })
              : host.msg("note.trackedLogged", { name: custom.name, value: formatQuantity(input.value, custom.unit, host.textLang) });
        } else {
          if (input.metric !== "weight") throw new ToolInputError("手表的数手表会记，只有体重能报");
          if (input.value < 20 || input.value > 400) throw new ToolInputError("value 要是 20 到 400 之间的公斤数");
          // 他在对话里报的体重，和手表推的一样进 health_samples，来源记成 chat。
          const { batch, rejected } = parseIngestBatch({ source: "chat", samples: [{ type: "weight", start: now.toISOString(), value: input.value, unit: "kg" }] }, now);
          host.health.ingest(batch, rejected, host.timezone, now);
          tracked.add(host.health, today, "weight");
          note = host.msg("note.weightLogged", { value: input.value });
        }
        break;
      }
      case "clear": {
        if (!custom) throw new ToolInputError("只能撤他自己报的数");
        const removed = tracked.custom.clearDay(custom.id, input.date ?? today);
        if (!removed) return `那天本来就没记${custom.name}。`;
        note = host.msg("note.trackedCleared", { name: custom.name });
        break;
      }
      case "add":
        if (!tracked.add(host.health, today, input.metric)) return full;
        note = host.msg("note.trackedAdded", { name });
        break;
      case "remove":
        if (!tracked.remove(host.health, today, input.metric)) return `他本来就没在看${name}。`;
        note = host.msg("note.trackedRemoved", { name });
        break;
      case "alert":
        if (!tracked.setAlert(host.health, today, input.metric, input.below, input.above)) return full;
        note = host.msg("note.trackedAlert", { name });
        break;
      case "style":
        // 没在看的先加上：他要的是看得见的那一块。
        if (!tracked.add(host.health, today, input.metric)) return full;
        tracked.setRequest(input.metric, input.request);
        note = host.msg(input.request ? "note.trackedStyled" : "note.trackedUnstyled", { name });
        extra = "长期里这一块过一会儿就换成新的样子。";
        break;
    }
    host.trackedChanged();
    if (note) host.note("chart.bar", note);
    // 真记下了：Sofy 嘴上说"记上了"不算空口（见 sofy-agent 的 claimsDone）。
    turn.acted = true;
    return `已经办好，界面上有一行小字。${extra}\n他现在在看：${tracked.describe(host.health, today)}。话里不用再提记没记、放没放，也别用「记上了」开头，直接接他说的那件事。`;
  },
});
