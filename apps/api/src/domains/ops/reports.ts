import { defineMigrations } from "@sofy/sql";

/**
 * 举报（App Store 1.2：AI 内容生成类 App 要能举报不当内容、及时处理）：他长按 Sofy 的一条回复选“举报这条”，
 * 记下那条和前后几句、选的原因。全局一本，和「想要」一样存在花费账本那个 Durable Object 里（spend.ts），看板 /admin/spend 上看。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export const REPORT_REASONS = ["不准确", "冒犯", "危险", "别的"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_LIMITS = { text: 2000, line: 600, context: 6 } as const;

export interface ReportLine {
  from: "user" | "sofy";
  text: string;
}

export interface Report {
  user: string;
  at: string;
  reason: ReportReason;
  text: string;
  context: ReportLine[];
}

type Sql = <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: (string | number | null)[]) => T[];

/** App 发来的举报，不对就是 null。字太长的截断，前后几句最多留 REPORT_LIMITS.context 条。 */
export function parseReport(body: unknown): Omit<Report, "user" | "at"> | null {
  if (!body || typeof body !== "object") return null;
  const { reason, text, context } = body as { reason?: unknown; text?: unknown; context?: unknown };
  if (typeof reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(reason)) return null;
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = Array.isArray(context) ? context : [];
  return {
    reason: reason as ReportReason,
    text: text.trim().slice(0, REPORT_LIMITS.text),
    context: lines
      .filter((line): line is ReportLine => !!line && typeof line === "object" && (line.from === "user" || line.from === "sofy") && typeof line.text === "string")
      .slice(-REPORT_LIMITS.context)
      .map((line) => ({ from: line.from, text: line.text.slice(0, REPORT_LIMITS.line) })),
  };
}

/** 举报的表（见 migrations.ts）。0 号是 以前写在构造函数里的那句。 */
export const REPORT_MIGRATIONS = defineMigrations("reports", [
  {
    id: 0,
    name: "举报（原来在 ReportBook 的构造函数里）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, at TEXT NOT NULL, reason TEXT NOT NULL, text TEXT NOT NULL, context TEXT NOT NULL)`;
    },
  },
]);

/** 表由 REPORT_MIGRATIONS 建（SpendLedger 起来时跑），这里只读写。 */
export class ReportBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  record(report: Report): void {
    this.#sql`INSERT INTO reports (user, at, reason, text, context) VALUES (${report.user}, ${report.at}, ${report.reason}, ${report.text}, ${JSON.stringify(report.context)})`;
  }

  /** 最近的举报，新的在前。 */
  recent(limit = 50): Report[] {
    return this.#sql<{ user: string; at: string; reason: ReportReason; text: string; context: string }>`SELECT user, at, reason, text, context FROM reports ORDER BY id DESC LIMIT ${limit}`.map(
      (row) => ({ ...row, context: JSON.parse(row.context) as ReportLine[] }),
    );
  }

  /** 删号、清空数据时把他的举报也删掉。 */
  forget(user: string): void {
    this.#sql`DELETE FROM reports WHERE user = ${user}`;
  }
}
