import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldThink } from "./think-router.ts";

const say = (text: string, extra: Partial<Parameters<typeof shouldThink>[0]> = {}) => shouldThink({ texts: [text], images: 0, files: 0, ...extra });

test("一眼看得出不用想的不想：应一声、交给工具的一句指令、直接能答的小问题", () => {
  for (const text of ["在吗", "好的", "嗯嗯", "谢谢！", "明天九点提醒我给妈打电话", "今天读了 30 页书", "1 英里是多少公里", "日语的三文鱼刺身怎么读", "东京明天会下雨吗"]) {
    assert.equal(say(text).think, false, text);
  }
});

test("要接出一个具体主意、一点看法的闲聊照旧想（关了思考，「周日好无聊啊」就只会反问他想吃什么）", () => {
  for (const text of ["周日好无聊啊", "今天路上看到一家超小的爵士唱片店", "主队今天打得太好了", "今天工作好累", "下周想去镰仓走走"]) {
    assert.deepEqual(say(text), { think: true, why: "闲聊也想一下" }, text);
  }
});

test("排计划、做取舍、出主意、讲区别、写东西、算账、想做成一件事：想", () => {
  const cases: [string, string][] = [
    ["帮我排一下这周的 N2 复习，周三周五晚上有空", "计划"],
    ["现在的公司给我涨 10% 留我，另一家给 25% 但要搬去大阪，你怎么看", "出主意"],
    ["〜わけにはいかない 和 〜ざるを得ない 有什么区别", "取舍"],
    ["膝盖外侧跑完有点疼，周二还跑不跑", "取舍"],
    ["帮我写一封邮件跟老板请周五的假", "写东西"],
    ["我月薪到手 38 万日元，房租 11 万，想每月存 8 万，帮我分一下", "算账"],
    ["我想三个月内把日语练到能面试", "想做成一件事"],
    ["我在想要不要辞职去读个设计硕士", "取舍"],
    ["推荐三部周末在家看的电影", "挑几样、找地方"],
    ["惠比寿附近有没有安静一点适合约会的居酒屋", "挑几样、找地方"],
    ["我在药店想说我对青霉素过敏，日语怎么说", "挑几样、找地方"],
    ["我上个月体检的胆固醇是多少来着", "翻他以前的事"],
    ["我上次跟你说的那个面试官叫什么来着", "翻他以前的事"],
  ];
  for (const [text, why] of cases) assert.deepEqual(say(text), { think: true, why }, text);
});

test("只是提到的不当成要排计划：「我是仓储规划」「我没有备考」（照旧想，但不是因为计划）", () => {
  assert.notEqual(say("不不不我说的业务部门是指。比如说做家具的，我是仓储规划，他们是具体门店").why, "计划");
  assert.notEqual(say("我没有备考").why, "计划");
});

test("一大段话、不短的问题、照片加问题、带文件：想；点卡上的按钮：不想", () => {
  assert.equal(say("我最近在琢磨一件事。就是我想做个账号，做 读书相关的音频节目，不知道怎么开始。我觉得以后个人 ip 会变成很重要的东西，因为 ai 变强了，人的信任很重要，可我平时还要上班，时间很碎").think, true);
  assert.equal(say("可以，不过我有现成的一个项目要拿出来吸引人吗？我做了一个很好看的菜谱网站").why, "不短的问题");
  assert.equal(say("这道题第三步为什么这么变形", { images: 1 }).think, true);
  assert.equal(say("30块，感觉有点咸", { images: 1 }).think, true);
  assert.deepEqual(say("", { files: 1 }), { think: true, why: "带了文件" });
  assert.deepEqual(say("现在开始", { fromCard: true }), { think: false, why: "点了卡上的按钮" });
  // 按钮上的字本身是要比一比的：照样想。
  assert.equal(say("帮我比较一下这两台", { fromCard: true }).think, true);
});

test("他连着发了几句：几句合起来判断", () => {
  assert.equal(shouldThink({ texts: ["我下个月要搬家", "帮我列个计划吧"], images: 0, files: 0 }).think, true);
});
