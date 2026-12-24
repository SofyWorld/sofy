/** SofyAgent 的部件共用的常量、类型和小函数（原来在 sofy-agent.ts 顶上和末尾）。 */
import type { CatalogEntry, FeedItem, FileRef } from "@sofy/protocol";
import { GENRES } from "@sofy/world";
import { cardParametersWithBlocks } from "../../domains/tools/cards.ts";
import { hostView } from "../../domains/world/world-doc.ts";
import { submitPlanTool } from "../../domains/proactive/proactive.ts";

/** 找邀请卡时往回翻多少条（接受邀请、从世界回来改存档时用）。不是回话带的原文条数，那个见 reply-tools.ts 的 contextWindow。 */
export const INVITE_LOOKBACK = 60;
export { SECTIONS_EDIT_MS } from "../../domains/memory/rules.ts";
/** 计划那一步交回结果用的工具：卡的写法照 show_card。 */
export const PLAN_TOOL = submitPlanTool(cardParametersWithBlocks());
/** 找可点选项时往回看几条。 */
export const CHOICE_LOOKBACK = 20;
/** 系统提示里带最近几趟旅程。 */
export const RECENT_JOURNEYS = 5;
/** 打开 App 时首页先拿的最近几条：够铺满一屏多，冷启动不用等整段历史。 */
export const SYNC_PAGE = 40;
/** 往上翻时每次多取几条。 */
export const HISTORY_PAGE = 40;
/** 记住的"见过的种子"上限，开新世界时避开它们。 */
export const MAX_SEEN_SEEDS = 300;
/** 刚发来的文件，一轮里最多把多少字直接放进上下文（几个文件平分），再多的让 Sofy 用 read_file 往后翻。 */
export const FILE_CONTEXT_CHARS = 32_000;

/** 邀请卡背后的参数，点"去看看"时用它开世界。 */
export interface InviteData {
  purpose: "fun" | "reality";
  genreId?: string;
  presetTitle?: string;
  wish?: string;
  reality?: string;
  worldId?: string;
}

export { CONTINUITY_ITEMS } from "../../domains/conversation/rules.ts";


/** 正在清空数据的标记，见 eraseAccount。 */
export const ERASING_KEY = "sofy:erasing";

/** 网页标签页、电脑版在后台待了这么久又回到前台，当成他又打开了一次 App（和 iPhone 打开时一样）。 */
export const REOPEN_AFTER_MS = 5 * 60_000;

/** /me/recap 的回答，见 SofyAgent.recap。 */
export interface Recap {
  /** 对话流第一条的时间：他和 Sofy 从哪天开始。新号还没说过话是 null。 */
  since: string | null;
  /** 到今天是第几天（不足一天算一天）。 */
  days: number;
  remembered: number;
  reachedOut: number;
  skillRuns: number;
  finds: { title: string; day: string }[];
}


/** 世界页"推荐"：推荐位上的题材下的预设剧本。 */
export function catalog(): CatalogEntry[] {
  return GENRES.filter((genre) => genre.featured).flatMap((genre) =>
    genre.presetScenarios.map((preset) => ({
      genreId: genre.id,
      genreName: genre.name,
      presetTitle: preset.title,
      title: preset.title,
      description: preset.description,
      tags: preset.tags ?? [],
      host: hostView(genre),
    })),
  );
}

export { blockText, describeNotes, describePlan } from "../../domains/conversation/feed-text.ts";
export type { Initiative, ReminderPayload, SkillRunPayload } from "../../domains/kernel/types.ts";

/** 文件里一个字都抽不出来时，告诉模型为什么，好让它照实跟他说、给出办法。 */
export function unreadableReason(file: FileRef): string {
  const extension = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  if (file.kind === "pdf") return "这个 PDF 里没有能读的文字，多半是扫描件或者加了密。可以请他截几张图发过来。";
  if (["doc", "xls", "ppt"].includes(extension)) return "这是 Office 的老格式，读不出文字。请他另存为 docx、xlsx、pptx 或 PDF 再发。";
  if (["pages", "numbers", "key"].includes(extension)) return "这是苹果 iWork 的格式，读不出文字。请他在手机上导出成 PDF 再发。";
  return "这个文件读不出文字，你看不到内容。照实说，问他里面是什么，或者请他换个格式。";
}

/** 以前 Sofy 第一次连上时自己先说的那句开场白（"我是 Sofy。……"）。 */
export function isSeededGreeting(item: FeedItem): boolean {
  if (item.body.type !== "sofy" || item.body.blocks.length !== 1) return false;
  const [block] = item.body.blocks;
  return block?.type === "paragraph" && block.text.startsWith("我是 Sofy。");
}

/** 对话流里的一条写成看板上的一行字；时间戳这类不显示的返回 null。 */
export function transcriptLine(body: FeedItem["body"]): string | null {
  switch (body.type) {
    case "user":
      return `${body.text}${body.images?.length ? `［${body.images.length} 张图］` : ""}`;
    case "sofy":
      return body.blocks.map((block) => (block.type === "numbered" ? block.items.join("；") : block.type === "source" ? `［来源］${block.title}` : block.text)).join("\n");
    case "card":
      return `［卡片］${body.title}`;
    case "page":
      return `［排卡］${body.ask}`;
    case "note":
      return body.text;
    case "nudge":
      return "［戳了一下］";
    case "timestamp":
      return null;
    default:
      return `［${body.type}］`;
  }
}

/** 认新号时往回看多少条对话流：这么多条以内就到头了、他说过的话又不到十句，才算刚认识。 */
export const NEWCOMER_PAGE = 80;

