import assert from "node:assert/strict";
import { test } from "node:test";
import { screenResultTool } from "./screen.ts";
import { ToolInputError, type ToolHost, type Turn } from "./kit.ts";

/** 只带 screenResult 的假宿主：记下写了什么，screen 是这一轮是不是交过来的屏幕。 */
function fakeHost(screen: boolean) {
  const written: unknown[] = [];
  return { written, host: { screenResult: (result: unknown) => (screen ? (written.push(result), true) : false) } as unknown as ToolHost };
}

const turn = (): Turn => ({ acted: false, offeredChoices: false, invited: false, userSeq: 1 });
async function run(args: Record<string, unknown>, screen = true) {
  const fake = fakeHost(screen);
  const said = await screenResultTool.invoke(args, { host: fake.host, turn: turn(), now: new Date() });
  return { said, written: fake.written };
}

test("screen_result：认得的场景才收，空格子不写，写进灵动岛", async () => {
  assert.deepEqual((await run({ scene: "bill", headline: "记了一笔午饭", value: " ¥38 ", detail: "" })).written, [{ scene: "bill", headline: "记了一笔午饭", value: "¥38" }]);
  await assert.rejects(run({ scene: "weather", headline: "晴" }), ToolInputError);
  await assert.rejects(run({ scene: "pickup" }), ToolInputError);
});

test("screen_result：字数超了让模型改短", async () => {
  await assert.rejects(run({ scene: "pickup", headline: "取餐码在商场一楼前台左手边第三个窗口旁边" }), /太长/);
});

test("screen_result：不是交过来屏幕的那一轮不写", async () => {
  const { said, written } = await run({ scene: "other", headline: "看懂了" }, false);
  assert.equal(written.length, 0);
  assert.match(said, /不是他交过来的屏幕/);
});
