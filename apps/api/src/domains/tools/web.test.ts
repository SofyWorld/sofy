import assert from "node:assert/strict";
import { test } from "node:test";
import { datedQuery, excerptOf, pickResults, siteName } from "./web.ts";

const now = new Date("2026-10-27T03:00:00Z");
const hit = (url: string, date?: string) => ({ title: url, url: `https://${url}`, ...(date ? { date } : {}) });

test("搜索词没写年份才另搜一遍带今天年月的", () => {
  assert.equal(datedQuery("NBA 总冠军", now, "Asia/Shanghai"), "NBA 总冠军 2026年10月");
  assert.equal(datedQuery("2025 NBA 总冠军", now, "Asia/Shanghai"), null);
});

test("原来那遍有新消息就只用它", () => {
  const { shown, usedDated } = pickResults([hit("a", "2026-10-20"), hit("b", "2024-01-01")], [hit("c", "2026-10-26")], now);
  assert.equal(usedDated, false);
  assert.deepEqual(shown.map((result) => result.url), ["https://a", "https://b"]);
});

test("原来那遍都旧了，换上带年月搜到的，同一个网址只留一条", () => {
  const { shown, usedDated } = pickResults([hit("a", "2025-03-01"), hit("b")], [hit("c", "2026-10-26"), hit("a/", "2025-03-01")], now);
  assert.equal(usedDated, true);
  assert.deepEqual(shown.map((result) => result.url), ["https://c", "https://a/", "https://b"]);
});

test("条数有限时新的、没日期的先进，顺序还按相关度", () => {
  const plain = [hit("old1", "2024-01-01"), hit("old2", "2024-02-01"), ...["n1", "n2", "n3", "n4", "n5", "n6"].map((url) => hit(url, "2026-10-25"))];
  const { shown } = pickResults(plain, [], now);
  assert.deepEqual(shown.map((result) => result.url), ["n1", "n2", "n3", "n4", "n5"].map((url) => `https://${url}`));
});

test("带年月的说法按搜索词的文字写，拉丁字母的按他的语言", () => {
  assert.equal(datedQuery("best ramen East Village", now, "America/New_York", "en"), "best ramen East Village October 2026");
  assert.equal(datedQuery("東京 今週末 イベント", now, "Asia/Tokyo", "ja"), "東京 今週末 イベント 2026年10月");
  assert.equal(datedQuery("서울 단풍", now, "Asia/Seoul", "ko"), "서울 단풍 2026년 10월");
  assert.equal(datedQuery("conciertos Madrid", now, "Europe/Madrid", "es"), "conciertos Madrid octubre de 2026");
});

test("带年月那遍新消息明显更多才换过去：原来那遍只有一条新的不算", () => {
  const plain = [hit("today", "2026-10-26"), ...["o1", "o2", "o3"].map((url) => hit(url, "2025-11-01"))];
  const dated = ["d1", "d2", "d3"].map((url) => hit(url, "2026-10-20"));
  const { shown, usedDated } = pickResults(plain, dated, now);
  assert.equal(usedDated, true);
  assert.deepEqual(shown.map((result) => result.url).slice(0, 4), ["https://d1", "https://d2", "https://d3", "https://today"]);
});

test("他读不懂的文字往后放，不删", () => {
  const plain = [hit("de"), hit("fr"), ...["a", "b", "c", "d", "e"].map((url) => hit(url))].map((result) => ({ ...result, title: result.url }));
  plain[0]!.title = "東京のイベント";
  plain[1]!.title = "東京 週末イベント情報";
  const { shown } = pickResults(plain.map((result, index) => (index < 2 ? result : { ...result, title: `event ${result.title}` })), [], now, "ja");
  assert.deepEqual(shown.map((result) => result.title).slice(0, 2), ["東京のイベント", "東京 週末イベント情報"]);
  const english = pickResults(plain, [], now, "latin").shown.map((result) => result.url);
  assert.equal(english.includes("https://de"), false);
});

test("来源名是十六进制就解开，没有就用域名", () => {
  assert.equal(siteName({ site_name: "57696b697065646961", url: "https://x" }), "Wikipedia");
  assert.equal(siteName({ site_name: "e4b8ade5a4aee7a4be20434e41", url: "https://x" }), "中央社 CNA");
  assert.equal(siteName({ site_name: "CNET", url: "https://x" }), "CNET");
  assert.equal(siteName({ site_name: null, url: "https://www.soundguys.com/a" }), "soundguys.com");
});

test("交给模型的那段先放 snippet，再从摘要里挑沾边的行，不要标题和导航", () => {
  const summary = "# Sony vs Apple\n\nHome > Audio > Headphones\n...\nDavid Carnoy is CNET's audio editor.\nWinner: AirPods Max 2 for build, Sony WH-1000XM6 for comfort and price.\nShipping info";
  const text = excerptOf({ summary, snippet: "Both headphones earned Editors' Choice" }, "Sony XM6 vs AirPods Max");
  assert.ok(text.startsWith("Both headphones earned"));
  assert.ok(text.includes("Winner: AirPods Max 2"));
  assert.ok(!text.includes("# Sony"));
  assert.ok(!text.includes("Shipping info"));
  assert.ok(excerptOf({ summary: "第一行没关系的话写在这里\n肉じゃがの材料と作り方はこちら" }, "肉じゃが レシピ").includes("肉じゃがの材料"));
  assert.ok(excerptOf({ summary: "x".repeat(2000) }, "abc").length <= 450);
});
