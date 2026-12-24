import { parsePlate, plateSources } from "../shelf/cards/plate.ts";

/**
 * 正文讲了一个数从多少到多少、现在多少目标多少，模型却没画图时，后端拿正文里的这两个原数补一块前后变化（比如「年化收入 3600 万美元，年底要到 1 亿美元」）。
 * 和以前强插视频不同，这里不引进新东西，只把正文已经写了的两个数画出来，而且要有根据才补：
 * - 同一段里两个数，单位一样（3600 万美元和 1 亿美元，万、亿算同一个单位的大小）；
 * - 这一段里有「从…到」「目标」「预计」「涨到」这类说前后的词；
 * - 两个数在材料里都原样出现过（不认模型自己算的）；
 * - 全篇还没有一块数据图（series、change、sides）。只补一块。
 */

/** 量的单位：钱、人、次、台这类。「%」「个百分点」也算。 */
const UNIT = "美元|欧元|日元|英镑|港元|元|块|人民币|人|用户|次|台|辆|部|家|个|颗|吨|公里|千米|米|小时|分钟|天|步|千卡|%|％|个百分点";
const AMOUNT = new RegExp(`(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(万亿|千万|百万|万|亿|千)?\\s*(${UNIT})`, "g");
const SCALE: Record<string, number> = { 千: 1e3, 万: 1e4, 百万: 1e6, 千万: 1e7, 亿: 1e8, 万亿: 1e12 };
/** 一段话在说前后：从…到、现在…目标、预计、涨到、降到、翻倍到。 */
const MOVES = /从[^。；]{0,30}?(到|涨到|降到|增长到|变成)|目标|预计|计划|要到|冲到|冲刺|瞄准|涨到|降到|跌到|增长到|提高到|减少到|升到|翻倍|变成|(年底|年末|年内|今年|明年|月底|下个?月)[^。；]{0,4}?(过|超|达|到|突破)/;

interface Amount {
  text: string;
  value: number;
  unit: string;
  at: number;
  end: number;
}

function amounts(paragraph: string): Amount[] {
  return [...paragraph.matchAll(AMOUNT)].map((match) => ({
    text: `${match[1]}${match[2] ?? ""}${match[3]}`,
    value: Number(match[1]!.replace(/,/g, "")) * (SCALE[match[2] ?? ""] ?? 1),
    unit: match[3] === "％" ? "%" : match[3]!,
    at: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
}

/** 两个数前面那几个字，当这块图说的是什么（「年化收入约」→「年化收入」）。找不到就不写。 */
function what(paragraph: string, at: number): string | undefined {
  // 量的名字和数中间夹着时间（「年化收入在 9 月中旬约 3600 万美元」）：先把时间去掉再找名字。
  const tail = /(约|大约|将近|超过|达到|只有|已经|是|为|有|在|了|的|到|从|，|,|\s)+$/g;
  const before = paragraph
    .slice(Math.max(0, at - 24), at)
    .replace(tail, "")
    .replace(/(\d{4}\s*年\s*)?\d{1,2}\s*月\s*(\d{1,2}\s*[日号])?\s*(初|中旬|上旬|下旬|中|底|末)?$|(今年|去年|年初|年中|年底|目前|现在|当前)$/, "")
    .replace(tail, "");
  const name = /([\u4e00-\u9fa5A-Za-z]{2,6})$/.exec(before.split(/[的，,。、；\s]/).pop() ?? "")?.[1];
  // 前面的时间词不算名字（「9 月中年化收入」→「年化收入」）。
  const bare = name?.replace(/^(月中|月初|月底|月末|年中|年初|年底|年末|上旬|中旬|下旬|今年|去年|明年|目前|现在|当前)/, "");
  return bare && bare.length >= 2 && !/(说|里|年|月|日|中旬|上旬|下旬|前|后|底|初)$/.test(bare) ? bare : undefined;
}

/** 材料里有没有这个数（空格、千分位不算）。 */
function inMaterial(text: string, material: string): boolean {
  const squash = (value: string) => value.replace(/[\s,]/g, "");
  return squash(material).includes(squash(text));
}

/** 名字里有虚词、代词（「了人气和这次」）就不是一个完整的量的名字。 */
const BROKEN_NAME = /[了和与及这那把被给让就都也还又很是在着过吗呢吧啊]/;
/** 后一个数紧跟在说前后的动词后面（「年底前超过 1 亿美元」）：说的还是前一个数那个量。 */
const MOVE_BEFORE = /(到|过|超|达|突破|升至|增至|降至|涨至|变成|至|冲刺?|实现|定在|瞄准|奔着?|目标[是为：:]?|预计(会)?|计划)\s*(约|大约|将近|近)?\s*$/;
/** 后一个数后面写着它是目标（「年底 1 亿美元的目标」）：说的也是前一个数那个量。 */
const GOAL_AFTER = /^\s*(的)?(目标|小目标|计划)/;

/**
 * 两个数说的是同一个量：前一个数前面有完整的名字（「年化收入」），后一个数要么前面是同一个名字，
 * 要么紧跟在「到」「超过」这类词后面；两个数后面跟的名词也一样
 * 对不上就不补。
 */
function sameQuantity(paragraph: string, was: Amount, now: Amount): string | false {
  const label = what(paragraph, was.at);
  if (!label || BROKEN_NAME.test(label)) return false;
  // 前一个数后面紧跟着名词（「9000 万美元融资」）而后一个数后面不是它：两样东西。
  const tail = (amount: Amount) => /^\s*([\u4e00-\u9fa5]{2})/.exec(paragraph.slice(amount.end))?.[1] ?? "";
  const wasTail = tail(was);
  if (wasTail && !/^(的|了|是|和|与|左右|上下|以上|以下|多|出头)/.test(wasTail) && wasTail !== tail(now)) return false;
  if (MOVE_BEFORE.test(paragraph.slice(Math.max(was.end, now.at - 10), now.at)) || GOAL_AFTER.test(paragraph.slice(now.end))) return label;
  return what(paragraph, now.at) === label ? label : false;
}

/** 说的是还没到的：目标、预计、计划、年底要到。 */
const GOAL = /目标|预计|计划|要到|要过|冲|争取|希望|打算|(年底|年末|年内|明年|月底|下个?月)/;

/** 已经有数据图（series、change、sides）。built 给了的话只算排出来了的（数对不上被丢掉的不算）。 */
export function hasDataPlate(markdown: string, built?: readonly unknown[]): boolean {
  return plateSources(markdown).some((raw, at) => {
    if (built && !built[at]) return false;
    const plate = parsePlate(raw);
    return !!(plate?.series || plate?.change || plate?.sides);
  });
}

/** 已经画了一串数（柱子、占比）：后端不再补他自己最近几天那块。 */
export function hasSeriesPlate(markdown: string, built?: readonly unknown[]): boolean {
  return plateSources(markdown).some((raw, at) => (!built || !!built[at]) && !!parsePlate(raw)?.series);
}

/** 在第 at 段后面插一块图：返回新的正文、图的写法、它是第几块图（plates 按这个位置插）。at 是 -1 就插在第一段正文后面。 */
export function insertPlate(markdown: string, raw: string, at = -1): { markdown: string; raw: string; index: number } {
  const paragraphs = markdown.split("\n\n");
  const after = at >= 0 ? at : Math.max(0, paragraphs.findIndex((paragraph) => !/^(```|#)/.test(paragraph)));
  const index = plateSources(paragraphs.slice(0, after + 1).join("\n\n")).length;
  return { markdown: [...paragraphs.slice(0, after + 1), "```plate\n" + raw + "\n```", ...paragraphs.slice(after + 1)].join("\n\n"), raw, index };
}

/** 补出来的那块图的写法和它插在第几块图的位置；不该补就是 undefined。 */
export function changePlate(markdown: string, material: string): { markdown: string; raw: string; index: number } | undefined {
  if (hasDataPlate(markdown)) return undefined;
  const paragraphs = markdown.split("\n\n");
  for (const [at, paragraph] of paragraphs.entries()) {
    // 图（```plate 一段）、小标题、列表不补。
    if (/^(```|#|- |\d+\. )/.test(paragraph) || !MOVES.test(paragraph)) continue;
    const found = amounts(paragraph).filter((amount) => inMaterial(amount.text, material));
    for (let i = 0; i < found.length - 1; i++) {
      const was = found[i]!;
      const now = found.slice(i + 1).find((next) => next.unit === was.unit && next.value !== was.value);
      if (!now || [was.text, now.text].some((text) => [...text].length > 12)) continue;
      const label = sameQuantity(paragraph, was, now);
      if (!label) continue;
      // 后一个数是目标、预计（还没发生）：画成「现在 → 目标」，不把现在的数划掉。
      const goal = GOAL.test(paragraph.slice(was.at, now.at + now.text.length + 4));
      const raw = JSON.stringify({ change: { what: label, was: was.text, now: now.text, ...(goal ? { goal: true } : {}) } });
      return insertPlate(markdown, raw, at);
    }
  }
  return undefined;
}

/** 数后面紧跟着的量的名字（「3600 万美元年化收入说明…」→「年化收入」）。 */
function nameAfter(text: string, amount: Amount): string | undefined {
  const name = /^\s*([一-龥A-Za-z]{2,6}?)(?=说明|证明|是|的|在|已|还|就|也|只|，|。|、|；|,|\s|$)/.exec(text.slice(amount.end))?.[1];
  return name && !BROKEN_NAME.test(name) && !/^(目标|计划|左右|以上|以下|上下)/.test(name) ? name : undefined;
}

/**
 * 正文怎么写都认不出时，直接从材料里抽一对「现在多少、目标多少」
 * 材料里写着「3600 万美元年化收入……年底 1 亿美元的目标」：前一个数有完整的量名（前面或后面），
 * 后一个数在 80 字以内、同一个单位、标着是目标（目标、预计、计划、年底要到），前面没有别的量名。
 * 正文得讲到这两个数里的一个，图插在那段后面；正文一个都没讲就不补（材料里别的事的数不往这篇里画）。
 */
export function materialChange(markdown: string, material: string): { markdown: string; raw: string; index: number } | undefined {
  if (hasDataPlate(markdown)) return undefined;
  const found = amounts(material);
  const squash = (value: string) => value.replace(/[\s,]/g, "");
  const paragraphs = markdown.split("\n\n");
  for (const [i, was] of found.entries()) {
    const ahead = material.slice(Math.max(0, was.at - 8), was.at);
    if (GOAL_BEFORE.test(ahead)) continue;
    const name = what(material, was.at) ?? nameAfter(material, was);
    if (!name || BROKEN_NAME.test(name)) continue;
    for (const now of found.slice(i + 1)) {
      if (now.at - was.end > 80) break;
      if (now.unit !== was.unit || now.value === was.value) continue;
      const marked = GOAL_BEFORE.test(material.slice(Math.max(was.end, now.at - 10), now.at)) || GOAL_AFTER.test(material.slice(now.end));
      const other = what(material, now.at);
      if (!marked || (other && other !== name && !GOAL_WORD.test(other))) continue;
      const at = paragraphs.findIndex((paragraph) => !/^(```|#)/.test(paragraph) && [was.text, now.text].some((text) => squash(paragraph).includes(squash(text))));
      if (at < 0) continue;
      return insertPlate(markdown, JSON.stringify({ change: { what: name, was: was.text, now: now.text, goal: true } }), at);
    }
  }
  return undefined;
}

/** 一个数前面写着它是目标、预计。 */
const GOAL_BEFORE = /(目标|预计|计划|要到|要过|冲刺?|争取|瞄准|(年底|年末|年内|明年|月底|下个?月)[^，。；\d]{0,6})\s*(是|为|到|达到|超过|突破|过)?\s*(约|大约|将近|近)?\s*$/;
const GOAL_WORD = /目标|预计|计划|年底|年末|年内|明年/;
