import { CONSENT_VERSION } from "@sofy/protocol";
import { readClaims, type CredentialStore, type Credentials, type KeyValue } from "./session.ts";

/** token 发出满几天就换新的，和后端 auth.ts 的 RENEW_AFTER_DAYS 一样（滑动续期，常用的人不会因为到期掉线）。 */
export const RENEW_AFTER_MS = 7 * 86_400_000;

/** 打开网页先到哪：没登录先登录，登录后先同意把数据交给第三方的模型，都过了才是对话页（照 iPhone 的 AccountGate）。 */
export type Stage = "signIn" | "consent" | "home";

/**
 * 这台浏览器上的账号：登录凭证、他在这台上同意过的那一版数据说明。
 * 网页版上线前只给已有账号用，没有"认识一下"那几页（新号在 iPhone 上走完再来）。
 */
export class Account {
  readonly server: string;
  private readonly store: CredentialStore;
  private readonly storage: KeyValue;
  private credentials: Credentials | null;
  private readonly now: () => number;

  constructor(store: CredentialStore, storage: KeyValue, server: string, now: () => number = Date.now) {
    this.store = store;
    this.storage = storage;
    this.server = server;
    this.now = now;
    this.credentials = store.read(server);
    // 过期的 token 连都连不上，当没登录，免得先进对话页再被踢回来。
    const expiresAt = this.credentials ? readClaims(this.credentials.token)?.expiresAt : undefined;
    if (expiresAt !== undefined && expiresAt <= now()) this.signOut();
  }

  get current(): Credentials | null {
    return this.credentials;
  }

  get token(): string | null {
    return this.credentials?.token ?? null;
  }

  get stage(): Stage {
    if (!this.credentials) return "signIn";
    return this.consentedHere ? "home" : "consent";
  }

  /** 这台浏览器上，当前账号同意过现在这一版说明。 */
  get consentedHere(): boolean {
    return this.credentials !== null && this.storage.getItem(consentKey(this.credentials.userId)) === CONSENT_VERSION;
  }

  /** token 发出满一周了，该拿它换一张新的（/auth/renew）。看不出发出时间的不换。 */
  get needsRenewal(): boolean {
    const issuedAt = this.credentials ? readClaims(this.credentials.token)?.issuedAt : undefined;
    return issuedAt !== undefined && this.now() - issuedAt >= RENEW_AFTER_MS;
  }

  /** 换来的新 token：还是同一个号、这期间他没退出，才换上；同意过的记录跟着号走，不用重来。 */
  renewed(credentials: Credentials): void {
    if (this.credentials?.userId !== credentials.userId) return;
    this.store.write(this.server, credentials);
    this.credentials = credentials;
  }

  signIn(credentials: Credentials): void {
    this.store.write(this.server, credentials);
    this.credentials = credentials;
  }

  /** 同意了（后端已经记下，或者后端记着他在别的设备上同意过这一版）：这台也记一份。 */
  agreed(): void {
    if (this.credentials) this.storage.setItem(consentKey(this.credentials.userId), CONSENT_VERSION);
  }

  /**
   * 登录就算同意：这台先记下，
   * 后端那份还没送到，记一笔待补，送成了 consentSent()。后端不拿同意拦人，送不成就下次打开悄悄补。
   */
  agreedBySigningIn(): void {
    if (!this.credentials) return;
    this.agreed();
    this.storage.setItem(pendingKey(this.credentials.userId), CONSENT_VERSION);
  }

  /** 这台记着同意、后端还没收到的那一版。 */
  get unsentConsent(): string | null {
    return this.credentials ? this.storage.getItem(pendingKey(this.credentials.userId)) : null;
  }

  consentSent(): void {
    if (this.credentials) this.storage.removeItem(pendingKey(this.credentials.userId));
  }

  /** 退出登录、登录失效：扔掉凭证和这台上同意过的记录，换号要重新确认。对话缓存由对话页自己清。 */
  signOut(): void {
    if (this.credentials) {
      this.storage.removeItem(consentKey(this.credentials.userId));
      this.storage.removeItem(pendingKey(this.credentials.userId));
    }
    this.store.clear(this.server);
    this.credentials = null;
  }
}

function consentKey(userId: string): string {
  return `sofy.consent.${userId}`;
}

function pendingKey(userId: string): string {
  return `sofy.consent.unsent.${userId}`;
}
