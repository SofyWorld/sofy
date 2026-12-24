import type { FileRef, HealthPairClaimed, HealthStatus, HealthTokenCreated } from "@sofy/protocol";

/** 后端回的错：status 是 HTTP 状态，0 是没连上；message 是后端写给人看的话（没有就空着，界面按 status 自己说）。 */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface SignedIn {
  token: string;
  userId: string;
  /** 换到了这个身份以前接过的另一个号：本机的对话要清掉重新同步。 */
  switched: boolean;
  /** 这个身份以前登录过。 */
  returning: boolean;
}

/** 输完验证码：登上了，或者这是个没见过的身份，先问他要不要用它重新开始（pending 拿去 /auth/confirm）。 */
export type Verified = { kind: "signedIn"; signedIn: SignedIn } | { kind: "new"; pending: string };

export interface PairStarted {
  code: string;
  secret: string;
  expiresAt: string;
  pollIntervalSeconds: number;
}

export type PairPolled = { status: "pending" } | { status: "expired" } | { status: "bound"; token: string; userId: string };

export interface CardRuntime {
  version: string;
  js: string;
  css: string;
  cardWidth?: number;
}

/** 举报的原因：发给后端的值，和 reports.ts 的 REPORT_REASONS 一一对应，不跟着语言变；界面上显示翻译过的字。 */
export const REPORT_REASONS = ["不准确", "冒犯", "危险", "别的"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface Report {
  reason: ReportReason;
  text: string;
  context: { from: "user" | "sofy"; text: string }[];
}

export interface Wallet {
  /** 能不能接着聊（试用、订阅的额度还有没有）。 */
  canChat?: boolean;
  tier?: string;
  enforced?: boolean;
  [key: string]: unknown;
}

/**
 * 和后端之间的 HTTP 调用：登录、换入场券、扫码配对、照片、文件。WebSocket 不在这里（见 transport.ts）。
 * token 每次现取，换号以后不用重建。language 是界面的语言：后端写给人看的错误照它说，和界面一致（地址里 ?lang= 换过也一样）。
 */
export class SofyApi {
  readonly base: string;
  private readonly token: () => string | null;
  private readonly fetcher: typeof fetch;
  private readonly language: string | null;

  constructor(base: string, token: () => string | null, fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init), language: string | null = null) {
    this.base = base.replace(/\/+$/, "");
    this.token = token;
    this.fetcher = fetcher;
    this.language = language;
  }

  /** WebSocket 的地址：浏览器连的时候带入场券。 */
  socketURL(ticket: string): string {
    return `${this.base.replace(/^http/, "ws")}/connect?ticket=${encodeURIComponent(ticket)}`;
  }

  /** 发邮箱验证码。 */
  async sendCode(email: string): Promise<void> {
    await this.json("/auth/code", { method: "POST", body: { channel: "email", address: email } });
  }

  /** 带验证码登录。新设备不开新号：没见过的身份回 new，问过他再 confirm。 */
  async verify(email: string, code: string): Promise<Verified> {
    return this.signInVia("/auth/verify", { channel: "email", address: email, code });
  }

  /** 网页登录苹果、谷歌拿到的 id token，带上发起登录时生成的 nonce。和验证码一样，没见过的身份回 new。 */
  oauth(provider: "apple" | "google", idToken: string, nonce: string): Promise<Verified> {
    return provider === "apple" ? this.signInVia("/auth/apple", { identityToken: idToken, nonce }) : this.signInVia("/auth/google", { idToken, nonce });
  }

  private async signInVia(path: string, body: Record<string, string>): Promise<Verified> {
    const result = await this.json<SignedIn | { new: true; pending: string }>(path, { method: "POST", body: { ...body, ifNew: "ask" }, auth: "optional" });
    return "new" in result ? { kind: "new", pending: result.pending } : { kind: "signedIn", signedIn: result };
  }

  /** 他选了用这个身份重新开始。 */
  confirm(pending: string): Promise<SignedIn> {
    return this.json<SignedIn>("/auth/confirm", { method: "POST", body: { pending } });
  }

  /** 连 WebSocket 前用 token 换一张一分钟内有效的入场券。 */
  async ticket(): Promise<string> {
    const issued = await this.json<{ ticket: string }>("/auth/ticket", { method: "POST", auth: "required" });
    return issued.ticket;
  }

  /** 扫码登录：要一个码，屏幕上画成二维码，等手机扫。 */
  pairStart(device: string): Promise<PairStarted> {
    return this.json<PairStarted>("/auth/pair/start", { method: "POST", body: { device } });
  }

  /** 问一次手机扫了没有。过期了回 expired，不抛。 */
  async pairPoll(secret: string): Promise<PairPolled> {
    try {
      return await this.json<PairPolled>("/auth/pair/poll", { headers: { authorization: `Bearer ${secret}` } });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { status: "expired" };
      throw error;
    }
  }

  /** 他在这台已经登录的设备上扫了（或者打开了）电脑上的码：帮那台电脑登进同一个号，回那台电脑报的名字。 */
  async pairClaim(code: string): Promise<string> {
    const claimed = await this.json<{ device?: unknown }>("/auth/pair/claim", { method: "POST", body: { code }, auth: "required" });
    return typeof claimed.device === "string" ? claimed.device : "";
  }

  /** 他发过的一张照片。 */
  async image(id: string): Promise<Blob> {
    return (await this.request(`/images/${encodeURIComponent(id)}`, { auth: "required" })).blob();
  }

  /** 文件原件。 */
  async file(id: string): Promise<Blob> {
    return (await this.request(`/files/${encodeURIComponent(id)}`, { auth: "required" })).blob();
  }

  /** 传一个文件，拿到 id，发消息时带上。 */
  upload(file: Blob, name: string): Promise<FileRef> {
    return this.json<FileRef>("/files", { method: "POST", raw: file, headers: { "x-file-name": encodeURIComponent(name) }, auth: "required" });
  }

  wallet(): Promise<Wallet> {
    return this.json<Wallet>("/me/wallet", { auth: "required" });
  }

  /** 拿现在的 token 换一张新的（滑动续期）：同一个号，从现在起再管一年。 */
  async renew(): Promise<{ userId: string; token: string }> {
    const renewed = await this.json<{ userId?: unknown; token?: unknown }>("/auth/renew", { method: "POST", auth: "required" });
    if (typeof renewed.userId !== "string" || typeof renewed.token !== "string") throw new ApiError(200, "");
    return { userId: renewed.userId, token: renewed.token };
  }

  /** 他在哪台设备上同意过的那一版数据说明（没同意过是 null）。换设备登录时拿它跳过同意那一步。 */
  async consentVersion(): Promise<string | null> {
    const recorded = await this.json<{ version?: unknown }>("/me/consent", { auth: "required" });
    return typeof recorded.version === "string" ? recorded.version : null;
  }

  /** 他点了「同意并继续」：记到账号上，别的设备也算。 */
  async recordConsent(version: string): Promise<void> {
    await this.json("/me/consent", { method: "POST", body: { version }, auth: "required" });
  }

  /** 举报 Sofy 的一条回复：那条字、原因，加上它前面几句，开发者看得懂上下文。 */
  async report(report: Report): Promise<void> {
    await this.json("/me/report", { method: "POST", body: report, auth: "required" });
  }

  /** 删掉这个账号：对话、Sofy 记得的事、没用完的加量包一起清掉，找不回来。 */
  async deleteAccount(): Promise<void> {
    await this.json("/auth/delete", { method: "POST", body: {}, auth: "required" });
  }

  /** 清空数据，账号和登录方式留着：对话、记得的事、卡片和计划、健康数据都删掉。 */
  async wipeData(): Promise<void> {
    await this.json("/me/wipe", { method: "POST", body: {}, auth: "required" });
  }

  /** 浏览器推送的公钥。没开通回 null。 */
  async vapidKey(): Promise<string | null> {
    try {
      return (await this.json<{ publicKey: string }>("/push/vapid")).publicKey;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  /** 健康数据插件：连没连手表、最近一次同步、连着的设备。 */
  healthStatus(): Promise<HealthStatus> {
    return this.json<HealthStatus>("/v1/health/status", { auth: "required" });
  }

  /** 他输了手表上显示的 6 位码：在这个号里给那块手表发令牌，手表自己来取。 */
  healthClaim(code: string): Promise<HealthPairClaimed> {
    return this.json<HealthPairClaimed>("/v1/health/pair/claim", { method: "POST", body: { code }, auth: "required" });
  }

  /** 给这台设备发一个推健康数据的令牌（安卓 App 读 Health Connect 用）：明文只给这一次，连同推数据的地址。label 显示在连着的设备里。 */
  healthToken(label: string): Promise<HealthTokenCreated> {
    return this.json<HealthTokenCreated>("/v1/health/tokens", { method: "POST", body: { label }, auth: "required" });
  }

  /** 断开一台推健康数据的设备：作废它的令牌。 */
  async healthRevoke(id: string): Promise<void> {
    await this.json(`/v1/health/tokens/${encodeURIComponent(id)}`, { method: "DELETE", auth: "required" });
  }

  /** 卡片容器的运行时：模板库、引擎和样式。 */
  cardRuntime(): Promise<CardRuntime> {
    return this.json<CardRuntime>("/cards/runtime", { cache: "no-cache" });
  }

  private async json<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(path, options);
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(response.status, "");
    }
  }

  private async request(path: string, options: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { ...options.headers };
    if (this.language) headers["accept-language"] = this.language;
    const token = options.auth ? this.token() : null;
    if (options.auth === "required" && !token) throw new ApiError(401, "");
    if (token) headers.authorization = `Bearer ${token}`;
    let body: RequestInit["body"];
    if (options.raw) body = options.raw;
    else if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    let response: Response;
    try {
      response = await this.fetcher(`${this.base}${path}`, {
        method: options.method ?? "GET",
        headers,
        ...(body !== undefined ? { body } : {}),
        ...(options.cache ? { cache: options.cache } : {}),
      });
    } catch {
      throw new ApiError(0, "");
    }
    if (!response.ok) {
      const detail = (await response.json().catch(() => null)) as { error?: unknown } | null;
      throw new ApiError(response.status, typeof detail?.error === "string" ? detail.error : "");
    }
    return response;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  raw?: Blob;
  headers?: Record<string, string>;
  /** optional：有 token 就带上（登录时把这台设备现在的号接上去）；required：没有就不发。 */
  auth?: "optional" | "required";
  cache?: RequestInit["cache"];
}
