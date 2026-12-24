import { FORM_CATALOG } from "./catalog.generated.ts";

/**
 * 模板目录。
 *
 * 一张卡先定模板，再按模板的格子去找东西：模板就是卡片库里那些做好的样子，
 * 排版、颜色、图的位置都不动，只换内容。这里是后端认的那一份：forms.json 第一、二档里字段是平的那些
 * （scripts/sync-form-catalog.mjs 生成 catalog.generated.ts，别手改）。
 *
 * 一张卡怎么出（fill.ts）：写卡的模型从目录里按顺序挑两三个模板 → 照第一个模板的字段写内容，图的格子写怎么找 →
 * 每个图格去几个来源各找几张、按同一把尺子打分留最好的（slots.ts）→ 存进自己的 R2（store.ts）→ 照 forms.json 校验。
 * 必填的格子找不到、校验不过，就降到下一个模板；都不行交回原来的排法（envelope.ts，最后一档是大字卡），再不行不出这张。
 */

/** 标题只有一种：左上角大标题。 */
export type TitleStyle = "big";

export interface CatalogField {
  key: string;
  /** text number image avatar time date datetime duration percent money bool enum url list */
  type: string;
  required: boolean;
  /** 字：最多几个字；清单：最多几条。 */
  max?: number;
  /** 清单：最少几条。 */
  min?: number;
  /** 清单里每一条字的上限（item 是 text 时）。 */
  itemMax?: number;
  /** highlight 这种序号指的是哪张清单（样子里不止一张清单时，forms.json 写明）。 */
  of?: string;
  values?: string[];
  note?: string;
  example?: unknown;
  /** 清单里每一条：一种类型，或者几个字段（字段本身也可以是清单、小结构）。 */
  item?: string | CatalogField[];
  /** 小结构（type 是 object）的几个字段。 */
  fields?: CatalogField[];
}

export interface CatalogForm {
  id: string;
  name: string;
  tier: number;
  use?: string;
  title: { allowed: TitleStyle[]; default: TitleStyle; note?: string };
  fields: CatalogField[];
  backgrounds: string[];
  defaultBackground: string;
  /** 这个样子能拿照片做底（common.md「Media first」）：照片放 data.image。 */
  photoBackground: boolean;
  /** 能播的样子（4.1.2 视频、5.1.2 音频）：media 格子由后端照这件事取到的能播的东西填（shelf/playable），写卡的模型不挑。 */
  playable?: "video" | "audio";
  corner: { none: boolean; sticker: boolean; buttons: { action: string; text: string }[] };
}

/** 图的格子：这几种类型的值是一张图。 */
export const IMAGE_TYPES = new Set(["image", "avatar"]);

const BY_ID = new Map(FORM_CATALOG.map((form) => [form.id, form]));

export function catalogForm(id: string): CatalogForm | undefined {
  return BY_ID.get(id.trim());
}

export function catalogForms(): readonly CatalogForm[] {
  return FORM_CATALOG;
}

/** 一个模板里图的格子：顶层的（image、photo、cover……）和清单里每一条的（items[].image），连着要不要必填。 */
export interface ImageSlot {
  /** 顶层格子的名字，或者清单的名字。 */
  key: string;
  /** 清单里每一条的格子名；清单里每一条就是一张图时是 "" 。顶层的是 undefined。 */
  itemKey?: string;
  type: string;
  required: boolean;
  /** forms.json 里这一格的说明（「竖的封面（48×70）」写着在卡上画多大）。 */
  note?: string;
}

export function imageSlots(form: CatalogForm): ImageSlot[] {
  const out: ImageSlot[] = [];
  for (const field of form.fields) {
    if (IMAGE_TYPES.has(field.type)) out.push({ key: field.key, type: field.type, required: field.required, ...(field.note ? { note: field.note } : {}) });
    if (field.type !== "list") continue;
    if (typeof field.item === "string" && IMAGE_TYPES.has(field.item)) out.push({ key: field.key, itemKey: "", type: field.item, required: field.required });
    if (Array.isArray(field.item)) for (const sub of field.item) if (IMAGE_TYPES.has(sub.type)) out.push({ key: field.key, itemKey: sub.key, type: sub.type, required: field.required && sub.required, ...(sub.note ? { note: sub.note } : {}) });
  }
  return out;
}

/** 这个模板非有图不可：必填的图格，或者只收照片做底。 */
export function needsImage(form: CatalogForm): boolean {
  return imageSlots(form).some((slot) => slot.required) || (form.backgrounds.length === 1 && form.backgrounds[0] === "photo");
}

/** 卡片库的几大类（编号的第一位）。 */
const FAMILIES: Record<string, string> = { "1": "图表，数是主角（名字就是图的种类）", "2": "字是主角", "3": "照片是主角", "4": "视频", "5": "音频", "6": "一样东西的卡，* 是要图的" };
/** 大类的先后：表现力强的在前（common.md「Most expressive first」），视频、音频、照片、图表、东西，字最后。 */
const FAMILY_ORDER = ["4", "5", "3", "1", "6", "2"];

/**
 * 挑模板时看的短目录：按大类一行，每个模板只写编号和名字，
 * 每个模板再带半句它装的是什么内容（用法的头一个分句，图表的这半句说要什么形状的数）。整段约 2.4k 字，不随卡变，放在系统提示里能吃到缓存。
 * 挑中以后填的那一步才拿这一个模板的全部规格（用法连例子、标题规矩、字段表，fill.ts 的 fillMessages）。
 */
export function menuText(forms: readonly CatalogForm[] = FORM_CATALOG): string {
  const groups = new Map<string, string[]>();
  for (const form of [...forms].sort((a, b) => compareIds(a.id, b.id))) {
    const family = form.id.split(".")[0]!;
    // 图表也带半句：名字只说图的种类，这半句说它要什么形状的数（一天里的几段、每天一根、几个月的走势），挑的时候好对着原料里实际有的数挑
    const hint = `（${shortUse(form.use).split(/[，,：；（]/)[0]!.trim()}）`;
    const entry = `${form.id} ${form.name}${family === "6" && needsImage(form) ? "*" : ""}${hint}`;
    groups.set(family, [...(groups.get(family) ?? []), entry]);
  }
  return [...groups].sort(([a], [b]) => FAMILY_ORDER.indexOf(a) - FAMILY_ORDER.indexOf(b)).map(([family, entries]) => `${FAMILIES[family] ?? family}：${entries.join("；")}`).join("\n");
}

/** 用法的头一句：说这个样子呈现的是什么形状的内容；后面「例：」「比如：」那一串场景只给填的那一步看。 */
export function shortUse(use: string | undefined): string {
  return (use ?? "").split(/(?:例|比如)[：:]/)[0]!.trim().replace(/[。；]$/, "");
}

function compareIds(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) if ((pa[index] ?? 0) !== (pb[index] ?? 0)) return (pa[index] ?? 0) - (pb[index] ?? 0);
  return 0;
}

// MARK: 校验（照 forms.json 的 fields）

/** 字数：汉字、全角算一个，字母数字算半个（forms.json 的 max 是按中文写的）。 */
export function width(text: string): number {
  let total = 0;
  for (const char of text) total += /[\u0000-ɏ]/.test(char) ? 0.5 : 1;
  return total;
}

const TIME = /^\d{1,2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** 一个值是不是这种类型；图格要已经换成了地址（slots.ts 填好以后才校验）。错了是一句话，对了是 undefined。 */
function checkValue(type: string, value: unknown, field: Pick<CatalogField, "max" | "values" | "itemMax">, where: string): string | undefined {
  switch (type) {
    case "text": {
      if (typeof value !== "string" || !value.trim()) return `${where} 要是一段字`;
      const max = field.max ?? field.itemMax;
      return max && width(value.trim()) > max ? `${where} 最多 ${max} 个字，写了 ${width(value.trim())}` : undefined;
    }
    case "number":
    case "percent":
      return typeof value === "number" && Number.isFinite(value) ? undefined : `${where} 要是一个数`;
    case "money": {
      // 卡片库里钱写成一个数，或者带币种（{"value": 30, "currency": "CNY"}，forms.json 的例子这样写）。
      const amount = value && typeof value === "object" ? ((value as { value?: unknown; amount?: unknown }).value ?? (value as { amount?: unknown }).amount) : value;
      return typeof amount === "number" && Number.isFinite(amount) ? undefined : `${where} 要是一个数（钱）`;
    }
    case "duration":
      return (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.trim()) ? undefined : `${where} 要是一段时长`;
    case "time":
      return typeof value === "string" && TIME.test(value.trim()) ? undefined : `${where} 要写成 HH:mm`;
    case "date":
      return typeof value === "string" && DATE.test(value.trim()) ? undefined : `${where} 要写成 YYYY-MM-DD`;
    case "datetime":
      return typeof value === "string" && DATETIME.test(value.trim()) ? undefined : `${where} 要写成 YYYY-MM-DDTHH:mm`;
    case "bool":
      return typeof value === "boolean" ? undefined : `${where} 要是 true 或 false`;
    case "enum":
      return typeof value === "string" && (field.values ?? []).includes(value) ? undefined : `${where} 只能是 ${(field.values ?? []).join("、")}`;
    case "url":
      // 网页，或者打开某个 App 的地址（weixin://、music://）。
      return typeof value === "string" && /^(?:https?|[a-z][a-z0-9+.-]*):\/\/\S*$/i.test(value) ? undefined : `${where} 要是网址`;
    case "media":
      return value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string" && /^https:\/\/\S+$/.test((value as { url: string }).url) ? undefined : `${where} 没有能播的地址`;
    case "image":
    case "avatar":
      return typeof value === "string" && /^(?:https:\/\/|media\/|covers\/)\S+$/.test(value) ? undefined : `${where} 没找到图`;
    default:
      return `${where} 的类型 ${type} 后端还填不了`;
  }
}

/**
 * 照模板的字段校验一份 data，顺手去掉模板里没有的字段、修掉字前后的空白。错误一条一句，没有错误就是能画。
 * 只校验 forms.json 写明的：类型、必填、字数、清单几条、选项；清单、小结构里套的一层层照样校验。
 */
export function validateData(form: CatalogForm, data: Record<string, unknown>): { data: Record<string, unknown>; errors: string[] } {
  const errors: string[] = [];
  const out = checkFields(form.fields, data, "", errors);
  inRange(form, out, errors);
  return { data: out, errors };
}

/**
 * highlight 是这种样子那张清单里的序号，从 0 数：超出清单的（模型从 1 数，5 项写了 5）不要它，App 照默认那项亮；
 * 必填的记成错让模型重写（真机睡眠卡 highlight=5、清单只有 5 项）。
 */
function inRange(form: CatalogForm, out: Record<string, unknown>, errors: string[]): void {
  const highlight = out.highlight;
  const of = form.fields.find((field) => field.key === "highlight")?.of;
  const list = form.fields.find((field) => field.type === "list" && (of ? field.key === of : true) && Array.isArray(out[field.key]));
  if (typeof highlight !== "number" || !list) return;
  const length = (out[list.key] as unknown[]).length;
  if (Number.isInteger(highlight) && highlight >= 0 && highlight < length) return;
  delete out.highlight;
  if (form.fields.find((field) => field.key === "highlight")?.required) errors.push(`highlight 是 ${list.key} 的序号，从 0 数，要小于 ${length}`);
}

/** 一组字段（模板的一层、清单的一条、一个小结构）：留下校验过的，错误记进 errors。 */
function checkFields(fields: CatalogField[], data: Record<string, unknown>, prefix: string, errors: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const where = `${prefix}${field.key}`;
    const value = data[field.key];
    if (value === undefined || value === null || value === "") {
      if (field.required) errors.push(`${where} 是必填的`);
      continue;
    }
    const mine: string[] = [];
    const kept = checkField(field, value, where, mine);
    // 选填的格子写错了就不要它，不算错；必填的错了照记。
    if (mine.length) {
      if (field.required) errors.push(...mine);
      continue;
    }
    if (kept !== undefined) out[field.key] = kept;
  }
  return out;
}

function checkField(field: CatalogField, value: unknown, where: string, errors: string[]): unknown {
  if (field.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      errors.push(`${where} 要是一个小结构`);
      return undefined;
    }
    return checkFields(field.fields ?? [], value as Record<string, unknown>, `${where}.`, errors);
  }
  if (field.type !== "list") {
    const problem = checkValue(field.type, value, field, where);
    if (problem) {
      errors.push(problem);
      return undefined;
    }
    return typeof value === "string" ? value.trim() : value;
  }
  if (!Array.isArray(value)) {
    errors.push(`${where} 要是一串`);
    return undefined;
  }
  const items: unknown[] = [];
  value.forEach((entry, index) => {
    const at = `${where}[${index}]`;
    if (typeof field.item === "string") {
      // 每一条的字数上限是 itemMax（max 是清单最多几条）。
      // 模型常把一条字写成 {"text": "…"} 这种只有一句话的小结构：只有一个字段、是一句话的，取那句话。
      const value = field.item === "text" ? onlyText(entry) : entry;
      const problem = checkValue(field.item, value, { itemMax: field.itemMax, values: field.values }, at);
      if (problem) errors.push(problem);
      else items.push(typeof value === "string" ? value.trim() : value);
      return;
    }
    if (!Array.isArray(field.item) || !entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`${at} 要是一条`);
      return;
    }
    items.push(checkFields(field.item, entry as Record<string, unknown>, `${at}.`, errors));
  });
  if (field.min !== undefined && items.length < field.min) errors.push(`${where} 至少 ${field.min} 条，只有 ${items.length}`);
  if (field.max !== undefined && items.length > field.max) errors.push(`${where} 最多 ${field.max} 条，写了 ${items.length}`);
  return items.length ? items.slice(0, field.max ?? items.length) : undefined;
}

/** 一条字：本来就是字的照原样；只有一个字段、值是一句话的小结构，取那句话。 */
function onlyText(entry: unknown): unknown {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
  const values = Object.values(entry as Record<string, unknown>);
  return values.length === 1 && typeof values[0] === "string" ? values[0] : entry;
}
