import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FIT_FIXTURES } from "./fit-fixtures.ts";
import { previewDocument, readMeasures } from "./preview.ts";

/**
 * 卡片不出边：把样本卡用同步好的引擎在无头浏览器里真排一遍，量每个元素。
 * 版面只有真排了才量得出来，所以要一个浏览器；这台机器上没有 Chrome 就跳过（CHROME 环境变量可以指定别的）。
 */
const chrome = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(
  (path): path is string => Boolean(path && existsSync(path)),
);

test("从零排的卡，什么内容都不出卡边", { skip: chrome ? false : "没有 Chrome" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sofy-fit-"));
  try {
    const file = join(dir, "cards.html");
    writeFileSync(file, previewDocument(FIT_FIXTURES));
    const dom = execFileSync(chrome!, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=3000", "--dump-dom", `file://${file}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
    });
    const measures = readMeasures(dom);
    assert.equal(measures.length, FIT_FIXTURES.length);
    for (const measure of measures) {
      assert.equal(measure.failed, undefined, `${measure.name}：引擎出错 ${measure.failed}`);
      assert.deepEqual(measure.overflow, [], `${measure.name}：这些出了卡边`);
      assert.ok(measure.checks.includes("没有东西超出卡片"), `${measure.name}：引擎自查 ${measure.checks.join("；")}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 近期的消息卡出处点不到。出处画成链接，只认网页地址；卡角有物件时日期不放右上角，免得被物件盖住。
const NEWS = { source: "DoNews 专栏", when: "10月26日", head: "Anthropic 免费公开课上线", points: ["61 分钟，讲怎么设计 AI 的工作循环"], why: "你在跑 Claude Code，这课用得上。" };

test("消息卡的出处是能点开的原文，不是网页地址就只是字", { skip: chrome ? false : "没有 Chrome" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sofy-link-"));
  try {
    const file = join(dir, "cards.html");
    writeFileSync(
      file,
      previewDocument([
        { name: "带原文网址，卡角有耳机", spec: { t: "news", kind: "study", object: "headphones", slots: { ...NEWS, url: "https://www.donews.com/news/detail/4/5612345.html" } } },
        { name: "网址不是网页", spec: { t: "news", kind: "study", slots: { ...NEWS, url: "javascript:alert(1)" } } },
        { name: "自己写的链接", spec: { t: null, kind: "life", html: '<p class="t-body"><a href="https://example.com/a">原文</a><a href="data:text/html,x">别的</a></p>' } },
      ]),
    );
    const dom = execFileSync(chrome!, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=3000", "--dump-dom", `file://${file}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
    });
    const [linked, bad, own] = readMeasures(dom);
    assert.deepEqual(linked?.links, ["https://www.donews.com/news/detail/4/5612345.html"]);
    assert.deepEqual(linked?.overflow, []);
    assert.deepEqual(bad?.links, []);
    assert.deepEqual(own?.links, ["https://example.com/a"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** App 里卡片素材的目录（卡角的物件图在它的 obj/ 下）。 */
const CARD_ASSETS = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "../../../../../apple/CardAssets/")).href;

// Mac 上看测试卡，卡角的灯泡盖住了标题里的「Anthropic」。物件压住的字一律让开：按物件转过来以后实际占的地方，
// 旁边每一行字往左收；图还没加载完时按最高的物件算，加载完再排一遍。
test("卡角的物件不压字", { skip: chrome ? false : "没有 Chrome" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sofy-corner-"));
  try {
    const file = join(dir, "cards.html");
    writeFileSync(
      file,
      previewDocument([
        { name: "英文长标题", spec: { t: "news", kind: "study", object: "bulb", slots: { ...NEWS, source: "Anthropic", head: "Anthropic ships Claude Opus 5.5 with steadier tool use and longer context", points: ["Longer context that holds up"] } } },
        { name: "中英混排的主角", spec: { t: "news", kind: "study", object: "bulb", slots: { ...NEWS, head: "Anthropic 发布 Claude Opus 5.5" } } },
        { name: "一个数，长说明", spec: { t: "number", kind: "move", object: "shoe", slots: { label: "这个月在京都走了多少路，按手表算", value: "182 km", say: "比上个月多走了 40 公里。", facts: [{ v: "6.1 km", label: "每天平均" }] } } },
        { name: "从零排，一段字在最上面", spec: { t: null, kind: "life", object: "cup", html: '<p class="t-body">今天下午三点到五点，楼下咖啡店第二杯半价，记得叫上同事一起去喝一杯，顺便把周报对一下。</p><div class="t-display">半价</div>' } },
      ], undefined, CARD_ASSETS),
    );
    const dom = execFileSync(chrome!, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=3000", "--dump-dom", `file://${file}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
    });
    for (const measure of readMeasures(dom)) {
      assert.equal(measure.failed, undefined, `${measure.name}：引擎出错 ${measure.failed}`);
      assert.deepEqual(measure.covered, [], `${measure.name}：这些字被物件压住了`);
      assert.ok(measure.checks.includes("卡角的物件没有压住字"), `${measure.name}：${measure.checks.join("；")}`);
      assert.deepEqual(measure.overflow, [], `${measure.name}：这些出了卡边`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
