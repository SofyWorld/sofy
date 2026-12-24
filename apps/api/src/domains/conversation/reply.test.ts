import assert from "node:assert/strict";
import { test } from "node:test";
import { Memory } from "@sofy/memory";
import { fakeContext } from "../kernel/testing.ts";
import { ReplyService, type ReplyNeighbours } from "./reply.ts";
import { TurnController } from "./turn.ts";

function setup(over: Partial<ReplyNeighbours> = {}) {
  const fake = fakeContext();
  const failures: string[] = [];
  const published: string[] = [];
  const outreach: string[] = [];
  const traces = { reply: () => {}, outreach: (kind: string) => void outreach.push(kind) };
  const neighbours = {
    turns: new TurnController(),
    memory: () => new Memory(fake.context.sql),
    traces: () => traces,
    publish: (item: { body: { type: string } }) => void published.push(item.body.type),
    modelFailed: (_kind: string, error: Error) => void failures.push(error.message),
    ...over,
  } as unknown as ReplyNeighbours;
  return { reply: new ReplyService(fake.context, neighbours), fake, failures, published, neighbours, outreach };
}

test("这一轮他说的话：上一句 Sofy 的话以后他连着说的几句，带了几张照片、是不是点卡上的按钮", () => {
  const { reply, fake } = setup();
  const feed = fake.context.feedLog;
  feed.append({ type: "user", text: "早", clientId: "a" });
  feed.append({ type: "sofy", blocks: [{ type: "paragraph", text: "早呀" }] });
  feed.append({ type: "user", text: "帮我看看这张", clientId: "b", images: [{ id: "i1", width: 10, height: 10 }] });
  feed.append({ type: "user", text: "是哪里", clientId: "c", card: { key: "k", action: "ask" } as never });
  const said = reply.thisTurnSaid();
  assert.deepEqual(said.texts, ["帮我看看这张", "是哪里"]);
  assert.equal(said.images, 1);
  assert.equal(said.fromCard, true);
});

test("这一轮自己先放的空气泡不挡着：从别的 App 交过来的一屏照样算发了照片，要想一想", () => {
  const { reply, fake } = setup();
  const feed = fake.context.feedLog;
  feed.append({ type: "sofy", blocks: [{ type: "paragraph", text: "早呀" }] });
  feed.append({ type: "user", text: "", clientId: "s", images: [{ id: "i1", width: 10, height: 10 }], via: "screen" });
  feed.append({ type: "sofy", blocks: [{ type: "paragraph", text: "" }] });
  const said = reply.thisTurnSaid();
  assert.deepEqual(said.texts, [""]);
  assert.equal(said.images, 1);
});

test("模型出错：他点了停止、被新的一句顶掉以后出的错不算回话失败", () => {
  const { reply, failures, neighbours } = setup();
  reply.replyModelFailed(new Error("超时"));
  neighbours.turns.begin();
  neighbours.turns.requestStop();
  reply.replyModelFailed(new Error("停下以后的错"));
  assert.deepEqual(failures, ["超时"]);
});

test("主动开口说完：模型没给选项就补上按钮，记一次主动开口", () => {
  const { reply, published, outreach } = setup();
  const turn = { acted: false, offeredChoices: false, invited: false, userSeq: 0 };
  reply.afterInitiative({ kind: "checkin", push: false, reason: "约好的时间到了", choices: ["现在开始", "晚点"] }, turn);
  assert.deepEqual(published, ["choices"]);
  assert.equal(turn.offeredChoices, true);
  assert.deepEqual(outreach, ["checkin"]);
});
