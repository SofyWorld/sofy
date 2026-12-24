import assert from "node:assert/strict";
import { test } from "node:test";
import { voicePackKey } from "./voice-pack.ts";

test("声音包里的文件按包名和文件名取", () => {
  assert.equal(voicePackKey("/voice/kokoro-zh-zf008-1/model.int8.onnx"), "kokoro-zh-zf008-1/model.int8.onnx");
  assert.equal(voicePackKey("/voice/kokoro-zh-zf008-1/lexicon-us-en.txt"), "kokoro-zh-zf008-1/lexicon-us-en.txt");
});

test("别的地址、往上走的路径、隐藏文件都不认", () => {
  assert.equal(voicePackKey("/voice/kokoro-zh-zf008-1"), null);
  assert.equal(voicePackKey("/voice/../secret/x"), null);
  assert.equal(voicePackKey("/voice/kokoro-zh-zf008-1/../x"), null);
  assert.equal(voicePackKey("/voice/kokoro-zh-zf008-1/.installed"), null);
  assert.equal(voicePackKey("/voice/Kokoro/model.onnx"), null);
  assert.equal(voicePackKey("/voices/kokoro/model.onnx"), null);
});
