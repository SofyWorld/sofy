import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadCatalogs } from "./catalogs.ts";
import type { Term } from "./glossary.ts";
import { put, todo } from "./manual.ts";
import { sourceHash } from "./messages.ts";

const TERMS: Term[] = [{ zh: "加量包", check: true, note: "用量包", en: "usage pack", ja: "追加パック", ko: "추가 팩", es: ["paquete extra", "paquetes extra"], "zh-Hant": "加量包" }];

/** 一个小仓库：一份消息、一份苹果字表。 */
function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "sofy-manual-"));
  mkdirSync(join(root, "apps/api/messages"), { recursive: true });
  mkdirSync(join(root, "apps/apple"), { recursive: true });
  mkdirSync(join(root, "packages"));
  writeFileSync(
    join(root, "apps/api/messages/zh-Hans.json"),
    JSON.stringify({
      "pack.bought": "买好了，加量包不会过期",
      "goal.daysLeft": { text: "还有 {count} 天", context: "目标卡上", maxLength: 20 },
      brand: "Sofy",
    }),
  );
  writeFileSync(
    join(root, "apps/apple/Localizable.xcstrings"),
    JSON.stringify({ sourceLanguage: "zh-Hans", strings: { "%@ 的 %lld 件事": {}, 收起: { comment: "按钮" } }, version: "1.0" }),
  );
  return root;
}

test("todo 只列有中文、还没翻好的，带上说明和术语；分单复数的语言留 one、other 两格", () => {
  const root = repo();
  const out = todo(loadCatalogs(root), ["en", "ja"], TERMS, new Map([["收起", { ja: "閉じる" }]]), (file, key) => (key === "收起" ? `${file.style}: Button("收起")` : undefined));
  const messages = out["apps/api/messages"]!;
  assert.deepEqual(Object.keys(messages), ["pack.bought", "goal.daysLeft"]);
  assert.deepEqual(messages["pack.bought"]!._terms, ["加量包：en usage pack，ja 追加パック（必须用）"]);
  assert.deepEqual(messages["goal.daysLeft"]!.en, { one: "", other: "" });
  assert.equal(messages["goal.daysLeft"]!.ja, "");
  assert.equal(messages["goal.daysLeft"]!._maxLength, 20);
  const apple = out["apps/apple/Localizable.xcstrings"]!;
  assert.equal(apple["收起"]!.ja, "閉じる", "有固定译法的直接填好");
  assert.equal(apple["收起"]!._context, "按钮");
  assert.equal(apple["收起"]!._code, 'apple: Button("收起")', "带上代码里用它的地方");
  assert.equal(messages["pack.bought"]!._code, undefined);
});

test("todo 把演示数据（苹果字表里 demo. 开头的 key）标成按人设另写，原文是 defaultValue", () => {
  const root = repo();
  writeFileSync(
    join(root, "apps/apple/Localizable.xcstrings"),
    JSON.stringify({
      sourceLanguage: "zh-Hans",
      strings: {
        "demo.kid.name": { comment: "演示里他女儿的名字", extractionState: "extracted_with_value", localizations: { "zh-Hans": { stringUnit: { state: "new", value: "小雨" } } } },
        收起: { comment: "按钮" },
      },
      version: "1.0",
    }),
  );
  const apple = todo(loadCatalogs(root), ["en"], TERMS, new Map())["apps/apple/Localizable.xcstrings"]!;
  assert.equal(apple["demo.kid.name"]!._source, "小雨");
  assert.match(String(apple["demo.kid.name"]!._adapt), /voice\/<语言>\.md/);
  assert.equal(apple["收起"]!._adapt, undefined);
});

test("put 全过了才写：消息记原文的哈希，苹果的标 translated，占位符照原文写、语序变了改成带序号的", () => {
  const root = repo();
  const catalogs = loadCatalogs(root);
  const result = put(
    catalogs,
    {
      "apps/api/messages": {
        "pack.bought": { _source: "说明不管", en: "Done. Usage packs don't expire.", ja: "購入しました。追加パックに期限はありません" },
        "goal.daysLeft": { en: { one: "{count} day left", other: "{count} days left" }, ko: "{count}일 남았어요" },
      },
      "apps/apple/Localizable.xcstrings": { "%@ 的 %lld 件事": { ja: "%2$lld件の%1$@のこと", en: "%@ has %lld things" } },
    },
    TERMS,
    new Map(),
  );
  assert.deepEqual(result.issues.filter((issue) => issue.level === "error"), []);
  assert.equal(result.applied, 6);
  for (const file of result.touched) file.save();

  const en = JSON.parse(readFileSync(join(root, "apps/api/messages/en.json"), "utf8")) as Record<string, string>;
  assert.equal(en["goal.daysLeft"], "{count, plural, one {{count} day left} other {{count} days left}}");
  assert.equal(en["pack.bought"], "Done. Usage packs don’t expire.", "直引号整理成弯引号");
  const state = JSON.parse(readFileSync(join(root, "apps/api/messages/_state.json"), "utf8")) as Record<string, Record<string, { hash: string; state: string }>>;
  assert.deepEqual(state.ko!["goal.daysLeft"], { hash: sourceHash({ text: "还有 {count} 天", context: "目标卡上", maxLength: 20 }), state: "translated" });

  const apple = JSON.parse(readFileSync(join(root, "apps/apple/Localizable.xcstrings"), "utf8")) as { strings: Record<string, { localizations: Record<string, { stringUnit: { state: string; value: string } }> }> };
  assert.deepEqual(apple.strings["%@ 的 %lld 件事"]!.localizations.ja!.stringUnit, { state: "translated", value: "%2$lld件の%1$@のこと" });
  assert.equal(apple.strings["%@ 的 %lld 件事"]!.localizations.en!.stringUnit.value, "%@ has %lld things");
});

test("put 有一处不过就报出来、不算写进去：少占位符、术语没用对、不分单复数的语言写了 one/other、没有这份字表", () => {
  const root = repo();
  const result = put(
    loadCatalogs(root),
    {
      "apps/api/messages": {
        "goal.daysLeft": { ja: "あと少し", ko: { one: "{count}일", other: "{count}일" } },
        "pack.bought": { en: "Done. Extra credit never expires." },
        "no.such": { en: "x" },
      },
      "apps/apple/Localizable.xcstrings": { "%@ 的 %lld 件事": { en: "%lld things for %@" } },
      "apps/web/messages": { a: { en: "x" } },
    },
    TERMS,
    new Map(),
  );
  const errors = result.issues.filter((issue) => issue.level === "error").map((issue) => `${issue.key} ${issue.lang ?? ""} ${issue.message}`);
  assert.equal(result.applied, 0);
  assert.ok(errors.some((line) => line.startsWith("goal.daysLeft ja 少了占位符 {count}")));
  assert.ok(errors.some((line) => line.startsWith("goal.daysLeft ko 这一条在这种语言里不分单复数")));
  assert.ok(errors.some((line) => line.startsWith("pack.bought en 术语没按术语表写")));
  assert.ok(errors.some((line) => line.startsWith("no.such")));
  assert.ok(errors.some((line) => line.includes("没有这份字表")));
  assert.ok(errors.some((line) => line.startsWith("%@ 的 %lld 件事 en 占位符 {1} 和原文的种类对不上")), "语序变了还按顺序写占位符");
});

test("留空的格子跳过；有固定译法的照固定的写", () => {
  const root = repo();
  const catalogs = loadCatalogs(root);
  const result = put(catalogs, { "apps/apple/Localizable.xcstrings": { 收起: { ja: "たたむ", en: "", ko: "접기" } } }, TERMS, new Map([["收起", { ja: "閉じる" }]]));
  assert.equal(result.applied, 2);
  assert.ok(result.issues.some((issue) => issue.level === "warn" && issue.message.includes("閉じる")));
  const apple = catalogs.find((file) => file.kind === "xcstrings")!;
  assert.deepEqual(apple.translations("收起", "ja"), ["閉じる"]);
  assert.equal(apple.status("收起", "en"), "missing");
});

test("只有占位符加中文标点的也要翻；以前照抄进去的算待复查，todo 重新列出来", () => {
  const root = repo();
  writeFileSync(join(root, "apps/api/messages/zh-Hans.json"), JSON.stringify({ subtitle: "{type}，{size}", pair: "{kicker}  {time}" }));
  writeFileSync(
    join(root, "apps/apple/Localizable.xcstrings"),
    JSON.stringify({
      sourceLanguage: "zh-Hans",
      strings: {
        "《%@》": { localizations: { en: { stringUnit: { state: "translated", value: "《%@》" } }, "zh-Hant": { stringUnit: { state: "translated", value: "《%@》" } } } },
        "%@ %@": {},
      },
      version: "1.0",
    }),
  );
  const catalogs = loadCatalogs(root);
  const out = todo(catalogs, ["en", "zh-Hant"], [], new Map());
  assert.deepEqual(Object.keys(out["apps/api/messages"]!), ["subtitle"], "只有空格的照抄，不用翻");
  assert.deepEqual(Object.keys(out["apps/apple/Localizable.xcstrings"]!), ["《%@》"]);
  assert.equal(out["apps/apple/Localizable.xcstrings"]!["《%@》"]!.en, "《%@》", "照抄的那句带出来改");
  assert.equal(out["apps/apple/Localizable.xcstrings"]!["《%@》"]!["zh-Hant"], undefined, "繁体本来就用这些标点");
  const apple = catalogs.find((file) => file.kind === "xcstrings")!;
  assert.equal(apple.status("《%@》", "en"), "needs_review");
  assert.equal(apple.plainTranslation("《%@》", "en"), undefined, "不拿去给别的字表复用");

  const result = put(catalogs, { "apps/api/messages": { subtitle: { en: "{type}，{size}", ja: "{type}、{size}" } }, "apps/apple/Localizable.xcstrings": { "《%@》": { en: "“%@”" } } }, [], new Map());
  assert.deepEqual(result.issues.filter((issue) => issue.level === "error").map((issue) => `${issue.key} ${issue.lang} ${issue.message}`), ["subtitle en 用了中文的全角标点"]);
  assert.equal(apple.status("《%@》", "en"), "translated");
});
