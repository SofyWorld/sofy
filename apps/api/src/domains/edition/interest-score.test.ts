import assert from "node:assert/strict";
import { test } from "node:test";
import { interestEvents, interestPosterior, sampleInterest, shouldRetire, strengthOf } from "./interest-score.ts";

const now = new Date("2026-11-05T00:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const none = { silent: [], opened: [], chattedAfter: [], dismissed: [], glanced: [] };

test("没反应过：后验就是先验，他亲口说过的高一点", () => {
  const seen = interestPosterior(none, now, 2, "seen");
  const said = interestPosterior(none, now, 2, "said");
  assert.ok(Math.abs(seen.mean - 2 / 6) < 1e-9);
  assert.ok(said.mean > seen.mean);
  assert.equal(seen.evidence, 0);
});

test("点开、接着聊加强；划掉、一直没反应减弱；三张卡的反应就盖过先验", () => {
  const liked = interestPosterior({ ...none, opened: [daysAgo(1), daysAgo(2)], chattedAfter: [daysAgo(1)] }, now, 2);
  const disliked = interestPosterior({ ...none, dismissed: [daysAgo(1)], silent: [daysAgo(2), daysAgo(3)] }, now, 4);
  assert.ok(liked.mean > 0.65, String(liked.mean));
  assert.ok(disliked.mean < 0.4, String(disliked.mean));
  assert.ok(strengthOf(liked) >= 4 && strengthOf(disliked) <= 2);
});

test("半衰期 14 天：两周前的点开只算一半，一个月以前的几乎不算", () => {
  const fresh = interestPosterior({ ...none, opened: [daysAgo(0)] }, now);
  const twoWeeks = interestPosterior({ ...none, opened: [daysAgo(14)] }, now);
  const old = interestPosterior({ ...none, opened: [daysAgo(60)] }, now);
  assert.ok(Math.abs(twoWeeks.evidence - fresh.evidence / 2) < 1e-6);
  assert.ok(old.evidence < 0.06);
});

test("Thompson 抽样：均值附近，拿不准的散得开", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sure = interestPosterior({ ...none, opened: Array.from({ length: 30 }, () => daysAgo(1)) }, now);
  const unsure = interestPosterior(none, now, 3);
  const spread = (posterior: Parameters<typeof sampleInterest>[0]) => {
    const draws = Array.from({ length: 400 }, () => sampleInterest(posterior, random));
    const avg = draws.reduce((sum, value) => sum + value, 0) / draws.length;
    return { avg, sd: Math.sqrt(draws.reduce((sum, value) => sum + (value - avg) ** 2, 0) / draws.length) };
  };
  const a = spread(sure);
  const b = spread(unsure);
  assert.ok(Math.abs(a.avg - sure.mean) < 0.05, `${a.avg} ${sure.mean}`);
  assert.ok(b.sd > a.sd * 2, `${b.sd} ${a.sd}`);
});

test("每张卡按后来的反应分：点开（接着聊）、划掉、小组件上看过、没反应；撞了 key 加 s- 的也认", () => {
  const events = interestEvents(
    [{ key: "lol-a", at: daysAgo(3) }, { key: "lol-b", at: daysAgo(2) }, { key: "lol-c", at: daysAgo(1) }, { key: "lol-d", at: daysAgo(1) }, { key: "lol-a", at: daysAgo(1) }],
    { opened: new Map([["lol-a", [daysAgo(2)]]]), chattedAfter: new Set(["lol-a"]), dismissed: new Map([["s-lol-b", daysAgo(1)]]), glanced: new Set(["lol-c"]) },
  );
  assert.deepEqual(events.opened, [daysAgo(2)]);
  assert.deepEqual(events.chattedAfter, [daysAgo(2)]);
  assert.deepEqual(events.dismissed, [daysAgo(1)]);
  assert.deepEqual(events.glanced, [daysAgo(1)]);
  assert.deepEqual(events.silent, [daysAgo(1)]);
});

test("看出来的兴趣两张卡都划掉了就收掉；一直没反应要十来张；他说过的不收", () => {
  const twoDismissed = interestPosterior({ ...none, dismissed: [daysAgo(1), daysAgo(2)] }, now, 2, "seen");
  assert.ok(shouldRetire(twoDismissed, "seen"), String(twoDismissed.mean));
  assert.ok(!shouldRetire(interestPosterior({ ...none, dismissed: [daysAgo(1)] }, now, 2, "seen"), "seen"));
  assert.ok(!shouldRetire(interestPosterior({ ...none, silent: [daysAgo(1), daysAgo(2), daysAgo(3), daysAgo(4)] }, now, 2, "seen"), "seen"));
  const longSilent = interestPosterior({ ...none, silent: Array.from({ length: 12 }, (_, index) => daysAgo(index % 3)) }, now, 2, "seen");
  assert.ok(shouldRetire(longSilent, "seen"), String(longSilent.mean));
  const said = interestPosterior({ ...none, dismissed: [daysAgo(1), daysAgo(2), daysAgo(3)] }, now, 3, "said");
  assert.ok(!shouldRetire(said, "said"));
});

test("没打开过 App 的那几天，摆出来的卡不算没反应：他没看到", () => {
  const shown = [{ key: "a", at: daysAgo(3) }, { key: "b", at: daysAgo(1) }];
  const events = interestEvents(shown, { opened: new Map(), chattedAfter: new Set(), dismissed: new Map(), glanced: new Set() }, [new Date(daysAgo(2))]);
  assert.deepEqual(events.silent, [daysAgo(3)]);
});

test("看到了连着没点：Sofy 猜的两张就收，他说过的不收（只停推）", () => {
  const prior = interestPosterior(none, now, 3, "seen");
  assert.ok(shouldRetire(prior, "seen", 2));
  assert.ok(!shouldRetire(prior, "seen", 1));
  assert.ok(!shouldRetire(interestPosterior(none, now, 3, "said"), "said", 5));
});
