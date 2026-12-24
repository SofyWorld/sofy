import assert from "node:assert/strict";
import { test } from "node:test";
import { tidyEmphasis } from "./emphasis.ts";

test("中文和加粗之间的空格收掉，和数字之间的留着", () => {
  // 线上那句。
  assert.equal(tidyEmphasis("今晚先按 **23:00 躺下** 来，现在只剩半小时。"), "今晚先按 **23:00 躺下**来，现在只剩半小时。");
  assert.equal(tidyEmphasis("关键是 **固定起床时间** ，别的都好说"), "关键是**固定起床时间**，别的都好说");
  assert.equal(tidyEmphasis("每天走 **8000 步** 就够"), "每天走 **8000 步**就够");
});

test("高亮一样处理，记号里贴边的空格去掉", () => {
  assert.equal(tidyEmphasis("真正管用的是 == 每天同一时间起床 == 这一件"), "真正管用的是==每天同一时间起床==这一件");
});

test("英文、没配对的记号、正常写法都不动", () => {
  for (const text of ["Use **bold** here.", "价格是 **¥4,820**", "还没写完 **一半", "**睡前一小时**调暗灯", "a == b"]) {
    assert.equal(tidyEmphasis(text), text);
  }
});
