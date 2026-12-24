/**
 * 人工翻译：把要翻的导出来，填好再导回去，不调模型。
 *
 *   pnpm i18n todo [--only <路径片段>] [--lang ja,ko] > 待翻.json
 *       列出缺的和待复查的：原文、说明、代码里用它的地方、字数上限、要不要按当地改写、原文里的术语和各语言的译法，
 *       每种语言留一格
 *   照 glossary.json 的术语和 voice/<语言>.md 的口吻把格子填上
 *   pnpm i18n put 待翻.json [--dry-run]
 *       和 translate 过一样的检查（占位符、术语、文字、标点、长度、禁用词），全过了才写进字表：
 *       消息写进 <语言>.json、_state.json 记原文的哈希；苹果的字表写成 translated。有一处不过就一个字都不写。
 *
 * 文件的样子：字表（相对仓库根目录）→ key → 每种语言的译文。以 _ 开头的是给人看的，put 不管。
 * 苹果的占位符照原文写（%@、%lld，语序变了写 %2$@），消息的照原文写 {名字}。
 * 分单复数（英文、西语，一句里只有一个数）可以写成 { "one": "…", "other": "…" }，一种说法对任何数都通时也可以只写一句。
 */
import { DEMO_PREFIX, type CatalogFile } from "./catalogs.ts";
import { checkDraft, hasErrors, tidy, type Draft, type Issue } from "./checks.ts";
import type { Output } from "./engine.ts";
import { renderings, termsIn, type Fixed, type Term } from "./glossary.ts";
import { CJK, LANGUAGES, TARGET_LANGS, ZH_PUNCT, type TargetLang } from "./languages.ts";
import { neutralize, pluralToken, restore, type Neutral, type PlaceholderStyle } from "./placeholders.ts";

export type Plural = { one: string; other: string };
/** 字表 → key → 一条：_source 这些是说明，其余是语言 → 译文。 */
export type ManualFile = Record<string, Record<string, Record<string, unknown>>>;

/**
 * 去掉占位符以后还有没有要翻的：中文字，或者中文才用的标点、书名号（「{type}，{size}」「《%@》」照抄进英文就是错的）。
 * 没有的（名字、符号、只有占位符）照抄原文，不用翻。
 */
export function needsTranslation(source: string, style: PlaceholderStyle): boolean {
  const text = neutralize(source, style).text.replace(/\{[^}]*\}/g, "");
  return CJK.test(text) || ZH_PUNCT.test(text);
}

function termNotes(source: string, terms: Term[], langs: readonly TargetLang[]): string[] {
  return termsIn(source, terms).map((term) => {
    const forms = langs.map((lang) => `${lang} ${renderings(term, lang)[0] ?? "（照常翻）"}`).join("，");
    return `${term.zh}：${forms}${term.check ? "（必须用）" : "（指这个意思时用）"}`;
  });
}

/**
 * 要翻的：缺的、待复查的。已经翻好的语言不列；有固定译法的直接填好。
 * code 找代码里用这句的地方（文件、行号、前后几行），翻别的线程写的句子时看得出是按钮还是标题。
 */
export function todo(
  catalogs: CatalogFile[],
  langs: readonly TargetLang[],
  terms: Term[],
  fixed: Fixed,
  code: (file: CatalogFile, key: string) => string | undefined = () => undefined,
): ManualFile {
  const out: ManualFile = {};
  for (const file of catalogs) {
    for (const entry of file.entries()) {
      if (entry.skip || entry.source === null || !needsTranslation(entry.source, file.style)) continue;
      const wanted = langs.filter((lang) => file.status(entry.key, lang) !== "translated");
      if (wanted.length === 0) continue;
      const count = pluralToken(neutralize(entry.source, file.style));
      const item: Record<string, unknown> = { _source: entry.source };
      if (entry.context) item._context = entry.context;
      const where = code(file, entry.key);
      if (where) item._code = where;
      if (entry.maxLength !== undefined) item._maxLength = entry.maxLength;
      if (entry.adapt) {
        item._adapt = entry.key.startsWith(DEMO_PREFIX)
          ? "演示数据：照 packages/i18n/voice/<语言>.md 讲 demo. 的那节，按那个人另写，不直译；名字、地方、数字和别的 demo. 句子对得上"
          : "按当地人的说法另写，不直译（例子换成当地常见的）";
      }
      const notes = termNotes(entry.source, terms, wanted);
      if (notes.length > 0) item._terms = notes;
      for (const lang of wanted) {
        const known = fixed.get(entry.source)?.[lang];
        const review = file.status(entry.key, lang) === "needs_review" ? file.translations(entry.key, lang)[0] : undefined;
        if (known !== undefined) item[lang] = known;
        else if (review !== undefined) item[lang] = review;
        else item[lang] = count && LANGUAGES[lang].plural ? { one: "", other: "" } : "";
      }
      (out[file.rel] ??= {})[entry.key] = item;
    }
  }
  return out;
}

export interface PutIssue {
  catalog: string;
  key: string;
  lang?: TargetLang;
  level: Issue["level"];
  message: string;
}

export interface PutResult {
  issues: PutIssue[];
  /** 写进去的条数（一条一种语言算一条）。 */
  applied: number;
  /** 改过的字表，save() 之后才落盘。 */
  touched: CatalogFile[];
}

function isPlural(value: unknown): value is Plural {
  return typeof value === "object" && value !== null && typeof (value as Plural).one === "string" && typeof (value as Plural).other === "string";
}

/** 照写好的译文填进字表（还没存盘）。有 error 的不填；调用的人看 issues 决定存不存。 */
export function put(catalogs: CatalogFile[], input: ManualFile, terms: Term[], fixed: Fixed): PutResult {
  const issues: PutIssue[] = [];
  const touched = new Set<CatalogFile>();
  let applied = 0;
  for (const [rel, items] of Object.entries(input)) {
    const file = catalogs.find((catalog) => catalog.rel === rel);
    if (!file) {
      issues.push({ catalog: rel, key: "", level: "error", message: "没有这份字表（写相对仓库根目录的路径，照 pnpm i18n todo 打出来的抄）" });
      continue;
    }
    const entries = new Map(file.entries().map((entry) => [entry.key, entry]));
    for (const [key, item] of Object.entries(items)) {
      const entry = entries.get(key);
      if (!entry || entry.source === null) {
        issues.push({ catalog: rel, key, level: "error", message: "字表里没有这一条（原文改过？重新 pnpm i18n todo）" });
        continue;
      }
      const neutral = neutralize(entry.source, file.style);
      const count = pluralToken(neutral);
      const entryTerms = termsIn(neutral.text, terms);
      for (const [lang, value] of Object.entries(item)) {
        if (lang.startsWith("_")) continue;
        const report = (level: Issue["level"], message: string) => issues.push({ catalog: rel, key, lang: lang as TargetLang, level, message });
        if (!(TARGET_LANGS as readonly string[]).includes(lang)) {
          report("error", `不认识的语言 ${lang}，只有 ${TARGET_LANGS.join("、")}`);
          continue;
        }
        const target = lang as TargetLang;
        // 留空的格子：这次不翻这一种。
        if (value === "" || (isPlural(value) && !value.one && !value.other)) continue;
        // 固定译法（系统按钮、人工定过的）照用，和 translate 一样。
        const known = fixed.get(entry.source)?.[target];
        if (known !== undefined) {
          if (value !== known) report("warn", `有固定译法「${known}」，用了它`);
          file.apply(key, target, { text: known }, true, null);
          touched.add(file);
          applied += 1;
          continue;
        }
        let forms: Neutral[];
        try {
          if (typeof value === "string") {
            if (/\{\s*\w+\s*,\s*plural\s*,/.test(value)) {
              report("error", "分单复数请写成 { \"one\": \"…\", \"other\": \"…\" }");
              continue;
            }
            forms = [neutralize(tidy(value, target, entry.source), file.style)];
          } else if (isPlural(value)) {
            if (!count || !LANGUAGES[target].plural) {
              report("error", "这一条在这种语言里不分单复数，写一句就行");
              continue;
            }
            forms = [neutralize(tidy(value.one, target, entry.source), file.style), neutralize(tidy(value.other, target, entry.source), file.style)];
          } else {
            report("error", "译文要么是一句话，要么是 { one, other }");
            continue;
          }
        } catch {
          report("error", "译文里的占位符格式不对");
          continue;
        }
        // 苹果的占位符按出现的顺序编号：语序变了还写 %@、%lld，参数就对错了，要写成带序号的。
        const kinds = new Map(neutral.placeholders.map((placeholder) => [placeholder.token, placeholder.kind]));
        const swapped = forms.flatMap((form) => form.placeholders).find((placeholder) => kinds.has(placeholder.token) && kinds.get(placeholder.token) !== placeholder.kind);
        if (swapped) {
          report("error", `占位符 ${swapped.token} 和原文的种类对不上：语序变了要写成带序号的（%1$@、%2$lld）`);
          continue;
        }
        const draft: Draft = forms.length === 1 ? { text: forms[0]!.text } : { one: forms[0]!.text, other: forms[1]!.text };
        const found = checkDraft({ lang: target, source: neutral, draft, terms: entryTerms, ...(entry.maxLength !== undefined ? { maxLength: entry.maxLength } : {}), pluralToken: count });
        for (const issue of found) report(issue.level, issue.message);
        if (hasErrors(found)) continue;
        const output: Output =
          "text" in draft
            ? { text: restore(draft.text, neutral, file.style) }
            : { one: restore(draft.one, neutral, file.style), other: restore(draft.other, neutral, file.style) };
        file.apply(key, target, output, true, count);
        touched.add(file);
        applied += 1;
      }
    }
  }
  return { issues, applied, touched: [...touched] };
}
