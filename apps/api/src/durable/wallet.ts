import { DurableObject } from "cloudflare:workers";
import { claimTrialForDevice, deviceCheckConfigured } from "../platform/device-check.ts";
import { runMigrations } from "@sofy/sql";
import { storageDb } from "../platform/migrations.ts";
import { WALLET_MIGRATIONS } from "./schemas.ts";
import { compedByConfig } from "../domains/billing/budget.ts";
import { charge, newWallet, PACKS, statusOf, type Subscription, type WalletState, type WalletStatus } from "../domains/billing/wallet-book.ts";

/**
 * 钱包的 Durable Object：每个号一个，名字就是用户 id（账怎么算见 wallet-book.ts）。
 * 单独放，不放在 SofyAgent 里：清空数据会把 SofyAgent 整个重置，试用额度、加量包、订阅不能跟着回到初始；删号才清。
 */
export class Wallet extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    runMigrations(storageDb(ctx.storage), WALLET_MIGRATIONS);
  }

  private async load(): Promise<WalletState> {
    return (await this.ctx.storage.get<WalletState>("wallet")) ?? newWallet();
  }

  /** 配了 DeviceCheck 时，新号的试用要查过设备才算数（见 device-check.ts）。 */
  private get deviceRequired(): boolean {
    return deviceCheckConfigured(this.env);
  }

  private async save(state: WalletState): Promise<WalletStatus> {
    await this.ctx.storage.put("wallet", state);
    return statusOf(state, new Date(), this.deviceRequired);
  }

  async status(): Promise<WalletStatus> {
    return statusOf(await this.load(), new Date(), this.deviceRequired);
  }

  /** 扣一笔：user 是他自己用的，sofy 是 Sofy 主动做的。返回扣完的样子，SofyAgent 拿它决定还能不能回话、主动。 */
  async charge(book: "user" | "sofy", cny: number): Promise<WalletStatus> {
    return this.save(charge(await this.load(), book, cny, new Date(), this.deviceRequired));
  }

  /**
   * App 交来 DeviceCheck 令牌：这台手机头一回领就给试用，领过就不给。已经查过的号不再查。
   * 苹果那边出错时先不给也不拒，下次打开 App 再试。
   */
  async claimTrial(deviceToken: string, development: boolean): Promise<WalletStatus> {
    const state = await this.load();
    if (state.trialDevice !== "pending" || !this.deviceRequired) return this.save(state);
    const granted = await claimTrialForDevice(this.env, deviceToken, development);
    return this.save({ ...state, trialDevice: granted ? "granted" : "denied" });
  }

  /** 从 App Store 正式版连上过（见 agent/account.ts 的 noteBuildChannel）：这个号以后一律按钱包收费。只会从不收变成收。 */
  async markBilled(): Promise<WalletStatus> {
    const state = await this.load();
    return state.billed ? this.status() : this.save({ ...state, billed: true });
  }

  /** 审核号、测试号：不限量。 */
  async setExempt(exempt: boolean): Promise<WalletStatus> {
    return this.save({ ...(await this.load()), exempt });
  }

  /** 送的 Sofy Plus 设上或撤掉（照配置，见 walletStatusFor）：和存着的一样就不写。 */
  async syncComped(comped: boolean): Promise<WalletStatus> {
    const state = await this.load();
    return (state.comped ?? false) === comped ? this.status() : this.save({ ...state, comped });
  }

  /** 订阅的最新状态（App 交来的交易、苹果的通知，后端向苹果核对过之后）。 */
  async setSubscription(subscription: Subscription | null): Promise<WalletStatus> {
    return this.save({ ...(await this.load()), subscription });
  }

  async subscription(): Promise<Subscription | null> {
    return (await this.load()).subscription;
  }

  /** 加量包入账。同一笔交易重复交来只算一次。返回 false 表示不认识这个商品。 */
  async grantPack(transactionId: string, productId: string): Promise<boolean> {
    const cny = PACKS[productId];
    if (!cny) return false;
    const inserted = this.ctx.storage.sql.exec("INSERT OR IGNORE INTO packs (transaction_id, product_id, cny, at) VALUES (?, ?, ?, ?)", transactionId, productId, cny, new Date().toISOString()).rowsWritten;
    if (inserted) {
      const state = await this.load();
      await this.save({ ...state, packLeft: state.packLeft + cny });
    }
    return true;
  }

  /** 加量包退款或被撤销：扣回这一笔（不够扣就扣到零）。 */
  async revokePack(transactionId: string): Promise<void> {
    const row = this.ctx.storage.sql.exec<{ cny: number }>("SELECT cny FROM packs WHERE transaction_id = ? AND revoked = 0", transactionId).toArray()[0];
    if (!row) return;
    this.ctx.storage.sql.exec("UPDATE packs SET revoked = 1 WHERE transaction_id = ?", transactionId);
    const state = await this.load();
    await this.save({ ...state, packLeft: Math.max(0, state.packLeft - row.cny) });
  }

  /** 苹果来问一笔消耗型购买用掉了多少（退款审核时）：这笔之后加量包还剩多少。 */
  async packUsage(transactionId: string): Promise<{ cny: number; left: number } | null> {
    const row = this.ctx.storage.sql.exec<{ cny: number }>("SELECT cny FROM packs WHERE transaction_id = ?", transactionId).toArray()[0];
    if (!row) return null;
    return { cny: row.cny, left: (await this.load()).packLeft };
  }

  /** 管理口（/admin/wallet）：给朋友补试用、送加量包、设免检，排查时把余量调到某个数。 */
  async adminAdjust(change: { exempt?: boolean; trialLeft?: number; packAdd?: number }): Promise<WalletStatus> {
    const state = await this.load();
    return this.save({
      ...state,
      ...(change.exempt !== undefined ? { exempt: change.exempt } : {}),
      ...(change.trialLeft !== undefined ? { trialLeft: Math.max(0, change.trialLeft) } : {}),
      packLeft: Math.max(0, state.packLeft + (change.packAdd ?? 0)),
    });
  }

  /** 删号：钱包整个清掉，没用完的加量包作废（使用条款里写了）。 */
  async erase(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

/**
 * 取钱包的样子，顺手照配置（COMPED_ACCOUNTS）设上或撤掉送的 Sofy Plus：App 取钱包（/me/wallet）和 SofyAgent 重取钱包都走这里，
 * 哪边先到都一样，不靠谁去管理口点一下。
 */
export function walletStatusFor(env: Env, userId: string): Promise<WalletStatus> {
  return walletOf(env, userId).syncComped(compedByConfig(env, userId));
}

export function walletOf(env: Env, userId: string): DurableObjectStub<Wallet> {
  return env.Wallet.get(env.Wallet.idFromName(userId));
}
