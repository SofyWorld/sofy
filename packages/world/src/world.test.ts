import assert from "node:assert/strict";
import { test } from "node:test";
import {
  drawSeeds,
  getGenre,
  GENRES,
  HOST_TOOLS,
  parseWorldSkeleton,
  rollCheck,
  runHostTool,
  seededRandom,
  selectSkills,
  buildHostSystemPrompt,
  HostToolError,
  DirectorError,
  parseDesign,
  type WorldSession,
} from "./index.ts";

function changan() {
  const genre = getGenre("changan");
  assert.ok(genre);
  return genre;
}

function session(): WorldSession {
  return {
    genre: changan(),
    scenario: {
      title: "宰相府的三句话",
      logline: "三句话让宰相留下你",
      startLocation: "宰相府门房",
      centralConflict: "老门客不想多一个人",
      initialHook: "举荐信",
      openingScene: "门房看了你一眼",
      mainStoryline: { theme: "被看见", acts: ["进府", "面见", "留下"], inevitableEvents: [] },
      keyNPCs: [],
    },
    state: { scene: "宰相府门房", time: { day: 1, period: "morning", label: "第一日 辰时" }, notes: [] },
    character: null,
    episode: { index: 1, title: "第一集", phase: "setup", purpose: "fun", turns: 0, targetTurns: 12, startedAt: "2026-10-21T00:00:00Z" },
    ownerId: "user-1",
  };
}

test("每个题材都有主持人、种子表和完整的角色系统", () => {
  assert.ok(GENRES.length >= 5);
  for (const genre of GENRES) {
    assert.ok(genre.host.name, genre.id);
    assert.ok(genre.characterSystem.attributes.length >= 3, genre.id);
    for (const table of Object.values(genre.seeds)) assert.ok(table.length >= 3, `${genre.id} 的种子表太短`);
  }
});

test("种子抽取可复现，并且优先避开见过的", () => {
  const tables = changan().seeds;
  const first = drawSeeds(tables, new Set(), seededRandom(7));
  const again = drawSeeds(tables, new Set(), seededRandom(7));
  assert.deepEqual(first, again);
  const seen = new Set(tables.places.filter((place) => place !== "玄都观的桃林"));
  assert.equal(drawSeeds(tables, seen, seededRandom(1)).place, "玄都观的桃林");
});

test("d20 判定：属性修正、大成功、大失败", () => {
  const always20 = () => 0.999;
  const always1 = () => 0;
  assert.equal(rollCheck("wit", 14, 25, always20).success, true);
  assert.equal(rollCheck("wit", 20, 2, always1).success, false);
  const check = rollCheck("wit", 15, 10, () => 0.45);
  assert.equal(check.roll, 10);
  assert.equal(check.modifier, 2);
  assert.equal(check.total, 12);
  assert.equal(check.success, true);
});

test("开局建角色后进入游戏，属性按题材默认值补齐并夹在范围内", () => {
  const world = session();
  const outcome = runHostTool(world, "create_character", JSON.stringify({
    name: "崔九", identity: "投行卷的寒门举子", personality: "嘴硬心软", appearance: "瘦，袖口磨破了",
    background: "江南人，父亲是县学博士", motivation: "被宰相留下", attributes: { wit: 14, nerve: 99 },
  }));
  assert.equal(world.episode.phase, "playing");
  assert.equal(world.character?.attributes.wit, 14);
  assert.equal(world.character?.attributes.nerve, 20);
  assert.equal(world.character?.attributes.poise, 10);
  assert.deepEqual(outcome.effects, [{ type: "character" }]);
  assert.throws(() => runHostTool(world, "create_character", "{}"), HostToolError);
});

test("判定用角色的属性，结果写进小字", () => {
  const world = session();
  runHostTool(world, "create_character", JSON.stringify({ name: "崔九", identity: "举子", personality: "稳", appearance: "瘦", background: "江南", motivation: "留下", attributes: { poise: 16 } }));
  const outcome = runHostTool(world, "roll_check", JSON.stringify({ attribute: "气度", difficulty: 15, reason: "宰相突然发难" }), () => 0.6);
  assert.match(outcome.result, /掷出 13.*修正 \+3.*合计 16.*成功/);
  assert.deepEqual(outcome.effects[0], { type: "note", symbol: "dice", text: "气度判定 16 对 15，成功" });
  assert.throws(() => runHostTool(world, "roll_check", JSON.stringify({ attribute: "魔力", difficulty: 10, reason: "x" })), /属性是/);
});

test("给物品进工具箱，交出时从身上拿走", () => {
  const world = session();
  assert.throws(() => runHostTool(world, "give_item", JSON.stringify({ name: "举荐信", description: "x" })), /create_character/);
  runHostTool(world, "create_character", JSON.stringify({ name: "崔九", identity: "举子", personality: "稳", appearance: "瘦", background: "江南", motivation: "留下" }));
  const given = runHostTool(world, "give_item", JSON.stringify({ name: "举荐信", description: "封着火漆", symbol: "envelope" }));
  assert.equal(world.character?.inventory.length, 1);
  assert.deepEqual(given.effects[0], { type: "note", symbol: "envelope", text: "收下了举荐信" });
  runHostTool(world, "remove_item", JSON.stringify({ name: "举荐信" }));
  assert.equal(world.character?.inventory.length, 0);
});

test("结束这一集要在游戏中，结束后记下结局", () => {
  const world = session();
  assert.throws(() => runHostTool(world, "end_episode", JSON.stringify({ summary: "a", highlights: ["b"], observations: "c" })), /还没开始/);
  runHostTool(world, "create_character", JSON.stringify({ name: "崔九", identity: "举子", personality: "稳", appearance: "瘦", background: "江南", motivation: "留下" }));
  const outcome = runHostTool(world, "end_episode", JSON.stringify({ summary: "被留下了", highlights: ["先讲结论"], observations: "压力下反而更快" }));
  assert.equal(world.episode.phase, "ended");
  assert.equal(outcome.effects[0]?.type, "ended");
});

test("工具定义的名字都能被执行", () => {
  const world = session();
  for (const tool of HOST_TOOLS) {
    try {
      runHostTool(world, tool.function.name, "{}");
    } catch (error) {
      assert.ok(error instanceof HostToolError, tool.function.name);
      assert.doesNotMatch(error.message, /没有叫/, tool.function.name);
    }
  }
});

test("Skill 按阶段和玩家的话挑选", () => {
  const setup = selectSkills({ phase: "setup", playerAction: "", sceneChanged: false, turnsLeft: 12 }).map((skill) => skill.name);
  assert.ok(setup.includes("character-creating"));
  const fight = selectSkills({ phase: "playing", playerAction: "我拔剑砍他", sceneChanged: false, turnsLeft: 2 }).map((skill) => skill.name);
  assert.ok(fight.includes("combat-handling"));
  assert.ok(fight.includes("tension-building"));
  assert.ok(!fight.includes("character-creating"));
});

test("主持人提示词带上人称、世界档案和开局指引", () => {
  const world = session();
  const prompt = buildHostSystemPrompt({ ...world, skills: selectSkills({ phase: "setup", playerAction: "", sceneChanged: false, turnsLeft: 12 }) });
  assert.match(prompt, /你是李白/);
  assert.match(prompt, /用"你"称呼他/);
  assert.match(prompt, /宰相府的三句话/);
  assert.match(prompt, /现在：开局/);
  assert.doesNotMatch(prompt, /第三人称：「/);
});

test("解析世界骨架，缺关键字段时报错", () => {
  const good = {
    title: "上元夜", logline: "天亮前送到", startLocation: "朱雀大街", timeLabel: "上元夜 戌时", centralConflict: "有人在找这包东西",
    initialHook: "油纸包", openingScene: "一只手塞来油纸包", mainStoryline: { theme: "信任", acts: ["接包", "被追", "送到"], inevitableEvents: ["子时金吾卫封街"] },
    keyNPCs: [{ name: "康六", appearance: "络腮胡", identity: "胡商", personalityCore: ["精明"], speechPattern: "爱说'好说'", lifeGoal: "回撒马尔罕", currentGoal: "拿回包", fears: ["官府"], secrets: ["包里是账册"] }],
  };
  const { scenario, timeLabel } = parseWorldSkeleton(JSON.stringify(good));
  assert.equal(scenario.keyNPCs[0]?.name, "康六");
  assert.equal(timeLabel, "上元夜 戌时");
  assert.throws(() => parseWorldSkeleton(JSON.stringify({ ...good, keyNPCs: [] })), /重要人物/);
  assert.throws(() => parseWorldSkeleton("not json"), /JSON/);
});

test("选项太长时让主持人重写，而不是截断", () => {
  const world = session();
  assert.throws(() => runHostTool(world, "offer_choices", JSON.stringify({ options: ["掀帘进去", "坦白说我不知道是哪件事可我走过陇右的路画得出每一处关隘"] })), /太长/);
  const outcome = runHostTool(world, "offer_choices", JSON.stringify({ options: ["掀帘进去", "先问门房"] }));
  assert.deepEqual(outcome.effects, [{ type: "choices", options: ["掀帘进去", "先问门房"] }]);
});

test("导演交回的不是对象（数组也不算）时报参数必须是对象", () => {
  assert.throws(() => parseDesign("[]"), (error) => error instanceof DirectorError && /必须是对象/.test(error.message));
  assert.throws(() => parseDesign("null"), (error) => error instanceof DirectorError && /必须是对象/.test(error.message));
  assert.equal(parseDesign(JSON.stringify({ practice: "p", reskin: "r", role: "x" })).role, "x");
});
