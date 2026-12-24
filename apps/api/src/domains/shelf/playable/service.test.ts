import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import type { PlayableMedia, PlayableSubject } from "./rules.ts";
import { PlayableService } from "./service.ts";
import { THING_MEDIA_MIGRATIONS } from "./store.ts";

const VIDEO: PlayableMedia = { video: { provider: "bilibili", id: "BV1GJ411x7h7", url: "u", embed: "e", title: "t" } };

function setup(results: PlayableMedia[]) {
  let now = new Date("2026-11-07T10:00:00Z");
  const asked: PlayableSubject[] = [];
  const service = new PlayableService(
    { sql: migratedSql(THING_MEDIA_MIGRATIONS), clock: { now: () => now } } as never,
    {
      search: async () => [],
      fetch: async (subject) => {
        asked.push(subject);
        return { media: results.shift() ?? {}, reasons: [] };
      },
    },
  );
  return { service, asked, advance: (hours: number) => (now = new Date(now.getTime() + hours * 3_600_000)) };
}

test("取过的存在这件事名下：挑样子时不联网就拿得到，还新鲜就不再取", async () => {
  const { service, asked } = setup([VIDEO]);
  const subject: PlayableSubject = { kind: "video", q: "晴天" };
  assert.equal(service.stored("thing-1"), undefined);
  assert.deepEqual(await service.ensure("thing-1", subject), VIDEO);
  assert.deepEqual(service.stored("thing-1", subject), VIDEO);
  await service.ensure("thing-1", subject);
  assert.equal(asked.length, 1);
});

test("这件事讲的东西换了：存着的不算，重新取", async () => {
  const { service, asked } = setup([VIDEO, {}]);
  await service.ensure("thing-1", { kind: "video", q: "晴天" });
  assert.equal(service.stored("thing-1", { kind: "video", q: "七里香" }), undefined);
  assert.deepEqual(await service.ensure("thing-1", { kind: "video", q: "七里香" }), {});
  assert.equal(asked.length, 2);
});

test("播客半天后再取一次，跟上新的一集", async () => {
  const { service, asked, advance } = setup([{ audio: { provider: "podcast", url: "a", title: "124" } }, { audio: { provider: "podcast", url: "b", title: "125" } }]);
  const subject: PlayableSubject = { kind: "podcast", q: "随机波动" };
  await service.ensure("thing-1", subject);
  advance(13);
  assert.equal((await service.ensure("thing-1", subject)).audio?.title, "125");
  assert.equal(asked.length, 2);
});

test("这次没取到、上次取到过：旧的接着用", async () => {
  const { service, advance } = setup([VIDEO, {}]);
  const subject: PlayableSubject = { kind: "video", q: "晴天" };
  await service.ensure("thing-1", subject);
  advance(31 * 24);
  assert.deepEqual(await service.ensure("thing-1", subject), VIDEO);
  assert.deepEqual(service.stored("thing-1", subject), VIDEO);
});

test("什么都没取到的，过一天再试", async () => {
  const { service, asked, advance } = setup([{}, VIDEO]);
  const subject: PlayableSubject = { kind: "song", q: "晴天" };
  await service.ensure("thing-1", subject);
  await service.ensure("thing-1", subject);
  assert.equal(asked.length, 1);
  advance(25);
  assert.deepEqual(await service.ensure("thing-1", subject), VIDEO);
});

test("管理口重套：存着的视频没封面，不等一天马上重取，带上这次每家卡在哪", async () => {
  const coverless: PlayableMedia = { video: { provider: "youtube", id: "dQw4w9WgXcQ", url: "u", embed: "e", title: "t" } };
  const covered: PlayableMedia = { video: { ...coverless.video!, poster: "media/x" } };
  const { service, asked } = setup([coverless, covered]);
  const subject: PlayableSubject = { kind: "video", q: "晴天" };
  await service.ensure("thing-1", subject);
  await service.ensure("thing-1", subject);
  assert.equal(asked.length, 1, "平时一天内不重取");
  assert.equal((await service.ensure("thing-1", subject, { retry: true })).video?.poster, "media/x");
  assert.equal(asked.length, 2);
  await service.ensure("thing-1", subject, { retry: true });
  assert.equal(asked.length, 2, "有封面的不因为 retry 重取");
});

test("B站没封面是常态（封面在手机上取），retry 也不重搜，同一张卡每次套出来是同一个视频", async () => {
  const coverless: PlayableMedia = { video: { provider: "bilibili", id: "BV1GJ411x7h7", url: "u", embed: "e", title: "t", alternates: ["BV1uC411p7Uz"] } };
  const other: PlayableMedia = { video: { ...coverless.video!, id: "BV1xx411c7mD" } };
  const { service, asked } = setup([coverless, other]);
  const subject: PlayableSubject = { kind: "video", q: "晴天" };
  await service.ensure("thing-1", subject);
  assert.equal((await service.ensure("thing-1", subject, { retry: true })).video?.id, "BV1GJ411x7h7");
  assert.equal(asked.length, 1);
});

test("B站视频存着时没备选：重套再搜一遍补上备选，主视频不换", async () => {
  const lone: PlayableMedia = { video: { provider: "bilibili", id: "BV1u6w9eAEGA", url: "u", embed: "e", title: "t" } };
  const again: PlayableMedia = { video: { ...lone.video!, id: "BV1uC411p7Uz", alternates: ["BV1u6w9eAEGA", "BV1xx411c7mD"] } };
  const { service, asked } = setup([lone, again]);
  const subject: PlayableSubject = { kind: "video", q: "飞书 记账" };
  await service.ensure("thing-1", subject);
  const media = await service.ensure("thing-1", subject, { retry: true });
  assert.equal(media.video?.id, "BV1u6w9eAEGA");
  assert.deepEqual(media.video?.alternates, ["BV1uC411p7Uz", "BV1xx411c7mD"]);
  assert.equal(asked.length, 2);
  await service.ensure("thing-1", subject, { retry: true });
  assert.equal(asked.length, 2, "有了备选不再重搜");
});

test("App 报视频放不了：连备选都放不了就清掉、跳过这些重找；还有备选的留着；报过的不再算", async () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const service = new PlayableService({ sql: migratedSql(THING_MEDIA_MIGRATIONS), clock: { now: () => now } } as never, {
    search: async () => [
      { title: "a", url: "https://www.bilibili.com/video/BV1u6w9eAEGA" },
      { title: "b", url: "https://www.bilibili.com/video/BV1uC411p7Uz" },
    ],
    // 拿搜到的第一条：看服务给的搜索有没有把放不了的滤掉。
    fetch: async (_subject, search) => {
      const [first] = await search("q");
      const id = first?.url.split("/").pop();
      return { media: id ? { video: { provider: "bilibili", id, url: "u", embed: "e", title: "t" } } : {}, reasons: [] };
    },
  });
  const subject: PlayableSubject = { kind: "video", q: "飞书 记账" };
  assert.equal((await service.ensure("thing-1", subject)).video?.id, "BV1u6w9eAEGA");
  assert.equal(service.gone("thing-1", ["BV1u6w9eAEGA"]), true, "卡上的视频没了");
  assert.equal(service.gone("thing-1", ["BV1u6w9eAEGA"]), false, "报过的不再算");
  const again = await service.ensure("thing-1", subject);
  assert.equal(again.video?.id, "BV1uC411p7Uz");
  assert.deepEqual(again.gone, ["BV1u6w9eAEGA"]);
  assert.equal(service.gone("thing-2", ["BV1u6w9eAEGA"]), false, "没存过的不管");
});

test("App 报主视频放不了但还有备选：视频留着，备选去掉放不了的", async () => {
  const lone: PlayableMedia = { video: { provider: "bilibili", id: "BV1u6w9eAEGA", url: "u", embed: "e", title: "t", alternates: ["BV1uC411p7Uz", "BV1xx411c7mD"] } };
  const { service } = setup([lone]);
  await service.ensure("thing-1", { kind: "video", q: "x" });
  assert.equal(service.gone("thing-1", ["BV1uC411p7Uz"]), false);
  assert.deepEqual(service.stored("thing-1")?.video?.alternates, ["BV1xx411c7mD"]);
  assert.equal(service.gone("thing-1", ["BV1u6w9eAEGA", "BV1xx411c7mD"]), true);
  assert.equal(service.stored("thing-1")?.video, undefined);
});

test("取的时候出错不抛，给空的；事删了就不留", async () => {
  const service = new PlayableService({ sql: migratedSql(THING_MEDIA_MIGRATIONS), clock: { now: () => new Date() } } as never, {
    search: async () => [],
    fetch: async () => {
      throw new Error("网断了");
    },
  });
  assert.deepEqual(await service.ensure("thing-1", { kind: "video", q: "x" }), {});
  service.forget("thing-1");
  assert.equal(service.stored("thing-1"), undefined);
});
