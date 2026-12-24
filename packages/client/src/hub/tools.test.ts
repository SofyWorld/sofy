import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConnectorView } from "@sofy/protocol";
import { connectorGroups, connectorLink, connectorObject, dayOffset, pairsDevice, showsCount, skillObjects, skillReady } from "./tools.ts";

const connector = (extra: Partial<ConnectorView>): ConnectorView => ({
  id: "x",
  title: "插件",
  blurb: "一句话",
  by: "DeepSeek",
  symbol: "globe",
  abilities: [],
  status: "on",
  via: "service",
  ...extra,
});

test("插件连没连上：要手机授权的在网页上只说授权在手机上，不假装连上了", () => {
  assert.equal(connectorLink(connector({ status: "on" })), "connected");
  assert.equal(connectorLink(connector({ status: "builtin" })), "builtin", "自带的一直开着，不用连也断不开");
  assert.equal(connectorLink(connector({ status: "off" })), "off");
  assert.equal(connectorLink(connector({ status: "soon", permission: "calendar" })), "soon");
  assert.equal(connectorLink(connector({ status: "on", permission: "calendar", via: "device" })), "phone");
  assert.equal(connectorLink(connector({ status: "off", permission: "location", via: "device" })), "phoneOnly");
  assert.equal(pairsDevice(connector({ via: "link" })), true);
  assert.equal(pairsDevice(connector({ via: "device" })), false);
});

test("插件的物件：认识的 id 用定好的，新的按名字猜，猜不出按 id 定一件、每次一样", () => {
  assert.equal(connectorObject({ id: "health", title: "健康数据", blurb: "步数、睡眠、心率" }), "heart");
  assert.equal(connectorObject({ id: "web", title: "上网查", blurb: "查新闻" }), "globe");
  const unknown = { id: "notion-x", title: "某某", blurb: "某某" };
  assert.equal(connectorObject(unknown), connectorObject(unknown));
  assert.ok(["bulb", "document", "envelope", "globe"].includes(connectorObject(unknown)));
});

test("技能的物件：一张清单里不重样，认不出的从备用里挑", () => {
  const objects = skillObjects([
    { id: "a", name: "练口语", when: "我说想练英语口语的时候" },
    { id: "b", name: "听播客", when: "我说想听点东西的时候" },
    { id: "c", name: "某某", when: "某某" },
  ]);
  assert.equal(objects.a, "headphones");
  assert.notEqual(objects.b, "headphones");
  assert.equal(new Set(Object.values(objects)).size, 3);
});

test("技能三格：都填了、不超字数才能存；快满了才显示字数", () => {
  assert.equal(skillReady({ name: "周报", when: "我说写周报的时候", steps: "按三段写" }), true);
  assert.equal(skillReady({ name: "  ", when: "我说写周报的时候", steps: "按三段写" }), false);
  assert.equal(skillReady({ name: "一二三四五六七八九十一二三", when: "x", steps: "y" }), false);
  assert.equal(skillReady({ name: "一二三四五六七八九十一二", when: "x", steps: "y" }), true);
  assert.equal(showsCount("一二三四五六七八九", 12), false);
  assert.equal(showsCount("一二三四五六七八九十", 12), true);
});

test("离今天几天：按本地日历算，跨午夜也是一天", () => {
  const now = new Date(2026, 9, 28, 23, 50);
  assert.equal(dayOffset(new Date(2026, 9, 29, 0, 10), now), 1);
  assert.equal(dayOffset(new Date(2026, 9, 28, 0, 0), now), 0);
  assert.equal(dayOffset(new Date(2026, 9, 27, 23, 59), now), -1);
  assert.equal(dayOffset(new Date(2026, 10, 2, 9, 0), now), 5);
});

test("插件按管什么分组，组的先后照目录顺序；老后端没分组的归到一组", () => {
  const groups = connectorGroups(
    [
      connector({ id: "calendar", group: "time", groupTitle: "时间和安排" }),
      connector({ id: "dict", group: "lookup", groupTitle: "查资料" }),
      connector({ id: "days", group: "time", groupTitle: "时间和安排" }),
      connector({ id: "old" }),
    ],
    "连接",
  );
  assert.deepEqual(groups.map((group) => [group.title, group.connectors.map((item) => item.id)]), [
    ["时间和安排", ["calendar", "days"]],
    ["查资料", ["dict"]],
    ["连接", ["old"]],
  ]);
});

test("后端指定了物件就用它，名字不像物件表里的不认", () => {
  assert.equal(connectorObject(connector({ id: "notion", object: "document" })), "document");
  assert.notEqual(connectorObject(connector({ id: "notion", object: "<img>" })), "<img>");
});
