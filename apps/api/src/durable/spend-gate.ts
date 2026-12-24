import { BudgetService } from "../domains/billing/budget.ts";
import { entryFromUsage, type SpendKind } from "../domains/billing/spend-book.ts";
import type { Meter, Usage } from "../platform/llm.ts";
import { evaluate } from "../platform/flags.ts";
import { log } from "../platform/log.ts";
import { flagSnapshotFor } from "./flag-client.ts";
import { noteModelFailure, spendLedger } from "./spend.ts";
import { walletOf, walletStatusFor } from "./wallet.ts";

/**
 * SofyAgent 以外的地方（世界、黏土物件）替某个号调模型用的用量回调。
 * 和回话走同一套规矩：发出去之前看这个号的额度、硬上限和全站的刹车，花掉的记进账本、从他的钱包里扣。
 * 钱包或账本取不到时不调：登录就能碰到的地址，宁可少做一次，也不能不限量地花钱。
 */
export async function accountMeter(env: Env, kind: SpendKind, userId: string, waitUntil: (promise: Promise<unknown>) => void): Promise<Meter> {
  const flags = await flagSnapshotFor(env, userId);
  const budget = new BudgetService(
    { env, userId, waitUntil },
    {
      caps: async () => spendLedger(env).caps(),
      walletStatus: () => walletStatusFor(env, userId),
      setExempt: () => walletOf(env, userId).setExempt(true),
      charge: (book, cny) => walletOf(env, userId).charge(book, cny),
      flagOn: (name) => evaluate(name, flags, { user: userId }, env),
      spentToday: () => 0,
      recentCosts: () => [],
      eveningEditionAhead: () => false,
    },
  );
  await budget.refresh();

  const meter = (usage: Usage) => {
    const entry = entryFromUsage(kind, userId, usage, undefined, new Date(Date.now() - usage.ms));
    if (!entry) return;
    waitUntil(
      spendLedger(env)
        .record([entry], budget.unpaid)
        .then((caps) => budget.noteCaps(caps))
        .catch((error: unknown) => log.error("spend.record", {}, error)),
    );
    budget.charge([entry]);
  };
  return Object.assign(meter, {
    failed: (error: Error) => waitUntil(noteModelFailure(env, kind, userId, error)),
    held: () => {
      const reason = budget.wallet ? (budget.blocked("live") ?? (budget.usedUp ? "used_up" : undefined)) : "wallet_unknown";
      if (reason) log.warn("budget.call_blocked", { user: userId, category: "live", kind, reason });
      return reason;
    },
  });
}
