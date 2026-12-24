/**
 * iPhone 交上来的崩溃、卡顿和每天的指标（POST /me/diagnostics）。
 *
 * App 用 MetricKit 收：崩溃、卡顿、CPU 用太多、写盘太多、启动太慢（这几种带调用栈），和每天一份的指标（启动耗时、卡顿、
 * 峰值内存、前台异常退出几次）。先存在手机上，登录以后一批批交来（格式见 protocol.schema.json 的 DiagnosticsUpload）。
 * 这里把它们认成一条条记录：类型、签名（异常类型或信号，加第一个 Sofy 自己的帧）、版本、系统、机型、调用栈的前几十帧。
 * 记进花费账本那个实例里的崩溃和卡顿的账（diagnostics-book.ts），看板上按签名合起来看。
 *
 * 调用栈没符号化，帧写成「库名 +0x偏移」；同一个崩溃换了构建号偏移会变，签名也跟着变。
 * 不收的：异常的说明文字（里面可能夹着他的数据）、地区、进程号。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export const DIAGNOSTIC_KINDS = ["crash", "hang", "cpu", "disk", "launch"] as const;
export type DiagnosticKind = (typeof DIAGNOSTIC_KINDS)[number];

/** 一次最多收多少：请求体、条数、每条留几帧。 */
export const DIAGNOSTICS_LIMITS = { bytes: 256 * 1024, reports: 50, frames: 40, text: 120 } as const;

export interface Build {
  app: string;
  build: string;
  os: string;
  device: string;
}

/** 一次崩溃、卡顿或异常。 */
export interface DiagnosticRecord extends Build {
  /** 手机上起的 id，重交时按它去重。 */
  id: string;
  kind: DiagnosticKind;
  at: string;
  signature: string;
  /** 给人看的一行：崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy +0x1a2b。 */
  title: string;
  /** 从栈顶往下，「库名 +0x偏移」。 */
  frames: string[];
  /** 卡顿多久、启动多久（毫秒），CPU 用了多久、写了多少字节，退出原因。 */
  detail: Record<string, number | string>;
}

/** 一天的指标（MetricKit 每天一份）。 */
export interface DailyMetrics extends Build {
  id: string;
  /** 这一份的日子（手机上的那天，YYYY-MM-DD）。 */
  day: string;
  launchMs?: number;
  resumeMs?: number;
  /** 这一天卡了几次、卡得最久的十分之一有多久。 */
  hangs?: number;
  hangP90Ms?: number;
  peakMemoryMB?: number;
  /** 前台退出：正常退出、异常退出（崩溃、被系统杀掉加起来）。 */
  exitsNormal?: number;
  exitsAbnormal?: number;
  /** 异常退出里各种原因各几次。 */
  exitReasons?: Record<string, number>;
}

export interface ParsedDiagnostics {
  reports: DiagnosticRecord[];
  days: DailyMetrics[];
}

/** Mach 异常类型（mach/exception_types.h）。 */
const EXCEPTIONS: Record<number, string> = {
  1: "EXC_BAD_ACCESS",
  2: "EXC_BAD_INSTRUCTION",
  3: "EXC_ARITHMETIC",
  4: "EXC_EMULATION",
  5: "EXC_SOFTWARE",
  6: "EXC_BREAKPOINT",
  7: "EXC_SYSCALL",
  8: "EXC_MACH_SYSCALL",
  9: "EXC_RPC_ALERT",
  10: "EXC_CRASH",
  11: "EXC_RESOURCE",
  12: "EXC_GUARD",
  13: "EXC_CORPSE_NOTIFY",
};

const SIGNALS: Record<number, string> = {
  1: "SIGHUP",
  2: "SIGINT",
  3: "SIGQUIT",
  4: "SIGILL",
  5: "SIGTRAP",
  6: "SIGABRT",
  7: "SIGEMT",
  8: "SIGFPE",
  9: "SIGKILL",
  10: "SIGBUS",
  11: "SIGSEGV",
  12: "SIGSYS",
  13: "SIGPIPE",
  14: "SIGALRM",
  15: "SIGTERM",
};

const KIND_TITLES: Record<DiagnosticKind, string> = { crash: "崩溃", hang: "卡顿", cpu: "CPU 用太多", disk: "写盘太多", launch: "启动太慢" };

/** 异常退出的原因：App 报上来的名字只认这些。 */
const EXIT_REASONS = ["memoryLimit", "memoryPressure", "watchdog", "badAccess", "illegalInstruction", "cpuLimit", "lockedFile", "backgroundTimeout", "other"] as const;

interface Frame {
  binaryName?: unknown;
  offsetIntoBinaryTextSegment?: unknown;
  sampleCount?: unknown;
  subFrames?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function text(value: unknown, max: number = DIAGNOSTICS_LIMITS.text): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

/** 帧写成「库名 +0x偏移」。 */
function frameLabel(frame: Frame): string {
  const binary = typeof frame.binaryName === "string" && frame.binaryName ? frame.binaryName.slice(0, 60) : "?";
  const offset = typeof frame.offsetIntoBinaryTextSegment === "number" ? `+0x${Math.max(0, Math.round(frame.offsetIntoBinaryTextSegment)).toString(16)}` : "";
  return offset ? `${binary} ${offset}` : binary;
}

/** 同一层里采样最多的那一帧（崩溃只有一条路；卡顿是一段时间里采的样，走最重的那条）。 */
function heaviest(frames: unknown): Frame | undefined {
  if (!Array.isArray(frames)) return undefined;
  let best: Frame | undefined;
  let bestCount = -1;
  for (const frame of frames) {
    if (!isObject(frame)) continue;
    const samples = typeof frame.sampleCount === "number" ? frame.sampleCount : 0;
    if (samples > bestCount) {
      best = frame;
      bestCount = samples;
    }
  }
  return best;
}

/**
 * MXCallStackTree.jsonRepresentation() 里出问题的那条线程（threadAttributed），从栈顶往下的帧。
 * 根上的帧是栈顶（最近调用的），subFrames 往下是调用它的。
 */
export function stackFrames(tree: unknown, limit: number = DIAGNOSTICS_LIMITS.frames): string[] {
  if (!isObject(tree) || !Array.isArray(tree.callStacks)) return [];
  const stacks = tree.callStacks.filter(isObject);
  const thread = stacks.find((stack) => stack.threadAttributed === true) ?? stacks[0];
  const frames: string[] = [];
  let frame = heaviest(thread?.callStackRootFrames);
  while (frame && frames.length < limit) {
    frames.push(frameLabel(frame));
    frame = heaviest(frame.subFrames);
  }
  return frames;
}

/** 第一个 Sofy 自己的帧（App 本身、调试包的 Sofy.debug.dylib、小组件）；没有就用栈顶那帧。 */
export function ownFrame(frames: string[]): string | undefined {
  return frames.find((frame) => frame.startsWith("Sofy")) ?? frames[0];
}

/** 崩溃写成「EXC_BAD_ACCESS（SIGSEGV）」；ObjC 异常写名字。 */
function crashLabel(report: Record<string, unknown>): string {
  const name = text(report.exceptionName, 80);
  if (name) return name;
  const type = typeof report.exceptionType === "number" ? (EXCEPTIONS[report.exceptionType] ?? `EXC_${report.exceptionType}`) : undefined;
  const signal = typeof report.signal === "number" ? (SIGNALS[report.signal] ?? `SIG${report.signal}`) : undefined;
  if (type && signal) return `${type}（${signal}）`;
  return type ?? signal ?? "未知异常";
}

function buildOf(source: Record<string, unknown>, fallback: Build): Build {
  return {
    app: text(source.app, 40) ?? fallback.app,
    build: text(source.build, 40) ?? fallback.build,
    os: text(source.os, 60) ?? fallback.os,
    device: text(source.device, 40) ?? fallback.device,
  };
}

const ID = /^[A-Za-z0-9-]{8,64}$/;

function parseReport(raw: Record<string, unknown>, upload: Build): DiagnosticRecord | DailyMetrics | null {
  const id = typeof raw.id === "string" && ID.test(raw.id) ? raw.id : null;
  const at = typeof raw.at === "string" && Number.isFinite(Date.parse(raw.at)) ? new Date(raw.at).toISOString() : null;
  if (!id || !at) return null;
  const build = buildOf(raw, upload);
  if (raw.kind === "daily") return parseDaily(raw, id, at, build);
  const kind = DIAGNOSTIC_KINDS.find((known) => known === raw.kind);
  if (!kind) return null;
  const frames = stackFrames(raw.callStack);
  const own = ownFrame(frames);
  const label = kind === "crash" ? crashLabel(raw) : KIND_TITLES[kind];
  const detail: Record<string, number | string> = {};
  for (const key of ["durationMs", "cpuMs", "sampledMs", "writesBytes", "exceptionType", "exceptionCode", "signal"] as const) {
    const value = count(raw[key]);
    if (value !== undefined) detail[key] = value;
  }
  const reason = text(raw.terminationReason);
  if (reason) detail.terminationReason = reason;
  return {
    id,
    kind,
    at,
    ...build,
    signature: [kind, kind === "crash" ? label : "", own ?? ""].join("|"),
    title: kind === "crash" ? `崩溃 ${label}${own ? `，在 ${own}` : ""}` : `${label}${own ? `，在 ${own}` : ""}`,
    frames,
    detail,
  };
}

function parseDaily(raw: Record<string, unknown>, id: string, at: string, build: Build): DailyMetrics | null {
  const daily = isObject(raw.daily) ? raw.daily : null;
  if (!daily) return null;
  const day = typeof daily.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(daily.day) ? daily.day : at.slice(0, 10);
  const metrics: DailyMetrics = { id, day, ...build };
  for (const key of ["launchMs", "resumeMs", "hangs", "hangP90Ms", "peakMemoryMB", "exitsNormal", "exitsAbnormal"] as const) {
    const value = count(daily[key]);
    if (value !== undefined) metrics[key] = value;
  }
  if (isObject(daily.exitReasons)) {
    const reasons: Record<string, number> = {};
    for (const reason of EXIT_REASONS) {
      const value = count(daily.exitReasons[reason]);
      if (value) reasons[reason] = value;
    }
    if (Object.keys(reasons).length) metrics.exitReasons = reasons;
  }
  return metrics;
}

/** 请求体认成记录。整个不对（不是对象、没有 reports、太多条）是 null；单条不对的跳过。 */
export function parseDiagnostics(body: unknown): ParsedDiagnostics | null {
  if (!isObject(body) || !Array.isArray(body.reports) || body.reports.length > DIAGNOSTICS_LIMITS.reports) return null;
  const upload = buildOf(body, { app: "", build: "", os: "", device: "" });
  const parsed: ParsedDiagnostics = { reports: [], days: [] };
  for (const raw of body.reports) {
    if (!isObject(raw)) continue;
    const entry = parseReport(raw, upload);
    if (!entry) continue;
    if ("kind" in entry) parsed.reports.push(entry);
    else parsed.days.push(entry);
  }
  return parsed;
}
