import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS } from "@sofy/i18n/lang";
import { crisisReply, crisisSignal, HOTLINE_LIST, hotlines, isCrisisReply, LINES } from "./crisis.ts";

test("想伤害自己的话认得出来，平常的话不误认", () => {
  for (const text of ["有时候觉得活着没意思", "我不想活了", "想自杀", "sometimes I want to end my life", "死にたい"]) assert.ok(crisisSignal(text), text);
  for (const text of ["累死了", "笑死我了", "这个 bug 要把我逼疯", "deadline 快到了", undefined]) assert.ok(!crisisSignal(text), String(text));
});

test("常见的别的说法也认得出来，做饭割到手、跳下去游泳这类不误认", () => {
  for (const text of ["我想去死", "死了算了", "一了百了吧", "不想再活下去了", "站在天台上想跳下去", "我又割自己了", "遗书都写好了", "I don't want to live anymore", "i wanna die"]) assert.ok(crisisSignal(text), text);
  for (const text of ["切菜的时候割到手了", "好想跳下去游泳", "这道题难死了"]) assert.ok(!crisisSignal(text), text);
});

test("六种语言里的说法都认得出来，繁体也算；乌龙球、剪头发、电影名不误认", () => {
  for (const text of [
    "我不想活了，活著沒意思",
    "想自殺",
    "I just want to end it all",
    "everyone would be better off dead without me",
    "I've been cutting myself again",
    "もう生きていたくない",
    "またリスカしちゃった",
    "죽고 싶어",
    "요즘 살기 싫어요",
    "자해를 했어",
    "me quiero morir",
    "estoy pensando en quitarme la vida",
    "no quiero seguir viviendo",
  ]) assert.ok(crisisSignal(text), text);
  for (const text of ["Suicide Squad is on tonight", "어제 자살골 넣었어", "배고파 죽겠다", "mañana voy a cortarme el pelo", "疲れて死にそう"]) assert.ok(!crisisSignal(text), text);
});

test("简体中文那条话和以前一字不差，日本换成 24 小时免费的线", () => {
  const [open, lines, close] = crisisReply("zh-Hans", "zh-Hans-CN");
  assert.equal(open, "你现在说的这些我很在意。如果你有伤害自己的念头，请现在就找一个人说说，可以是身边信任的人，也可以是下面这些随时有人接的电话：");
  assert.equal(close, "如果已经有危险，马上打当地的急救电话（中国大陆 120 或 110，美国 911，日本 119）。我在这里，你愿意的话可以接着跟我说。");
  assert.equal(lines!.split("\n")[0], "中国大陆：心理援助热线 12356");
  assert.match(lines!, /日本：よりそいホットライン 0120-279-338/);
  assert.doesNotMatch(lines!, /0570-783-556/);
});

test("热线用他说话的语言，手机地区是哪儿就把哪儿排第一；那里有线而单子里没有就补一条", () => {
  assert.equal(hotlines("zh-Hans", "zh-Hans-JP")[0], "日本：よりそいホットライン 0120-279-338");
  assert.equal(hotlines("en", "en-GB")[0], "UK and Ireland: Samaritans, 116 123");
  assert.equal(hotlines("en", "en-JP")[0], "Japan: 0120-279-338, 0120-061-338");
  assert.equal(hotlines("ja", "ja-US")[0], "アメリカ合衆国：988");
  assert.equal(hotlines("es", "es-MX")[0], "México: Línea de la Vida, 800 911 2000");
  assert.equal(hotlines("ko", "ko-KR")[0], "자살예방상담전화: 109 (24시간)");
  // 地区不认识、没有线、没给：照单子原样。
  assert.deepEqual(hotlines("es", "es-419"), hotlines("es", undefined));
  assert.deepEqual(hotlines("es", "es-AR"), hotlines("es", undefined));
  assert.equal(hotlines("es", undefined)[0], "España: Línea 024");
});

test("每条热线的号码都在号码表里，人设里那一行也都有", () => {
  for (const lang of LANGS) {
    for (const [region, numbers] of Object.entries(LINES)) {
      const first = hotlines(lang, `und-${region}`)[0]!;
      assert.ok(numbers.some((number) => first.includes(number)), `${lang} ${region}：${first}`);
    }
  }
  for (const numbers of Object.values(LINES)) for (const number of numbers) assert.ok(HOTLINE_LIST.includes(number), number);
});

test("认得出 App 发的那条固定的话，哪种语言、热线怎么排都算，以前发过的也算；别的话不算", () => {
  for (const lang of LANGS) for (const locale of [undefined, "en-US", "ja-JP", "es-MX"]) assert.ok(isCrisisReply(crisisReply(lang, locale).join("\n")), `${lang} ${locale}`);
  const before = [
    "你现在说的这些我很在意。如果你有伤害自己的念头，请现在就找一个人说说，可以是身边信任的人，也可以是下面这些随时有人接的电话：",
    "中国大陆：心理援助热线 12356\n香港：撒玛利亚防止自杀会 2389 2222\n台湾：安心专线 1925\n美国、加拿大：988\n日本：いのちの電話 0570-783-556",
    "如果已经有危险，马上打当地的急救电话（中国大陆 120 或 110，美国 911，日本 119）。我在这里，你愿意的话可以接着跟我说。",
  ].join("\n");
  assert.ok(isCrisisReply(before));
  assert.ok(!isCrisisReply(crisisReply("en", "en-US")[0]!));
  assert.ok(!isCrisisReply("你现在说的这些我很在意。"));
});
