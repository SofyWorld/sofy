import type { ClientInfo, Presence, ServerMessage } from "@sofy/protocol";
import { log } from "../../platform/log.ts";
import { describeComputerInUse, forgetPushDevice, isPhone, pushToOne, readPushDevices, rememberPushDevice, touchPushDevice, type LiveDevice, type PushDevice } from "../../platform/push-devices.ts";
import type { PushOutcome } from "../../platform/push.ts";
import { SocketLimiter } from "../../platform/rate-limit.ts";
import type { AgentContext } from "../kernel/context.ts";
import { DEVICE_ADD_EVENT, DEVICE_REMOVE_EVENT } from "../tools/calendar.ts";
import type { DeviceResult } from "../tools/kit.ts";

/**
 * 他连着的设备：
 * 他最近在用哪一台、交给手机执行的工具和等着的结果、推到哪一台、WebSocket 消息的限流、有没有能写日历的设备。
 * 以前这些状态（activeConnectionId、deviceCalls、socketLimiter）散在 SofyAgent 的各层上，几处各改各的。
 * 连接本身是 Durable Object 运行时的东西，这里只经 ConnectionPort 碰它：测试里换成假的。
 */

/** 手机执行一个工具最多等多久。第一次用日历要等他点权限弹窗。 */
export const DEVICE_CALL_TIMEOUT_MS = 30_000;
/** 网页版、安卓、Windows 版是这一天起才有的：在这之前说过话的人，用的都是 iPhone、Mac 的 App（都会写日历）。 */
export const NEW_CLIENTS_SINCE = "2026-10-28T00:00:00.000Z";
/** 能写日历的设备这么久没连上过，就当他现在没有。 */
export const CALENDAR_DEVICE_STALE_MS = 90 * 86_400_000;

/**
 * 每条连接上记的东西，存在连接自己身上（setState），休眠醒来也还在。
 * tools：这台设备会执行的工具；pushToken：这台设备报的推送 token 或推送地址；client：设备是什么（新客户端才报）；
 * presence：他在不在看这台（没报当在看）；activeAt：他最近一次看着、用这台的时间；awayAt：这台什么时候退到后台的；
 * quiet：他在这台上关掉了 Sofy 的通知，这条连接不再弹。
 */
export interface ConnectionState {
  tools?: string[];
  pushToken?: string;
  client?: ClientInfo;
  presence?: Presence;
  activeAt?: string;
  awayAt?: string;
  quiet?: boolean;
  /** 连上时他的 token 版本号（见 token-epoch.ts）：「退出所有设备」以后，比新版本号小的连接断开。 */
  tokenEpoch?: number;
}

/** 连接（Agents SDK 的 Connection）怎么碰：durable 那一层接上。 */
export interface ConnectionPort<C> {
  all(): C[];
  id(connection: C): string;
  state(connection: C): ConnectionState;
  setState(connection: C, state: ConnectionState): void;
  send(connection: C, message: ServerMessage): void;
}

export interface DeviceNeighbours {
  /** 他在工具页移除了手机日历（add_event 关了）。 */
  calendarRemoved(): boolean;
  /** 一台设备只给一个号推：在账号目录里记成这个号的，原来记在别的号上就让那个号忘掉它（要 Durable Object 的存根，durable 接）。 */
  claimPushToken(token: string): Promise<void>;
  /** 推到这一台（platform/push.ts 的 sendPush：APNs、FCM、Web Push）。 */
  sendPush(device: PushDevice, body: string, extra: Record<string, string>): Promise<PushOutcome>;
}

type DeviceContext = Pick<AgentContext, "userId" | "env" | "clock" | "profile" | "feedLog" | "text" | "waitUntil">;

export class DeviceService<C> {
  readonly #context: DeviceContext;
  readonly #port: ConnectionPort<C>;
  readonly #neighbours: DeviceNeighbours;
  /** 他最近一次说话、看着的那条连接：要用设备执行的工具（日历、定位）先交给它。 */
  #activeId: string | undefined;
  /** 交给手机执行、还在等结果的工具调用。 */
  readonly #calls = new Map<string, (result: DeviceResult) => void>();
  /** WebSocket 消息的令牌桶（见 platform/rate-limit.ts）。只在内存里，实例休眠醒来是满的。 */
  #limiter: SocketLimiter | undefined;

  constructor(context: DeviceContext, port: ConnectionPort<C>, neighbours: DeviceNeighbours) {
    this.#context = context;
    this.#port = port;
    this.#neighbours = neighbours;
  }

  // MARK: 连接上记的东西

  state(connection: C): ConnectionState {
    return this.#port.state(connection);
  }

  patch(connection: C, patch: ConnectionState): void {
    this.#port.setState(connection, { ...this.#port.state(connection), ...patch });
  }

  /** 这一台成了他正在用的（说话、点选项、打开 App）。 */
  activate(connection: C): void {
    this.#activeId = this.#port.id(connection);
  }

  /** 他这会儿开着 App、看着它（有连着、在前台的设备；后台的网页标签页、缩进托盘的电脑版不算）。 */
  get inApp(): boolean {
    return this.#port.all().some((connection) => this.#port.state(connection).presence !== "background");
  }

  /** 找得到他：开了推送，或者有开着、能自己弹通知的电脑版。都没有时主动说的话他看不到，不说。 */
  get reachable(): boolean {
    if (this.#context.profile.get("push")) return true;
    return this.#port.all().some((connection) => popsUp(this.#port.state(connection)));
  }

  /** 他这会儿在哪台设备上跟 Sofy 说话（最后说话的那条连接）：在电脑上时给模型一句（见 describeComputerInUse）。 */
  inUseNote(): string {
    const active = this.#port.all().find((connection) => this.#port.id(connection) === this.#activeId);
    return active ? describeComputerInUse(this.#port.state(active).client?.platform ?? "ios") : "";
  }

  /**
   * 这条消息收不收（限流）。挡下的丢掉；挡的是让模型开口的那几种时告诉他一声，别的悄悄丢（刷的时候不往回刷错误）。
   */
  admit(connection: C, type: string | undefined): boolean {
    const now = this.#context.clock.now().getTime();
    this.#limiter ??= new SocketLimiter(now);
    const verdict = this.#limiter.admit(this.#port.id(connection), type, now, () => this.#port.all().map((live) => this.#port.id(live)));
    if (verdict === "ok") return true;
    if (this.#limiter.reportDue(now)) log.warn("limits.socket_limited", { user: this.#context.userId, bucket: verdict, kind: type ?? "unparsed" });
    if (verdict === "model") this.#port.send(connection, { type: "error", code: "busy", message: this.#context.text.uiMsg("error.tooFast") });
    return false;
  }

  // MARK: 推送

  /**
   * 把 Sofy 主动说的那句推到他手机上。他没给过推送权限、或者中转没配，就只留在对话里。
   * 返回推没推出去（没开推送、没配 key、每台都推不出去都是 false）。
   * 只推一台（见 push-devices.ts）；那台推不出去就换下一台：token 失效的去掉，一时推不出去的这次跳过。
   */
  push(text: string, extra: Record<string, string> = {}): Promise<boolean> {
    const line = text.split("\n").find((candidate) => candidate.trim())?.trim() ?? text;
    const body = line.length > 120 ? `${line.slice(0, 118)}…` : line;
    return pushToOne({
      live: () =>
        this.#port.all().map((connection): LiveDevice<C> => {
          const state = this.#port.state(connection);
          return {
            connection,
            platform: state.client?.platform ?? "ios",
            watching: state.presence !== "background",
            ...(state.activeAt ? { activeAt: state.activeAt } : {}),
            ...(state.pushToken ? { pushToken: state.pushToken } : {}),
            notify: popsUp(state),
          };
        }),
      saved: () => this.pushDevices(),
      now: () => this.#context.clock.now(),
      popUp: (connection) => this.#port.send(connection, { type: "notify", title: "Sofy", body, ...(extra.open ? { open: extra.open } : {}) }),
      send: (device) => this.#neighbours.sendPush(device, body, extra),
      forget: (token) => this.forgetPushToken(token),
    });
  }

  pushDevices(): PushDevice[] {
    return readPushDevices(this.#context.profile.get("push"));
  }

  /** 一台都没有时存空串：别处用 profile("push") 有没有值判断他开没开推送。 */
  #savePushDevices(devices: PushDevice[]): void {
    this.#context.profile.set("push", devices.length ? JSON.stringify(devices) : "");
  }

  /** 这台设备报了推送 token：记下；它在后台连上的，不算他刚刚在用（不抢走推送）。token 记在连接上，他在这台上说话时也算在用。 */
  rememberPushDevice(connection: C, device: Omit<PushDevice, "activeAt">): void {
    const now = this.#context.clock.now();
    const known = this.pushDevices().find((saved) => saved.token === device.token);
    const background = this.#port.state(connection).presence === "background";
    const devices = rememberPushDevice(this.pushDevices(), device, now);
    this.#savePushDevices(background ? devices.map((saved) => (saved.token === device.token ? { ...saved, activeAt: known?.activeAt ?? new Date(0).toISOString() } : saved)) : devices);
    this.patch(connection, { pushToken: device.token });
    this.#context.waitUntil(this.#neighbours.claimPushToken(device.token).catch((error: unknown) => log.error("push.claim_token", {}, error)));
  }

  /** 他在这台设备上说了话、又看着它了：这台算刚刚在用。 */
  notePushDeviceActive(connection: C): void {
    const token = this.#port.state(connection).pushToken;
    if (token) this.#savePushDevices(touchPushDevice(this.pushDevices(), token, this.#context.clock.now()));
  }

  /** 不再往这台推（token 失效了、换到了别的号上、他在这台上关了通知）。 */
  forgetPushToken(token: string): void {
    if (this.pushDevices().some((device) => device.token === token)) this.#savePushDevices(forgetPushDevice(this.pushDevices(), token));
  }

  /** 他在这台设备上关掉、打开了 Sofy 的通知。关掉：忘掉这台的推送 token，这条连接也不再弹。 */
  setNotifications(connection: C, on: boolean, token?: string): void {
    if (on) {
      this.patch(connection, { quiet: false });
      return;
    }
    const forget = token ?? this.#port.state(connection).pushToken;
    if (forget) this.forgetPushToken(forget);
    this.patch(connection, { quiet: true, pushToken: undefined });
  }

  /** 排查、清理串号推送用（/admin/push-owners）：这个号记着的推送设备，只给 token 和最近一次在用。 */
  pushTokens(): { token: string; platform: string; activeAt: string }[] {
    return this.pushDevices().map(({ token, platform, activeAt }) => ({ token, platform, activeAt }));
  }

  // MARK: 交给手机执行的工具

  /**
   * 交给他正在用的那台设备执行一个工具，等它回结果。没有一台报了这个工具、都不在线就直接返回没做成；
   * 第一次用日历要等他点权限弹窗，所以多等一会儿，超时也如实返回。
   */
  call(tool: string, input: Record<string, unknown>): Promise<DeviceResult> {
    // 他移除了手机日历：在追的事也不再往日历里写，手机连没连着都一样（不留到手机连上再补）；删掉以前写的照常删。
    if (tool === DEVICE_ADD_EVENT && this.#neighbours.calendarRemoved()) return Promise.resolve({ ok: false, error: "removed_by_user" });
    const connections = this.#port.all();
    const connection = this.deviceFor(tool, connections);
    // 他没有能写日历的设备：不说「手机没连着」，免得记下来等一台永远不会来的手机。
    if (!connection && (tool === DEVICE_ADD_EVENT || tool === DEVICE_REMOVE_EVENT) && !this.hasCalendarDevice(this.#context.clock.now())) {
      return Promise.resolve({ ok: false, error: "no_device" });
    }
    if (!connections.length) return Promise.resolve({ ok: false, error: "offline" });
    // 连着的只有电脑（网页版、电脑版）：日历、定位这些要手机，模型据此跟他说清楚（见各工具的 describe…Failure）。
    if (!connection) return Promise.resolve({ ok: false, error: connections.some((candidate) => isPhone(this.#port.state(candidate).client?.platform ?? "ios")) ? "unsupported" : "on_computer" });
    const callId = crypto.randomUUID();
    const started = this.#context.clock.now().getTime();
    return new Promise<DeviceResult>((resolve) => {
      const timer = setTimeout(() => {
        this.#calls.delete(callId);
        resolve({ ok: false, error: "timeout" });
      }, DEVICE_CALL_TIMEOUT_MS);
      this.#calls.set(callId, (result) => {
        clearTimeout(timer);
        log.info("device.call", { user: this.#context.userId, tool, ok: result.ok, ...(result.ok ? {} : { error: result.error }), ms: this.#context.clock.now().getTime() - started });
        resolve(result);
      });
      this.#port.send(connection, { type: "device_call", callId, tool, input });
    });
  }

  /** 手机交回了一次工具调用的结果（device_result）。 */
  answer(callId: string, result: DeviceResult): void {
    this.#calls.get(callId)?.(result);
    this.#calls.delete(callId);
  }

  /** 交给哪台执行：他正在用的那台会就交给它；不会就交给另一台会的（他开着电脑也开着手机时，日历交给手机），在看的、最近用过的先。 */
  deviceFor(tool: string, connections: C[]): C | undefined {
    const able = connections.filter((connection) => this.#port.state(connection).tools?.includes(tool));
    const active = able.find((connection) => this.#port.id(connection) === this.#activeId);
    if (active) return active;
    const rank = (connection: C) => {
      const state = this.#port.state(connection);
      return (state.presence === "background" ? 0 : 1e15) + (Date.parse(state.activeAt ?? "") || 0);
    };
    return able.sort((a, b) => rank(b) - rank(a))[0];
  }

  // MARK: 能写日历的设备

  /** 能写日历的设备（装着 Sofy 的 iPhone、Mac，以后的安卓）连上了：记下时间，一天最多写一次。 */
  noteCalendarDevice(now: Date): void {
    const saved = Date.parse(this.#context.profile.get("calendar_device") ?? "");
    if (!(now.getTime() - saved < 86_400_000)) this.#context.profile.set("calendar_device", now.toISOString());
  }

  /**
   * 他有没有能写日历的设备：最近三个月连上过一台。只在网页版、电脑版上用的人没有，日历的事就不用等「手机连上再补」，
   * 照实说写不了。网页版以前就说过话的老用户都是从 iPhone、Mac 上来的，算有。
   */
  hasCalendarDevice(now: Date): boolean {
    let saved = this.#context.profile.get("calendar_device");
    if (!saved && this.#context.feedLog.hasUserBefore(NEW_CLIENTS_SINCE)) {
      saved = NEW_CLIENTS_SINCE;
      this.#context.profile.set("calendar_device", saved);
    }
    return saved !== undefined && now.getTime() - Date.parse(saved) < CALENDAR_DEVICE_STALE_MS;
  }
}

/** 这条连接会自己弹通知：客户端报了 notify，他也没在这台上关掉 Sofy 的通知。 */
export function popsUp(state: ConnectionState): boolean {
  return !state.quiet && (state.client?.features?.includes("notify") ?? false);
}
