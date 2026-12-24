import type { Lang } from "@sofy/i18n/lang";
import type { Memory } from "./memory.ts";
import { formatLocal, localDay } from "./time.ts";
import { languageLine } from "./text.ts";
import { INTENT_ACTIONS, INTENT_KINDS, ITEM_KINDS, type MemoryItem, type Segment, type TranscriptLine } from "./types.ts";

/**
 * 提取（一段对话收尾）和夜间整理的提示词与输出格式。
 * 模型通过一个强制调用的工具交回 JSON，格式由 CHANGES_SCHEMA 约束，解析和校验在 ops.ts。
 */

// MARK: 共用的规则

const WHAT_TO_REMEMBER = `记什么：
- preference：他希望你怎么对待他。写成指令，同样省略主语："回答先给结论""早上九点前别来找""改文章时直接给改好的版本"。只记他明确表达过的。
- fact：关于他的稳定事实：工作、住哪、家人、健康状况、长期目标、喜好。
- situation：他生活里正在进行的事，有开始有结束：找工作、搬家、准备考试、学一门乐器、照顾生病的家人。这是最重要的一类。一件事有了后续，就作为 event 挂在它下面（situation 填它的 id 或同一批里的 ref）。
- event：某个时间点发生或将要发生的事："10 月 29 日下午去车管所换证"。有时间就写 when。
- commitment：谁答应了谁什么，包括你答应他的（"面试前 Sofy 陪着演练一次"）。
- 身边的人：他生活里的人也是他的一部分，伴侣、家人、朋友、同事、上司，哪怕是聊别的事时顺口带出来的（"晚上约了高中同学小林吃饭，他在医院当护士"）。每出现一个有名字或有固定称呼的人，就把他说的关于这个人的事记成 fact（或 event、situation），用 about 写这个人的称呼、relation 写和他的关系：叫什么、是他的什么人、做什么、在哪、和他有关的日子、最近发生在这个人身上又影响到他的事。"妈妈""老板"这种固定称呼也算。第一次出现的人，至少有一条 fact 写这个人是谁（是他的什么人，加上他说的身份、住哪、做什么），发生在这个人身上的具体的事再另记成 event 挂在名下。

不记什么：
- 闲聊、客套、一次性的问题（"今天天气怎样"）。
- 你自己说过的话。只有他说的话能当依据，sources 只能填他说的话前面的序号。
- 他点选项产生的那句话（标着"点了选项"），措辞是你写的，只能证明他选了这个，不能从选项文字里推出更多。
- 对他身边的人的评价、性格判断、人际关系分析、谁和谁不和。关于别人只记他说出来的客观情况（上面"身边的人"那些），不记谁好谁坏、谁和谁怎样。
- 怎么影响他的东西：他什么时候最容易被说动、什么话术对他管用、他没说出口的目标。你是引路的，不是要他离不开你。
- 健康、财务、信仰、性取向、政治立场这类敏感信息：只记他明确说出来、而且以后用得上的，标 sensitive，confidence 必须是 stated。

怎么写：
- 一条只记一件事，一句话，用他说话的语言，省略主语，不写"他""她""让他"（每一类都是，偏好和约定也一样：这些会原样显示在他的记忆页上，像在说他。比如"爸爸 10 月 14 日前后牙疼""在一家书店做店长"）。
- 时间写成他所在时区的本地时间 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm，根据"现在"把"下周三""明天晚上"换算成具体日期。
- 他亲口说的 confidence 填 stated；你从他的话里推出来的填 inferred（会先当候选，多次印证才转正）。
- importance 1 到 10：日常小事 3，值得记住的 5，影响他生活的大事 8 以上。
- 稳定的事实给一个 topic（比如 "work.employer" "home.city"），以后变了可以按主题取代。
- 管卡片长什么样的偏好（字体、颜色、多长、用不用图），topic 以 card. 开头（比如 "card.title_font" "card.length"）：这些会交给排卡的那一步照做。其余偏好管说话和做事，topic 不用 card. 开头。
- 已经记过的不要重复记；有变化用 supersede 取代旧的，有进展用 update 改近况或在下面加 event，结束了用 close。时间记错了用 update 加 when 改正。
- 对话里出现有名字的人（面试官、同事、朋友），用 add 加 about 把关于这个人的事单独记成一条挂在这个人名下，不要把名字埋在别的条目正文里；第一次出现时写上 relation，再用 circle 写这个人归在哪一类（家人、同事、学生、朋友这样两三个字的说法，同一类的人用同一个词）。已知的人里「还没归类」的，这次聊到他时用 person 补上 circle。条目正文写这个人本身的事，比如"女朋友，在上海做设计师""不吃辣"，人名不用再写进正文。
- person 只用来登记或改一个人的名字、关系、别名（比如他说"小周其实是我表妹""小林大名叫林远"），它本身不是一条记忆、不带 text；关于这个人的事一律用 add 加 about。`;

const INTENT_RULES_TEXT = `意图（intents）是你以后该主动提的事，由系统在合适的时候提醒你：
- follow_up：一件事之后问一声。比如面试那天晚上问问怎么样（at 填那天 20:00 左右）。
- prepare：一件事之前帮他准备。比如面试前两天邀请他去某个世界演练（action 填 invite_world）。
- watch：他再提到某个话题时顺带问问。填 keywords（人名、关键词），可以填 from / to 限定时间窗口。
- promise：你答应过他、还没兑现的事。
只给真正值得的事建意图，宁缺毋滥。他明确设的提醒不用你建，已经有了。`;

// MARK: 输出格式

export const CHANGES_SCHEMA = {
  type: "object",
  properties: {
    ops: {
      type: "array",
      description: "记忆改动，按顺序执行。没有要改的就给空数组。",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["add", "supersede", "update", "close", "merge", "promote", "expire", "person"] },
          ref: { type: "string", description: "add 一条 situation 时给它起的临时名字，同一批后面的条目可以用它" },
          kind: { type: "string", enum: [...ITEM_KINDS] },
          text: { type: "string" },
          detail: { type: "string" },
          topic: { type: "string" },
          about: { type: "string", description: "关于他身边某个人时，写他对这个人的称呼" },
          relation: { type: "string" },
          circle: { type: "string", description: "这个人归在哪一类，两三个字，比如 家人、同事、学生、朋友；第一次出现时和 relation 一起写" },
          name: { type: "string" },
          aliases: { type: "array", items: { type: "string" } },
          situation: { type: ["integer", "string"], description: "挂在哪条近况下：已有近况的 id，或同一批里的 ref" },
          when: { type: "string", description: "本地时间 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm。update 时填写表示改正这件事的时间" },
          until: { type: "string" },
          importance: { type: "integer", minimum: 1, maximum: 10 },
          confidence: { type: "string", enum: ["stated", "inferred"] },
          sensitive: { type: "boolean" },
          target: { type: "integer" },
          targets: { type: "array", items: { type: "integer" } },
          sources: { type: "array", items: { type: "integer" }, description: "依据：他说的话的序号" },
        },
        required: ["op"],
      },
    },
    intents: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...INTENT_KINDS] },
          action: { type: "string", enum: [...INTENT_ACTIONS] },
          text: { type: "string", description: "给你自己看的一句话：到时候要做什么" },
          at: { type: "string" },
          from: { type: "string" },
          to: { type: "string" },
          keywords: { type: "array", items: { type: "string" } },
          situation: { type: ["integer", "string"] },
        },
        required: ["kind", "action", "text"],
      },
    },
    cancel_intents: { type: "array", items: { type: "integer" }, description: "不再需要的意图 id" },
  },
  required: ["ops", "intents"],
} as const;

export const EXTRACTION_SCHEMA = {
  ...CHANGES_SCHEMA,
  properties: {
    segment: {
      type: "object",
      description: "这段对话的标题和摘要",
      properties: {
        title: { type: "string", description: "一行，不超过 30 字，比如：聊面试准备，定了周二演练" },
        summary: { type: "string", description: "三到八句，写清楚聊了什么、定了什么，带上具体的人名和日期" },
      },
      required: ["title", "summary"],
    },
    ...CHANGES_SCHEMA.properties,
  },
  required: ["segment", "ops", "intents"],
} as const;

export const NIGHTLY_SCHEMA = {
  ...CHANGES_SCHEMA,
  properties: {
    ...CHANGES_SCHEMA.properties,
    note: { type: "string", description: "给他看的一句话，用他的语言，不超过 30 字，平实陈述整理了什么，不用感叹号" },
  },
  required: ["ops", "intents", "note"],
} as const;

// MARK: 输入渲染

function itemRow(item: MemoryItem, memory: Memory, timezone: string): string {
  const person = item.subjectId === null ? null : memory.people.get(item.subjectId);
  const parts = [
    `[${item.id}]`,
    item.kind,
    item.status === "candidate" ? "（候选）" : "",
    person ? `关于${person.name}` : "",
    item.topic ? `topic=${item.topic}` : "",
    item.situationId ? `挂在[${item.situationId}]下` : "",
    item.text,
    item.validFrom ? `（${formatLocal(new Date(item.validFrom), timezone).replace("T00:00", "")}）` : "",
    item.validTo ? `（已结束 ${localDay(new Date(item.validTo), timezone)}）` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

function renderKnown(memory: Memory, timezone: string, items: MemoryItem[]): string {
  const people = memory.people.list();
  const peopleText = people.length > 0 ? people.map((person) => `- ${person.name}${person.relation ? `（${person.relation}）` : ""}${person.circle ? `，归在「${person.circle}」` : "，还没归类"}${person.aliases.length > 0 ? ` 也叫 ${person.aliases.join("、")}` : ""}`).join("\n") : "（还没有）";
  const itemsText = items.length > 0 ? items.map((item) => `- ${itemRow(item, memory, timezone)}`).join("\n") : "（还没有）";
  return `已经记得的人：\n${peopleText}\n\n已经记得的事：\n${itemsText}`;
}

function renderIntentsOpen(memory: Memory, timezone: string): string {
  const open = memory.intents.open();
  if (open.length === 0) return "还没兑现的意图：（没有）";
  return `还没兑现的意图：\n${open
    .map((intent) => `- [${intent.id}] ${intent.kind} ${intent.text}${intent.fireAt ? `（${formatLocal(new Date(intent.fireAt), timezone)}）` : ""}${intent.keywords.length > 0 ? ` 触发词：${intent.keywords.join("、")}` : ""}`)
    .join("\n")}`;
}

export function renderTranscript(lines: TranscriptLine[], timezone: string, evidenceAfter: number): string {
  return lines
    .map((line) => {
      const time = formatLocal(new Date(line.at), timezone).slice(5).replace("T", " ");
      if (line.role === "user") {
        const handled = line.seq <= evidenceAfter ? "（已处理过）" : "";
        const who = line.fromChoice ? "他点了选项" : "他";
        return `#${line.seq} [${who} ${time}]${handled} ${line.text}`;
      }
      if (line.role === "sofy") return `[你 ${time}] ${line.text}`;
      return `[界面小字 ${time}] ${line.text}`;
    })
    .join("\n");
}

/** 和这段对话可能相关的已有条目：全部活跃条目太多时，只给相关的和重要的。 */
function relevantItems(memory: Memory, text: string, cap: number): MemoryItem[] {
  const all = memory.items.list({ statuses: ["active", "candidate"] });
  if (all.length <= cap) return all;
  const relevant = new Set<number>();
  for (const { id } of memory.items.search(text, cap, ["active", "candidate"])) relevant.add(id);
  for (const person of memory.people.mentionedIn(text)) for (const item of memory.items.bySubject(person.id, ["active", "candidate"])) relevant.add(item.id);
  for (const item of all) if (item.kind === "situation" && !item.validTo) relevant.add(item.id);
  const byImportance = [...all].sort((a, b) => b.importance - a.importance);
  for (const item of byImportance) {
    if (relevant.size >= cap) break;
    relevant.add(item.id);
  }
  return all.filter((item) => relevant.has(item.id));
}

// MARK: 提取

export const EXTRACTION_SYSTEM = `你是 Sofy 的记忆整理员。Sofy 是陪一个人把现实生活过好的引路人。你读一段 Sofy 和他的对话，整理出值得长期记住的事，交回结构化的改动。

${WHAT_TO_REMEMBER}

${INTENT_RULES_TEXT}

标着"已处理过"的话之前已经整理过，只作上下文，不要重复记。整段都是闲聊就给空的 ops 和 intents。
最后用 submit_changes 交回。`;

export function buildExtractionPrompt(
  memory: Memory,
  input: { transcript: TranscriptLine[]; now: Date; timezone: string; evidenceAfter: number; lang?: Lang },
): string {
  const userText = input.transcript.filter((line) => line.role === "user").map((line) => line.text).join("\n");
  return [
    `现在是 ${formatLocal(input.now, input.timezone).replace("T", " ")}（${input.timezone}）。`,
    renderKnown(memory, input.timezone, relevantItems(memory, userText, 150)),
    renderIntentsOpen(memory, input.timezone),
    `这段对话（#后面是序号，sources 只能填"他"那几行的序号）：\n${renderTranscript(input.transcript, input.timezone, input.evidenceAfter)}`,
    languageLine(userText, input.lang),
  ].join("\n\n");
}

// MARK: 夜间整理

export const NIGHTLY_SYSTEM = `你是 Sofy 的记忆整理员，现在是夜里，你在复盘他最近的对话，把记忆整理干净。Sofy 是陪一个人把现实生活过好的引路人。

要做的事：
1. 合并：说的是同一件事的几条，用 merge 合成一条。
2. 取代：同一主题有了新情况，用 supersede。
3. 转正：候选（推断出的）条目如果在最近的对话里又被印证了，用 promote 转正；明显不对或过时的用 expire。推断出的偏好不能转正，要他本人确认。
4. 整理近况：有进展的用 update 或加 event；结束了的用 close，并视情况把结果记成一条 fact。
5. 意图：从近况和事件里找出该主动跟进、提前准备的事，建意图；不再需要的放进 cancel_intents。
6. 做法：如果最近帮他做成了一件事，而且他对做法有明确反馈（"这样挺好""太长了"），新增或用 supersede 改写一条 playbook，写清楚下次怎么做更合他的习惯。
7. 写一句 note 给他看，说你整理了什么。不超过 30 字，平实地陈述，不用感叹号，不恭喜、不评价、不提问，比如"整理了记忆：找工作这件事结束了，记下了新工作"。

${WHAT_TO_REMEMBER}

${INTENT_RULES_TEXT}

克制：一次整理改动的条目不要超过总数的一成，没把握的不动。他钉住的不要动。
最后用 submit_changes 交回。`;

export function buildNightlyPrompt(
  memory: Memory,
  input: { segments: Segment[]; utterances: TranscriptLine[]; now: Date; timezone: string; lang?: Lang },
): string {
  const segmentsText = input.segments
    .map((segment) => `- ${formatLocal(new Date(segment.startedAt), input.timezone).replace("T", " ")} ${segment.title}：${segment.summary}`)
    .join("\n");
  const userText = input.utterances.map((line) => line.text).join("\n");
  return [
    `现在是 ${formatLocal(input.now, input.timezone).replace("T", " ")}（${input.timezone}）。`,
    renderKnown(memory, input.timezone, relevantItems(memory, userText, 300)),
    renderIntentsOpen(memory, input.timezone),
    `最近的对话摘要：\n${segmentsText || "（没有）"}`,
    `最近他说的话（#后面是序号，新增和改写的 sources 只能填这些）：\n${renderTranscript(input.utterances, input.timezone, 0)}`,
    languageLine(userText, input.lang),
  ].join("\n\n");
}
