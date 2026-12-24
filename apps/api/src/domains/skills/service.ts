import { log } from "../../platform/log.ts";
import type { RemoveSkillMessage, ServerMessage, SetSkillMessage } from "@sofy/protocol";
import type { SkillRunPayload } from "../kernel/types.ts";
import { nextOccurrence, repeatText } from "./repeat.ts";
import { starterViews } from "./skill-templates.ts";
import { SKILL_RUNS_PER_DAY, skillRunReason, SkillStore, skillView, type SkillRunOutcome } from "./skills.ts";
import { capitalizeFirst } from "../../platform/time.ts";
import { ToolInputError } from "../tools/kit.ts";
import type { AgentContext } from "../kernel/context.ts";

/** 到点原样说一句的技能：主控台里和提醒排在一起。 */
export interface RepeatingReminder {
  id: string;
  at: string;
  text: string;
  repeat: string;
}

type SkillsContext = Pick<AgentContext, "sql" | "clock" | "timezone" | "events" | "scheduler" | "feed" | "push" | "broadcast" | "text" | "budget" | "conversation" | "outreach" | "workCalendar">;

/**
 * 技能：他让 Sofy 学会的做法，能到点自己跑（skills.ts、repeat.ts）。
 * 这里管排下一次、到点跑一次（原样说一句的直接说，照做法办的交给回话那一轮）、跑完记结果、工具页的列表。
 * 改了技能发 skills.changed：主控台的提醒列表（里面有到点原样说的技能）跟着重发。
 */
export class SkillsService {
  readonly #context: SkillsContext;
  #store?: SkillStore;

  constructor(context: SkillsContext) {
    this.#context = context;
  }

  get store(): SkillStore {
    this.#store ??= new SkillStore(this.#context.sql);
    return this.#store;
  }

  /** 工具页的技能，带下一次自己跑的时间。 */
  async message(): Promise<Extract<ServerMessage, { type: "skills" }>> {
    const next = await this.runTimes();
    const { text } = this.#context;
    return { type: "skills", items: this.store.list().map((skill) => skillView(skill, this.store, next.get(skill.id), text.locale())), starters: starterViews(this.store.usedTemplates(), text.uiLang()) };
  }

  async broadcast(): Promise<void> {
    this.#context.broadcast(await this.message());
  }

  /** 排着的「技能到点」：技能 id → 下一次的时间。 */
  async runTimes(): Promise<Map<string, Date>> {
    const times = new Map<string, Date>();
    for (const task of await this.#context.scheduler.list()) {
      if (task.callback === "runSkill") times.set((task.payload as SkillRunPayload).skillId, new Date(task.time * 1000));
    }
    return times;
  }

  /**
   * 重排一个技能到点自己跑的时间：关着、删了、没有定时就撤掉。after 以后的下一次；skipNext 再往后跳一次。
   * 规则没变、已经排着一个更晚的（跳过过一次），改做法、记一笔时不把它拉回来。返回下一次。
   */
  async reschedule(id: string, options: { skipNext?: boolean; after?: Date } = {}): Promise<Date | null> {
    const { scheduler, timezone } = this.#context;
    const existing = (await scheduler.list()).filter((task) => task.callback === "runSkill" && (task.payload as SkillRunPayload).skillId === id);
    const skill = this.store.get(id);
    let next: Date | null = null;
    const rule = skill?.schedule ? JSON.stringify(skill.schedule) : "";
    if (skill?.enabled && skill.schedule) {
      const after = options.after ?? this.#context.clock.now();
      const calendar = skill.schedule.every === "weekday" ? await this.#context.workCalendar(after) : undefined;
      const isWorkday = calendar ? (day: string) => calendar.isWorkday(day) : undefined;
      next = nextOccurrence(skill.schedule, after, timezone(), isWorkday);
      const kept = existing.find((task) => (task.payload as SkillRunPayload).rule === rule && task.time * 1000 > after.getTime());
      if (options.skipNext) {
        const from = kept ? new Date(kept.time * 1000) : next;
        next = from ? nextOccurrence(skill.schedule, from, timezone(), isWorkday) : null;
      } else if (kept && next && kept.time * 1000 > next.getTime()) {
        next = new Date(kept.time * 1000);
      }
    }
    if (next && existing.length === 1 && existing[0]!.time * 1000 === next.getTime() && (existing[0]!.payload as SkillRunPayload).rule === rule) return next;
    for (const task of existing) await scheduler.cancel(task.id);
    if (next) await scheduler.at(next, "runSkill", { skillId: id, rule } satisfies SkillRunPayload);
    return next;
  }

  /** 技能改了（对话里、工具页上）：重排、重发工具页，再发 skills.changed（主控台跟着重发）。 */
  async changed(id: string, options: { skipNext?: boolean } = {}): Promise<Date | null> {
    const next = await this.reschedule(id, options);
    await this.broadcast();
    this.#context.events.notify("skills.changed", { id });
    return next;
  }

  /**
   * App 上改技能：删一个、存一个（名字、什么时候用、做法都给了）、开关一个。改成了重排、重发；没改成（不合格）也重发工具页，
   * 把他手机上的刷对。不合格时交回给他看的那句（跟着 App 的语言），没问题是 null。
   */
  edit(edit: SetSkillMessage | RemoveSkillMessage): string | null {
    const now = this.#context.clock.now();
    let changed: string | undefined;
    let refused: string | null = null;
    try {
      if (edit.type === "remove_skill") {
        this.store.remove(edit.id);
        changed = edit.id;
      } else if (edit.name !== undefined && edit.when !== undefined && edit.steps !== undefined) {
        changed = this.store.save({ ...(edit.id ? { id: edit.id } : {}), name: edit.name, when: edit.when, steps: edit.steps, ...(edit.enabled !== undefined ? { enabled: edit.enabled } : {}) }, now).id;
      } else if (edit.id && edit.enabled !== undefined) {
        this.store.setEnabled(edit.id, edit.enabled, now);
        changed = edit.id;
      }
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      refused = error.forPerson?.(this.#context.text.uiLang()) ?? error.message;
    }
    // 重排、重发不等：那句错先交回去，App 先看到错再看到刷新的列表。
    void (changed ? this.changed(changed) : this.broadcast());
    return refused;
  }

  /** 工具页上删技能下面记的一笔。 */
  async removeNote(skillId: string, noteId: number): Promise<void> {
    this.store.removeNote(skillId, noteId);
    await this.broadcast();
  }

  /**
   * 定时任务到点：跑一次。先排好下一次，这一次出了错也不耽误以后。原样说一句的直接发；照做法办的交给回话那一轮
   * （skillRunReason），没什么要说就不出声。他让做的事，不受主动找他的次数和不推的时段拦着，但算进回应率以外（见 pace.ts）。
   */
  async run(payload: SkillRunPayload): Promise<void> {
    const { clock, feed, text } = this.#context;
    const now = clock.now();
    const skill = this.store.get(payload.skillId);
    // 从一分钟以后算下一次：闹钟偶尔早响一点，也不会同一个钟点响两次（规则的最小单位是分钟）。
    await this.reschedule(payload.skillId, { after: new Date(now.getTime() + 60_000) });
    if (!skill?.enabled || !skill.schedule) return;
    log.info("skills.run", { skill: skill.id });
    if (skill.say) {
      feed.post({ type: "sofy", blocks: [{ type: "paragraph", text: skill.say }] });
      await this.#context.push(skill.say);
      this.store.recordRun(skill.id, "said", text.msg("skill.run.said", { text: skill.say }), false, now);
      try {
        this.#context.outreach("reminder", true);
      } catch (error) {
        log.error("trace.failed", {}, error);
      }
      await this.broadcast();
      return;
    }
    const dayAgo = new Date(now.getTime() - 86_400_000);
    const overBudget = this.#context.budget.overSoftCap();
    if (overBudget || this.store.modelRunsSince(dayAgo) >= SKILL_RUNS_PER_DAY) {
      log.warn("skill.skipped", { skill: skill.id, reason: overBudget ? "over_soft_cap" : "too_many_runs" });
      this.store.recordRun(skill.id, "skipped", overBudget ? text.msg("skill.run.overBudget") : text.msg("skill.run.tooMany", { count: SKILL_RUNS_PER_DAY }), false, now);
      feed.note("exclamationmark.circle", overBudget ? text.msg("note.skillOverBudget", { name: skill.name }) : text.msg("note.skillTooMany", { name: skill.name, count: SKILL_RUNS_PER_DAY }));
      await this.broadcast();
      return;
    }
    this.#context.conversation.initiate({ kind: "reminder", push: true, skill: { id: skill.id, name: skill.name }, reason: skillRunReason(skill, this.store, this.#context.timezone()) });
  }

  /** 技能照做法办完一次（回话那一轮跑完）：记下结果，重发工具页。 */
  finishRun(skill: { id: string; name: string }, outcome: SkillRunOutcome, summary: string): void {
    this.store.recordRun(skill.id, outcome, summary, true, this.#context.clock.now());
    if (outcome === "failed") this.#context.feed.note("exclamationmark.circle", this.#context.text.msg("note.skillFailed", { name: skill.name }));
    void this.broadcast().catch((error: unknown) => log.error("skill.broadcast", {}, error));
  }

  /** 到点原样说一句的技能，主控台里和提醒排在一起，写上多久一次。 */
  async repeatingReminders(): Promise<RepeatingReminder[]> {
    const next = await this.runTimes();
    const locale = this.#context.text.locale();
    return this.store.list().flatMap((skill) => {
      const at = next.get(skill.id);
      return skill.enabled && skill.schedule && skill.say && at ? [{ id: `skill-${skill.id}`, at: at.toISOString(), text: skill.name, repeat: capitalizeFirst(repeatText(skill.schedule, locale, false), locale) }] : [];
    });
  }
}
