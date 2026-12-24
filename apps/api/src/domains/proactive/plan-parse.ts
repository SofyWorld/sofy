import { zonedDateToDate, zonedLocalToDate } from "../../platform/time.ts";
import { EDITION_RULES, type EditionDraft } from "../edition/edition.ts";
import type { ShowCardInput } from "../tools/cards.ts";
import { isRecord, ToolInputError } from "../tools/kit.ts";
import { DAY_MS, PROACTIVE_RULES, type Thread, type ThreadKind } from "./threads.ts";
import { AGENDA_KINDS, type AgendaItem, type AgendaKind } from "./agenda-store.ts";
import type { PlanTrigger } from "./gates.ts";
import { PLAN_THREAD_KINDS, type Plan, type ThreadPatch, local, saidChecked, shortId } from "./plan-prompt.ts";

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function str(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** 本地时间换成绝对时间：YYYY-MM-DD HH:mm 也认；只给了日子就是那天零点（今天的就算现在，见 parsePlan）。 */
function localTime(value: unknown, timezone: string): Date | undefined {
  const text = str(value, 32)?.replace(" ", "T");
  return text ? zonedLocalToDate(text, timezone) ?? zonedDateToDate(text, timezone) ?? undefined : undefined;
}

/**
 * 计划交回的 JSON 校验成线头和日程。不合格的条目丢掉、记下原因，不让一条坏的废掉整张。
 * 卡的参数用 show_card 的校验（readCard 传 tools/cards.ts 的 parseCard）。
 */
export function parsePlan(raw: string, now: Date, timezone: string, readCard: (args: Record<string, unknown>) => ShowCardInput): Plan {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ToolInputError("submit_plan 的参数不是合法的 JSON");
  }
  if (!isRecord(value)) throw new ToolInputError("submit_plan 的参数要是一个对象");
  const dropped: string[] = [];
  const threads: ThreadPatch[] = [];
  for (const entry of Array.isArray(value.threads) ? value.threads : []) {
    if (!isRecord(entry)) continue;
    const id = str(entry.id, 40)?.toLowerCase();
    if (!id || !SLUG.test(id)) {
      dropped.push(`线头 id 不合格：${String(entry.id)}`);
      continue;
    }
    const nextAt = localTime(entry.nextAt, timezone);
    const targetTime = str(entry.targetTime, 5);
    const patch: ThreadPatch = { id };
    if (typeof entry.kind === "string" && (PLAN_THREAD_KINDS as readonly string[]).includes(entry.kind)) patch.kind = entry.kind as ThreadKind;
    const title = str(entry.title, 40);
    if (title) patch.title = title;
    const detail = str(entry.detail, 200);
    if (detail) patch.detail = detail;
    if (nextAt) patch.nextAt = nextAt.toISOString();
    if (targetTime && /^\d{2}:\d{2}$/.test(targetTime)) patch.targetTime = targetTime;
    const question = str(entry.question, 80);
    if (question) patch.question = question;
    // 空字符串是「猜错了，删掉」。
    if (typeof entry.guess === "string") patch.guess = entry.guess.trim().slice(0, 80);
    const query = str(entry.query, 80);
    if (query) patch.query = query;
    if (entry.asked === true) patch.asked = true;
    const note = str(entry.note, 400);
    if (note) patch.note = note;
    if (entry.close === true) patch.close = true;
    threads.push(patch);
  }
  const agenda: AgendaItem[] = [];
  const horizon = now.getTime() + PROACTIVE_RULES.horizonDays * DAY_MS;
  for (const entry of Array.isArray(value.agenda) ? value.agenda.slice(0, PROACTIVE_RULES.maxAgenda) : []) {
    if (!isRecord(entry)) continue;
    const kind = typeof entry.kind === "string" && (AGENDA_KINDS as readonly string[]).includes(entry.kind) ? (entry.kind as AgendaKind) : undefined;
    // 卡的字段有时直接写在这一条上，没包进 card：照收。
    if (kind === "card" && !isRecord(entry.card) && typeof entry.title === "string") entry.card = { ...entry };
    let at = localTime(entry.at, timezone);
    // why 是写给到时候说话的自己看的，message 一定要有；卡、收卡、查资料没写就用它本身当理由。
    const why = str(entry.why, 400) ?? (kind === "card" && isRecord(entry.card) ? str(entry.card.title, 40) : kind === "retire" ? `收掉 ${str(entry.key, 40) ?? ""}` : kind === "prep" ? str(entry.query, 100) : undefined);
    if (!kind || !why || !at) {
      dropped.push(`待办缺 kind、why 或 at：${JSON.stringify(entry).slice(0, 120)}`);
      continue;
    }
    if (at.getTime() > horizon) {
      dropped.push(`排得太远：${local(at.toISOString(), timezone)}`);
      continue;
    }
    const untilAt = localTime(entry.until, timezone);
    // 只给了日子（没有钟点）的，默认到那天结束都还算数。
    const dateOnly = typeof entry.at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.at.trim());
    const until = untilAt && untilAt > at ? untilAt : new Date(at.getTime() + (dateOnly ? DAY_MS : PROACTIVE_RULES.defaultLateMs[kind]));
    // 排在过去的（「马上」写成了刚过去的那一分钟，或者到时间重新判断时照抄了原来的时间）：还来得及就是现在，过了时候丢掉。
    if (at.getTime() < now.getTime()) {
      if (until.getTime() <= now.getTime()) {
        dropped.push(`过了时候：${local(at.toISOString(), timezone)} ${why.slice(0, 40)}`);
        continue;
      }
      at = now;
    }
    const thread = str(entry.thread, 40)?.toLowerCase();
    const item: AgendaItem = { id: crypto.randomUUID(), at: at.toISOString(), until: until.toISOString(), kind, why, status: "pending", createdAt: now.toISOString(), ...(thread && SLUG.test(thread) ? { thread } : {}) };
    try {
      if (kind === "message") {
        item.channel = entry.channel === "open" ? "open" : "push";
      } else if (kind === "card") {
        if (!isRecord(entry.card)) throw new ToolInputError("card 没给卡");
        // 贴纸、内容块写坏了只丢那一块，不丢整张卡。
        let card: ShowCardInput;
        try {
          card = readCard(entry.card);
        } catch (error) {
          if (!(error instanceof ToolInputError)) throw error;
          const { sticker: _sticker, blocks: _blocks, ...plain } = entry.card;
          try {
            card = readCard(plain);
          } catch (second) {
            // 说明写坏了（多半是太长）：去掉说明再收，标题完好就还是一张卡。
            if (!(second instanceof ToolInputError)) throw second;
            const { detail: _detail, ...bare } = plain;
            card = readCard(bare);
          }
          dropped.push(`卡「${card.title}」的内容块或说明不合格，去掉了（${error.message}）`);
        }
        if (!card.key) throw new ToolInputError("卡要有 key");
        item.card = { ...card, key: card.key };
      } else if (kind === "retire") {
        const key = str(entry.key, 40) ?? (isRecord(entry.card) ? str(entry.card.key, 40) : undefined);
        if (!key || !SLUG.test(key)) throw new ToolInputError("retire 要给 key");
        item.key = key;
      } else {
        const query = str(entry.query, 100);
        if (!query) throw new ToolInputError("prep 要给 query");
        item.query = query;
      }
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      dropped.push(`${kind} 不合格（${error.message}）：${why.slice(0, 40)}`);
      continue;
    }
    agenda.push(item);
  }
  agenda.sort((a, b) => a.at.localeCompare(b.at));
  const cancel = (Array.isArray(value.cancel) ? value.cancel : []).flatMap((entry) => (typeof entry === "string" ? [entry.trim().replace(/^#/, "").slice(0, 6)] : [])).filter(Boolean);
  const summary = str(value.summary, 200);
  const edition = parseEdition(value.edition);
  return { threads, agenda, cancel, dropped, ...(summary ? { summary } : {}), ...(edition ? { edition } : {}) };
}

function parseEdition(value: unknown): EditionDraft | undefined {
  if (!isRecord(value)) return undefined;
  const keys = (list: unknown) => (Array.isArray(list) ? list : []).flatMap((entry) => (typeof entry === "string" && entry.trim() ? [entry.trim().toLowerCase().slice(0, 40)] : []));
  const lead = str(value.lead, EDITION_RULES.leadChars * 2) ?? "";
  const draft = { lead, keys: keys(value.keys).slice(0, EDITION_RULES.maxItems), picks: keys(value.picks) };
  return draft.lead || draft.keys.length ? draft : undefined;
}

/**
 * 想完以后的待办（安静期那次想除外：只留新写的）：原有的除了 cancel 掉的都留着，再加上这次新写的（以前交回的是整张，模型嘴上说保留、
 * 却没把那条照抄回来，22:45 的睡前提醒就这样被悄悄撤掉了；漏写不等于撤掉）。新写的一条和留着的一条是同一件事
 * （同一类、同一个线头、时间差不到半小时，卡的话同一个 key），就当它是改写，换掉旧的。
 */
export function mergeAgenda(pending: AgendaItem[], plan: Plan, trigger?: PlanTrigger, fresh = false): AgendaItem[] {
  // 他这几天没来，或者计划的规矩改过了：以前的打算都作废，只留这次想好的（见 QUIET_RULES、PLAN_VERSION）。
  if (trigger === "quiet" || fresh) return [...plan.agenda].sort((a, b) => a.at.localeCompare(b.at));
  const cancelled = new Set(plan.cancel);
  const same = (old: AgendaItem, fresh: AgendaItem) =>
    old.kind === fresh.kind && old.thread === fresh.thread && Math.abs(Date.parse(old.at) - Date.parse(fresh.at)) <= 30 * 60_000 && (old.kind !== "card" || old.card?.key === fresh.card?.key);
  const kept = pending.filter((item) => !cancelled.has(shortId(item.id)) && !plan.agenda.some((fresh) => same(item, fresh)));
  return [...kept, ...plan.agenda].sort((a, b) => a.at.localeCompare(b.at)).slice(0, PROACTIVE_RULES.maxAgenda);
}

/** 两个字一组切开（只看汉字、字母和数字），用来粗略判断他这句话和一个线头是不是在说同一件事。 */
function grams(text: string): Set<string> {
  const chars = [...text.toLowerCase().replace(/[^\p{Script=Han}\p{L}\p{N}]/gu, "")];
  const out = new Set<string>();
  for (let index = 0; index < chars.length - 1; index++) {
    const gram = chars[index]! + chars[index + 1]!;
    if (!COMMON_GRAMS.has(gram)) out.add(gram);
  }
  return out;
}

/** 哪句话里都有、说明不了在聊什么的两字组。 */
const COMMON_GRAMS = new Set(["今天", "明天", "昨天", "一下", "什么", "怎么", "这个", "那个", "还是", "就是", "不要", "可以", "我们", "他的", "你的", "一个", "没有", "知道", "现在", "时候"]);

/**
 * 对话里给回话模型看的一小段：她在替他挂着的、和他这几句话有关的事。不相关的不放：放进去模型就会顺嘴拐过去
 */
export function describeThreadsForChat(threads: Thread[], said: string): string {
  const heard = grams(said);
  const related = threads.filter((thread) => {
    if (thread.status !== "open") return false;
    const title = [...grams(thread.title)].filter((gram) => heard.has(gram)).length;
    const detail = [...grams(saidChecked(thread) ? thread.detail ?? "" : "")].filter((gram) => heard.has(gram)).length;
    // 兴趣是她自己猜的方向（「AI 在工作里怎么用」），标题宽，一个两字组（「工作」）对上就进来，闲聊也被拐去查新消息：至少对上两个。
    if (thread.kind === "interest") return title >= 2;
    return title >= 1 || detail >= 1;
  });
  const open = related.slice(0, 4);
  if (open.length === 0) return "";
  // 还没问的问题不放这里：他来聊别的时插一句问题就是抢话，问的时机由计划那一步挑。
  // 带上最近查到的一条（自带日期和出处）：要提就照它说，不用为这件事在回话里再查一轮。
  const latest = (thread: Thread) => thread.notes.find((note) => note.text.startsWith("查了"));
  const lines = open.map((thread) => {
    const note = latest(thread);
    return `- ${thread.title}${thread.detail && saidChecked(thread) ? `（${thread.detail}）` : ""}${note ? `\n  ${note.at.slice(0, 10)} 记下的：${note.text.replace(/ 原文 \S+/g, "").replace(/\s+/g, " ").slice(0, 300)}` : ""}`;
  });
  return `你在替他挂着的、和他刚说的有关的事（背景：先回他说的，正好用得上再顺带一句）：\n${lines.join("\n")}`;
}

/** 到点说一句时交给回话那一轮的理由：要点、这件事的来龙去脉和最新的笔记。 */
export function initiativeReason(item: AgendaItem, thread: Thread | undefined, timezone: string): string {
  const about = thread
    ? `\n这件事：${thread.title}${thread.detail && saidChecked(thread) ? `（${thread.detail}）` : ""}${thread.notes.length ? `\n你最近查到、看到的：\n${thread.notes.slice(0, 3).map((note) => `- ${local(note.at, timezone)} ${note.text}`).join("\n")}` : ""}`
    : "";
  const where = item.channel === "open" ? "他刚打开 App。" : "这条会推到他手机上。";
  return `${where}你想找他说一件事：${item.why}${about}\n只说这一件，一两句，像朋友想到他了顺口说的。主控台上的卡他看得到，卡上写着的不在话里再说；别的事这次都不提。不寒暄，不说"记得哦"，不提你在后台排了什么。`;
}

/**
 * 计划那一步交回的线头变化里，碰到兴趣的只留记东西的几格（note、nextAt、query 这些）：兴趣由想兴趣那一步建、改、收（提示词也这么写），
 * 计划不许把它改成别的种类、也不许收掉。
 */
export function sparingInterests(patches: ThreadPatch[], threads: readonly Pick<Thread, "id" | "kind">[]): ThreadPatch[] {
  const interests = new Set(threads.filter((thread) => thread.kind === "interest").map((thread) => thread.id));
  return patches.map((patch) => {
    if (!interests.has(patch.id)) return patch;
    const { kind: _kind, close: _close, ...rest } = patch;
    return rest;
  });
}

