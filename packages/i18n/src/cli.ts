/**
 * 多语言流程的命令行。在仓库根目录跑 pnpm i18n <命令>（等于 pnpm --filter @sofy/i18n i18n …）。
 *
 *   status                  各字表、各语言：翻好的、缺的、待复查的
 *   check [--strict]        不联网。默认只查已有译文的占位符和原文对不对得上（pnpm check 跑这个）；
 *                           --strict 还要求五种语言都齐、没有待复查的：提审 App Store 前跑，缺一条就不让交
 *   todo [--only] [--lang]  不联网。把缺的、待复查的列成一个 JSON（原文、说明、上限、术语，每种语言留一格），
 *                           线程在会话里填好（平时都这么翻，见 manual.ts）
 *   put <文件> [--dry-run]  不联网。把填好的译文过一遍检查，全过了才写进字表（哈希、状态一起写好）
 *   translate               调模型把缺的翻上，每翻完一批就存盘。走 API 花钱，
 * 翻好的也重翻（改了术语表、说话方式、代码注释以后用）
 *       --limit <N>         每种语言最多翻几句（先试效果用）
 *       --model claude|flash  用哪个模型翻（默认 Claude Opus 5.5，flash 是 DeepSeek）
 *       --budget <人民币>   这一次最多花多少（默认 ¥3），到了自动停
 *       --dry-run           只数要翻几句、估个价，不调模型
 *       --prune             顺手删掉 Xcode 标成 stale（代码里已经没有了）的条目
 *
 * 翻译只用 DeepSeek flash。英、日、韩、西：先翻，再让它当母语编辑改一遍；繁中：OpenCC 转成台湾用词，再让它修。
 * 最后自动检查（占位符、术语、文字、标点、长度），没过的回去修一次，还不过就标成待复查（needs_review）。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { estimateCny, formatCny, parseBudget, RunBudget } from "./budget.ts";
import { loadCatalogs, type CatalogFile } from "./catalogs.ts";
import type { Issue } from "./checks.ts";
import { CodeIndex } from "./context.ts";
import { translateJobs, type Job, type Unit, type UnitResult } from "./engine.ts";
import { fixedTerms, loadFixed, loadGlossary, loadVoice } from "./glossary.ts";
import { parseLangs, TARGET_LANGS, type TargetLang } from "./languages.ts";
import { needsTranslation, put, todo, type ManualFile } from "./manual.ts";
import { claude, CLAUDE_MODEL, deepseek, MODEL, resolveApiKey, resolveClaudeAuth } from "./model.ts";
import { neutralize, pluralToken } from "./placeholders.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    lang: { type: "string" },
    only: { type: "string" },
    review: { type: "boolean", default: false },
    redo: { type: "string" },
    limit: { type: "string" },
    budget: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    prune: { type: "boolean", default: false },
    strict: { type: "boolean", default: false },
    concurrency: { type: "string" },
    model: { type: "string", default: "claude" },
  },
});

const command = positionals[0] ?? "status";

function status() {
  const catalogs = loadCatalogs(ROOT, values.only);
  if (catalogs.length === 0) {
    console.log("还没有字表。苹果的放在 apps/ 下的 .xcstrings，后端和网页的放在名叫 messages、里面有 zh-Hans.json 的目录。");
    return;
  }
  for (const file of catalogs) {
    const entries = file.entries().filter((entry) => !entry.skip && entry.source !== null && needsTranslation(entry.source, file.style));
    const parts = TARGET_LANGS.map((lang) => {
      const counts = { translated: 0, missing: 0, needs_review: 0 };
      for (const entry of entries) counts[file.status(entry.key, lang)] += 1;
      return `${lang} ${counts.translated}/${entries.length}${counts.missing ? ` 缺 ${counts.missing}` : ""}${counts.needs_review ? ` 待复查 ${counts.needs_review}` : ""}`;
    });
    console.log(`${file.rel}（${entries.length} 句）：${parts.join("，")}`);
  }
}

/** 已有译文的占位符和原文对不对得上：苹果按参数序号比种类（数字、文字），消息比名字。 */
function placeholderProblems(file: CatalogFile, source: string, translation: string): string | null {
  const want = neutralize(source, file.style);
  let got;
  try {
    got = neutralize(translation.replace(/\{\s*\w+\s*,\s*plural\s*,/g, "{"), file.style);
  } catch {
    return "译文的格式不对";
  }
  const kinds = (placeholders: { token: string; kind: string }[]) => new Map(placeholders.map((placeholder) => [placeholder.token, placeholder.kind]));
  const wantKinds = kinds(want.placeholders);
  const gotKinds = kinds(got.placeholders);
  const count = pluralToken(want);
  for (const [token, kind] of gotKinds) if (wantKinds.get(token) !== kind) return `多了或者错了占位符 ${token}`;
  for (const token of wantKinds.keys()) if (!gotKinds.has(token) && token !== count) return `少了占位符 ${token}`;
  return null;
}

function check() {
  const catalogs = loadCatalogs(ROOT, values.only);
  const errors: string[] = [];
  const gaps: string[] = [];
  for (const file of catalogs) {
    let missing = 0;
    let review = 0;
    for (const entry of file.entries()) {
      if (entry.skip || entry.source === null) continue;
      const wanted = needsTranslation(entry.source, file.style);
      for (const lang of TARGET_LANGS) {
        for (const translation of file.translations(entry.key, lang)) {
          const problem = placeholderProblems(file, entry.source, translation);
          if (problem) errors.push(`${file.rel} ${lang}「${entry.key}」：${problem}（译文：${translation}）`);
        }
        if (!wanted) continue;
        const state = file.status(entry.key, lang);
        if (state === "missing") missing += 1;
        if (state === "needs_review") review += 1;
      }
    }
    if (!missing && !review) continue;
    // 后端、网页的话是写的那个线程当场翻好再提交的，平时就要齐；苹果的字表等 land 时翻，提审前（--strict）才要齐。
    if (file.style === "apple") gaps.push(`${file.rel}：缺 ${missing} 条、待复查 ${review} 条`);
    else errors.push(`${file.rel}：缺 ${missing} 条、待复查 ${review} 条（改了 messages/zh-Hans.json 要当场翻好：pnpm i18n todo --only ${file.rel} 列出来，在会话里填好，pnpm i18n put 写回去）`);
  }
  for (const error of errors.slice(0, 50)) console.error(`✗ ${error}`);
  if (errors.length > 50) console.error(`……还有 ${errors.length - 50} 处`);
  if (values.strict) for (const gap of gaps) console.error(`✗ ${gap}（提审前要补齐：pnpm i18n todo 列出来，在会话里翻好，pnpm i18n put 写回去）`);
  else for (const gap of gaps) console.log(`· ${gap}`);
  const failed = errors.length > 0 || (values.strict && gaps.length > 0);
  console.log(failed ? "多语言检查没过。" : `多语言检查通过（${catalogs.length} 份字表）。`);
  if (failed) process.exitCode = 1;
}

interface Pending {
  unit: Unit;
  countToken: string | null;
  targets: { file: CatalogFile; key: string }[];
}

async function translate() {
  const langs = parseLangs(values.lang);
  const catalogs = loadCatalogs(ROOT, values.only);
  if (values.prune) {
    for (const file of catalogs) {
      const removed = file.prune();
      if (removed > 0) console.log(`[翻译] ${file.rel} 删掉 ${removed} 条代码里已经没有的`);
    }
  }

  // 已经翻好的句子：同一句话、同一个说明，在别的字表里翻过就直接用（只用不带占位符的）。
  const memory = new Map<string, Map<TargetLang, string>>();
  for (const file of catalogs) {
    for (const entry of file.entries()) {
      if (entry.source === null) continue;
      const key = `${entry.source}\u0000${entry.context ?? ""}`;
      for (const lang of TARGET_LANGS) {
        const text = file.plainTranslation(entry.key, lang);
        if (text === undefined) continue;
        if (!memory.has(key)) memory.set(key, new Map());
        memory.get(key)!.set(lang, text);
      }
    }
  }

  const redoFragments = (values.redo ?? "").split(",").filter(Boolean);
  const fixedTranslations = loadFixed();
  let fixed = 0;
  const pending = new Map<TargetLang, Map<string, Pending>>(langs.map((lang) => [lang, new Map()]));
  let copied = 0;
  let reused = 0;
  let codeIndex: { apple: CodeIndex; ts: CodeIndex } | null = null;
  const code = () => (codeIndex ??= { apple: new CodeIndex(ROOT, ["apps/apple"], [".swift"]), ts: new CodeIndex(ROOT, ["apps/api/src", "apps/web/src", "packages"], [".ts", ".tsx"]) });

  for (const file of catalogs) {
    for (const entry of file.entries()) {
      if (entry.skip || entry.source === null) continue;
      const wanted = needsTranslation(entry.source, file.style);
      for (const lang of langs) {
        const state = file.status(entry.key, lang);
        const redo = redoFragments.some((fragment) => entry.source!.includes(fragment));
        if (!redo && (state === "translated" || (state === "needs_review" && !values.review))) continue;
        if (!wanted) {
          file.apply(entry.key, lang, { text: entry.source }, true, null);
          copied += 1;
          continue;
        }
        const known = fixedTranslations.get(entry.source)?.[lang];
        if (known !== undefined) {
          file.apply(entry.key, lang, { text: known }, true, null);
          fixed += 1;
          continue;
        }
        const memoryKey = `${entry.source}\u0000${entry.context ?? ""}`;
        const remembered = memory.get(memoryKey)?.get(lang);
        if (!redo && remembered !== undefined && neutralize(entry.source, file.style).placeholders.length === 0) {
          file.apply(entry.key, lang, { text: remembered }, true, null);
          reused += 1;
          continue;
        }
        const id = `${file.style}\u0000${memoryKey}`;
        const queue = pending.get(lang)!;
        const existing = queue.get(id);
        if (existing) {
          existing.targets.push({ file, key: entry.key });
          continue;
        }
        const index = code();
        const snippet = file.style === "apple" ? index.apple.forAppleKey(entry.key) : index.ts.forMessageId(entry.key);
        const unit: Unit = {
          id,
          source: entry.source,
          style: file.style,
          ...(entry.context ? { context: entry.context } : {}),
          ...(snippet ? { code: snippet } : {}),
          ...(entry.maxLength !== undefined ? { maxLength: entry.maxLength } : {}),
          ...(entry.adapt ? { adapt: true } : {}),
        };
        queue.set(id, { unit, countToken: pluralToken(neutralize(entry.source, file.style)), targets: [{ file, key: entry.key }] });
      }
    }
  }
  for (const file of catalogs) file.save();
  if (copied) console.log(`[翻译] ${copied} 条没有要翻的（名字、符号、只有占位符），各语言照抄原文`);
  if (fixed) console.log(`[翻译] ${fixed} 条有固定译法（系统按钮、人工定过的），直接用`);
  if (reused) console.log(`[翻译] ${reused} 条别处翻过同一句，直接用`);

  const limit = values.limit ? Number(values.limit) : Infinity;
  const jobs: Job[] = langs.map((lang) => ({ lang, units: [...pending.get(lang)!.values()].slice(0, limit).map((item) => item.unit) })).filter((job) => job.units.length > 0);
  const total = jobs.reduce((sum, job) => sum + job.units.length, 0);
  if (total === 0) {
    console.log("[翻译] 没有要翻的。");
    return;
  }
  // 估价：每句每种语言两遍，按带上下文的输入、带思考的输出算（繁中只有一遍，按两遍估偏贵）。
  if (values.model !== "claude" && values.model !== "flash") throw new Error(`--model 只能是 claude 或 flash，收到的是 ${values.model}`);
  const modelSpec = values.model === "claude" ? `anthropic:${CLAUDE_MODEL}` : `deepseek:${MODEL}`;
  // Claude 不开思考，输出只有译文；flash 带思考。
  const estimate = estimateCny([{ model: modelSpec, count: total * 2, prompt: 320, completion: values.model === "claude" ? 80 : 170 }]);
  const summary = jobs.map((job) => `${job.lang} ${job.units.length}`).join("、");
  if (values["dry-run"]) {
    console.log(`[翻译] 要翻：${summary}，一共 ${total} 句次，估计 ${formatCny(estimate)}（--dry-run，没调模型）`);
    return;
  }

  const budget = new RunBudget("翻译", parseBudget(values.budget));
  budget.announce(estimate, `${summary}，一共 ${total} 句次`);
  const onUsage = (usage: { prompt: number; cached: number; completion: number }) => budget.record({ model: modelSpec, ...usage });
  const model = values.model === "claude" ? claude({ ...resolveClaudeAuth(ROOT), onUsage }) : deepseek({ apiKey: resolveApiKey(ROOT), onUsage });
  const glossary = loadGlossary();
  const terms = [...glossary, ...fixedTerms(fixedTranslations, glossary)];
  const results = await translateJobs(jobs, {
    model,
    terms,
    voice: (lang) => loadVoice(lang),
    concurrency: values.concurrency ? Number(values.concurrency) : 4,
    onResults: (batch) => {
      for (const result of batch) {
        const item = pending.get(result.lang)!.get(result.unit.id)!;
        for (const target of item.targets) target.file.apply(target.key, result.lang, result.output, result.ok, item.countToken);
      }
      for (const file of catalogs) file.save();
    },
    log: (line) => console.log(line),
  });
  report(results);
  budget.finish();
}

function shortText(result: UnitResult): string {
  const output = result.output;
  return "text" in output ? output.text : `${output.one} | ${output.other}`;
}

function report(results: UnitResult[]) {
  for (const lang of TARGET_LANGS) {
    const mine = results.filter((result) => result.lang === lang);
    if (mine.length === 0) continue;
    const bad = mine.filter((result) => !result.ok).length;
    const edited = mine.filter((result) => result.edited).length;
    console.log(`[翻译] ${lang}：${mine.length} 句，母语编辑改了 ${edited} 句${bad ? `，${bad} 句没过检查、标成待复查` : ""}`);
  }
  const needsReview = results.filter((result) => !result.ok);
  for (const result of needsReview.slice(0, 30)) console.log(`  待复查 ${result.lang}「${result.unit.source}」→「${shortText(result)}」：${errorsOf(result.issues)}`);
  const long = results.filter((result) => result.ok && result.issues.some((issue) => issue.level === "warn"));
  if (long.length > 0) console.log(`[翻译] ${long.length} 句比原文长很多或换行不同，排版检查时留意（详见报告文件）`);
  const dir = join(ROOT, "eval", "i18n");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(path, JSON.stringify(results.map((result) => ({ lang: result.lang, source: result.unit.source, context: result.unit.context, output: result.output, ok: result.ok, issues: result.issues, edited: result.edited, repaired: result.repaired })), null, 2));
  console.log(`[翻译] 报告：${path}`);
}

function errorsOf(issues: Issue[]): string {
  return issues
    .filter((issue) => issue.level === "error")
    .map((issue) => issue.message)
    .join("；");
}

function listTodo() {
  const glossary = loadGlossary();
  const fixed = loadFixed();
  let index: { apple: CodeIndex; ts: CodeIndex } | null = null;
  const code = (file: CatalogFile, key: string) => {
    index ??= { apple: new CodeIndex(ROOT, ["apps/apple"], [".swift"]), ts: new CodeIndex(ROOT, ["apps/api/src", "apps/web/src", "packages"], [".ts", ".tsx"]) };
    return file.style === "apple" ? index.apple.forAppleKey(key) : index.ts.forMessageId(key);
  };
  const out = todo(loadCatalogs(ROOT, values.only), parseLangs(values.lang), [...glossary, ...fixedTerms(fixed, glossary)], fixed, code);
  const count = Object.values(out).reduce((sum, items) => sum + Object.keys(items).length, 0);
  console.log(JSON.stringify(out, null, 2));
  console.error(count ? `要翻 ${count} 条。填好以后 pnpm i18n put <这个文件>` : "没有要翻的。");
}

function putFile() {
  const path = positionals[1];
  if (!path) throw new Error("用法：pnpm i18n put <填好的 JSON>（格式照 pnpm i18n todo 打出来的）");
  const input = JSON.parse(readFileSync(path, "utf8")) as ManualFile;
  const glossary = loadGlossary();
  const fixed = loadFixed();
  // 术语和 translate 用的一样（固定译法里的按钮名也算），查出来的才一致。
  const result = put(loadCatalogs(ROOT), input, [...glossary, ...fixedTerms(fixed, glossary)], fixed);
  for (const issue of result.issues) {
    const where = `${issue.catalog} 「${issue.key}」${issue.lang ? ` ${issue.lang}` : ""}`;
    (issue.level === "error" ? console.error : console.log)(`${issue.level === "error" ? "✗" : "·"} ${where}：${issue.message}`);
  }
  const errors = result.issues.filter((issue) => issue.level === "error").length;
  if (errors > 0) {
    console.error(`${errors} 处没过，一条都没写。改好再 put。`);
    process.exitCode = 1;
    return;
  }
  if (values["dry-run"]) {
    console.log(`检查都过了，${result.applied} 条（--dry-run，没写）。`);
    return;
  }
  for (const file of result.touched) file.save();
  console.log(`写好 ${result.applied} 条（${result.touched.map((file) => file.rel).join("、") || "没有改动"}）。`);
}

async function main() {
  if (command === "status") return status();
  if (command === "check") return check();
  if (command === "todo") return listTodo();
  if (command === "put") return putFile();
  if (command === "translate") {
    // 云端会话：Node 自带的 fetch 不走 HTTPS_PROXY，代理就换不了 key。带上 NODE_USE_ENV_PROXY=1 重开自己。
    if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY !== "1") {
      const result = spawnSync(process.execPath, ["--disable-warning=UNDICI-EHPA", ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
      process.exit(result.status ?? 1);
    }
    return translate();
  }
  console.error(`不认识的命令 ${command}。用法见 packages/i18n/src/cli.ts 开头。`);
  process.exitCode = 2;
}

await main();
