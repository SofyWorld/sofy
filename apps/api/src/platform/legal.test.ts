import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS, type Lang } from "@sofy/i18n/lang";
import { legalPage } from "./legal.ts";

async function render(href: string, lang: Lang = "zh-Hans"): Promise<string> {
  const response = legalPage(new URL(href), lang);
  assert.ok(response, href);
  return response.text();
}

test("中文的隐私政策和以前一样，日期按中文写", async () => {
  const html = await render("https://example.com/privacy");
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>Sofy 隐私政策<\/title>/);
  assert.match(html, /<p class="meta">更新于 2026年11月5日<\/p>/);
  assert.ok(html.includes("<li><b>账号信息</b>：你用苹果账号登录时，苹果给我们的一个匿名标识；用邮箱登录时，你的邮箱地址。</li>"));
  assert.ok(html.includes("<li>也可以写信到 hello@example.com 要求删除或更正。</li>"));
  assert.ok(html.includes('<footer><a href="/privacy">隐私政策</a><a href="/terms">使用条款</a><a href="/support">支持</a></footer>'));
});

test("按浏览器的语言出；地址里给了 ?lang= 就照它，页里的链接也带上", async () => {
  const ja = await render("https://example.com/terms", "ja");
  assert.match(ja, /<html lang="ja-JP">/);
  assert.ok(ja.includes('Appleの<a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">標準使用許諾契約</a>も適用されます。'));
  assert.ok(ja.includes('<a href="/privacy">プライバシーポリシー</a>'));

  const en = await render("https://example.com/support?lang=en", "ja");
  assert.match(en, /<html lang="en-US">/);
  assert.ok(en.includes("<p>Email <b>hello@example.com</b> and we’ll usually reply"));
  assert.ok(en.includes("“Settings &gt; Apple Account &gt; Subscriptions”"));
  assert.ok(en.includes('read our <a href="/privacy?lang=en">Privacy Policy</a>.'));
  assert.ok(en.includes('<a href="/terms?lang=en">Terms of Use</a>'));

  const hant = await render("https://example.com/privacy?lang=zh-TW");
  assert.match(hant, /<html lang="zh-TW">/);
  assert.ok(hant.includes('<a href="/support?lang=zh-Hant">支援</a>'));
});

test("六种语言的四页都写全了：没有剩下的记号，标签成对", async () => {
  for (const lang of LANGS) {
    for (const path of ["/", "/privacy", "/terms", "/support"]) {
      const html = await render(`https://example.com${path}`, lang);
      const body = html.slice(html.indexOf("<main>"));
      assert.doesNotMatch(body, /\{[A-Za-z]+\}|\u0000/, `${lang} ${path}`);
      assert.equal(body.split("<b>").length, body.split("</b>").length, `${lang} ${path}`);
      assert.equal(body.split("<a ").length, body.split("</a>").length, `${lang} ${path}`);
    }
  }
});

test("api.example.com 的根路径和别的地址不出网页；网页按语言缓存", () => {
  assert.equal(legalPage(new URL("https://api.example.com/"), "en"), null);
  assert.equal(legalPage(new URL("https://example.com/nope"), "en"), null);
  const response = legalPage(new URL("https://api.example.com/privacy/"), "en");
  assert.equal(response?.headers.get("vary"), "Accept-Language");
});
