import assert from "node:assert/strict";
import { test } from "node:test";
import { DIAGNOSTICS_LIMITS, ownFrame, parseDiagnostics, stackFrames, type DailyMetrics, type DiagnosticRecord } from "./diagnostics.ts";

/** MXCallStackTree.jsonRepresentation() 的样子：根上的帧是栈顶，subFrames 往下是调用它的。 */
const frame = (binaryName: string, offset: number, subFrames: unknown[] = [], sampleCount = 1) => ({ binaryUUID: "70B89F27-1634-3580-A695-57CDB41D7743", offsetIntoBinaryTextSegment: offset, sampleCount, binaryName, address: 4_311_026_616 + offset, subFrames });
const crashTree = {
  callStackPerThread: true,
  callStacks: [
    { threadAttributed: false, callStackRootFrames: [frame("libsystem_kernel.dylib", 0x10, [frame("libdyld.dylib", 0x20)])] },
    { threadAttributed: true, callStackRootFrames: [frame("libswiftCore.dylib", 0x3c1a8, [frame("Sofy", 0x1a2b3c, [frame("SwiftUI", 0x99, [frame("Sofy", 0x10)])])])] },
  ],
};

test("调用栈：取出问题的那条线程，从栈顶往下；签名里是第一个 Sofy 自己的帧", () => {
  const frames = stackFrames(crashTree);
  assert.deepEqual(frames, ["libswiftCore.dylib +0x3c1a8", "Sofy +0x1a2b3c", "SwiftUI +0x99", "Sofy +0x10"]);
  assert.equal(ownFrame(frames), "Sofy +0x1a2b3c");
  // 调试包里 App 自己的代码在 Sofy.debug.dylib 里，也算自己的。
  assert.equal(ownFrame(["UIKitCore +0x1", "Sofy.debug.dylib +0x2"]), "Sofy.debug.dylib +0x2");
  // 一个自己的帧都没有：用栈顶那帧。
  assert.equal(ownFrame(["UIKitCore +0x1", "libdyld.dylib +0x2"]), "UIKitCore +0x1");
});

test("卡顿的调用栈是一段时间里采的样：每一层走采样最多的那支", () => {
  const tree = { callStacks: [{ threadAttributed: true, callStackRootFrames: [frame("Sofy", 0x1, [frame("Sofy", 0x2, [], 3), frame("CoreData", 0x3, [frame("Sofy", 0x4)], 9)], 12)] }] };
  assert.deepEqual(stackFrames(tree), ["Sofy +0x1", "CoreData +0x3", "Sofy +0x4"]);
  assert.deepEqual(stackFrames({ nothing: true }), []);
  assert.deepEqual(stackFrames(null), []);
});

test("最多留 40 帧", () => {
  let deep = frame("Sofy", 0);
  for (let index = 1; index < 100; index++) deep = frame("Sofy", index, [deep]);
  assert.equal(stackFrames({ callStacks: [{ threadAttributed: true, callStackRootFrames: [deep] }] }).length, DIAGNOSTICS_LIMITS.frames);
});

const upload = (reports: unknown[]) => ({ app: "0.1.0", build: "57", os: "iPhone OS 26.1 (23B85)", device: "iPhone17,1", reports });

test("崩溃：Mach 异常和信号写成名字，ObjC 异常用它的名字；版本、机型用这一条自己的，没写的用整批的", () => {
  const parsed = parseDiagnostics(
    upload([
      { id: "11111111-1111-4111-8111-111111111111", kind: "crash", at: "2026-11-05T02:00:00Z", exceptionType: 1, signal: 11, exceptionCode: 0, terminationReason: "Namespace SIGNAL, Code 0xb", callStack: crashTree, build: "56" },
      { id: "22222222-2222-4222-8222-222222222222", kind: "crash", at: "2026-11-05T03:00:00Z", exceptionType: 10, signal: 6, exceptionName: "NSInvalidArgumentException", callStack: crashTree },
    ]),
  )!;
  const [bad, objc] = parsed.reports as [DiagnosticRecord, DiagnosticRecord];
  assert.equal(bad.signature, "crash|EXC_BAD_ACCESS（SIGSEGV）|Sofy +0x1a2b3c");
  assert.equal(bad.title, "崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy +0x1a2b3c");
  assert.equal(bad.build, "56");
  assert.equal(bad.app, "0.1.0");
  assert.deepEqual(bad.detail, { exceptionType: 1, exceptionCode: 0, signal: 11, terminationReason: "Namespace SIGNAL, Code 0xb" });
  assert.equal(objc.signature, "crash|NSInvalidArgumentException|Sofy +0x1a2b3c");
  assert.equal(objc.build, "57");
});

test("卡顿、CPU、写盘、启动：签名是种类加自己的帧，时长这些放在 detail 里", () => {
  const parsed = parseDiagnostics(
    upload([
      { id: "33333333-3333-4333-8333-333333333333", kind: "hang", at: "2026-11-05T04:00:00Z", durationMs: 3500, callStack: crashTree },
      { id: "44444444-4444-4444-8444-444444444444", kind: "disk", at: "2026-11-05T04:00:00Z", writesBytes: 1_073_741_824, callStack: crashTree },
    ]),
  )!;
  assert.deepEqual(
    parsed.reports.map((report) => [report.signature, report.title, report.detail]),
    [
      ["hang||Sofy +0x1a2b3c", "卡顿，在 Sofy +0x1a2b3c", { durationMs: 3500 }],
      ["disk||Sofy +0x1a2b3c", "写盘太多，在 Sofy +0x1a2b3c", { writesBytes: 1_073_741_824 }],
    ],
  );
});

test("每天的指标：数都收下，退出原因只认认得的；不对的单条跳过，整批不对是 null", () => {
  const parsed = parseDiagnostics(
    upload([
      { id: "55555555-5555-4555-8555-555555555555", kind: "daily", at: "2026-11-05T00:00:00Z", daily: { day: "2026-11-04", launchMs: 820.4, hangs: 3, hangP90Ms: 1200, peakMemoryMB: 210, exitsNormal: 9, exitsAbnormal: 2, exitReasons: { watchdog: 1, badAccess: 1, weird: 5 } } },
      { id: "short", kind: "crash", at: "2026-11-05T00:00:00Z" },
      { id: "66666666-6666-4666-8666-666666666666", kind: "teleport", at: "2026-11-05T00:00:00Z" },
      { id: "77777777-7777-4777-8777-777777777777", kind: "hang", at: "不是时间" },
      "not an object",
    ]),
  )!;
  assert.equal(parsed.reports.length, 0);
  assert.deepEqual(parsed.days, [
    { id: "55555555-5555-4555-8555-555555555555", day: "2026-11-04", app: "0.1.0", build: "57", os: "iPhone OS 26.1 (23B85)", device: "iPhone17,1", launchMs: 820, hangs: 3, hangP90Ms: 1200, peakMemoryMB: 210, exitsNormal: 9, exitsAbnormal: 2, exitReasons: { watchdog: 1, badAccess: 1 } } satisfies DailyMetrics,
  ]);
  assert.equal(parseDiagnostics({ reports: "no" }), null);
  assert.equal(parseDiagnostics(null), null);
  assert.equal(parseDiagnostics({ reports: Array.from({ length: DIAGNOSTICS_LIMITS.reports + 1 }, () => ({})) }), null);
});
