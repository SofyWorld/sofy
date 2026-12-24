import type { Lang } from "@sofy/i18n/lang";
import type { Memory } from "@sofy/memory";
import { joinItems, t, type MessageId } from "../../platform/messages.ts";
import { isGoalDeadline, isGoalMinutes, isGoalTemplate, type IntroGoal } from "../goals/goal-templates.ts";
import { isRecord } from "../tools/kit.ts";

/**
 * 新用户引导页：登录后让 Sofy 先认识他。称呼和一段自我介绍、想在哪几方面变好
 *（「最近在忙什么」「希望 Sofy 怎么说话」两问已经撤了，老包还发来的 story、tone 直接忽略；
 * 「什么时候方便找他」撤了，推送时间按他的作息自己定（rhythmOf），老包还发来的 times 照旧记成一条偏好）。
 * 提交后直接写成记忆条目（他亲口说的，origin user / stated），第一句话 Sofy 就知道这些。
 * 引导页先问「你最想做成哪件事」（goal，模板 id 加截止和每天多少分钟），记成在追的事；改回问 focuses：
 * 学习、生活、工作、理财、健康、兴趣六类，新包不再发 goal，老包发来的照旧记。
 * 选项的 id 和 App 引导页（IntroFlow.swift）的选项一一对应，记忆里存的是字表里对应的说法，用他 App 界面的语言（requestLang）。
 */

export const INTRO_FOCUSES = {
  sleep: "intro.focus.sleep",
  body: "intro.focus.body",
  study: "intro.focus.study",
  work: "intro.focus.work",
  mind: "intro.focus.mind",
  money: "intro.focus.money",
  habit: "intro.focus.habit",
  people: "intro.focus.people",
  // 引导页问的是六类（和长期的文件夹同名）：study、work、money 沿用上面的，另加这三类。
  life: "intro.focus.life",
  health: "intro.focus.health",
  interest: "intro.focus.interest",
} as const satisfies Record<string, MessageId>;

export const INTRO_TIMES = {
  morning: "intro.time.morning",
  noon: "intro.time.noon",
  evening: "intro.time.evening",
  late: "intro.time.late",
} as const satisfies Record<string, MessageId>;

export interface Intro {
  name: string;
  /** 他自己写的自我介绍，可以没有。 */
  about: string | null;
  focuses: (keyof typeof INTRO_FOCUSES)[];
  times: (keyof typeof INTRO_TIMES)[];
  /** 他选的那件事；跳过了、老包没有这一问是 null。 */
  goal: IntroGoal | null;
}

const NAME_LIMIT = 16;
const ABOUT_LIMIT = 200;

function keysOf<T extends object>(table: T, value: unknown): (keyof T)[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > Object.keys(table).length) return null;
  const keys = value.filter((key): key is keyof T => typeof key === "string" && Object.hasOwn(table, key));
  return keys.length === value.length ? [...new Set(keys)] : null;
}

/** 校验 POST /me/intro 的请求体；不对返回 null。 */
export function parseIntro(raw: unknown): Intro | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const about = typeof raw.about === "string" ? raw.about.trim() : "";
  if (name.length > NAME_LIMIT || about.length > ABOUT_LIMIT) return null;
  const focuses = keysOf(INTRO_FOCUSES, raw.focuses);
  const times = keysOf(INTRO_TIMES, raw.times);
  if (!focuses || !times) return null;
  const goal = parseGoal(raw.goal);
  if (goal === undefined) return null;
  return { name, about: about || null, focuses, times, goal };
}

/** 没有这一问是 null，有但不对是 undefined。 */
function parseGoal(raw: unknown): IntroGoal | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const { template, deadline, minutes } = raw;
  if (!isGoalTemplate(template) || !isGoalDeadline(deadline) || !isGoalMinutes(minutes)) return undefined;
  return { template, deadline, minutes };
}

/** 把引导页的回答写进记忆，用他的语言。同主题的旧条目（重新走一遍引导时）被取代。 */
export function writeIntro(memory: Memory, intro: Intro, now: Date, lang: Lang): void {
  const runId = memory.runs.begin("user_edit", now);
  const entries: { kind: "fact" | "preference"; topic: string; text: string; importance: number }[] = [];
  if (intro.name) entries.push({ kind: "fact", topic: "profile.name", text: t(lang, "intro.name", { name: intro.name }), importance: 8 });
  if (intro.about) entries.push({ kind: "fact", topic: "profile.about", text: intro.about, importance: 7 });
  if (intro.focuses.length) {
    // 中文的几项里自己带逗号，项和项之间用分号；别的语言的说法里不带逗号，照常接。
    const areas = intro.focuses.map((key) => t(lang, INTRO_FOCUSES[key]));
    const joined = lang === "zh-Hans" || lang === "zh-Hant" ? areas.join("；") : joinItems(lang, areas);
    entries.push({ kind: "fact", topic: "growth.focus", text: t(lang, "intro.focuses", { areas: joined }), importance: 8 });
  }
  if (intro.times.length) {
    const when = joinItems(lang, intro.times.map((key) => t(lang, INTRO_TIMES[key])));
    entries.push({ kind: "preference", topic: "contact.time", text: t(lang, "intro.times", { when }), importance: 6 });
  }

  for (const entry of entries) {
    const input = { ...entry, confidence: "stated" as const, origin: "user" as const, sources: [] };
    const previous = memory.items.byTopic(entry.topic).find((item) => item.status === "active");
    if (previous) memory.items.supersede(runId, previous.id, input, now);
    else memory.items.add(runId, input, now);
  }
  memory.runs.finish(runId, { status: "applied", summary: `引导页记下了 ${entries.length} 条` }, now);
}
