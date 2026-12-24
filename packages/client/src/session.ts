/** 和 localStorage 一样的几个方法：网页里用 localStorage，测试里用 MemoryStorage。 */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements KeyValue {
  private values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

/** 读写都可能抛（隐私模式、存储被清掉、配额满了）：抛了就当没有，界面照常。 */
export function safeStorage(storage: () => KeyValue): KeyValue {
  return {
    getItem(key) {
      try {
        return storage().getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        storage().setItem(key, value);
      } catch (error) {
        console.warn("[sofy] 本机存不下", key, error);
      }
    },
    removeItem(key) {
      try {
        storage().removeItem(key);
      } catch {
        // 删不掉就算了，下次读到的也会被服务端拒掉
      }
    },
  };
}

/** 登录凭证：token 和它的账号。 */
export interface Credentials {
  token: string;
  userId: string;
}

/** token 里写着的：账号、哪种登录、什么时候发的、什么时候过期（毫秒时间戳）。 */
export interface TokenClaims {
  userId: string;
  kind?: string;
  issuedAt?: number;
  expiresAt?: number;
}

export function readClaims(token: string): TokenClaims | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const json = new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)));
    const claims = JSON.parse(json) as { sub?: unknown; kind?: unknown; iat?: unknown; exp?: unknown };
    if (typeof claims.sub !== "string") return null;
    return {
      userId: claims.sub,
      ...(typeof claims.kind === "string" ? { kind: claims.kind } : {}),
      ...(typeof claims.iat === "number" ? { issuedAt: claims.iat * 1000 } : {}),
      ...(typeof claims.exp === "number" ? { expiresAt: claims.exp * 1000 } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * 登录凭证按服务器分开存：以后他的 Sofy 可以放在自己的服务器上（私有模式），连哪台、用哪张凭证各记各的，
 * 换一台不把另一台的登录弄丢。现在只有我们这一台。
 */
export class CredentialStore {
  private readonly storage: KeyValue;

  constructor(storage: KeyValue) {
    this.storage = storage;
  }

  read(server: string): Credentials | null {
    const raw = this.storage.getItem(key(server));
    if (!raw) return null;
    try {
      const saved = JSON.parse(raw) as Partial<Credentials>;
      if (typeof saved.token === "string" && typeof saved.userId === "string") return { token: saved.token, userId: saved.userId };
    } catch {
      // 存坏了：当没登录
    }
    this.storage.removeItem(key(server));
    return null;
  }

  write(server: string, credentials: Credentials): void {
    this.storage.setItem(key(server), JSON.stringify(credentials));
  }

  clear(server: string): void {
    this.storage.removeItem(key(server));
  }
}

function key(server: string): string {
  return `sofy.credentials.${server.replace(/\/+$/, "")}`;
}
