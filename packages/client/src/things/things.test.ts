import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { CardBody, FeedItem, GoalView, ReminderView } from "@sofy/protocol";
import { thingFromCard, thingFromGoal } from "./card.ts";
import { computeFace, daysLeft, whyWithPerson } from "./face.ts";
import { decodeForm } from "./forms.ts";
import { balanceGrounds, pickGround, separateGrounds } from "./ground.ts";
import { longFolders } from "./long.ts";
import { sampleData, type FormSpec } from "./samples.ts";
import { guessTopic } from "./topic.ts";
import { todayCards } from "./today.ts";

const NOW = new Date(2026, 10, 19, 10, 0);


const specs = JSON.parse(readFileSync(new URL("./form-specs.json", import.meta.url), "utf8")) as FormSpec[];


/** 网页这一批做了的样子：照 forms.json 的例子填，都要读得出来。 */
const BUILT = [
  "1.1.1", "1.1.2", "1.1.3", "1.2.1", "1.3.3", "1.4.1", "2.1.1", "2.1.2", "2.1.3", "2.1.4", "2.2.1", "2.2.3", "2.3.1", "2.3.2", "2.5.5",
  "3.1.1", "6.1.10", "1.3.1", "1.2.2", "1.2.5", "1.4.5", "1.5.1", "2.2.2", "2.3.3", "2.3.5", "2.5.4", "6.2.7", "1.2.4", "1.2.7",
];

test("forms.json 的例子在网页做了的样子里都读得出来", () => {
  for (const id of BUILT) {
    const spec = specs.find((candidate) => candidate.id === id);
    assert.ok(spec, `forms.json 里有 ${id}`);
    const body = decodeForm(id, sampleData(spec), "标题", NOW);
    assert.ok(body, `${id} 照例子读得出来`);
  }
});

test("数据不够就不认这个样子", () => {
  assert.equal(decodeForm("1.1.1", { series: [1, 2], unit: "步", seriesStart: "07:00", seriesStep: "1 小时" }, "", NOW), undefined);
  assert.equal(decodeForm("1.1.2", { done: 5, total: 3 }, "", NOW), undefined);
  assert.equal(decodeForm("9.9.9", {}, "", NOW), undefined);
});

test("话题按标题里的词猜，标题算两倍", () => {
  assert.equal(guessTopic("存钱买书"), "money");
  assert.equal(guessTopic("深睡 44 分钟不算少", "睡眠医学"), "health");
  assert.equal(guessTopic(""), "other");
});

test("底色：今天到点的红，一屏只一张红，同色不挨着", () => {
  assert.equal(pickGround({ timedToday: true }), "cadmium");
  assert.equal(pickGround({ kind: "study" }), "klein");
  assert.deepEqual(balanceGrounds(["cadmium", "cadmium", "paper"]), ["cadmium", "paper", "paper"]);
  assert.deepEqual(balanceGrounds(["ink", "ink", "ink"]), ["ink", "paper", "klein"]);
  assert.deepEqual(separateGrounds(["klein", "klein"]), ["klein", "ink"]);
});

test("左下角：挂了人的把人名并进去，放不下只写替谁盯着", () => {
  assert.deepEqual(whyWithPerson("明天出报告", "妈妈", "体检", false).why, { kind: "person", person: "妈妈", reason: "明天出报告" });
  const long = whyWithPerson("这次复查要空腹去早上八点前到医院三楼", "妈妈", "体检", false);
  assert.deepEqual(long.why, { kind: "watching", person: "妈妈" });
  assert.equal(long.leftover, "这次复查要空腹去早上八点前到医院三楼");
});

function card(body: Partial<CardBody>): CardBody {
  return { type: "card", title: "卡", ...body } as CardBody;
}

function item(id: string, body: CardBody, seq = 1): FeedItem {
  return { id, seq, at: NOW.toISOString(), body } as FeedItem;
}

test("有样子信封的卡照信封画：标题、左下角、样子", () => {
  const wire = card({
    title: "今天走了多少",
    compose: {
      at: NOW.toISOString(),
      layout: {
        form: "2.2.1",
        background: "blue",
        title: { style: "big", text: "三件事" },
        label: "早上排好的",
        data: { items: [{ text: "一" }, { text: "二" }] },
      },
    },
  });
  const face = computeFace(thingFromCard(wire, "a", false, NOW), NOW);
  assert.equal(face?.form?.id, "2.2.1");
  assert.deepEqual(face?.ground, { kind: "color", ground: "klein" });
  assert.deepEqual(face?.title, { kind: "words", text: "三件事" });
  assert.deepEqual(face?.why, { kind: "said", text: "早上排好的" });
});

test("没有样子的卡：数当标题，详情短的写左下角", () => {
  const wire = card({ title: "本月花销", detail: "比上月多 600", blocks: [{ type: "figure", value: "¥4,820" }] });
  const face = computeFace(thingFromCard(wire, "b", false, NOW), NOW);
  assert.equal(face?.title.kind, "figure");
  assert.deepEqual(face?.why, { kind: "said", text: "比上月多 600" });
});

test("今天：只摆今天的、同一个 key 留最新、提醒按钟点排在没钟点的前面", () => {
  const today = NOW.toISOString();
  const old = new Date(2026, 10, 10).toISOString();
  const feed = [
    item("1", card({ title: "旧的", shelf: "now", at: old, key: "k1" }), 1),
    item("2", card({ title: "今天的", shelf: "now", at: today, key: "k2" }), 2),
    item("3", card({ title: "同一张新的", shelf: "now", at: today, key: "k2" }), 3),
    item("4", card({ title: "不在今天格", shelf: "memory", at: today }), 4),
  ];
  const reminders: ReminderView[] = [{ id: "r", at: new Date(2026, 10, 19, 15, 0).toISOString(), text: "取快递" }];
  const cards = todayCards(feed, reminders, [], NOW);
  assert.deepEqual(
    cards.map((thing) => thing.title),
    ["同一张新的", "取快递"],
  );
  const pinned = todayCards(feed, reminders, ["card-1"], NOW);
  assert.equal(pinned[0]?.title, "旧的");
});

test("长期：按话题分文件夹，截止日写成倒计时，结束的不摆", () => {
  const goals: GoalView[] = [
    { id: "g1", title: "雅思 7 分", deadline: "2026-12-19", status: "active" },
    { id: "g2", title: "存钱买相机", status: "active" },
    { id: "g3", title: "读完三本书", status: "done" },
  ];
  const folders = longFolders(goals, undefined, NOW);
  assert.deepEqual(
    folders.map((folder) => folder.topic),
    ["study", "money"],
  );
  assert.deepEqual(computeFace(thingFromGoal(goals[0]!), NOW)?.title, { kind: "countdown", eyebrow: "雅思 7 分", days: 30 });
  assert.equal(daysLeft("2026-11-18", NOW), -1);
});
