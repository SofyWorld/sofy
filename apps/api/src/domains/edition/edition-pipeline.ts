import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import type { EditionDraft } from "./edition.ts";
import { EDITION_RULES } from "./edition.ts";
import type { Thread } from "../proactive/proactive.ts";
import { isRecord, ToolInputError } from "../tools/kit.ts";
import { contentHash } from "../ops/replay.ts";
import { type ThingStanding, worthPosting } from "./worth.ts";

/**
 * 编一期的流水线：代码出候选 → 模型挑（中等思考，一次）→ 每张卡并行单独写（低思考、小提示词）→ 代码排版。
 * - 候选全由代码出：在追的事今天那一步（不挑，直接排最上面）、到点的事（主控台上今明两天的卡）、替他留意的事查到的新东西
 *   （线头笔记里的每一条原文，按网址去重，给过他的不要，按这件事的分量和新旧排，留一个探索位）。
 * - 模型只挑：这一期放哪几件、按什么顺序、开头那句话、每件要讲的角度。
 * - 每张卡单独写：只给这一条原文、它所属那件事和挑的时候定的角度，卡上带这篇原文的图（finds 的 page）。
 * 近期一期上面是在追的事，下面才是 Sofy 找来的东西。
 */

export interface Candidate {
  /** c1、c2…，挑的时候按它说。 */
  id: string;
  kind: "found" | "due";
  /** 属于哪件事（线头 id、名字）。 */
  thread?: string;
  threadTitle?: string;
  /** 这一条：查到的文章标题，或者那张卡的标题。 */
  title: string;
  /** 给模型看的一行：出处、日期、摘录。 */
  line: string;
  /** 查到的原文网址。 */
  url?: string;
  /** 到点的事：主控台上那张卡的 key。 */
  key?: string;
  /** 代码排的分：这件事的分量 × 新旧。 */
  score: number;
  /** 探索位：没怎么给过、拿不准他喜不喜欢的方向，这一期试一件。 */
  explore?: boolean;
  /** 这一条讲到的东西这几天已经给他讲过（given.ts 账上的 entity）：分数打折，挑的时候看得到，有新进展才放。 */
  told?: string;
}

/** 一条查到的东西（线头笔记里「查了「…」：」下面的一行，见 proactive.ts 的 searchNote、tools/web.ts 的 searchSummaries）。 */
export interface FoundLine {
  title: string;
  source?: string;
  excerpt?: string;
  url?: string;
  raw: string;
}

/** 拆一行查到的：「标题（来源，几天前）：摘录 原文 网址」。 */
export function parseFoundLine(raw: string): FoundLine | undefined {
  const line = raw.trim();
  if (!line) return undefined;
  const url = line.match(/ 原文 (\S+)$/)?.[1];
  const body = url ? line.slice(0, line.lastIndexOf(" 原文 ")) : line;
  const open = body.indexOf("（");
  const close = open >= 0 ? body.indexOf("）", open) : -1;
  const title = (open > 0 ? body.slice(0, open) : body.split("：")[0] ?? body).trim();
  if (!title) return undefined;
  const source = open >= 0 && close > open ? body.slice(open + 1, close).trim() : undefined;
  const excerpt = close > 0 ? body.slice(close + 1).replace(/^：/, "").trim() : undefined;
  return { title, raw: line, ...(source ? { source } : {}), ...(excerpt ? { excerpt } : {}), ...(url ? { url } : {}) };
}

/** 一个线头 since 以后查到的每一条（笔记新的在前；同一个网址只算一次）。 */
export function foundSince(thread: Pick<Thread, "notes">, since: Date): { line: FoundLine; at: string }[] {
  const out: { line: FoundLine; at: string }[] = [];
  const seen = new Set<string>();
  for (const note of thread.notes) {
    if (!note.text.startsWith("查了") || Date.parse(note.at) < since.getTime()) continue;
    for (const raw of note.text.split("\n").slice(1)) {
      const line = parseFoundLine(raw);
      if (!line) continue;
      const id = line.url ?? line.title;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ line, at: note.at });
    }
  }
  return out;
}

export interface CandidateInput {
  threads: Thread[];
  /** 每件事现在的分量（worth.ts）：停推的、今天已经给过卡的事不出候选。 */
  standing?: ThingStanding;
  /** 从哪个时刻以后查到的算新的（上一期编出来的时候，最多往前一天半）。 */
  since: Date;
  now: Date;
  /** 每个兴趣现在的后验均值（0 到 1），没有的按 0.35。替他盯着的事（watch、loop、ritual、habit）分量固定比兴趣高。 */
  interest: (thread: Thread) => number;
  /** 每个兴趣抽一次 Thompson 样本（探索位用）。 */
  sample: (thread: Thread) => number;
  /** 给过他的网址（记账写法）。 */
  givenUrls: Set<string>;
  /** 这几天卡上讲过的真东西（队、片、店……，记账写法：小写、去空白）。 */
  givenEntities?: string[];
  /** 主控台上现在摆着的、标题这样写的卡（同一件事不再端一张新的）。 */
  shelfTitles: string[];
  /** 到点的事：主控台上今明两天的卡（不是在追的事）。 */
  due: { key: string; title: string; detail?: string; at?: string }[];
  normalizeUrl: (url: string) => string;
}

/** 候选最多几条交给模型挑：够挑、提示词小。 */
export const MAX_FOUND_CANDIDATES = 10;
/** 一件事最多出几条候选：同一场比赛查到十篇差不多的报道，挑的时候也只会放一张，别把别的事挤掉。 */
export const MAX_PER_THREAD = 3;

const DAY_MS = 86_400_000;

/** 讲过的东西再出现时分数打几折：同一支队、同一部片接着有消息还能上，只是排在新东西后面。 */
export const TOLD_DISCOUNT = 0.6;

/** 这一条的标题讲到了哪个给过的东西（两个字以上才算，免得「AI」这种词什么都撞上）。 */
export function toldEntity(title: string, entities: string[]): string | undefined {
  const plain = title.toLowerCase().replace(/\s+/g, "");
  return entities.find((entity) => [...entity].length >= 2 && plain.includes(entity));
}

/**
 * 代码出候选：查到的新东西按「这件事的分量 × 新旧」排，给过的、主控台上已经有的不要，一件事最多 MAX_PER_THREAD 条，取前 MAX_FOUND_CANDIDATES 条；
 * 再留一个探索位：Thompson 抽样最高、前面还没排上的那个兴趣，挑它最新的一条。到点的事原样列上。
 */
export function editionCandidates(input: CandidateInput): Candidate[] {
  const weightOf = (thread: Thread) => (thread.kind === "interest" ? 0.25 + 0.75 * input.interest(thread) : 1.1);
  const shelf = new Set(input.shelfTitles.map((title) => title.replace(/\s/g, "")));
  const found: (Candidate & { threadRef: Thread })[] = [];
  const seenUrls = new Set<string>();
  // 找来的东西每篇都是一张新卡（foundKey 按网址），所以今天给过卡的事、停推的事整件不出候选。
  const eligible = (thread: Thread) => thread.status === "open" && (!input.standing || worthPosting(input.standing, thread.id, "").ok);
  for (const thread of input.threads) {
    if (!eligible(thread)) continue;
    for (const { line, at } of foundSince(thread, input.since)) {
      const url = line.url ? input.normalizeUrl(line.url) : undefined;
      if (url && (input.givenUrls.has(url) || seenUrls.has(url))) continue;
      if (shelf.has(line.title.replace(/\s/g, ""))) continue;
      if (url) seenUrls.add(url);
      const age = Math.max(0, input.now.getTime() - Date.parse(at)) / DAY_MS;
      const told = toldEntity(line.title, input.givenEntities ?? []);
      const score = weightOf(thread) * (1 / (1 + age)) * (told ? TOLD_DISCOUNT : 1);
      found.push({ ...foundCandidate(thread, line), ...(told ? { told } : {}), score, threadRef: thread });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const perThread = new Map<string, number>();
  const top = found.filter((candidate) => {
    const count = perThread.get(candidate.thread ?? "") ?? 0;
    if (count >= MAX_PER_THREAD) return false;
    perThread.set(candidate.thread ?? "", count + 1);
    return true;
  }).slice(0, MAX_FOUND_CANDIDATES);
  const covered = new Set(top.map((candidate) => candidate.thread));
  const explorer = input.threads
    .filter((thread) => thread.kind === "interest" && eligible(thread) && !covered.has(thread.id))
    .map((thread) => ({ thread, draw: input.sample(thread) }))
    .sort((a, b) => b.draw - a.draw)
    .map(({ thread }) => found.find((candidate) => candidate.thread === thread.id))
    .find(Boolean);
  const chosen = [...top, ...(explorer ? [{ ...explorer, explore: true }] : [])];
  const due: Candidate[] = input.due.map((card) => ({ id: "", kind: "due", key: card.key, title: card.title, line: card.detail ?? "", score: 2 }));
  return [...due, ...chosen.map(({ threadRef: _thread, ...candidate }) => candidate)].map((candidate, index) => ({ ...candidate, id: `c${index + 1}` }));
}

/** 标题后面接那一行：出处的括号紧挨着标题，别的空一格。 */
function joinLine(line: string): string {
  if (!line) return "";
  return line.startsWith("（") ? line : ` ${line}`;
}

// MARK: 挑

export const PICK_TOOL_NAME = "pick_edition";

export const PICK_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: PICK_TOOL_NAME,
    description: "交回这一期放哪几件、按什么顺序、开头那句话。",
    parameters: {
      type: "object",
      properties: {
        lead: { type: "string", description: `递给他时说的一句话（${EDITION_RULES.leadChars - 20} 字内），说卡上没有的那一层：为什么今天要紧、几件事连起来是什么。不复述卡的标题。会推送给他。` },
        picks: {
          type: "array",
          maxItems: EDITION_RULES.maxItems,
          description: "放进这一期的候选，按对他的分量排，最重的在前。一件事最多放一条。宁缺不凑：和他无关的、像广告的、讲的是同一件事的不放。",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "候选的编号，比如 c3。" },
              angle: { type: "string", description: "写给写卡的人：这件对他意味着什么、卡面该突出什么，一句话。到点的事不用写。" },
            },
            required: ["id"],
          },
        },
        summary: { type: "string", description: "一句话：这一期挑了什么、为什么。" },
      },
      required: ["lead", "picks"],
    },
  },
};

export interface PickInput {
  /** 他是谁（画像，一段）。 */
  aboutHim: string;
  /** 最近的对话，几行。 */
  transcript: string;
  /** 已经排在最上面的在追的事（今天那一步），不用挑。 */
  goals: string[];
  /** 上一期放了什么、他划掉过什么。 */
  previous: string;
  candidates: Candidate[];
  nowText: string;
  slot: "morning" | "evening";
  language?: Spoken;
}

const PICK_SYSTEM = `你是 Sofy，在替他编「今天」：他打开 App 第一眼看到的那几张卡。最上面是他在追的事今天那一步（已经排好了），下面是你替他找来的东西和到点的事。
你只挑：从候选里挑这一期放哪几件（三到六件，没什么值得的那天一两件也行）、按对他的分量排、写一句开头。卡由别人照你定的角度去写。
- 一件事最多放一条（同一件事查到好几条，挑最值得的那条）。
- 找来的东西要和他有关：他在追的、在意的、聊过的、他那一行的。看着像广告的、和他无关的、讲的是同一件事的、他划掉过的那类，不放。
- 到点的事（今明两天他要做的）按时间要紧就放，不要紧不放。
- 标着「试试」的是一个还拿不准他喜不喜欢的方向：内容够好就留这一件，不好就不放。
- 标着「这几天讲过」的，有真正的新进展才放，只是换个说法的不放。
- 开头一句话，说卡上没有的那一层（为什么今天要紧、几件事连起来是什么），不复述标题、不寒暄，像朋友顺口一句。
调用 pick_edition 交回。`;

export function pickMessages(input: PickInput): ChatMessage[] {
  const list = input.candidates
    .map((candidate) => {
      const tag = candidate.kind === "due" ? "到点的事" : candidate.explore ? `试试，${candidate.threadTitle ?? ""}` : candidate.threadTitle ?? "";
      return `${candidate.id}. [${tag}] ${candidate.title}${joinLine(candidate.line)}${candidate.told ? `（这几天讲过「${candidate.told}」）` : ""}`;
    })
    .join("\n");
  const sections = [
    input.language && input.language !== "zh-Hans" ? `开头那句、角度都用${promptLangName(input.language)}写。` : "",
    `他：\n${input.aboutHim || "（还不太了解他）"}`,
    `最近的对话：\n${input.transcript || "（没有）"}`,
    input.previous ? `上一期和他的反应：\n${input.previous}` : "",
    input.goals.length ? `已经排在最上面的（在追的事今天那一步，不用挑）：\n${input.goals.map((goal) => `- ${goal}`).join("\n")}` : "",
    `候选：\n${list || "（没有）"}`,
    `现在是他那边的 ${input.nowText}，这是${input.slot === "morning" ? "早上" : "晚上"}那一期。`,
  ].filter(Boolean);
  return [
    { role: "system", content: PICK_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n挑好调用 pick_edition。` },
  ];
}

export interface EditionPick {
  lead: string;
  picks: { candidate: Candidate; angle?: string }[];
  summary?: string;
}

/** 校验挑的结果：编号对不上的丢掉，同一个只要一次，最多 EDITION_RULES.maxItems 件。 */
export function parsePick(raw: string, candidates: Candidate[]): EditionPick {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ToolInputError("pick_edition 的参数不是合法的 JSON");
  }
  if (!isRecord(value)) throw new ToolInputError("pick_edition 的参数要是一个对象");
  const lead = typeof value.lead === "string" ? value.lead.trim().slice(0, EDITION_RULES.leadChars) : "";
  const picks: EditionPick["picks"] = [];
  for (const entry of Array.isArray(value.picks) ? value.picks : []) {
    if (!isRecord(entry) || typeof entry.id !== "string") continue;
    const id = entry.id.trim();
    const candidate = candidates.find((item) => item.id === id);
    if (!candidate || picks.some((pick) => pick.candidate.id === candidate.id)) continue;
    // 一件事一天最多一张（worth.ts）：同一件事挑了两条只留排在前面的那条。
    if (candidate.thread && picks.some((pick) => pick.candidate.thread === candidate.thread)) continue;
    const angle = typeof entry.angle === "string" && entry.angle.trim() ? entry.angle.trim().slice(0, 120) : undefined;
    picks.push({ candidate, ...(angle ? { angle } : {}) });
    if (picks.length >= EDITION_RULES.maxItems) break;
  }
  const summary = typeof value.summary === "string" && value.summary.trim() ? value.summary.trim().slice(0, 200) : undefined;
  return { lead, picks, ...(summary ? { summary } : {}) };
}

// MARK: 写卡

export const WRITE_CARD_TOOL_NAME = "write_card";

/** 写一张找来的东西的卡用得上的字段（show_card 里的这几样）：按钮、日程、摆在哪、留多久都由代码定，不让它写，提示词也小一截。 */
const WRITE_CARD_FIELDS = ["title", "detail", "job", "kind", "face", "finds"];

/** 写一张卡的工具：字段取 show_card 里的那几样（传 show_card 的 parameters 进来）。模板写好以后另挑（shelf/templater.ts），和别处的卡同一步。 */
export function writeCardTool(showCardParameters: Record<string, unknown>): ToolDefinition {
  const properties = (showCardParameters.properties ?? {}) as Record<string, unknown>;
  const picked = Object.fromEntries(WRITE_CARD_FIELDS.filter((name) => name in properties).map((name) => [name, properties[name]]));
  return { type: "function", function: { name: WRITE_CARD_TOOL_NAME, description: "交回这张卡（字段照 show_card）。", parameters: { type: "object", properties: picked, required: ["title", "job", "kind"], additionalProperties: false } } };
}

const WRITE_SYSTEM = `你是 Sofy，替他把一件查到的事写成「今天」里的一张卡。卡面由系统排，你只交内容，字段照 write_card：
- 先想好这张卡只讲的那一点：他看完该记住什么，对他有什么用。title 就写这一点（20 字内），像一句让人想点开的话，读完就知道这事和自己有什么关系；不写成「某某发布了某某」「某某说」的新闻标题，不拿产品名、来源名当主角，不写类型名。
- detail 一两句、60 字内，撑这一点：凭什么这么说（一个具体的事实或数），能拿它做什么。不重复标题，不另起第二件事。
- 卡是写给他本人看的：要称呼就用「你」，不写「他」「用户」。
- 只讲这件事本身，不写 App 能做什么（「看板能翻明细」这类功能介绍）。
- 扫一眼最该看到的那样东西放进 face：两方、一个数、前后变化、几条、一句原话……这件事没有的不写，不编。
- 配什么图你来定（finds）：讲到的真东西（队、公司、片、书、店、地方、人、产品）配它的真图；这篇原文写一条 page，q 用它的网址，系统会取原文的配图。
- 只写材料里有的；具体到名字、数、时间。job 一般是 know（外面发生了什么）。
- 他自己的数（花销、睡眠、步数这类）只照「他账上记着的」写：对话里说过的可能后来改了；原文里的数是原文讲的，文章里举的例子不是他的数：要提就写明是原文、研究里的（「文章举的例子是深睡 44 分钟」），不写成「你深睡 44 分钟」；他账上没记的那块（比如没有睡眠分期），就别给他报数。标题和大字不拿原文的数当主角，写明「原文」也不行，也不用「原文：」开头：标题讲这篇教他看什么，原文的数最多在正文里提一次。数照账上原样写，49.08 就写 49.08，不四舍五入；合计用账上的原值加。括号里是那一天各类各多少，只说那一天，不拿一天的分项说几天。标题和正文讲同一个范围：正文讲了几天，标题就讲这几天（比如「两天 87.58 元，打车最多」），不挑其中一天当标题。
调用 write_card 交回。`;

export interface WriteCardInput {
  candidate: Candidate;
  /** 挑的时候定的角度。 */
  angle?: string;
  /** 这件事的来龙去脉：他说过的、线头的说明、同一次查到的别的几条。 */
  context: string;
  /** 他自己的数账上现在是多少（TrackedService.ledger）；没有在看的数是空的。 */
  ledger?: string;
  /** 上一次写出来的卡要改的地方（账上没有的数、讲错的分类、放不下的字；重写一次时告诉模型）。 */
  fix?: string[];
  nowText: string;
  language?: Spoken;
}

export function writeCardMessages(input: WriteCardInput): ChatMessage[] {
  const { candidate } = input;
  const material = [`${candidate.title}${joinLine(candidate.line)}`, candidate.url ? `原文：${candidate.url}` : ""].filter(Boolean).join("\n");
  const sections = [
    input.language && input.language !== "zh-Hans" ? `卡上的字用${promptLangName(input.language)}写。` : "",
    candidate.threadTitle ? `这是替他留意的「${candidate.threadTitle}」查到的。` : "",
    input.context ? `这件事的来龙去脉：\n${input.context}` : "",
    input.ledger ? `他账上记着的（只在这件事讲到他自己的数时用）：\n${input.ledger}` : "",
    `要写的这一条：\n${material}`,
    input.angle ? `角度：${input.angle}` : "",
    `现在是他那边的 ${input.nowText}。`,
    input.fix?.length ? `上一次写的卡要改：${input.fix.join("；")}。他的数、日子、分类都照「他账上记着的」写；放不下的字换个短说法，别写半句。` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: WRITE_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n调用 write_card。` },
  ];
}

/** 线头查到的一条变成候选（编一期、管理口重写同一条时都用它，key 才对得上）。 */
export function foundCandidate(thread: Pick<Thread, "id" | "title">, line: FoundLine): Candidate {
  return {
    id: "",
    kind: "found",
    thread: thread.id,
    threadTitle: thread.title,
    title: line.title,
    line: [line.source ? `（${line.source}）` : "", line.excerpt ?? ""].join("").slice(0, 240),
    ...(line.url ? { url: line.url } : {}),
    score: 0,
  };
}

/** 找来的东西那张卡的 key：线头加原文网址（或标题）的哈希，同一篇再写就是更新同一张。 */
export function foundKey(candidate: Candidate): string {
  return `n-${(candidate.thread ?? "x").slice(0, 16)}-${contentHash(candidate.url ?? candidate.title).slice(0, 10)}`;
}

/** 卡上一定配上这篇原文的图：真东西的图模型可能没写，原文的 page 系统来补。 */
export function withSourcePicture<T extends { face?: { finds?: { find: string; q: string; name?: string }[] } }>(card: T, url: string | undefined, name?: string): T {
  if (!url) return card;
  const finds = card.face?.finds ?? [];
  if (finds.some((find) => (find.find === "page" || find.find === "video") && find.q === url)) return card;
  return { ...card, face: { ...(card.face ?? {}), finds: [...finds, { find: "page", q: url, ...(name ? { name } : {}) }].slice(0, 6) } } as T;
}

// MARK: 排

/**
 * 一期的草稿：到点的事在前，Sofy 找来的东西在后，各自按挑的顺序（上面是在追的事今天那一步和到点的事，
 * 下面才是找来的东西）。在追的事的卡不进一期（App 在近期最上面单独摆，见 publishEdition 里 settleEdition 只认非在追的卡）。
 * picks 是 Sofy 自己找来的那几张。
 */
export function editionDraft(lead: string, picked: { key: string; found: boolean }[]): EditionDraft {
  const ordered = [...picked.filter((entry) => !entry.found), ...picked.filter((entry) => entry.found)];
  const keys = ordered.map((entry) => entry.key).filter((key, index, all) => all.indexOf(key) === index).slice(0, EDITION_RULES.maxItems);
  return { lead, keys, picks: ordered.filter((entry) => entry.found).map((entry) => entry.key) };
}
