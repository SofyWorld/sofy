import assert from "node:assert/strict";
import { test } from "node:test";
import { moodOutlines, poseSpec, SofyRig, sofyMoods, stillFrame, type SofyFrame } from "./rig.ts";

/** 固定的随机数：东张西望、眨眼间隔每次都一样。 */
const steady = () => 0.5;

function numbers(frame: SofyFrame): number[] {
  return [
    ...frame.body.flatMap((p) => [p.x, p.y]),
    ...frame.tail.flatMap((p) => [p.x, p.y]),
    ...Object.values(frame.eyes),
    frame.blink,
    frame.tilt,
    frame.scaleX,
    frame.scaleY,
    frame.hop,
    frame.time,
  ];
}

/** 按 fps 往前走 seconds 秒，返回每一帧。 */
function run(rig: SofyRig, from: number, seconds: number, fps = 60, reduceMotion = false): SofyFrame[] {
  const frames: SofyFrame[] = [];
  const count = Math.round(seconds * fps);
  for (let i = 1; i <= count; i++) frames.push(rig.advance(from + i / fps, reduceMotion));
  return frames;
}

test("五种状态来回切，每一帧的数都是有限的，身体一直是 180 个点", () => {
  const rig = new SofyRig({ random: steady });
  let now = 10;
  for (const mood of [...sofyMoods, ...sofyMoods].reverse()) {
    rig.setMood(mood);
    for (const frame of run(rig, now, 1.3)) {
      assert.equal(frame.body.length, 180);
      for (const value of numbers(frame)) assert.ok(Number.isFinite(value), `${mood} 有一帧算出了 ${value}`);
    }
    now += 1.3;
  }
});

test("身体轮廓：底边坐在地面上，左右对称，听的时候立起来", () => {
  const idle = moodOutlines().idle;
  const xs = idle.map((p) => p.x);
  const ys = idle.map((p) => p.y);
  assert.ok(Math.abs(Math.max(...ys) - 60) < 0.5, "底边贴着地面 y = 60");
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 151) < 1, "身体最宽处约 151（a = 72 再往下放宽）");
  assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 1e-9, "左右对称");
  assert.ok(Math.abs(Math.min(...ys) + 56) < 0.5, "头顶在 y = -56 附近");
  const listen = moodOutlines().listen;
  assert.ok(Math.min(...listen.map((p) => p.y)) < Math.min(...ys) - 3, "听的时候身体立起来，比待机高");
});

test("眨一下眼：马上合上，0.17 秒内再睁开", () => {
  const rig = new SofyRig({ random: steady });
  run(rig, 100, 0.5);
  const before = rig.advance(100.52, false);
  assert.equal(before.blink, 1, "还没到自己眨眼的时候");
  rig.blinkNow();
  const frames = run(rig, 100.52, 0.25, 120);
  const blinks = frames.map((f) => f.blink);
  assert.ok(Math.min(...blinks) < 0.1, `眼睛要几乎合上，最小 ${Math.min(...blinks)}`);
  const closedAt = blinks.findIndex((b) => b < 0.1);
  assert.ok(closedAt > 0 && closedAt < 15, "一按就开始合");
  assert.equal(blinks.at(-1), 1, "眨完睁开");
  const reopened = blinks.findIndex((b, i) => i > closedAt && b === 1);
  assert.ok(reopened > 0 && reopened / 120 < 0.2, "0.17 秒左右就睁开了");
});

test("自己隔几秒眨一次眼", () => {
  const rig = new SofyRig({ random: steady });
  const blinks = run(rig, 50, 10).map((f) => f.blink);
  const closings = blinks.filter((b, i) => b < 0.5 && (blinks[i - 1] ?? 1) >= 0.5).length;
  assert.ok(closings >= 2 && closings <= 4, `10 秒里眨了 ${closings} 次`);
});

test("减弱动态：不呼吸、不眨眼、不蹦，换状态直接到位，一动不动", () => {
  const rig = new SofyRig({ mood: "happy", random: steady });
  const frames = run(rig, 7, 3, 60, true);
  const first = frames[0]!;
  for (const frame of frames) assert.deepEqual(frame, first);
  assert.equal(first.scaleX, 1);
  assert.equal(first.scaleY, 1);
  assert.equal(first.hop, 0);
  assert.equal(first.blink, 1);
  assert.equal(first.time, 0);
  rig.setMood("think");
  rig.blinkNow();
  const think = rig.advance(10.5, true);
  assert.deepEqual(think.body, moodOutlines().think, "一帧就到位");
  assert.equal(think.tilt, -9);
  assert.equal(think.blink, 1, "减弱动态时 blinkNow 也不眨");
  assert.deepEqual(rig.advance(11, true), think);
});

test("换状态：慢慢过去，不跳；一两秒后停在目标上", () => {
  const rig = new SofyRig({ random: steady });
  run(rig, 20, 0.5);
  rig.setMood("listen");
  const target = poseSpec("listen");
  const next = rig.advance(20.5 + 1 / 60, false);
  assert.ok(next.tilt < 0 && next.tilt > -1, `第一帧只走一点，tilt ${next.tilt}`);
  const frames = run(rig, 20.5 + 1 / 60, 3);
  const last = frames.at(-1)!;
  const outline = moodOutlines().listen;
  last.body.forEach((p, i) => {
    assert.ok(Math.abs(p.x - outline[i]!.x) < 1e-3 && Math.abs(p.y - outline[i]!.y) < 1e-3, "身体停在听的轮廓上");
  });
  assert.ok(Math.abs(last.tilt - target.tilt) < 1e-3);
  assert.ok(Math.abs(last.eyes.ry - target.eyes.ry) < 1e-3);
  assert.ok(Math.abs(last.eyes.lookX) < 1e-3, "只有待机时东张西望");
});

test("60 Hz 和 120 Hz 走一秒，过渡到同一个地方", () => {
  const slow = new SofyRig({ random: steady });
  const fast = new SofyRig({ random: steady });
  slow.advance(30, false);
  fast.advance(30, false);
  slow.setMood("think");
  fast.setMood("think");
  const a = run(slow, 30, 1, 60).at(-1)!;
  const b = run(fast, 30, 1, 120).at(-1)!;
  assert.ok(Math.abs(a.tilt - b.tilt) < 1e-6);
  assert.ok(Math.abs(a.body[45]!.x - b.body[45]!.x) < 1e-6);
});

test("开心：会蹦起来，落地时被压扁", () => {
  const rig = new SofyRig({ mood: "happy", random: steady });
  const frames = run(rig, 40, 2);
  assert.ok(Math.min(...frames.map((f) => f.hop)) < -15, "蹦到 15 以上");
  assert.ok(Math.min(...frames.map((f) => f.scaleY)) < 0.93, "落地压扁");
  assert.ok(frames.every((f) => f.eyes.smile > 0.99), "笑眯眼");
});

test("基础状态里线都收着", () => {
  for (const mood of sofyMoods) assert.equal(stillFrame(mood).tail.length, 0, mood);
});
