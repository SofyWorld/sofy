import assert from "node:assert/strict";
import { test } from "node:test";
import { likeness, nearness, sameCreator } from "./titles.ts";

test("第几部要对上：沙丘2 不是沙丘，沙丘也不是沙丘2；写法不同的同一部算", () => {
  assert.equal(likeness("沙丘2", "沙丘"), 0);
  assert.equal(likeness("沙丘", "沙丘2"), 0);
  assert.equal(likeness("沙丘2 丹尼斯·维伦纽瓦", "沙丘"), 0);
  assert.equal(likeness("沙丘2", "沙丘：第二部"), 4);
  assert.equal(likeness("Dune Part Two", "Dune: Part Two"), 4);
  assert.equal(likeness("Rocky II", "Rocky 2"), 4);
  assert.equal(likeness("三体2", "三体Ⅱ：黑暗森林"), 3);
  assert.equal(likeness("三体", "三体Ⅱ：黑暗森林"), 0);
});

test("没说第几部时，第一部、第一季算；说的是续集的副标题也算", () => {
  assert.equal(likeness("Dune", "Dune: Part One"), 3);
  assert.equal(likeness("Dune", "Dune: Part Two"), 0);
  assert.equal(likeness("葬送的芙莉莲", "葬送的芙莉莲 第一季"), 2);
  assert.equal(likeness("复仇者联盟：终局之战", "复仇者联盟4：终局之战"), 3);
  assert.equal(likeness("终局之战", "复仇者联盟4：终局之战"), 3);
});

test("年份那样的四位数不算第几部", () => {
  assert.equal(likeness("1989", "1989 (Taylor's Version)"), 4);
  assert.equal(likeness("2001太空漫游", "2001太空漫游"), 4);
});

test("简繁、全半角、书名号、括号里的说明都不影响", () => {
  assert.equal(likeness("後來", "后来"), 4);
  assert.equal(likeness("《三体》", "三体"), 4);
  assert.equal(likeness("哈利·波特与魔法石", "哈利波特与魔法石"), 4);
  assert.equal(likeness("Abbey Road", "Abbey Road (Remastered)"), 4);
  assert.equal(likeness("范特西", "范特西 - Single"), 3);
});

test("App 名字后面跟着一段说明的算，前面一样但是别的东西的不算", () => {
  assert.equal(likeness("Notion", "Notion: Notes, Docs, Tasks"), 3);
  assert.equal(likeness("小红书", "小红书 – 你的生活兴趣社区"), 3);
  assert.equal(likeness("Claude", "Claude by Anthropic"), 2);
  assert.equal(likeness("Claude", "ChatCL"), 0);
  assert.equal(likeness("微信", "微信读书"), 0);
});

test("真名带着作者时，作品名本身对得上也算，但排在最后", () => {
  assert.equal(likeness("三体 刘慈欣", "三体"), 1);
  assert.equal(likeness("沙丘2 丹尼斯·维伦纽瓦", "沙丘2"), 1);
});

test("地方、人：条目名多一两个字也算，排在作品那几档后面；第几代不一样不算", () => {
  assert.equal(nearness("京都", "京都市"), 0.5);
  assert.equal(nearness("Faker", "Faker (gamer)"), 4);
  assert.equal(nearness("坂本龙一", "坂本龍一"), 4);
  assert.equal(nearness("iPhone 17", "iPhone 16"), 0);
});

test("作者、歌手：简繁和多一个冠词都算同一个人，换了一种文字的认不出", () => {
  assert.equal(sameCreator("周杰伦", "周杰倫"), true);
  assert.equal(sameCreator("The Beatles", "Beatles"), true);
  assert.equal(sameCreator("周杰伦", "Jay Chou"), false);
});
