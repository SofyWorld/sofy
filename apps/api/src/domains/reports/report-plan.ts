import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { parseFinds } from "../shelf/cards/info.ts";
import { PLATE_FINDS } from "../shelf/cards/plate.ts";
import type { FindRef } from "../shelf/cards/skill.generated.js";
import type { ReportInput } from "./card-report.ts";

/**
 * 详情先定怎么呈现，再去找要填的东西。
 * 以前是拿着线索里已有的材料写，材料里有什么图就配什么图；现在写之前先定这篇是哪一类、用哪几样东西给他看
 * （一段讲解视频、一张数据图、几张真东西的照片、一张地图），再按每一样去找：视频去视频站找，数去搜，照片去取。找不到的那一样退一档，用字或要点讲。
 */

/** 一篇最多先配几张图（resolveFinds 一次最多取六样）。 */
const MAX_PICTURES = 6;

/** 详情的几类，每一类对标做这类内容最成熟的 App 的详情页（见 GENRES）。 */
export const GENRE_IDS = ["news", "match", "video", "pick", "entry", "howto", "explain"] as const;
export type Genre = (typeof GENRE_IDS)[number];

/**
 * 每一类的样子。
 * 以前不管什么卡都是「开头一段 + 三四节小标题」，新闻、比赛、视频、书看起来一个样。
 */
export const GENRES: Record<Genre, string> = {
  news: "新闻、行业动态（像一个好新闻客户端的正文）：开头一段交代谁、什么时候、做了什么、数字多少，并说出这件事对你意味着什么；中间每节讲一个「为什么重要」的理由，按分量排；有先后的几件事写成一串带日期的短列表；最后一节写你能拿它做什么，或接下来盯什么。",
  match: "比赛（像体育 App 的赛况页）：最上面一块比分图（sides，result:true）；然后是这场怎么赢的，写关键的一两局、关键时刻；技术数据写成短列表或画成图；最后一行写下一场谁对谁、几点。没打完的比赛写对阵、时间、看点。",
  video: "视频、节目（像 B 站、YouTube 观看页下面的简介）：开头一段说看完能得到什么、谁讲的、在哪个频道；然后用编号列表列它讲了哪几段（材料里有时间点就写时间点）；最后一节说适合什么时候看、看完可以接着做什么。材料里看不出它具体讲什么，就只写标题、来源和为什么推荐。",
  pick: "替你挑（像什么值得买、App Store 的对比）：第一句就说选哪个、为什么；紧跟一块对比图（两样用 sides，三样以上用带图的 items）；只讲一样时不硬凑对比，画它最能说明问题的数：现在到目标、前后变化用 change，几期的数用 series；然后每样一小段长处短处，用一两个小标题分开；最后写怎么下手：去哪买、什么时候、多少钱。",
  entry: "书、片、剧、游戏、店、去处、诗词这类有名有姓的东西（像豆瓣条目、百科词条）：第一行基本信息（作者或导演、年份、地方、价位），有评分写评分；一段话说它是什么；一段说适合谁、什么时候看或去；几样一起的，先放一块带图的 items 列出来，再每样一小段，有地方的画地图。",
  howto: "做法、教程、计划（像下厨房、Keep 的详情）：先一句说做完能得到什么、要多久；要准备的东西写成短列表；步骤写成编号列表，每步一句；有讲解视频放在步骤前面；最后写最容易做错的一两处。",
  explain: "健康、知识、自己的数据解读（像丁香医生、健康 App 的数据页）：先一句话说结论；有数据先放一块图把数画出来；再讲为什么（原理一段，有讲解视频或示意的真东西照片放在这里）；然后你能怎么做；最后写什么情况要当心。",
};

/** 规划那一步看的短说法：每一类是什么内容、对标谁（GENRES 冒号前那一截）。整页怎么排只给写的那一步（按需加载）。 */
export function genreLine(genre: Genre): string {
  return GENRES[genre].split("：")[0]!;
}

/** 卡面是视频的、替你挑的，类别是定的；别的按规划那一步认的，没认出来照新闻写。 */
export function genreOf(input: ReportInput, planned: Genre | undefined): Genre {
  if (input.media) return "video";
  if (input.job === "decide") return "pick";
  if (input.job === "do") return planned === "explain" ? "explain" : "howto";
  if (input.job === "track") return "explain";
  return planned ?? (input.job === "keep" ? "entry" : "news");
}

export interface ReportPlan {
  genre?: Genre;
  /** 要一段讲解视频：去视频站按这个找。 */
  video?: { q: string; qEn?: string; by?: string };
  /** 要一张数据图：画什么、去哪找这串数（搜索词）。 */
  chart?: { what: string; q: string };
  queries: string[];
  read: string[];
  pictures: FindRef[];
}

export const PLAN_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_plan",
    description: "交回这篇详情怎么呈现、每一样去哪找。",
    parameters: {
      type: "object",
      properties: {
        genre: { type: "string", enum: [...GENRE_IDS], description: "这张卡是哪一类，见系统提示里的那几类。" },
        video: {
          type: "object",
          description: "match、howto、explain、entry 这几类默认要（比赛的集锦、动作的演示、原理的科普、书片店诗的介绍或朗读），pick 讲产品时要上手视频；news 一般不要。",
          properties: {
            q: { type: "string", description: "在 B 站搜索框里输的话：两三个词，像大家真会搜的（「睡眠分期 科普」「世锦赛 半决赛 集锦」），不堆形容词。" },
            q_en: { type: "string", description: "同一个意思的英文搜索词。" },
            by: { type: "string", description: "知道是谁讲的就写（频道、UP 主）。" },
          },
          required: ["q"],
        },
        chart: {
          type: "object",
          description: "这件事的要点是一串能比的数（走势、几样的大小、前后变化、现在到目标）时才要。",
          properties: {
            what: { type: "string", description: "图上画什么，一句。" },
            q: { type: "string", description: "去哪找这串数：一个搜索词。材料里已经有就写空字符串。" },
          },
          required: ["what", "q"],
        },
        queries: { type: "array", maxItems: 3, items: { type: "string" }, description: "为了把事讲清楚还要搜的词，像在搜索框里输的那样；最近的事带上年月。材料够了就空着。" },
        read: { type: "array", maxItems: 3, items: { type: "string" }, description: "要读原文的网址，只能从材料里出现过的网址里挑：最有分量、最可能有细节和数据的原始报道。" },
        pictures: {
          type: "array",
          maxItems: MAX_PICTURES,
          description: "要配照片的真东西：具体的人、地方、书、片、菜、摸得着的产品、公司的标志。接口、功能、版本、策略、趋势这类没有样子的不配；没有就空着。",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "这张图叫什么，写的时候按这个名字放进图里。" },
              find: { type: "string", enum: PLATE_FINDS },
              q: { type: "string", description: "它本身的全名（西方的用原名），不写它所属的公司、品类。" },
            },
            required: ["name", "find", "q"],
          },
        },
      },
      required: ["genre", "queries", "read", "pictures"],
      additionalProperties: false,
    },
  },
};

function today(input: ReportInput): string {
  return `今天是 ${formatLocalISO(input.now, input.timezone).slice(0, 10)}。`;
}

export function planMessages(input: ReportInput): ChatMessage[] {
  const system = `他在 Sofy 里点开了一张卡，你在定这一页详情怎么给他看。先定呈现，再去找内容：
1. 这张卡是哪一类（genre），每一类对标做这类内容最好的 App：
${GENRE_IDS.map((id) => `- ${id}：${genreLine(id)}`).join("\n")}
2. 像那一类最好的 App 会怎么给他看：一段讲解视频（video，比赛、做法、讲解、条目、推荐的工具和产品这几类都配一段）、一张数据图（chart，有一串数或前后变化就一定要）、几张真东西的照片（pictures）。
3. 为了填这些、把这句话讲清楚，还要搜什么（queries）、读哪几篇原文（read）。
下面是卡上写的、你之前替他查到的笔记。笔记里会有别的事，只管和这张卡有关的。
${today(input)}调用 submit_plan 交回。`;
  // 笔记在前、卡在后：同一条线索的几张卡共用前面这段，DeepSeek 的前缀缓存用得上。
  const user = [input.thread ? `【之前查到的】\n${input.thread}` : "【之前查到的】\n（没有）", `【卡】\n${input.card}`].join("\n\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

const sameUrl = (url: string) => url.trim().replace(/#.*$/, "").replace(/\/+$/, "");

/** submit_plan 的参数：搜索词最多 3 个（数据图的搜索词另算一个）、网址最多 3 个且只认材料里出现过的；要配的图校验成 finds。 */
export function parsePlan(raw: string, allowed: Set<string>): ReportPlan {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>;
  } catch {
    return { queries: [], read: [], pictures: [] };
  }
  const text = (field: unknown, max = 100) => (typeof field === "string" && field.trim() ? field.trim().slice(0, max) : undefined);
  const list = (key: string) => {
    const entries = value[key];
    return Array.isArray(entries) ? entries.flatMap((entry) => (text(entry, 300) ? [text(entry, 300)!] : [])) : [];
  };
  const genre = GENRE_IDS.find((id) => id === value.genre);
  const videoRaw = value.video && typeof value.video === "object" ? (value.video as Record<string, unknown>) : undefined;
  const chartRaw = value.chart && typeof value.chart === "object" ? (value.chart as Record<string, unknown>) : undefined;
  const videoQ = text(videoRaw?.q);
  const chartWhat = text(chartRaw?.what, 60);
  // 「无（数据来自他的手表）」这种是在说不用搜，不是搜索词。
  const chartQ = text(chartRaw?.q)?.match(/^(无|没有|不用|空)/) ? undefined : text(chartRaw?.q);
  return {
    ...(genre ? { genre } : {}),
    ...(videoQ ? { video: { q: videoQ, ...(text(videoRaw?.q_en ?? videoRaw?.qEn) ? { qEn: text(videoRaw?.q_en ?? videoRaw?.qEn)! } : {}), ...(text(videoRaw?.by, 40) ? { by: text(videoRaw?.by, 40)! } : {}) } } : {}),
    ...(chartWhat ? { chart: { what: chartWhat, q: chartQ ?? "" } } : {}),
    queries: [...list("queries").map((query) => query.slice(0, 100)).slice(0, 3), ...(chartQ ? [chartQ] : [])],
    read: list("read").filter((url) => allowed.has(sameUrl(url))).slice(0, 3),
    pictures: parseFinds(value.pictures).filter((find) => PLATE_FINDS.includes(find.find)).slice(0, MAX_PICTURES),
  };
}
