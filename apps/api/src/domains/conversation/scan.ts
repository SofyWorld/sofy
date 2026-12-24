import { langFromLocale, promptLangName } from "@sofy/i18n/lang";
import type { ScanDishInfo, ScanDishLookupRequest, ScanLine, ScanLineResult, ScanRequest, ScanResult } from "@sofy/protocol";
import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { isRecord } from "../tools/kit.ts";

/**
 * 拍照识别。
 * 手机先用本机的 Vision 识出每一行字和位置，只把文字行发上来。分两步，都不思考：先只翻译，译文一行一行流回去
 * 盖在原文上（POST /scan/stream）；他点了哪道菜才认那道菜的价格、说明和提醒（POST /scan/dish）。
 * 先用现有能力（本机识字 + DeepSeek），菜品图片、评价这类第三方数据以后再接。
 */

const MAX_LINES = 200;
const MAX_LINE_TEXT = 300;

function isUnitBox(value: unknown): value is [number, number, number, number] {
  return Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === "number" && Number.isFinite(n) && n >= -0.01 && n <= 1.01);
}

/** 校验 POST /scan/stream 的请求体；不对返回 null。 */
export function parseScanRequest(raw: unknown): ScanRequest | null {
  if (!isRecord(raw) || typeof raw.locale !== "string" || raw.locale.length > 35 || !Array.isArray(raw.lines)) return null;
  if (raw.lines.length === 0 || raw.lines.length > MAX_LINES) return null;
  const lines: ScanLine[] = [];
  const ids = new Set<string>();
  for (const line of raw.lines) {
    if (!isRecord(line) || typeof line.id !== "string" || line.id.length > 16 || ids.has(line.id)) return null;
    if (typeof line.text !== "string" || line.text.length > MAX_LINE_TEXT || !isUnitBox(line.box)) return null;
    ids.add(line.id);
    lines.push({ id: line.id, text: line.text, box: line.box });
  }
  return { lines, locale: raw.locale };
}

const CURRENCIES: Record<string, string> = {
  CN: "人民币", HK: "港币", MO: "澳门元", TW: "新台币", JP: "日元", KR: "韩元", US: "美元", CA: "加元", GB: "英镑", AU: "澳元", NZ: "新西兰元", SG: "新加坡元",
  MX: "墨西哥比索", AR: "阿根廷比索", CO: "哥伦比亚比索", CL: "智利比索", PE: "秘鲁索尔",
  ES: "欧元", DE: "欧元", FR: "欧元", IT: "欧元", NL: "欧元", PT: "欧元", IE: "欧元", AT: "欧元", BE: "欧元", FI: "欧元", GR: "欧元",
};

/** 他平时用的货币，按设备地区（zh-Hans-CN 里的 CN）判断；判断不了返回 null，就不换算。 */
export function homeCurrencyFor(locale: string): string | null {
  const region = locale.split(/[-_]/).find((part) => /^[A-Z]{2}$/.test(part));
  return region ? (CURRENCIES[region] ?? null) : null;
}

/** 译文用的语言：跟着手机，六种以外的写英文。 */
export function languageFor(locale: string): string {
  return promptLangName(langFromLocale(locale));
}

export class ScanResultError extends Error {}

function text(value: unknown, field: string, limit = 400): string {
  if (typeof value !== "string" || !value.trim()) throw new ScanResultError(`${field} 缺了`);
  return value.trim().slice(0, limit);
}

function optionalText(value: unknown, limit = 200): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : undefined;
}

/**
 * 边生成边取出已经写完的译文行：参数还是半截 JSON，但 lines 里每行是不带嵌套的小对象，写完一个就能解析。
 * 只认请求里有的行 id，见过的不再给。
 */
export function completedLines(partial: string, lineIds: Set<string>, seen: Set<string>): ScanLineResult[] {
  const found: ScanLineResult[] = [];
  for (const match of partial.matchAll(/\{[^{}]*\}/g)) {
    let value: unknown;
    try {
      value = JSON.parse(match[0]);
    } catch {
      continue;
    }
    if (!isRecord(value) || typeof value.id !== "string" || !lineIds.has(value.id) || seen.has(value.id)) continue;
    const translated = optionalText(value.text, MAX_LINE_TEXT);
    if (!translated) continue;
    seen.add(value.id);
    const role = value.role === "heading" || value.role === "dish" ? value.role : "note";
    found.push({ id: value.id, text: translated, role });
  }
  return found;
}

export type ScanStreamEvent = { type: "line"; line: ScanLineResult } | { type: "result"; result: ScanResult } | { type: "error"; message: string };

// ── 先只翻译，点了再认菜──

/** 第一步：只交回逐行译文和一句标题。认菜、配价格、提醒都不在这一步做，所以快。 */
export const SUBMIT_TRANSLATION_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_translation",
    description: "交回照片上的译文。",
    parameters: {
      type: "object",
      properties: {
        lines: {
          type: "array",
          description: "要盖在照片上的译文，从上往下，一行对一行。价格、纯数字、本来就是他的语言的行不放。",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "原来那行的 id，照抄。" },
              text: { type: "string", description: "这一行的译文，和原文差不多长。菜名要译得像中餐馆菜单那样自然，不要逐字硬译。" },
              role: { enum: ["heading", "dish", "note"], description: "heading 分区标题；dish 是菜名那一行（不含下面的配料说明）；其余是 note。" },
            },
            required: ["id", "text", "role"],
          },
        },
        title: { type: "string", description: "最后写：一句话说这是什么，比如「英式小馆的晚餐菜单」。" },
      },
      required: ["lines", "title"],
    },
  },
};

export function buildTranslationSystemPrompt(language: string): string {
  return `你在帮用户看懂他刚拍下的一张照片。照片上的字已经在他手机上识别成了一行一行，每行有 id。
你只做一件事：把每行翻译成${language}，他的手机会边收边把译文盖回原来那行的位置。要快，不要解释。
- 译文一行对一行，照抄 id，长度和原文差不多。
- 识字可能有错字或者把一行拆成两行，按常识理解，不要把识别错误翻出来。
- 先写 lines（从上往下），最后写 title。
调用 submit_translation 交回，不要说别的话。`;
}

export function buildTranslationRequestText(request: ScanRequest): string {
  return `照片上的字（id、文字）：\n${request.lines.map((line) => `${line.id}\t${line.text}`).join("\n")}`;
}

/** 校验第一步的结果：对不上原来行 id 的丢掉。有菜名行就当菜单。 */
export function parseTranslation(raw: string, request: ScanRequest): ScanResult {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ScanResultError("不是 JSON");
  }
  if (!isRecord(value)) throw new ScanResultError("不是对象");
  const seen = new Set<string>();
  const lines = completedLines(JSON.stringify(Array.isArray(value.lines) ? value.lines : []), new Set(request.lines.map((line) => line.id)), seen);
  if (lines.length === 0) throw new ScanResultError("一行译文都没有");
  const isMenu = lines.some((line) => line.role === "dish");
  return { scene: isMenu ? "menu" : "text", title: text(value.title, "标题", 120), summary: "", lines, dishes: [] };
}

/** 校验 POST /scan/dish 的请求体；不对返回 null。 */
export function parseDishLookupRequest(raw: unknown): ScanDishLookupRequest | null {
  if (!isRecord(raw) || typeof raw.locale !== "string" || raw.locale.length > 35) return null;
  if (typeof raw.original !== "string" || raw.original.length > MAX_LINE_TEXT || typeof raw.translated !== "string" || raw.translated.length > MAX_LINE_TEXT) return null;
  if (!Array.isArray(raw.context) || raw.context.length > 12 || !raw.context.every((line) => typeof line === "string" && line.length <= MAX_LINE_TEXT)) return null;
  return { locale: raw.locale, original: raw.original, translated: raw.translated, context: raw.context as string[] };
}

export const SUBMIT_DISH_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_dish",
    description: "交回这道菜的信息。",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "他的语言里的菜名，自然，不要逐字硬译。" },
        price: { type: "string", description: "附近几行里属于这道菜的价格，带正确的货币符号：识字常把 ¥ 读成点号或别的符号，没印符号的也按店和语言补上（日本的店是 ¥）。找不到就不填，不要猜。" },
        priceLocal: { type: "string", description: "换算成他平时用的货币，前面加「约」；拿不准就不填。" },
        caution: { type: "string", description: "真要当心才填：生食、坚果、贝类、很辣，或者和他记忆里的忌口、过敏冲突（直接点明）。普通的奶、蛋、面粉不算。" },
        description: { type: "string", description: "一两句：这是什么、怎么做的，写给没吃过的人看。不超过 40 个字。" },
        tastes: { type: "array", items: { type: "string" }, description: "两三个口味词。" },
        order: { type: "string", description: "用菜单那种语言，跟服务员点这道菜的一句话。" },
      },
      required: ["name", "description", "tastes", "order"],
    },
  },
};

export function buildDishLookupMessages(request: ScanDishLookupRequest, aboutHim: string): ChatMessage[] {
  const currency = homeCurrencyFor(request.locale);
  return [
    { role: "system", content: `他在菜单上点了一道菜，你告诉他这是什么。用${languageFor(request.locale)}写，点菜的话用菜单那种语言。关于他的事只用来提醒忌口和过敏。调用 submit_dish 交回，不要说别的话。` },
    {
      role: "user",
      content: `${aboutHim ? `关于他：\n${aboutHim}\n\n` : ""}${currency ? `他平时用${currency}。\n\n` : ""}他点的这行：${request.original}（译文：${request.translated}）\n这行附近的原文（价格、配料可能在这里）：\n${request.context.join("\n")}`,
    },
  ];
}

export function parseDishInfo(raw: string): ScanDishInfo {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ScanResultError("不是 JSON");
  }
  if (!isRecord(value)) throw new ScanResultError("不是对象");
  const price = optionalText(value.price, 40);
  const priceLocal = optionalText(value.priceLocal, 40);
  const caution = optionalText(value.caution);
  const tastes = Array.isArray(value.tastes) ? value.tastes.filter((taste): taste is string => typeof taste === "string" && taste.trim().length > 0).slice(0, 4) : [];
  return {
    name: text(value.name, "菜名", 80),
    description: text(value.description, "说明", 200),
    tastes,
    order: text(value.order, "点菜的话", 200),
    ...(price ? { price } : {}),
    ...(priceLocal ? { priceLocal } : {}),
    ...(caution ? { caution } : {}),
  };
}
