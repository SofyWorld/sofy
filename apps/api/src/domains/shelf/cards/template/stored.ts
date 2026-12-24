import type { CardEnvelope } from "../envelope.ts";
import { catalogForm } from "./catalog.ts";

/**
 * 存在卡上（face.template）的那一份：照模板填好的样子信封，加上什么时候取的、到什么时候还算数、每张图从哪来（fill.ts 填）。
 * 单放一个文件：排卡面（compose.ts）只读它，不该连带取图、存图那些只在 Worker 里跑的代码（网页的假后端也用 compose.ts）。
 */
export interface TemplateFace extends CardEnvelope {
  fetchedAt: string;
  validUntil: string;
  /** 第几个模板成的（0 是写卡时排第一的那个）。 */
  rank: number;
  /** stock：图库按描述搜来的说明性照片（之前存的按 from 认，见 stockMedia）。 */
  media: { slot: string; from: string; stored: boolean; validUntil: string; stock?: boolean }[];
}

/**
 * 这一格是不是图库按描述搜来的照片：新存的看 stock；之前存的看来源，Openverse 给的是图库的小写代号（flickr、wikimedia），
 * 维基共享资源写中文名；原文的图记的是网站域名（带点），点名的东西记的是目录名（Steam、豆瓣这类）。
 */
export function stockMedia(entry: TemplateFace["media"][number]): boolean {
  return entry.stock === true || entry.from === "维基共享资源" || /^[a-z_]+$/.test(entry.from);
}

/**
 * 读回 face.template：样子还在目录里、字段还是一个对象、标题是左上角大标题而且写了字才认。
 * 每种样子都只有大标题；这之前套好存下的（小标题、不要标题）不算数，排卡面时先用代码出的兜底样子，
 * 后台重新套模板（templater 只挑没有 face.template 的卡）。不然旧卡一直照存下的 hidden 画（VS Code 那张 6.1.9）。
 */
export function storedTemplate(face: unknown): TemplateFace | undefined {
  const template = (face as { template?: unknown } | undefined)?.template as Partial<TemplateFace> | undefined;
  if (!template || typeof template.form !== "string" || !catalogForm(template.form) || !template.data || typeof template.data !== "object") return undefined;
  if (typeof template.background !== "string" || !template.title || !template.corner) return undefined;
  const title = template.title as { style?: unknown; text?: unknown };
  if (title.style !== "big" || typeof title.text !== "string" || !title.text.trim()) return undefined;
  return template as TemplateFace;
}
