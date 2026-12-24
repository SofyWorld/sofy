import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeClock } from "./clock.ts";
import { graphemes, StreamPacer } from "./pacer.ts";

function setup() {
  const clock = new FakeClock();
  const out: [string, string][] = [];
  const pacer = new StreamPacer((id, text) => out.push([id, text]), clock);
  return { clock, out, pacer };
}

test("吐字有节奏：积压的十拍左右吐完，不一下子贴出来", () => {
  const { clock, out, pacer } = setup();
  pacer.push("一二三四五六七八九十十一十二十三十四十五十六十七十八十九二十", "a");
  assert.equal(out.length, 0);
  clock.advance(0);
  assert.equal(out.length, 1);
  assert.equal(out[0]![1].length, 3, "30 个字积压，第一拍吐 3 个");
  clock.advance(StreamPacer.tickMs * 30);
  assert.equal(out.map(([, text]) => text).join(""), "一二三四五六七八九十十一十二十三十四十五十六十七十八十九二十");
  assert.equal(pacer.isStreaming, true, "没说完（没 done）就一直算在吐");
});

test("done 等缓冲吐干净再收尾，下一条接着吐", () => {
  const { clock, out, pacer } = setup();
  const finished: string[] = [];
  pacer.push("你好呀", "a");
  pacer.push("第二条", "b");
  pacer.finish("a", () => finished.push("a"));
  clock.advance(0);
  assert.equal(finished.length, 0, "还没吐完不收尾");
  clock.advance(StreamPacer.tickMs * 7);
  assert.deepEqual(finished, ["a"]);
  assert.equal(out.filter(([id]) => id === "a").map(([, text]) => text).join(""), "你好呀");
  assert.equal(out.filter(([id]) => id === "b").map(([, text]) => text).join(""), "第二条", "a 收尾以后接着吐 b");
  pacer.finish("b", () => finished.push("b"));
  clock.advance(StreamPacer.tickMs * 2);
  assert.deepEqual(finished, ["a", "b"]);
  assert.equal(pacer.isStreaming, false);
  assert.equal(clock.pending, 0, "吐完就停，不空转");
});

test("没在吐的 done 直接收尾", () => {
  const { pacer } = setup();
  let done = false;
  pacer.finish("x", () => (done = true));
  assert.equal(done, true);
});

test("停止：没吐的一次贴出来；撤回：丢掉也不收尾", () => {
  const { clock, out, pacer } = setup();
  pacer.push("一二三四五六七八九十", "a");
  clock.advance(0);
  pacer.flushAll();
  assert.equal(out.map(([, text]) => text).join(""), "一二三四五六七八九十");
  let finished = false;
  pacer.push("还有字", "b");
  pacer.finish("b", () => (finished = true));
  pacer.cancel("b");
  clock.advance(1000);
  assert.equal(finished, false);
  assert.equal(out.some(([id]) => id === "b"), false);
});

test("表情不劈开", () => {
  assert.deepEqual(graphemes("好👍🏽👨‍👩‍👧"), ["好", "👍🏽", "👨‍👩‍👧"]);
});
