import type { DevicePlatform } from "@sofy/protocol";
import { defineMigrations } from "@sofy/sql";
import type { PushOutcome } from "./push.ts";
import { log } from "./log.ts";

/**
 * 他有几台能收推送的设备（手机、Mac，还有安卓手机和浏览器）。原来每个人只存一台，Mac 一登录手机就收不到了。
 * 每台一条，记下是什么设备、走哪条推送、最近一次在用是什么时候；Sofy 主动找他时只推一台，一件事只响一处：
 * 他刚刚还在电脑前就推电脑，不然推手机（手机跟着人走）。
 * 存在 profile 的 push 那一项里，是个 JSON 数组；老数据是单个 {token, environment}，读的时候当成一台 iPhone。
 */

/** apns：iPhone、Mac；fcm：安卓；webpush：浏览器（网页版）。 */
export type PushChannel = "apns" | "fcm" | "webpush";

export interface PushDevice {
  channel: PushChannel;
  /** APNs 的设备 token、FCM 的注册 token，或者浏览器给的推送地址。 */
  token: string;
  /** 只有 APNs 有：调试包是 sandbox，TestFlight 和正式包是 production。 */
  environment?: "sandbox" | "production";
  /** 只有 Web Push 有：这个订阅的公钥和 auth（见 webpush.ts）。 */
  keys?: { p256dh: string; auth: string };
  platform: DevicePlatform;
  /** 这台设备最近一次连上或说话的时间（ISO）。 */
  activeAt: string;
}

/** 推给谁时比的只有这两样：是什么设备、最近一次在用是什么时候。开着的电脑版托盘程序也拿来比（见 SofyAgent.push）。 */
export interface Reachable {
  platform: DevicePlatform;
  activeAt: string;
}

const PLATFORMS: readonly DevicePlatform[] = ["ios", "macos", "android", "web", "windows"];
const PHONES: ReadonlySet<DevicePlatform> = new Set(["ios", "android"]);
/** 每种推送没报设备时当成哪种：老版本 App 只有 APNs，算 iPhone。 */
const DEFAULT_PLATFORM: Record<PushChannel, DevicePlatform> = { apns: "ios", fcm: "android", webpush: "web" };

/** 最多记这么多台，再多就把最久没用的那台挤掉（换过的旧手机 token 苹果不一定会退回）。 */
const MAX_DEVICES = 8;
/** 电脑（Mac、Windows、网页）在这么久以内用过，就当他还坐在电脑前。 */
export const DESK_PRESENT_MS = 30 * 60_000;

export function isPhone(platform: DevicePlatform): boolean {
  return PHONES.has(platform);
}

const COMPUTER_NAMES: Partial<Record<DevicePlatform, string>> = { web: "网页版", windows: "Windows 版", macos: "Mac 版" };

/**
 * 他这会儿在电脑上跟 Sofy 说话（的网页版、Windows 版）：给模型的一句，别让他去做只有手机能做的事。
 * 在手机上说话时不加，和以前一样。日历、定位这些手机才做得了的，各工具的结果里会说清楚做没做成、什么时候补。
 */
export function describeComputerInUse(platform: DevicePlatform): string {
  const name = COMPUTER_NAMES[platform];
  return name ? `他这会儿在电脑上（${name}）跟你说话，别让他"看一下手机""点一下通知"。` : "";
}

export function readPushDevices(saved: string | undefined): PushDevice[] {
  if (!saved) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch (error) {
    log.error("push.saved_devices_unreadable", {}, error);
    return [];
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  return entries.flatMap((entry): PushDevice[] => {
    if (!entry || typeof entry !== "object") return [];
    const { channel: rawChannel, token, environment, keys, platform, activeAt } = entry as Record<string, unknown>;
    const channel: PushChannel = rawChannel === "fcm" || rawChannel === "webpush" ? rawChannel : "apns";
    if (typeof token !== "string") return [];
    if (channel === "apns" && environment !== "sandbox" && environment !== "production") return [];
    const pushKeys = keys as { p256dh?: unknown; auth?: unknown } | undefined;
    if (channel === "webpush" && (typeof pushKeys?.p256dh !== "string" || typeof pushKeys.auth !== "string")) return [];
    return [{
      channel,
      token,
      ...(channel === "apns" ? { environment: environment as "sandbox" | "production" } : {}),
      ...(channel === "webpush" ? { keys: { p256dh: pushKeys!.p256dh as string, auth: pushKeys!.auth as string } } : {}),
      platform: PLATFORMS.find((known) => known === platform) ?? DEFAULT_PLATFORM[channel],
      activeAt: typeof activeAt === "string" ? activeAt : new Date(0).toISOString(),
    }];
  });
}

/** 这台设备报上了 token（每次连上都报一次）：记下或更新，算它刚刚在用。 */
export function rememberPushDevice(devices: PushDevice[], device: Omit<PushDevice, "activeAt">, now: Date): PushDevice[] {
  const others = devices.filter((saved) => saved.token !== device.token);
  const updated = [{ ...device, activeAt: now.toISOString() }, ...others];
  return byRecent(updated).slice(0, MAX_DEVICES);
}

/** 这台设备上他又在用了（说了一句话、又看着它了）。 */
export function touchPushDevice(devices: PushDevice[], token: string, now: Date): PushDevice[] {
  return devices.map((device) => (device.token === token ? { ...device, activeAt: now.toISOString() } : device));
}

/** 推送服务说这个 token 没用了（App 删了、换了机、浏览器里关了通知），去掉。 */
export function forgetPushDevice(devices: PushDevice[], token: string): PushDevice[] {
  return devices.filter((device) => device.token !== token);
}

/** 连着的一台设备，推送时看的那几样：是什么、他在不在看、最近一次用、报过的推送 token、会不会自己弹通知（报了 notify）。 */
export interface LiveDevice<C> {
  connection: C;
  platform: DevicePlatform;
  watching: boolean;
  activeAt?: string;
  pushToken?: string;
  notify: boolean;
}

export type PushTarget<C> = ({ connection: C } | { device: PushDevice }) & Reachable;

/**
 * 这次能推给谁：会自己弹通知的连着的设备（缩在托盘里的电脑版、后台的网页）排在前面，同样新时直接弹比绕推送服务快；
 * 再是存着的推送设备。他正看着的那台算刚刚在用。交给 pickPushDevice 挑一台。
 */
export function pushTargets<C>(live: LiveDevice<C>[], devices: PushDevice[], now: Date): PushTarget<C>[] {
  const current = now.toISOString();
  const watching = new Set(live.filter((entry) => entry.watching && entry.pushToken).map((entry) => entry.pushToken));
  return [
    ...live.filter((entry) => entry.notify).map((entry) => ({ connection: entry.connection, platform: entry.platform, activeAt: entry.watching ? current : (entry.activeAt ?? new Date(0).toISOString()) })),
    ...devices.map((device) => ({ device, platform: device.platform, activeAt: watching.has(device.token) ? current : device.activeAt })),
  ];
}

/** 这次推哪一台：最近在用的是电脑、而且刚刚还在用，就推电脑；否则推最近在用的手机；没有手机就推最近的那台。 */
export function pickPushDevice<T extends Reachable>(devices: T[], now: Date): T | undefined {
  const recent = byRecent(devices);
  const [latest] = recent;
  if (!latest) return undefined;
  if (!isPhone(latest.platform) && now.getTime() - Date.parse(latest.activeAt) <= DESK_PRESENT_MS) return latest;
  return recent.find((device) => isPhone(device.platform)) ?? latest;
}

/**
 * 推一次，只响一台：挑一台推，推不出去就换下一台。token 失效（gone）的交给 forget 去掉；
 * 一时推不出去的（推送服务出错、这一路没配 key）这次跳过，下次照常挑它。
 * 连着的设备和存着的推送设备每挑一次现取一次：推的时候可能有设备连上、断开、新报了 token。
 * 推出去了（连着的设备上直接弹，或者推送服务收下了）返回 true。
 */
export async function pushToOne<C>(source: {
  live: () => LiveDevice<C>[];
  saved: () => PushDevice[];
  now: () => Date;
  popUp: (connection: C) => void;
  send: (device: PushDevice) => Promise<PushOutcome>;
  forget: (token: string) => void;
}): Promise<boolean> {
  const tried = new Set<string>();
  for (;;) {
    const now = source.now();
    const saved = source.saved().filter((device) => !tried.has(device.token));
    const target = pickPushDevice(pushTargets(source.live(), saved, now), now);
    if (!target) return false;
    if ("connection" in target) {
      source.popUp(target.connection);
      return true;
    }
    const outcome = await source.send(target.device);
    if (outcome === "sent") return true;
    tried.add(target.device.token);
    if (outcome === "gone") source.forget(target.device.token);
  }
}

function byRecent<T extends Reachable>(devices: T[]): T[] {
  return [...devices].sort((a, b) => Date.parse(b.activeAt) - Date.parse(a.activeAt));
}

/**
 * 每个推送 token 现在归哪个号，存在 Accounts（"directory"）里：一台设备只给一个号推。
 * 换号以后，上一个号到点的提醒不能再推到这台手机上。
 */
/** 推送 token 归哪个号（Accounts 里）。 */
export const PUSH_OWNER_MIGRATIONS = defineMigrations("push_owners", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS push_owners (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, at TEXT NOT NULL)`;
    },
  },
]);

export class PushOwnerStore {
  private readonly sql: SqlStorage;

  /** 表由 PUSH_OWNER_MIGRATIONS 建（Accounts 起来时跑）。 */
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  /** token 在 userId 上报了：记成它的。原来记在别的号上就返回那个号，由它忘掉这台；没有或就是它自己时是 null。 */
  claim(token: string, userId: string, now: Date): string | null {
    const previous = this.sql.exec<{ user_id: string }>("SELECT user_id FROM push_owners WHERE token = ?", token).toArray()[0]?.user_id ?? null;
    this.sql.exec(
      "INSERT INTO push_owners (token, user_id, at) VALUES (?, ?, ?) ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, at = excluded.at",
      token,
      userId,
      now.toISOString(),
    );
    return previous && previous !== userId ? previous : null;
  }

  /** 删号：他名下的 token 都不再记着。 */
  forgetUser(userId: string): void {
    this.sql.exec("DELETE FROM push_owners WHERE user_id = ?", userId);
  }
}
