import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOutput, parseCatalog, pruneStale, serializeCatalog, sourceText, statusOf } from "./xcstrings.ts";

/** Xcode 自己写出来的样子：两格缩进、"key" : value、空对象中间空一行、斜杠不转义、末尾换行。 */
const XCODE = `{
  "sourceLanguage" : "zh-Hans",
  "strings" : {
    "%lld 条" : {
      "comment" : "列表下面的条数"
    },
    "NSCameraUsageDescription" : {
      "extractionState" : "manual",
      "localizations" : {
        "zh-Hans" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "拍照问 Sofy 时要用相机。"
          }
        }
      }
    },
    "收起" : {

    },
    "旧的一句" : {
      "extractionState" : "stale"
    },
    "看看 https://example.com/privacy" : {

    }
  },
  "version" : "1.0"
}
`;

test("读进来再写出去和 Xcode 写的一模一样", () => {
  assert.equal(serializeCatalog(parseCatalog(XCODE)), XCODE);
});

test("原文：key 就是原文；权限说明这种 key 不是原文的用源语言那份", () => {
  const catalog = parseCatalog(XCODE);
  assert.equal(sourceText("收起", catalog.strings["收起"]!, "zh-Hans"), "收起");
  assert.equal(sourceText("NSCameraUsageDescription", catalog.strings.NSCameraUsageDescription!, "zh-Hans"), "拍照问 Sofy 时要用相机。");
});

test("写进译文：按字母排语言、单复数写成 plural，没过检查的标 needs_review", () => {
  const catalog = parseCatalog(XCODE);
  applyOutput(catalog, "收起", "ja", { text: "閉じる" }, true);
  applyOutput(catalog, "收起", "en", { text: "Collapse" }, false);
  applyOutput(catalog, "%lld 条", "en", { one: "%lld item", other: "%lld items" }, true);
  assert.equal(statusOf(catalog.strings["收起"]!, "ja"), "translated");
  assert.equal(statusOf(catalog.strings["收起"]!, "en"), "needs_review");
  assert.equal(statusOf(catalog.strings["收起"]!, "ko"), "missing");
  assert.equal(statusOf(catalog.strings["%lld 条"]!, "en"), "translated");
  const text = serializeCatalog(catalog);
  assert.ok(
    text.includes(`    "收起" : {
      "localizations" : {
        "en" : {
          "stringUnit" : {
            "state" : "needs_review",
            "value" : "Collapse"
          }
        },
        "ja" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "閉じる"
          }
        }
      }
    },`),
  );
  assert.ok(text.includes(`"variations" : {
            "plural" : {
              "one" : {`));
});

test("--prune 只删 Xcode 标成 stale 的", () => {
  const catalog = parseCatalog(XCODE);
  assert.equal(pruneStale(catalog), 1);
  assert.equal(catalog.strings["旧的一句"], undefined);
  assert.ok(catalog.strings["收起"]);
});
