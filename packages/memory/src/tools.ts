import type { Memory } from "./memory.ts";
import { isRecord } from "./ops.ts";
import { pauseCurrentSegment } from "./pipeline.ts";
import { recall } from "./retrieve.ts";
import { MemoryInputError } from "./runs.ts";
import { formatLocal, localDay, localToDate } from "./time.ts";
import type { ItemKind } from "./types.ts";
import type { Embedder } from "./vectors.ts";

/**
 * 回话时 Sofy 能直接用的记忆工具（热路径）。只做他明确要求的事：记下、忘掉、翻旧账、确认提过某件事。
 * 其余的记忆由一段对话收尾时的提取和夜间整理来写。
 *
 * 格式和 apps/api 的 ToolDefinition（OpenAI function）一致，记忆包不依赖 apps/api，所以这里单独声明。
 */
export interface MemoryToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const HOT_KINDS = ["preference", "fact", "situation", "event", "commitment"] as const satisfies readonly ItemKind[];

export const MEMORY_TOOLS: MemoryToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "remember",
      description:
        "他明确让你记住一件事时用（\"记住\"\"别忘了\"\"以后都……\"）。其他值得记的事不用你管，对话结束后会自动整理。一条只记一件事，一句话，用他的语言，省略主语，不写\"他\"\"她\"（会显示给他看，比如\"对花生过敏\"）。",
      parameters: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: [...HOT_KINDS],
            description: "preference：他希望你怎么做（写成指令，也省略主语，比如“回答先给结论”）；fact：关于他的事实；situation：正在进行的事；event：某个时间的事；commitment：谁答应了谁什么",
          },
          text: { type: "string", description: "不超过 200 字" },
          about: { type: "string", description: "关于他身边某个人时，写他对这个人的称呼，比如\"妈妈\"" },
          when: { type: "string", description: "事件的时间，他所在时区的本地时间 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm" },
          topic: {
            type: "string",
            description:
              "偏好的主题键，同主题的新说法取代旧的。管卡片长什么样（字体、颜色、长短、用不用图）的以 card. 开头，比如 card.title_font，会交给排卡那一步照做；管说话做事的比如 reply.length",
          },
        },
        required: ["kind", "text"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "forget",
      description: "他让你忘掉某件事或某个人时用。传记忆的 id（画像和相关记忆里方括号中的数字），或者传 person 忘掉一个人和关于他的所有事。",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer" },
          person: { type: "string", description: "要忘掉的人的称呼" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recall",
      description: "翻以前的对话。他问起以前的事、而上下文里没有时用。可以限定日期范围。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "要找什么，用关键词" },
          from: { type: "string", description: "本地日期 YYYY-MM-DD，可选" },
          to: { type: "string", description: "本地日期 YYYY-MM-DD，可选" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pause_memory",
      description: "他说\"这段别记\"\"别记下来\"\"off the record\"时用。这段对话结束后不会被整理进记忆，只留一个时间。已经明确让你记住的不受影响。",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "handled_intent",
      description: "你这句话里提了\"这一轮可以顺带提的事\"中的某一件，就用它的 id 告诉系统，免得以后重复提。",
      parameters: {
        type: "object",
        properties: { id: { type: "integer" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
];

export const MEMORY_TOOL_NAMES = new Set(MEMORY_TOOLS.map((tool) => tool.function.name));

export interface MemoryToolContext {
  now: Date;
  timezone: string;
  /** 他这一轮那句话在 feed 里的序号，remember 的出处。 */
  userSeq: number;
  embedder?: Embedder | null;
}

/** 工具执行的结果：给模型的文字，以及界面上要出的小字（没有就是 null）。 */
export interface MemoryToolResult {
  content: string;
  note: { symbol: string; text: string } | null;
}

function parseArgs(raw: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || "{}");
  } catch {
    throw new MemoryInputError("参数不是合法的 JSON");
  }
  if (!isRecord(parsed)) throw new MemoryInputError("参数必须是一个对象");
  return parsed;
}

function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function intArg(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

function originalsLine(count: number): string {
  return count > 0 ? `他当时说的 ${count} 句原话还在聊天记录里，你删不了；别说成全删干净了，他问起就照实说。` : "";
}

/**
 * 执行一个记忆工具。参数不对时抛 MemoryInputError，SofyAgent 把消息原样交回给模型让它改（和现有工具的做法一致）。
 */
export async function runMemoryTool(memory: Memory, name: string, rawArguments: string, context: MemoryToolContext): Promise<MemoryToolResult> {
  const args = parseArgs(rawArguments);
  const { now, timezone } = context;

  switch (name) {
    case "remember": {
      const kind = stringArg(args, "kind");
      const text = stringArg(args, "text");
      if (!kind || !(HOT_KINDS as readonly string[]).includes(kind)) throw new MemoryInputError(`kind 只能是 ${HOT_KINDS.join(" / ")}`);
      if (!text) throw new MemoryInputError("text 不能为空");
      const when = stringArg(args, "when");
      const validFrom = when ? localToDate(when, timezone) : null;
      if (when && !validFrom) throw new MemoryInputError("when 的格式应为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm");
      const about = stringArg(args, "about");

      const topic = stringArg(args, "topic") ?? null;

      const runId = memory.runs.begin("turn", now);
      const subject = about ? (memory.people.find(about) ?? memory.people.upsert(runId, { name: about }, now)) : null;
      // 同主题已经有一条（他以前说的，或者猜的），新说法取代它，不让两条矛盾的偏好并存。
      const previous = topic ? memory.items.byTopic(topic).find((candidate) => (candidate.status === "active" || candidate.status === "candidate") && candidate.subjectId === (subject?.id ?? null)) : undefined;
      if (previous) {
        const item = memory.items.supersede(runId, previous.id, { text, confidence: "stated", status: "active", sources: [context.userSeq] }, now);
        memory.runs.finish(runId, { status: "applied", summary: `改记成：${item.text}` }, now);
        memory.markSnapshotStale();
        if (context.embedder) await memory.refreshVectors(context.embedder);
        return { content: `记下了，取代了以前那条，id ${item.id}。`, note: { symbol: "bookmark", text: item.text } };
      }
      const item = memory.items.add(
        runId,
        {
          kind: kind as (typeof HOT_KINDS)[number],
          text,
          topic,
          subjectId: subject?.id ?? null,
          validFrom: validFrom?.toISOString() ?? null,
          importance: kind === "preference" ? 7 : 6,
          confidence: "stated",
          origin: "user",
          sources: [context.userSeq],
        },
        now,
      );
      memory.runs.finish(runId, { status: "applied", summary: `记下了：${item.text}` }, now);
      if (context.embedder) await memory.refreshVectors(context.embedder);
      return { content: `记下了，id ${item.id}。`, note: { symbol: "bookmark", text: item.text } };
    }

    case "forget": {
      const id = intArg(args, "id");
      const personName = stringArg(args, "person");
      if (id === undefined && !personName) throw new MemoryInputError("要么给 id，要么给 person");
      if (personName) {
        const person = memory.people.find(personName);
        if (!person) throw new MemoryInputError(`记忆里没有叫"${personName}"的人`);
        const report = memory.forgetPerson(person.id, now);
        return {
          content: [`忘掉了${person.name}和关于${person.name}的 ${report.items} 条记忆。`, originalsLine(report.originalsRemaining.length)].filter(Boolean).join(""),
          note: { symbol: "bookmark.slash", text: person.name },
        };
      }
      const item = memory.items.get(id ?? -1);
      if (!item) throw new MemoryInputError(`没有 id 为 ${id} 的记忆`);
      const report = memory.forgetItem(item.id, now);
      return {
        content: ["忘掉了。", originalsLine(report.originalsRemaining.length)].filter(Boolean).join(""),
        note: { symbol: "bookmark.slash", text: item.text },
      };
    }

    case "recall": {
      const query = stringArg(args, "query");
      if (!query) throw new MemoryInputError("query 不能为空");
      const from = stringArg(args, "from");
      const to = stringArg(args, "to");
      const fromDate = from ? localToDate(from, timezone) : null;
      const toDate = to ? localToDate(to, timezone) : null;
      if ((from && !fromDate) || (to && !toDate)) throw new MemoryInputError("from / to 的格式应为 YYYY-MM-DD");
      const queryVector = context.embedder ? ((await context.embedder.embed([query]))[0] ?? null) : null;
      const result = recall(
        memory,
        query,
        { from: fromDate?.toISOString() ?? null, to: toDate ? new Date(toDate.getTime() + 86_399_999).toISOString() : null },
        { limit: 4, queryVector, embedderModel: context.embedder?.model ?? null },
      );
      const lines = [
        ...result.segments.map((segment) => `- ${localDay(new Date(segment.startedAt), timezone)} 那段对话：${segment.title}。${segment.summary}`),
        ...result.utterances.slice(0, 6).map((utterance) => `- ${formatLocal(new Date(utterance.at), timezone).replace("T", " ")} 他说："${utterance.text}"`),
      ];
      return { content: lines.length > 0 ? lines.join("\n") : "没找到。照实告诉他你记不清了，别编。", note: null };
    }

    case "pause_memory":
      pauseCurrentSegment(memory);
      return { content: "这段不会被记下来。", note: { symbol: "eye.slash", text: "" } };

    case "handled_intent": {
      const id = intArg(args, "id");
      if (id === undefined) throw new MemoryInputError("id 必须是整数");
      const runId = memory.runs.begin("turn", now);
      memory.intents.markHandled(runId, id, now);
      memory.runs.finish(runId, { status: "applied" }, now);
      return { content: "好。", note: null };
    }

    default:
      throw new MemoryInputError(`没有叫 ${name} 的记忆工具`);
  }
}
