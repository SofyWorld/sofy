import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CodeIndex } from "./context.ts";

function index(): CodeIndex {
  const root = mkdtempSync(join(tmpdir(), "sofy-context-"));
  mkdirSync(join(root, "apps/apple"), { recursive: true });
  writeFileSync(
    join(root, "apps/apple/A.swift"),
    ["// 主角伸出去的线停在配角圆的边上。", "let lift = 2", "Image(systemName: \"stop.fill\")", "Text(\"停\")", ".font(.footnote)"].join("\n"),
  );
  writeFileSync(join(root, "apps/apple/B.swift"), ["Text(\"想让 Sofy 忘掉哪件，直接跟它说\\u{201C}忘掉……\\u{201D}。\")", "Text(\"\\(by)回应了 \\(emoji)\")"].join("\n"));
  return new CodeIndex(root, ["apps/apple"], [".swift"]);
}

test("短句按字面量找，不会撞上注释里的同一个字", () => {
  const found = index().forAppleKey("停");
  assert.match(found ?? "", /A\.swift:4/);
  assert.match(found ?? "", /stop\.fill/);
});

test("占位符那段是 Swift 的插值；弯引号写成 \\u{201C} 的也找得到", () => {
  const code = index();
  assert.match(code.forAppleKey("%@回应了 %@") ?? "", /emoji/);
  assert.match(code.forAppleKey("想让 Sofy 忘掉哪件，直接跟它说“忘掉……”。") ?? "", /B\.swift:1/);
});
