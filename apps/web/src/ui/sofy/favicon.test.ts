import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { faviconSvg } from "./favicon.ts";

test("public/icon.svg 和 Sofy 的几何是同一份（改了 rig.ts 要照 favicon.ts 里写的重新生成）", () => {
  const file = readFileSync(new URL("../../../public/icon.svg", import.meta.url), "utf8");
  assert.equal(file, faviconSvg());
});
