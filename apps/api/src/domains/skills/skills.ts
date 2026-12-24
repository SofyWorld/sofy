import type { Lang } from "@sofy/i18n/lang";
import { defineMigrations, type Sql } from "@sofy/sql";
import type { SkillView } from "@sofy/protocol";
import { t, type MessageId } from "../../platform/messages.ts";
import { describeRepeat, parseRepeat, repeatText, type Repeat } from "./repeat.ts";
import { applyTemplate, SKILL_TEMPLATES, templateIndex } from "./skill-templates.ts";
import { capitalizeFirst, formatLocalISO, formatWhen } from "../../platform/time.ts";
import { defineTool, displayWidth, functionTool, ToolInputError, type Tool } from "../tools/kit.ts";

/**
 * 他自己的技能：一件事的固定做法，三格——叫什么、什么时候用、怎么做。
 * 在工具页新建、改、开关，或者跟 Sofy 说「以后我说周报就这样做」，Sofy 用 save_skill 存下。
 * 开着的技能只把名字和什么时候用写进 use_skill 的说明，对上了 Sofy 再取全文照做，技能多了也不撑大提示词。
 *
 * 用户要的功能 Sofy 没有时，不等开发者一个个加，让她当场给他拼一个专属技能。所以技能多了三样本事：
 * 一个小账本（skill_note 记一笔一笔的流水），到点自己跑（schedule，规则见 repeat.ts），跑完留下结果（工具页看得到）。
 * 到点只说一句话的（say，比如每个工作日提醒点咖啡）原样发出去、不调模型；别的交给回话那一轮照做法办一次，
 * 没什么要说的就不出声。每天重复的提醒就是这种技能，不另做一套。
 * 存在他自己账号的 SofyAgent SQLite 里。
 */

/** 长短按 displayWidth 算：汉字算 1，字母、数字算半个，英文的技能名也能写到二十来个字母。 */
export const SKILL_LIMITS = { name: 12, when: 60, steps: 800, count: 24, say: 60, scheduled: 5 } as const;
/** 写进工具说明的技能最多几个，按最近改过的排。 */
const LISTED = 8;
/** 账本：一笔多长、结构化的数据多大、每个技能留几笔。 */
const NOTE_LIMITS = { text: 120, data: 400, kept: 200 } as const;
/** 到点照做法办一次（要调模型的）每人一天最多几次。 */
export const SKILL_RUNS_PER_DAY = 12;

export interface Skill {
  id: string;
  name: string;
  when: string;
  steps: string;
  enabled: boolean;
  /** 到点自己跑。 */
  schedule?: Repeat;
  /** 到点原样发给他的一句话，不调模型。 */
  say?: string;
  updatedAt: string;
}

export interface SkillNote {
  id: number;
  at: string;
  text: string;
  data?: unknown;
}

/** said 说了话，quiet 照做法办了但没打扰他，failed 没办成，skipped 没去办（到了今天的次数、花到软上限）。 */
export type SkillRunOutcome = "said" | "quiet" | "failed" | "skipped";

export interface SkillRun {
  at: string;
  outcome: SkillRunOutcome;
  summary: string;
}

interface SkillRow {
  id: string;
  name: string;
  when_to_use: string;
  steps: string;
  enabled: number;
  schedule: string | null;
  say: string | null;
  updated_at: string;
}

/** 他的技能：做法、记的笔记、每次跑的结果。 */
export const SKILL_MIGRATIONS = defineMigrations("skills", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS user_skills (id TEXT PRIMARY KEY, name TEXT NOT NULL, when_to_use TEXT NOT NULL, steps TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
      // 两列：到点自己跑的规则（Repeat 的 JSON）和到点原样说的那句话；从哪个模板建的（skill-templates.ts）。
      // 老实例上可能已经补过，先看在不在。
      const columns = new Set(sql<{ name: string }>`SELECT name FROM pragma_table_info('user_skills')`.map((column) => column.name));
      if (!columns.has("schedule")) sql`ALTER TABLE user_skills ADD COLUMN schedule TEXT`;
      if (!columns.has("say")) sql`ALTER TABLE user_skills ADD COLUMN say TEXT`;
      if (!columns.has("template")) sql`ALTER TABLE user_skills ADD COLUMN template TEXT`;
      sql`CREATE TABLE IF NOT EXISTS skill_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, skill_id TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL, data TEXT)`;
      sql`CREATE INDEX IF NOT EXISTS skill_notes_by_skill ON skill_notes (skill_id, id)`;
      sql`CREATE TABLE IF NOT EXISTS skill_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, skill_id TEXT NOT NULL, at TEXT NOT NULL, outcome TEXT NOT NULL, summary TEXT NOT NULL, model INTEGER NOT NULL DEFAULT 0)`;
      sql`CREATE INDEX IF NOT EXISTS skill_runs_by_skill ON skill_runs (skill_id, id)`;
    },
  },
]);

export class SkillStore {
  readonly #sql: Sql;

  /** 表由 SKILL_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  list(): Skill[] {
    return this.#sql<SkillRow>`SELECT * FROM user_skills ORDER BY updated_at DESC`.map(fromRow);
  }

  /** 他建过的技能用过哪些模板。 */
  usedTemplates(): Set<string> {
    return new Set(this.#sql<{ template: string }>`SELECT DISTINCT template FROM user_skills WHERE template IS NOT NULL`.map((row) => row.template));
  }

  get(id: string): Skill | undefined {
    const [row] = this.#sql<SkillRow>`SELECT * FROM user_skills WHERE id = ${id}`;
    return row ? fromRow(row) : undefined;
  }

  /**
   * 新建或改一个技能。没给 id、或者给的 id 不存在时，同名的那个就地改，免得同一件事两个技能。
   * schedule、say 没给（undefined）就保留原来的，给 null 是去掉：工具页只改三格时不会把定时弄丢。
   */
  save(input: { id?: string; name: string; when: string; steps: string; enabled?: boolean; schedule?: Repeat | null; say?: string | null; template?: string }, now: Date): Skill {
    const name = clean(input.name, FIELDS.name, SKILL_LIMITS.name);
    const when = clean(input.when, FIELDS.when, SKILL_LIMITS.when);
    const steps = clean(input.steps, FIELDS.steps, SKILL_LIMITS.steps, true);
    const skills = this.list();
    const existing = skills.find((skill) => skill.id === input.id) ?? skills.find((skill) => skill.name === name);
    if (!existing && skills.length >= SKILL_LIMITS.count) {
      throw new ToolInputError(`技能最多 ${SKILL_LIMITS.count} 个，先删掉一个不用的`, (lang) => t(lang, "skill.error.tooMany", { max: SKILL_LIMITS.count }));
    }
    const id = existing?.id ?? `s-${crypto.randomUUID().slice(0, 8)}`;
    const enabled = input.enabled ?? existing?.enabled ?? true;
    const schedule = input.schedule === undefined ? existing?.schedule : (input.schedule ?? undefined);
    const say = input.say === undefined ? existing?.say : input.say === null ? undefined : clean(input.say, FIELDS.say, SKILL_LIMITS.say);
    if (say && !schedule) throw new ToolInputError("到点说的话要和到点的时间（schedule）一起给");
    const scheduledOthers = skills.filter((skill) => skill.id !== id && skill.enabled && skill.schedule).length;
    if (schedule && enabled && scheduledOthers >= SKILL_LIMITS.scheduled) {
      throw new ToolInputError(`到点自己跑的技能最多开着 ${SKILL_LIMITS.scheduled} 个，先问他哪个可以先不用`, (lang) => t(lang, "skill.error.tooManyScheduled", { max: SKILL_LIMITS.scheduled }));
    }
    const stamp = now.toISOString();
    this.#sql`INSERT INTO user_skills (id, name, when_to_use, steps, enabled, schedule, say, template, created_at, updated_at) VALUES (${id}, ${name}, ${when}, ${steps}, ${enabled ? 1 : 0}, ${schedule ? JSON.stringify(schedule) : null}, ${say ?? null}, ${input.template ?? null}, ${stamp}, ${stamp})
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, when_to_use = excluded.when_to_use, steps = excluded.steps, enabled = excluded.enabled, schedule = excluded.schedule, say = excluded.say, template = COALESCE(excluded.template, user_skills.template), updated_at = excluded.updated_at`;
    return { id, name, when, steps, enabled, ...(schedule ? { schedule } : {}), ...(say ? { say } : {}), updatedAt: stamp };
  }

  setEnabled(id: string, enabled: boolean, now: Date): void {
    const skill = this.get(id);
    if (enabled && skill?.schedule && this.list().filter((other) => other.id !== id && other.enabled && other.schedule).length >= SKILL_LIMITS.scheduled) {
      throw new ToolInputError(`到点自己跑的技能最多开着 ${SKILL_LIMITS.scheduled} 个，先关掉一个`, (lang) => t(lang, "skill.error.tooManyScheduled", { max: SKILL_LIMITS.scheduled }));
    }
    this.#sql`UPDATE user_skills SET enabled = ${enabled ? 1 : 0}, updated_at = ${now.toISOString()} WHERE id = ${id}`;
  }

  remove(id: string): void {
    this.#sql`DELETE FROM user_skills WHERE id = ${id}`;
    this.#sql`DELETE FROM skill_notes WHERE skill_id = ${id}`;
    this.#sql`DELETE FROM skill_runs WHERE skill_id = ${id}`;
  }

  /** 账本里记一笔，只留最新的 NOTE_LIMITS.kept 笔。 */
  addNote(skillId: string, text: string, data: unknown, now: Date): SkillNote {
    const line = clean(text, FIELDS.note, NOTE_LIMITS.text);
    const json = data === undefined || data === null ? null : JSON.stringify(data);
    if (json && json.length > NOTE_LIMITS.data) throw new ToolInputError(`data 太大了，不超过 ${NOTE_LIMITS.data} 个字符，只留以后要算的几个字段`);
    const at = now.toISOString();
    const [row] = this.#sql<{ id: number }>`INSERT INTO skill_notes (skill_id, at, text, data) VALUES (${skillId}, ${at}, ${line}, ${json}) RETURNING id`;
    this.#sql`DELETE FROM skill_notes WHERE skill_id = ${skillId} AND id NOT IN (SELECT id FROM skill_notes WHERE skill_id = ${skillId} ORDER BY id DESC LIMIT ${NOTE_LIMITS.kept})`;
    return { id: row?.id ?? 0, at, text: line, ...(json ? { data } : {}) };
  }

  /** 最新的在前。 */
  notes(skillId: string, limit: number): SkillNote[] {
    return this.#sql<{ id: number; at: string; text: string; data: string | null }>`SELECT id, at, text, data FROM skill_notes WHERE skill_id = ${skillId} ORDER BY id DESC LIMIT ${limit}`.map((row) => ({
      id: row.id,
      at: row.at,
      text: row.text,
      ...(row.data ? { data: JSON.parse(row.data) as unknown } : {}),
    }));
  }

  removeNote(skillId: string, noteId: number): void {
    this.#sql`DELETE FROM skill_notes WHERE skill_id = ${skillId} AND id = ${noteId}`;
  }

  /** 记一次自己跑的结果。model：这次调了模型（照做法办的），算进每天的次数。 */
  recordRun(skillId: string, outcome: SkillRunOutcome, summary: string, model: boolean, now: Date): void {
    this.#sql`INSERT INTO skill_runs (skill_id, at, outcome, summary, model) VALUES (${skillId}, ${now.toISOString()}, ${outcome}, ${[...summary].slice(0, 200).join("")}, ${model ? 1 : 0})`;
    this.#sql`DELETE FROM skill_runs WHERE skill_id = ${skillId} AND id NOT IN (SELECT id FROM skill_runs WHERE skill_id = ${skillId} ORDER BY id DESC LIMIT 30)`;
  }

  lastRun(skillId: string): SkillRun | undefined {
    const [row] = this.#sql<SkillRun>`SELECT at, outcome, summary FROM skill_runs WHERE skill_id = ${skillId} ORDER BY id DESC LIMIT 1`;
    return row ? { at: row.at, outcome: row.outcome, summary: row.summary } : undefined;
  }

  /** 技能一共替他做成了几次：说给他听的（said）和悄悄做完的（quiet），失败、跳过的不算。 */
  doneRuns(): number {
    const [row] = this.#sql<{ count: number }>`SELECT COUNT(*) AS count FROM skill_runs WHERE outcome IN ('said', 'quiet')`;
    return row?.count ?? 0;
  }

  /** since 以后调过模型的次数（所有技能加起来）。 */
  modelRunsSince(since: Date): number {
    const [row] = this.#sql<{ count: number }>`SELECT COUNT(*) AS count FROM skill_runs WHERE at >= ${since.toISOString()} AND model = 1`;
    return row?.count ?? 0;
  }
}

/** 别的领域只看有哪些技能。 */
export type SkillList = Pick<SkillStore, "list">;

function fromRow(row: SkillRow): Skill {
  return {
    id: row.id,
    name: row.name,
    when: row.when_to_use,
    steps: row.steps,
    enabled: row.enabled === 1,
    ...(row.schedule ? { schedule: JSON.parse(row.schedule) as Repeat } : {}),
    ...(row.say ? { say: row.say } : {}),
    updatedAt: row.updated_at,
  };
}

/** 技能的几格，报错时说是哪一格：给模型看的中文名；工具页上也有的那几格，给他看的按他的语言。 */
const FIELDS = {
  name: { zh: "名字", id: "skill.field.name" },
  when: { zh: "什么时候用", id: "skill.field.when" },
  steps: { zh: "怎么做", id: "skill.field.steps" },
  say: { zh: "到点说的话" },
  note: { zh: "这一笔" },
} satisfies Record<string, { zh: string; id?: MessageId }>;

/** 去掉首尾空白；正文保留换行，其余压成一行。空的、太长的都不收。 */
function clean(value: string, field: { zh: string; id?: MessageId }, max: number, multiline = false): string {
  const text = multiline ? value.trim().replace(/\n{3,}/g, "\n\n") : value.trim().replace(/\s+/g, " ");
  const id = field.id;
  if (!text) throw new ToolInputError(`${field.zh}不能空着`, id && ((lang) => t(lang, "skill.error.empty", { field: t(lang, id) })));
  if (displayWidth(text) > max) throw new ToolInputError(`${field.zh}太长了，不超过 ${max} 个字（字母、数字算半个）`, id && ((lang) => t(lang, "skill.error.tooLong", { field: t(lang, id) })));
  return text;
}

/**
 * 工具页上的一个技能。nextAt：下一次自己跑的时间（排着的定时任务里取，跳过一次时和按规则算的不一样）。
 * locale：多久一次那句话用的语言和格式，跟着系统小字（textLang）。
 */
export function skillView(skill: Skill, store: SkillStore, nextAt: Date | undefined, locale: string): SkillView {
  const lastRun = store.lastRun(skill.id);
  return {
    id: skill.id,
    name: skill.name,
    when: skill.when,
    steps: skill.steps,
    enabled: skill.enabled,
    ...(skill.schedule ? { schedule: capitalizeFirst(repeatText(skill.schedule, locale), locale) } : {}),
    ...(skill.say ? { say: skill.say } : {}),
    ...(nextAt ? { nextAt: nextAt.toISOString() } : {}),
    ...(lastRun ? { lastRun } : {}),
    notes: store.notes(skill.id, 30).map((note) => ({ id: note.id, at: note.at, text: note.text })),
  };
}

/** 一个技能写给模型看的一行：名字、什么时候用、到点自己跑的时间。 */
export function skillLine(skill: Skill): string {
  return `- ${skill.name}：${skill.when}${skill.schedule ? `（${describeRepeat(skill.schedule)} 自己跑${skill.say ? `，原样说「${skill.say}」` : ""}）` : ""}${skill.enabled ? "" : "（先不用）"}`;
}

/** 账本给模型看：最新的在前，带本地日期时间。 */
export function describeNotes(notes: SkillNote[], timezone: string): string {
  if (notes.length === 0) return "账本里还没记过。";
  return `账本最近记的（新的在前）：\n${notes.map((note) => `- ${formatLocalISO(new Date(note.at), timezone).replace("T", " ")} ${note.text}${note.data === undefined ? "" : ` ${JSON.stringify(note.data)}`}`).join("\n")}`;
}

/** 到点照做法办一次时交给回话那一轮的说明。 */
export function skillRunReason(skill: Skill, store: SkillStore, timezone: string): string {
  const last = store.lastRun(skill.id);
  const lastLine = last ? `上次自己跑是 ${formatLocalISO(new Date(last.at), timezone).replace("T", " ")}：${last.summary}` : "这是第一次自己跑。";
  return `你替他建的技能「${skill.name}」到点了（${skill.schedule ? describeRepeat(skill.schedule) : ""}）。照它的做法办一次：
${skill.steps}

${describeNotes(store.notes(skill.id, 15), timezone)}
${lastLine}

要查就查，要记就用 skill_note 记进账本。办完有他该知道的，就说一两句具体的（发生了什么、数是多少、要他做什么）；照做法这次不用打扰他（没过线、没有新东西、和上次一样），就调 stay_quiet，什么都不说。`;
}

/**
 * 技能自己跑的那一轮才给：照做法这次不用打扰他时调它。只靠「没话说就别说」，flash 多半还是会开口报一句「都没跌」
 * 调一个工具比空着不说可靠。
 */
export const stayQuietTool = defineTool<{ why: string }>({
  name: "stay_quiet",
  runsOn: "server",
  definition: () =>
    functionTool("stay_quiet", "照技能的做法，这次不用打扰他（没过线、没有新东西、和上次一样）时调用它，然后什么都不说。他该知道的时候别调。", {
      type: "object",
      properties: { why: { type: "string", description: "一句话，这次看到了什么、为什么不打扰他，会记在技能的「上次」里，比如「三只都没跌超 2%，最多的白酒跌 0.8%」。不超过 60 字" } },
      required: ["why"],
      additionalProperties: false,
    }),
  parse: (args) => {
    if (typeof args.why !== "string" || !args.why.trim()) throw new ToolInputError("why 要写一句");
    return { why: [...args.why.trim()].slice(0, 60).join("") };
  },
  async run({ why }, { turn }) {
    turn.quiet = why;
    return "好，这次不说话，什么都不用回。";
  },
});

export interface SkillHooks {
  /** 技能新建、改了、开关、删了、记了一笔：重排它到点自己跑的时间，刷新工具页和近期。返回下一次自己跑的时间。skipNext：跳过最近的那一次。 */
  changed(id: string, options?: { skipNext?: boolean }): Promise<Date | null>;
}

type PauseAction = "pause" | "resume" | "remove" | "skip_next";

/**
 * 这一轮给模型的技能工具：save_skill 建或改；use_skill 的说明里列着开着的技能，对上了取全文；
 * skill_note 往账本里记一笔；pause_skill 先不用、接着用、删掉、跳过下一次。
 * lang 是他说话的语言：按模板建的技能（什么时候用、怎么做、到点那句话）用它写，他在技能页上看得懂。
 */
export function skillTools(store: SkillStore, hooks: SkillHooks, lang: Lang): Tool[] {
  const all = store.list();
  const enabled = all.filter((skill) => skill.enabled);
  const listed = enabled.slice(0, LISTED);
  const tools: Tool[] = [
    defineTool<{ name: string; when: string; steps: string; schedule?: Repeat | null; say?: string | null; template?: string }>({
      name: "save_skill",
      runsOn: "server",
      definition: () =>
        functionTool(
          "save_skill",
          `给他建或改一个技能：一件事的固定做法，可以带一个小账本，可以到点自己跑。他说以后某类事照一个做法办，或者他要的事要持续做、你手上又没有现成的办法，就建一个，替他定好默认，建完说一句什么时候会动。一次性的要求、偏好（交给 remember）、在追的事（track_goal）、长期的数（track_metric）不用它。
对得上模板就给 template 加 params，只填他的那几样；对不上才自己写 when 和 steps。模板：${templateIndex()}。`,
          {
            type: "object",
            properties: {
              name: { type: "string", description: `他怎么叫这件事，${SKILL_LIMITS.name} 字内。` },
              when: { type: "string", description: `什么时候用，一句话，${SKILL_LIMITS.when} 字内。` },
              steps: { type: "string", description: `怎么做，可以分几行，${SKILL_LIMITS.steps} 字内。他说的照写，不加步骤；你拼的写清用哪些工具、什么情况才告诉他。` },
              schedule: {
                type: ["object", "null"],
                description: "到点自己跑的时间（他的时区），null 去掉。工作日按他那里的法定工作日算。",
                properties: {
                  every: { type: "string", enum: ["day", "weekday", "week", "month"], description: "day 每天，weekday 每个工作日，week 每周几，month 每月几号" },
                  days: { type: "array", items: { type: "integer" }, description: "every 是 week 时：周几，1 周一到 7 周日" },
                  date: { type: "integer", description: "every 是 month 时：几号" },
                  time: { type: "string", description: "钟点 HH:mm" },
                },
                required: ["every", "time"],
              },
              say: { type: ["string", "null"], description: `到点只提醒一句的，写那句话（你的口吻，${SKILL_LIMITS.say} 字内），原样发出；要查、要判断的不给，到点照 steps 办。` },
              template: { type: "string", enum: SKILL_TEMPLATES.map((template) => template.id), description: "可选，用哪个模板" },
              params: { type: "object", description: "用模板时它要的参数，键名见上面模板后面写的" },
            },
            required: ["name"],
            additionalProperties: false,
          },
        ),
      parse: (args) => {
        const { name } = args;
        if (typeof name !== "string") throw new ToolInputError("name 要是文字");
        const when = typeof args.when === "string" ? args.when : undefined;
        const steps = typeof args.steps === "string" ? args.steps : undefined;
        const schedule = args.schedule === undefined ? undefined : args.schedule === null ? null : parseRepeat(args.schedule);
        if (args.say !== undefined && args.say !== null && typeof args.say !== "string") throw new ToolInputError("say 要是文字");
        const say = args.say as string | null | undefined;
        if (typeof args.template === "string" && args.template) {
          // 模板写好了做法和默认时间；他这次另外说的（模型给了的）优先。「什么时候用」太长就按名字写。
          const filled = applyTemplate(args.template, args.params, { ...(when !== undefined ? { when } : {}), ...(steps !== undefined ? { steps } : {}), ...(schedule !== undefined ? { schedule } : {}), ...(say !== undefined ? { say } : {}) }, lang);
          const fittedWhen = displayWidth(filled.when) > SKILL_LIMITS.when ? t(lang, "skill.whenNamed", { name: name.trim() }) : filled.when;
          return { name, when: fittedWhen, steps: filled.steps, schedule: filled.schedule, ...(filled.say ? { say: filled.say } : {}), template: args.template };
        }
        if (when === undefined || steps === undefined) throw new ToolInputError("不用模板时 when、steps 都要写");
        return { name, when, steps, ...(schedule !== undefined ? { schedule } : {}), ...(say !== undefined ? { say } : {}) };
      },
      async run(input, { host, now, turn }) {
        const skill = store.save(input, now);
        const next = await hooks.changed(skill.id);
        const when = next ? formatWhen(next, now, host.timezone, host.noteLocale) : undefined;
        host.note("wand.and.stars", skill.schedule ? host.msg("note.skillSavedScheduled", { name: skill.name, schedule: repeatText(skill.schedule, host.noteLocale) }) : host.msg("note.skillSaved", { name: skill.name }));
        turn.acted = true;
        const schedule = skill.schedule ? `${describeRepeat(skill.schedule)} 会自己跑一次${skill.say ? "，原样发那句话" : "，到时你照做法办"}${when ? `，下一次是${when}` : ""}。` : "";
        return `存好了，技能「${skill.name}」。${schedule}界面上已经有一行小字，你说一句建好了、什么时候会动就行，不用把做法念一遍。`;
      },
    }),
  ];
  if (listed.length) {
    tools.push(
      defineTool<{ name: string }>({
        name: "use_skill",
        runsOn: "server",
        definition: () =>
          functionTool(
            "use_skill",
            `他的技能（做某件事的固定做法）。这句话对上了哪个技能的「什么时候用」，先用它取出全文和账本，再照着做；他这次另外说的要求优先。对不上就别调。他的技能：\n${listed.map(skillLine).join("\n")}`,
            {
              type: "object",
              properties: { name: { type: "string", enum: listed.map((skill) => skill.name) } },
              required: ["name"],
              additionalProperties: false,
            },
          ),
        parse: (args) => {
          const name = args.name;
          if (typeof name !== "string" || !listed.some((skill) => skill.name === name)) throw new ToolInputError(`没有叫「${String(name)}」的技能`);
          return { name };
        },
        async run({ name }, { host }) {
          const skill = listed.find((candidate) => candidate.name === name)!;
          return `技能「${skill.name}」（${skill.when}${skill.schedule ? `，${describeRepeat(skill.schedule)} 自己跑` : ""}）的做法，照着做：\n${skill.steps}\n\n${describeNotes(store.notes(skill.id, 15), host.timezone)}`;
        },
      }),
    );
  }
  // 记一笔一直给：没有技能的人这一轮建了第一个，也要能当场记上。
  tools.push(
    defineTool<{ name: string; text: string; data?: unknown }>({
      name: "skill_note",
      runsOn: "server",
      definition: () =>
        functionTool(
          "skill_note",
          "往一个技能的账本里记一笔：这件事的流水，比如猫今天吃了半碗、吐了一次，面种喂了 1:1:1、涨到两倍，基金今天跌了 2.3%。以后照做法办、他问起时都看得到。想在长期里看走势的数（体重、花了多少）用 track_metric，不用记两遍。",
          {
            type: "object",
            properties: {
              name: { type: "string", description: `哪个技能，技能名，这一轮刚建的也行。${enabled.length ? `现有的：${enabled.map((skill) => skill.name).join("、")}` : ""}` },
              text: { type: "string", description: `这一笔，一句话，像记在本子上的，不超过 ${NOTE_LIMITS.text} 字` },
              data: { type: "object", description: "可选，以后要拿来算、要比的几个字段，比如 {\"food\":\"半碗\",\"vomit\":1}。字段名自己起，同一个技能前后用同一套。" },
            },
            required: ["name", "text"],
            additionalProperties: false,
          },
        ),
      parse: (args) => {
        if (typeof args.name !== "string") throw new ToolInputError("name 要是技能名");
        if (typeof args.text !== "string") throw new ToolInputError("text 要是文字");
        if (args.data !== undefined && args.data !== null && (typeof args.data !== "object" || Array.isArray(args.data))) throw new ToolInputError("data 要是一个对象");
        return { name: args.name.trim(), text: args.text, ...(args.data !== undefined && args.data !== null ? { data: args.data } : {}) };
      },
      async run(input, { host, now, turn }) {
        // 现查：这一轮刚用 save_skill 建的也认（猫的技能建好了这一笔却记不进去）。
        const skill = store.list().find((candidate) => candidate.enabled && candidate.name === input.name);
        if (!skill) throw new ToolInputError(`没有开着的、叫「${input.name}」的技能`);
        // 小字只说记进了哪个技能，一行；记的内容不进小字。
        store.addNote(skill.id, input.text, input.data, now);
        host.note("square.and.pencil", host.msg("note.skillNote", { name: skill.name }));
        turn.acted = true;
        await hooks.changed(skill.id);
        return "记好了。界面上已经有一行小字，不用再说记下了。";
      },
    }),
  );
  if (all.length) {
    tools.push(
      defineTool<{ name: string; action: PauseAction }>({
        name: "pause_skill",
        runsOn: "server",
        definition: () =>
          functionTool(
            "pause_skill",
            "他说某个技能先不用、又要用、不要了，或者下一次跳过（「今天不用提醒我点咖啡」）。pause 先不用（账本留着），resume 接着用，remove 删掉（账本一起删，他明说不要了才用），skip_next 只跳过最近一次自己跑。",
            {
              type: "object",
              properties: {
                name: { type: "string", enum: all.map((skill) => skill.name) },
                action: { type: "string", enum: ["pause", "resume", "remove", "skip_next"] },
              },
              required: ["name", "action"],
              additionalProperties: false,
            },
          ),
        parse: (args) => {
          const skill = all.find((candidate) => candidate.name === args.name);
          if (!skill) throw new ToolInputError(`没有叫「${String(args.name)}」的技能`);
          if (typeof args.action !== "string" || !["pause", "resume", "remove", "skip_next"].includes(args.action)) throw new ToolInputError("action 要是 pause、resume、remove、skip_next 之一");
          return { name: skill.name, action: args.action as PauseAction };
        },
        async run({ name, action }, { host, now, turn }) {
          const skill = all.find((candidate) => candidate.name === name)!;
          turn.acted = true;
          switch (action) {
            case "pause":
              store.setEnabled(skill.id, false, now);
              await hooks.changed(skill.id);
              host.note("pause", host.msg("note.skillPaused", { name: skill.name }));
              return "停好了，账本留着，他说要用再 resume。";
            case "resume": {
              store.setEnabled(skill.id, true, now);
              const next = await hooks.changed(skill.id);
              host.note("play", host.msg("note.skillResumed", { name: skill.name }));
              return next ? `接着用了，下一次是${formatWhen(next, now, host.timezone, host.noteLocale)}。` : "接着用了。";
            }
            case "remove":
              store.remove(skill.id);
              await hooks.changed(skill.id);
              host.note("trash", host.msg("note.skillRemoved", { name: skill.name }));
              return "删掉了。";
            case "skip_next": {
              if (!skill.schedule || !skill.enabled) throw new ToolInputError(`「${skill.name}」没有在到点自己跑`);
              const next = await hooks.changed(skill.id, { skipNext: true });
              const when = next ? formatWhen(next, now, host.timezone, host.noteLocale) : undefined;
              host.note("forward", when ? host.msg("note.skillSkippedNext", { name: skill.name, when }) : host.msg("note.skillSkippedOnce", { name: skill.name }));
              return when ? `跳过了最近那一次，下一次是${when}。` : "跳过了。";
            }
          }
        },
      }),
    );
  }
  return tools;
}
