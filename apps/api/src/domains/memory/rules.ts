import type { Memory, TranscriptLine } from "@sofy/memory";
import type { FeedBody, FeedItem } from "@sofy/protocol";
import { describeCard } from "../shelf/card-text.ts";
import { blockText, describeNotes, describePlan } from "../conversation/feed-text.ts";

/** 一段对话收尾失败（比如模型暂时连不上）后，过多久再试。 */
export const EXTRACTION_RETRY_MS = 10 * 60_000;
/** 记忆变了以后等多久重写记忆页的概述：一段对话收尾、夜间整理、对话里记下忘掉，攒一攒再写。 */
export const SECTIONS_SETTLE_MS = 30_000;
/** 他在记忆页亲手改了、删了，很快重写，免得概述里还写着刚删掉的那条。 */
export const SECTIONS_EDIT_MS = 3_000;
/**
 * 概述重写失败（或今天花到了软上限）以后，至少隔这么久再试。以前失败了概述一直是旧的，
 * 每次打开记忆页都会再排一次 3 秒后的重写，模型一直出错时就成了一直在调。
 */
export const SECTIONS_RETRY_MS = 10 * 60_000;

/**
 * 对话流转成记忆要的对话原文（从 agent/memory-layer.ts 挪来）。只有他说的话能当证据，其余只作上下文。
 * describeEvent：日程卡写成一句（他的本地时间，卡那边给）。
 */
export function transcriptLines(items: FeedItem[], memory: Pick<Memory, "segments">, describeEvent: (event: Extract<FeedBody, { type: "event" }>) => string): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const item of items) {
    const body = item.body;
    const base = { seq: item.seq, at: item.at };
    switch (body.type) {
      case "user": {
        const [copy] = memory.segments.utterances(item.seq, item.seq);
        lines.push({ ...base, role: "user", text: body.text, ...(copy?.fromChoice ? { fromChoice: true } : {}) });
        // 照片和文件不是他的原话，单独记一行，记忆知道他发过什么。
        const attached = [body.images?.length ? `${body.images.length} 张照片` : "", ...(body.files ?? []).map((file) => `文件《${file.name}》`)].filter(Boolean);
        if (attached.length) lines.push({ ...base, role: "note", text: `他随这句发了${attached.join("、")}` });
        break;
      }
      case "sofy": {
        const text = body.blocks.map(blockText).join("\n").trim();
        if (text) lines.push({ ...base, role: "sofy", text });
        if (body.userReaction) lines.push({ ...base, role: "note", text: `他在你这条上点了 ${body.userReaction}` });
        break;
      }
      case "note":
        lines.push({ ...base, role: "note", text: body.text });
        break;
      case "nudge":
        lines.push({ ...base, role: "note", text: body.from === "user" ? "他拍了拍你" : "你拍了拍他" });
        break;
      case "invite":
        lines.push({ ...base, role: "note", text: `你邀请他去${body.title}：${body.reason}（${body.accepted ? "他去了" : "他还没去"}）` });
        break;
      case "journey":
        lines.push({ ...base, role: "note", text: `他从《${body.worldTitle}》回来了：${body.summary}` });
        break;
      case "draft":
        lines.push({ ...base, role: "note", text: `你替他写了一份草稿《${body.title}》${body.to ? `（给${body.to}）` : ""}：${body.text}` });
        break;
      case "event":
        lines.push({ ...base, role: "note", text: `你给他列了一个日程：${describeEvent(body)}` });
        break;
      case "plan":
        lines.push({ ...base, role: "note", text: `你帮他做了计划《${body.title}》：${describePlan(body)}` });
        break;
      case "notes":
        lines.push({ ...base, role: "note", text: `你帮他整理了《${body.title}》：${describeNotes(body)}` });
        break;
      case "card":
        lines.push({ ...base, role: "note", text: body.hubOnly ? `你在他主控台上放了一张卡：${describeCard(body)}` : `你递给他一张卡片：${describeCard(body)}` });
        break;
      case "page":
        lines.push({ ...base, role: "note", text: `你递给他一张卡：${body.ask}` });
        break;
      case "document":
        lines.push({ ...base, role: "note", text: `你整理给他一份资料《${body.file.name}》${body.summary ? `：${body.summary}` : ""}` });
        break;
      case "choices":
      case "timestamp":
      case "scene":
      case "host":
        break;
    }
  }
  return lines;
}
