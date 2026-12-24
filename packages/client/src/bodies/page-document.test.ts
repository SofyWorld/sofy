import assert from "node:assert/strict";
import { test } from "node:test";
import { documentWidth, openableLink, pageDocumentHTML, readPageMessage, sortedJSON } from "./page-document.ts";

const runtime = { version: "v1", js: 'window.Sofy={};var s="</script>";', css: ".card{color:red}", cardWidth: 353 };

test("网页宽 = 卡宽 + 40，老后端没给卡宽按 360", () => {
  assert.equal(documentWidth(runtime), 393);
  assert.equal(documentWidth(null), 400);
  assert.equal(documentWidth({}), 400);
});

test("键每一层都排好序，数组顺序不动", () => {
  assert.equal(sortedJSON({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } }), '{"a":{"c":null,"d":[{"y":2,"z":1}]},"b":1}');
});

test("拼出来的整页：基址、宽度、排好序的数据，嵌进 <script> 的东西不会提前收尾", () => {
  const html = pageDocumentHTML(
    runtime,
    { ask: "下周的跑步计划", spec: { title: "</script><b>跑</b>", t: "habit" }, base: "https://api.example.com/", playFailed: "这段没跑起来。" },
    { lang: "zh-Hans", assetBase: "https://example.com/cards/" },
  );
  assert.match(html, /^<!doctype html><html lang="zh-Hans">/);
  assert.ok(html.includes('<base href="https://example.com/cards/">'));
  assert.ok(html.includes("body{width:393px;box-sizing:border-box;padding:40px 20px 32px;overflow:hidden}"));
  assert.ok(html.includes(".card{color:red}"));
  const data = html.slice(html.indexOf("window.__page=") + "window.__page=".length, html.indexOf(";</script>"));
  assert.ok(!data.includes("<"), "数据里的 < 都转成了 \\u003c");
  assert.deepEqual(Object.keys(JSON.parse(data)), ["ask", "assets", "base", "mine", "playFailed", "spec"]);
  assert.deepEqual(JSON.parse(data).spec, { t: "habit", title: "</script><b>跑</b>" });
  assert.equal(JSON.parse(data).mine, null);
  assert.ok(html.includes('var s="<\\/script>"'), "引擎里的 </script 也转义");
  assert.equal(html.split("</script>").length - 1, 3, "整页只有自己的三个 </script>");
});

test("网页报回来的话：没带 sofyPage 记号的不认", () => {
  assert.equal(readPageMessage({ height: 300 }), null);
  assert.equal(readPageMessage("height"), null);
  assert.deepEqual(readPageMessage({ sofyPage: 1, height: 312 }), { kind: "height", height: 312 });
  assert.equal(readPageMessage({ sofyPage: 1, height: 0 }), null);
  assert.deepEqual(readPageMessage({ sofyPage: 1, ready: true }), { kind: "ready" });
  assert.deepEqual(readPageMessage({ sofyPage: 1, act: "就这个" }), { kind: "act", text: "就这个" });
  assert.equal(readPageMessage({ sofyPage: 1, act: "" }), null);
  assert.deepEqual(readPageMessage({ sofyPage: 1, touch: true }), { kind: "touch" });
  assert.deepEqual(readPageMessage({ sofyPage: 1, failed: "boom" }), { kind: "failed", reason: "boom" });
  assert.deepEqual(readPageMessage({ sofyPage: 1, open: "https://a.com/" }), { kind: "open", href: "https://a.com/" });
  assert.deepEqual(readPageMessage({ sofyPage: 1, menu: { x: 10, y: 20 } }), { kind: "menu", x: 10, y: 20 });
  assert.deepEqual(readPageMessage({ sofyPage: 1, distilled: null, request: 3 }), { kind: "distilled", request: 3, value: null });
});

test("卡里的链接只交给浏览器打开网页、邮件、电话", () => {
  assert.equal(openableLink("https://example.com/a b"), "https://example.com/a%20b");
  assert.equal(openableLink("mailto:hi@example.com"), "mailto:hi@example.com");
  assert.equal(openableLink("javascript:alert(1)"), null);
  assert.equal(openableLink("about:srcdoc#x"), null);
  assert.equal(openableLink("not a url"), null);
});
