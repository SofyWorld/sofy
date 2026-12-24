import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutHim, contextHead, describeHomecoming, SOFY_PERSONA } from "./persona.ts";

test("上下文开头：第一条系统消息只有全站一样的人设，画像、摘要在后面各占一条（工具说明插在第一条后面，人设一样就共用缓存）", () => {
  const owner = contextHead({ portrait: "你记得的关于他的事：在备考雅思", journeys: [], recentSegments: "之前几段对话：\n- 11-04 聊雅思口语" });
  const other = contextHead({ portrait: "你还不太了解他。", journeys: [], removedConnectors: ["日历"] });
  assert.equal(owner[0]?.role, "system");
  assert.equal(owner[0]?.content, SOFY_PERSONA);
  assert.deepEqual(owner[0], other[0]);
  assert.equal(owner.length, 3);
  assert.ok(String(owner[1]?.content).includes("在备考雅思"));
  assert.ok(String(owner[2]?.content).includes("聊雅思口语"));
  // 没有摘要就不放那一条。
  assert.equal(other.length, 2);
  assert.ok(String(other[1]?.content).includes("移除了这几项能力：日历"));
});

test("关于他：画像在前，移除的能力、去过的世界跟在后面", () => {
  const text = aboutHim({ portrait: "画像", journeys: [{ at: "2026-11-01T10:00:00Z", worldTitle: "长安", hostName: "李白", summary: "逛了西市", highlights: [], observations: "" }], removedConnectors: ["定位"] });
  assert.ok(text.startsWith("画像"));
  assert.ok(text.indexOf("定位") < text.indexOf("长安"));
});

test("从世界回来的那一轮：说明放进这一轮的动态段，不进前缀", () => {
  const note = describeHomecoming({ at: "2026-11-01T10:00:00Z", worldTitle: "长安", hostName: "李白", summary: "逛了西市", highlights: ["砍价"], observations: "", ended: true });
  assert.ok(note.includes("他刚从《长安》回来"));
  assert.ok(!SOFY_PERSONA.includes("长安"));
});
