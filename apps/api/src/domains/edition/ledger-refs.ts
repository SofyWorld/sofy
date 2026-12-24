import type { LedgerEntry } from "../health/tracked.ts";

/**
 * 卡上引用了账上哪几块数、写卡那会儿是多少（记账卡写的是对话里的 16.8，账后来改成 16.9，卡一直不变）。
 * 写卡时记在 face.ledgerRefs；账变了，引用的那几天的值、那天的分项真的变了才重写这张卡（EditionService.syncLedgerCards）。
 * 后来新记的日子不算「变了」：卡讲的是写它那会儿的那几天。
 */
export interface LedgerRef {
  id: string;
  /** 引用的那几天各是多少。 */
  days: Record<string, number>;
  /** 那几天各类各多少（按天）。之前写的卡只记了最近一天：{ day, values }。 */
  parts?: Record<string, Record<string, number>> | { day: string; values: Record<string, number> };
}

/** 一块账里出现过的类别。 */
function labelsOf(entry: LedgerEntry): string[] {
  return [...new Set(entry.days.flatMap((day) => (day.parts ?? []).map((part) => part.label)))];
}

/** 那天各类各多少。 */
function partValues(day: LedgerEntry["days"][number] | undefined): Record<string, number> {
  return Object.fromEntries((day?.parts ?? []).map((part) => [part.label, part.value]));
}

/** 老卡的 { day, values } 也按天读。 */
function refParts(ref: LedgerRef): Record<string, Record<string, number>> {
  const parts = ref.parts;
  if (!parts) return {};
  if ("values" in parts && typeof parts.day === "string") return { [parts.day]: parts.values };
  return parts as Record<string, Record<string, number>>;
}

/**
 * 引用的账写成给模板看的几行：每天多少、那天各类多少，几天的话再给各类合计和总数。套模板时放进原料，图上的数照它填、也算有出处
 */
export function ledgerText(refs: LedgerRef[]): string {
  const round = (value: number) => String(Math.round(value * 100) / 100);
  return refs.flatMap((ref) => {
    const parts = refParts(ref);
    const days = Object.keys(ref.days).sort();
    const lines = days.map((day) => {
      const split = Object.entries(parts[day] ?? {}).sort(([, a], [, b]) => b - a);
      return `${shortDay(day)} ${round(ref.days[day]!)}${split.length ? `（${split.map(([label, value]) => `${label} ${round(value)}`).join("、")}）` : ""}`;
    });
    if (days.length >= 2) {
      const totals = new Map<string, number>();
      for (const day of days) for (const [label, value] of Object.entries(parts[day] ?? {})) totals.set(label, (totals.get(label) ?? 0) + value);
      const sum = days.reduce((total, day) => total + ref.days[day]!, 0);
      lines.push(`${days.length} 天合计 ${round(sum)}${totals.size ? `（${[...totals].sort(([, a], [, b]) => b - a).map(([label, value]) => `${label} ${round(value)}`).join("、")}）` : ""}`);
    }
    return lines;
  }).join("\n");
}

/** 图上有没有他账上的数（某天的、某一类的、合计）：讲他自己的数的图，画的是笔数、序号就看不懂（「打 吃 奶 买」下面 1 1 1 4）。 */
export function carriesLedger(text: string, refs: LedgerRef[]): boolean {
  const values = refs.flatMap((ref) => {
    const parts = refParts(ref);
    const days = Object.keys(ref.days);
    const totals = new Map<string, number>();
    for (const day of days) for (const [label, value] of Object.entries(parts[day] ?? {})) totals.set(label, (totals.get(label) ?? 0) + value);
    return [...days.map((day) => ref.days[day]!), ...days.flatMap((day) => Object.values(parts[day] ?? {})), ...totals.values(), days.reduce((total, day) => total + ref.days[day]!, 0)];
  });
  return values.some((value) => String(Math.round(value * 100) / 100).replace(/\D/g, "").length >= 2 && mentionsValue(text, value));
}

/** 引用的账里记过的类别（吃饭、打车）：图上的一串是这些类别时按大小排（shelf/cards/template/fill.ts byValue）。 */
export function refLabels(refs: LedgerRef[]): string[] {
  return [...new Set(refs.flatMap((ref) => Object.values(refParts(ref)).flatMap((values) => Object.keys(values))))];
}

/** 卡上的字提到了这一块：名字、类别的名字，或者某天的值（两位以上的数，免得个位数到处撞上）。 */
export function citedRefs(text: string, entries: LedgerEntry[]): LedgerRef[] {
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  const hasNumber = (value: number) => {
    const shown = String(Math.round(value * 100) / 100);
    return shown.replace(/\D/g, "").length >= 2 && new RegExp(`(?<![\\d.])${shown.replace(".", "\\.")}(?![\\d])`).test(plain);
  };
  return entries
    .filter((entry) => plain.includes(entry.title) || labelsOf(entry).some((label) => label.length >= 2 && plain.includes(label)) || entry.days.some((day) => hasNumber(day.value)))
    .map((entry) => {
      const parts = Object.fromEntries(entry.days.filter((day) => day.parts?.length).map((day) => [day.day, partValues(day)]));
      return { id: entry.id, days: Object.fromEntries(entry.days.map((day) => [day.day, day.value])), ...(Object.keys(parts).length ? { parts } : {}) };
    });
}

/** 引用的值变了没有：那几天里有一天的值变了或没了、哪天的分项变了，或者这一块不在看了。 */
export function refsChanged(refs: LedgerRef[], entries: LedgerEntry[]): boolean {
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const differ = (a: Record<string, number>, b: Record<string, number>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some((label) => a[label] === undefined || b[label] === undefined || !same(a[label]!, b[label]!));
  return refs.some((ref) => {
    const entry = entries.find((candidate) => candidate.id === ref.id);
    if (!entry) return true;
    const oldest = entry.days[0]?.day ?? "";
    const dayChanged = Object.entries(ref.days).some(([day, value]) => {
      if (day < oldest) return false;
      const now = entry.days.find((candidate) => candidate.day === day);
      return !now || !same(now.value, value);
    });
    if (dayChanged) return true;
    return Object.entries(refParts(ref)).some(([day, values]) => day >= oldest && differ(values, partValues(entry.days.find((candidate) => candidate.day === day))));
  });
}

/**
 * 卡上写着的他的数里，账上没有的那几个（卡引用了账上的哪一块才查）。账上有的：每天的值、每天各类、各类几天的合计、最近几天连着的合计。
 * 他自己记的数（exact）只认原值：49.08 写成 49.1、拿 49.1 加出来的 87.6 都不算对；目录里的数按整数、一位小数也认。
 * 账上 11/5 49.08，重写出来还是对话里的「11-06 三笔 48.98」。
 */
export function unledgered(text: string, entries: LedgerEntry[]): string[] {
  const cited = new Set(citedRefs(text, entries).map((ref) => ref.id));
  return unknownAmounts(text, entries.filter((entry) => cited.has(entry.id)));
}

/**
 * 一张讲他自己的数的卡（写卡时记下了 ledgerRefs）和账对不上的地方：账上没有的数、讲分类讲错了的话。
 * 写卡（EditionService.writeFoundCard）和套模板（fill_card 填的大标题、图上的字，shelf/templater.ts）都按它打回重写。
 */
export function ledgerProblems(text: string, refs: LedgerRef[]): string[] {
  const entries: LedgerEntry[] = refs.map((ref) => {
    const parts = refParts(ref);
    return {
      id: ref.id,
      title: "",
      exact: ref.id.startsWith("c_"),
      days: Object.entries(ref.days).sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value, text: "", ...(parts[day] ? { parts: Object.entries(parts[day]!).map(([label, part]) => ({ label, value: part, text: "" })) } : {}) })),
      line: "",
    };
  });
  const numbers = unknownAmounts(text, entries);
  return [...(numbers.length ? [`账上没有的数：${numbers.join("、")}`] : []), ...wrongCategories(text, refs), ...bareDays(text, refs)];
}

function unknownAmounts(text: string, pool: LedgerEntry[]): string[] {
  if (!pool.length) return [];
  const known = new Set<string>();
  for (const entry of pool) {
    const add = (value: number) => {
      for (const digits of entry.exact ? [2] : [0, 1, 2]) known.add(String(Math.round(value * 10 ** digits) / 10 ** digits));
    };
    entry.days.forEach((day) => {
      add(day.value);
      day.parts?.forEach((part) => add(part.value));
    });
    for (let start = 0; start < entry.days.length; start += 1) add(entry.days.slice(start).reduce((sum, day) => sum + day.value, 0));
    for (const label of labelsOf(entry)) add(entry.days.reduce((sum, day) => sum + (partValues(day)[label] ?? 0), 0));
  }
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  const amounts = [...plain.matchAll(/[¥￥]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:元|块|分钟|小时|千卡|公里|公斤|步)/g)].map((match) => match[1] ?? match[2]!);
  return [...new Set(amounts.filter((amount) => amount.replace(/\D/g, "").length >= 2 && !known.has(String(Number(amount)))))];
}

/** 「全在」「都是」「只有」这类把花销说成一类的字眼，后面几个字内跟着类别名。 */
const ALL_IN = "(?:全|都|只|仅|统统|清一色)";

/**
 * 卡上讲分类讲错了的话：说「全在买东西」，可它讲的那几天里有一天还记了别的类
 * 只校验数是不够的。
 * 这句话讲的是哪几天：句子里写了日子或某天的总数就是那几天；没写，就是整张卡提到的日子；整张卡也没提，就是引用的每一天。
 */
export function wrongCategories(text: string, refs: LedgerRef[]): string[] {
  const problems: string[] = [];
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  for (const ref of refs) {
    const parts = refParts(ref);
    const split = Object.keys(parts).sort();
    if (!split.length) continue;
    const labels = [...new Set(split.flatMap((day) => Object.keys(parts[day]!)))];
    const daysIn = (chunk: string) => Object.keys(ref.days).filter((day) => mentionsDay(chunk, day, ref.days[day]!));
    const cardDays = daysIn(plain);
    for (const sentence of plain.split(/[。；;！？!?\n"]|\\n/)) {
      for (const label of labels) {
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (!new RegExp(`${ALL_IN}[^，,。；]{0,6}?${escaped}`).test(sentence)) continue;
        const own = daysIn(sentence);
        const scope = (own.length ? own : cardDays.length ? cardDays : split).filter((day) => parts[day]);
        const off = scope.filter((day) => Object.keys(parts[day]!).some((other) => other !== label));
        if (!off.length) continue;
        const said = sentence.trim().slice(0, 24);
        problems.push(`「${said}」说全是${label}，可${off.map((day) => `${shortDay(day)}记的是${Object.keys(parts[day]!).join("、")}`).join("，")}`);
      }
    }
  }
  return [...new Set(problems)];
}

/**
 * 标题讲的范围要和卡上别处讲的一样：标题只讲了 11/9，卡上讲的是 11/5 到 11/9 两天，就对不上
 * 标题没提哪天的不管；只看引用了的账。
 */
export function scopeProblems(title: string, rest: string, refs: LedgerRef[]): string[] {
  const problems: string[] = [];
  for (const ref of refs) {
    const days = Object.keys(ref.days).sort();
    const daysIn = (chunk: string) => days.filter((day) => mentionsDay(chunk.replace(/(\d),(?=\d{3})/g, "$1"), day, ref.days[day]!));
    const titled = daysIn(title);
    if (!titled.length) continue;
    const covered = daysIn(rest);
    const missing = covered.filter((day) => !titled.includes(day));
    if (missing.length) problems.push(`标题只讲了${titled.map(shortDay).join("、")}，卡上讲的是${covered.map(shortDay).join("、")}，标题要讲同一个范围（比如几天合计多少、哪类最多）`);
  }
  return problems;
}

/**
 * 提到某天却没写那天多少的话（「11/9 记四笔」）：讲他自己的数，提到哪天就得带上那天的数（那天的总数或某一类的数）。
 * 只看成句的字（除了日子、星期还有别的中文），图上只写着日子的标签不算。
 */
export function bareDays(text: string, refs: LedgerRef[]): string[] {
  const problems: string[] = [];
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  for (const ref of refs) {
    if (!ref.id.startsWith("c_")) continue;
    const parts = refParts(ref);
    for (const segment of plain.split(/[。；;！？!?\n"]|\\n/)) {
      for (const [day, value] of Object.entries(ref.days)) {
        if (!mentionsDate(segment, day)) continue;
        const words = segment.replace(dateRegExp(day, "g"), "").replace(/周[一二三四五六日天]|星期[一二三四五六日天]/g, "");
        if (!/[\u4e00-\u9fff]/.test(words)) continue;
        const amounts = [value, ...Object.values(parts[day] ?? {})];
        if (amounts.some((amount) => mentionsValue(words, amount))) continue;
        problems.push(`「${segment.trim().slice(0, 20)}」提到 ${shortDay(day)} 没写那天多少`);
      }
    }
  }
  return [...new Set(problems)];
}

function dateRegExp(day: string, flags = ""): RegExp {
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  return new RegExp(`(?:\\d{4}[-/.年])?(?<!\\d)0?${month}\\s*[/月.\\-]\\s*0?${date}日?(?!\\d)`, flags);
}

function mentionsDate(chunk: string, day: string): boolean {
  return dateRegExp(day).test(chunk);
}

function mentionsValue(chunk: string, value: number): boolean {
  const shown = String(Math.round(value * 100) / 100);
  return new RegExp(`(?<![\\d.])${shown.replace(".", "\\.")}(?![\\d])`).test(chunk);
}

/** 这段字提到了这一天：写着日子（11/5、11月5日、、），或者写着那天的总数。 */
function mentionsDay(chunk: string, day: string, value: number): boolean {
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  if (new RegExp(`(?<!\\d)0?${month}\\s*[/月.\\-]\\s*0?${date}(?!\\d)`).test(chunk)) return true;
  const shown = String(Math.round(value * 100) / 100);
  return shown.replace(/\D/g, "").length >= 2 && new RegExp(`(?<![\\d.])${shown.replace(".", "\\.")}(?![\\d])`).test(chunk);
}

function shortDay(day: string): string {
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
}

/** 讲他身上、他手上那些数的字眼：账上记着的几块的名字和类别，加上睡眠、步数、心率、体重、花销这些常见的。 */
const OWN_METRIC = /深睡|浅睡|快速眼动|REM|睡了|睡眠|入睡|醒了|步数|走了|心率|HRV|体重|体脂|血压|千卡|热量|花了|花销|支出|记账|喝了/;

/** 这句话的数是别人的：原文、研究、一般人、建议、举例。 */
const NOT_HIS = /原文|文章|报道|研究|调查|专家|医生|建议|指南|一般|通常|平均|正常|标准|推荐|成年人|成人|人们|多数|大多|举例|例子|比如|例如|有人|网友|作者|据|称/;

/** 带单位的数（分钟、小时、步、千卡、公斤、元……）：「6 小时 20 分」合成分钟。 */
function claimedAmounts(sentence: string): { text: string; minutes?: number; value: number }[] {
  const out: { text: string; minutes?: number; value: number }[] = [];
  const plain = sentence.replace(/(\d),(?=\d{3})/g, "$1");
  const used: [number, number][] = [];
  for (const match of plain.matchAll(/(\d+(?:\.\d+)?)\s*(?:个)?(?:小时|时)\s*(\d+)\s*分(?:钟)?/g)) {
    out.push({ text: match[0], minutes: Number(match[1]) * 60 + Number(match[2]), value: Number(match[1]) * 60 + Number(match[2]) });
    used.push([match.index!, match.index! + match[0].length]);
  }
  for (const match of plain.matchAll(/(\d+(?:\.\d+)?)\s*(分钟|小时|步|千卡|大卡|公斤|斤|元|块|次\/分|毫秒|杯)/g)) {
    if (used.some(([from, to]) => match.index! >= from && match.index! < to)) continue;
    const value = Number(match[1]);
    const minutes = match[2] === "分钟" ? value : match[2] === "小时" ? value * 60 : undefined;
    out.push({ text: match[0], value, ...(minutes !== undefined ? { minutes } : {}) });
  }
  return out;
}

/**
 * 卡上讲成他的、账上却没有的数。
 * 一句话讲的是他身上、他手上的那块（睡眠、步数、花销……，或者账上那几块的名字、类别），又没说是原文、研究、一般人的数，
 * 句子里带单位的数就得在他账上找得到：某天的值、某一类、几天合计，按整数、一位、两位小数都认，分钟和「几小时几分」互认。
 * 账上压根没有这一块（没记睡眠分期），这样的数一律不算他的。
 */
export function unownedNumbers(text: string, entries: LedgerEntry[]): string[] {
  return [...new Set(offLedger(text, entries).filter((claim) => !claim.attributed).map((claim) => claim.text))];
}

/** 讲他身上那几块、账上又找不到的数，一处一条；attributed 是这句写明了是原文、研究、一般人的。 */
function offLedger(text: string, entries: LedgerEntry[]): { text: string; value: number; attributed: boolean }[] {
  const words = entries.flatMap((entry) => [entry.title, ...labelsOf(entry)]).filter((word) => word.length >= 2);
  const known: number[] = [];
  for (const entry of entries) {
    entry.days.forEach((day) => {
      known.push(day.value);
      day.parts?.forEach((part) => known.push(part.value));
    });
    for (let start = 0; start < entry.days.length; start += 1) known.push(entry.days.slice(start).reduce((sum, day) => sum + day.value, 0));
    for (const label of labelsOf(entry)) known.push(entry.days.reduce((sum, day) => sum + (partValues(day)[label] ?? 0), 0));
  }
  const matches = (claim: { minutes?: number; value: number }) => known.some((value) =>
    [0, 1, 2].some((digits) => Math.round(value * 10 ** digits) / 10 ** digits === claim.value)
    || (claim.minutes !== undefined && Math.abs(value - claim.minutes) <= 1)
    || (claim.minutes !== undefined && Math.round((value / 60) * 10) / 10 === Math.round((claim.minutes / 60) * 10) / 10)
    // 睡眠有的地方按小时记（6.33）：分钟乘回去比。
    || (claim.minutes !== undefined && value < 24 && Math.abs(value * 60 - claim.minutes) <= 1));
  const found: { text: string; value: number; attributed: boolean }[] = [];
  for (const sentence of text.split(/[。；;！？!?\n"，,]|\\n/)) {
    if (!OWN_METRIC.test(sentence) && !words.some((word) => sentence.includes(word))) continue;
    const attributed = NOT_HIS.test(sentence);
    for (const claim of claimedAmounts(sentence)) {
      if (claim.value < 10 && Number.isInteger(claim.value) && claim.minutes === undefined) continue;
      if (!matches(claim)) found.push({ text: claim.text.trim(), value: claim.minutes ?? claim.value, attributed });
    }
  }
  return found;
}

/**
 * 打回重写时给模型的那几句：哪几个数说成了他的、账上却没有，怎么改。没有就是空的。
 * 给了标题（连卡上的大字）就再管两条：
 * 标题里不许有账上没有的个人数，写明原文也不行，也不许拿「原文：」开头；原文的数在正文里最多提一次。
 */
export function unownedProblem(text: string, entries: LedgerEntry[], title = ""): string[] {
  const numbers = unownedNumbers(`${title}\n${text}`, entries);
  const inTitle = [...new Set(offLedger(title, entries).map((claim) => claim.text))];
  const counts = new Map<number, string[]>();
  for (const claim of offLedger(text, entries).filter((entry) => entry.attributed)) counts.set(claim.value, [...(counts.get(claim.value) ?? []), claim.text]);
  const repeated = [...counts.values()].filter((list) => list.length > 1).map((list) => list[0]!);
  return [
    ...(numbers.length ? [`这些数说成了他的，可他账上没有：${numbers.join("、")}；是原文、研究里的数就写明是原文里的，不然别写`] : []),
    ...(inTitle.length ? [`标题、大字里有他账上没有的数：${inTitle.join("、")}；标题不拿原文、研究里的数当主角（写明「原文」也不行），讲这篇教他看什么、他自己账上记着的`] : []),
    ...(/^\s*(原文|文章|研究|报道)\s*[:：]/.test(title) ? ["标题别用「原文：」这类开头，直接讲这件事"] : []),
    ...(repeated.length ? [`原文的数在正文里只提一次、写明是原文举的例子：${repeated.join("、")}`] : []),
  ];
}

/** 写好的卡（write_card 交的）按 unownedProblem 查：标题和卡上的大字（face.number）算标题，别处算正文。 */
export function ownNumberProblems(card: Record<string, unknown>, entries: LedgerEntry[]): string[] {
  const face = (card.face ?? {}) as { number?: { value?: unknown; label?: unknown } };
  const big = [face.number?.label, face.number?.value].filter((part): part is string => typeof part === "string").join(" ");
  const title = [typeof card.title === "string" ? card.title : "", big].filter(Boolean).join("\n");
  const { number: _number, ...restFace } = face;
  return unownedProblem(JSON.stringify({ ...card, title: undefined, face: restFace }), entries, title);
}
