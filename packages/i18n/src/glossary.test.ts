import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedTerms, loadFixed, loadGlossary, loadVoice, renderings, termsIn } from "./glossary.ts";
import { TARGET_LANGS } from "./languages.ts";

test("术语表每个词五种语言都有译法，每种语言都有说话方式", () => {
  for (const term of loadGlossary()) for (const lang of TARGET_LANGS) assert.ok(renderings(term, lang).length > 0, `${term.zh} 缺 ${lang}`);
  for (const lang of TARGET_LANGS) assert.ok(loadVoice(lang).length > 0);
});

test("固定译法：系统按钮五种语言都写全，人工定稿可以只写几种", () => {
  const fixed = loadFixed();
  assert.equal(fixed.get("保存")?.ja, "保存");
  for (const zh of ["好", "取消", "保存", "删除", "登录"]) for (const lang of TARGET_LANGS) assert.ok(fixed.get(zh)?.[lang], `${zh} 缺 ${lang}`);
  assert.equal(fixed.get("你好，我是 Sofy")?.en, "Hi, I’m Sofy");
  assert.equal(fixed.get("你好，我是 Sofy")?.ja, undefined);
  for (const [zh, byLang] of fixed) assert.ok(Object.keys(byLang).length > 0, `${zh} 一种语言都没写`);
});

test("固定译法里的按钮名也当术语提示，一个字的和术语表已有的不算", () => {
  const extra = fixedTerms(loadFixed(), loadGlossary());
  assert.equal(extra.find((term) => term.zh === "管理订阅")?.es, "Administrar suscripción");
  assert.equal(extra.find((term) => term.zh === "好"), undefined);
  assert.equal(extra.find((term) => term.zh === "设置"), undefined);
  assert.ok(extra.every((term) => !term.check));
});

test("句子里先认长的词：系统设置不会再拆出一个设置", () => {
  const terms = loadGlossary();
  assert.deepEqual(
    termsIn("到「系统设置 > 隐私与安全性」里打开", terms)
      .map((term) => term.zh)
      .sort(),
    ["隐私与安全性", "系统设置"].sort(),
  );
});
