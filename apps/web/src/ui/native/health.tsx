import { App } from "@capacitor/app";
import { registerPlugin } from "@capacitor/core";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { HealthStatus } from "@sofy/protocol";
import { ApiError } from "@sofy/client/api";
import { failureText } from "../errors.ts";
import { useHub } from "../hub/context.ts";
import { HubChip } from "../hub/kit.tsx";
import { agoText } from "../hub/tools/format.ts";
import { ToolsLine, ToolsSection } from "../hub/tools/parts.tsx";
import { t } from "../i18n.ts";
import { SHELL } from "../shell.ts";

/**
 * 安卓 App 读这台手机上的 Health Connect（照 iPhone 的 PhoneHealth.swift）：读和推都在原生那边（apps/android 的 SofyHealthPlugin、HealthSync），
 * 这里只做两件事：回前台时叫它推一次新数据；健康数据页里放一节「这台手机」，连接（要权限、用登录的 token 换设备令牌交给原生、先推一次）、
 * 看最近同步、断开。没有 Health Connect 的手机（没装 Google 服务的国内 ROM 大多没有）照实说用不了。浏览器里、Windows 版里什么都不做。
 */

/** 原生回的状态。available：yes 能读；needs_install 要先从 Play 商店装；no 这台手机用不了。 */
interface PhoneHealthStatus {
  available: "yes" | "needs_install" | "no";
  /** 我们要的几样里他至少给了一样。 */
  granted: boolean;
  /** 原生存着设备令牌。 */
  connected: boolean;
  deviceId?: string;
  lastSyncAt?: string;
}

interface SyncResult {
  ok: boolean;
  /** not_connected、account、unavailable、permission、token、network、http */
  reason?: string;
  sent?: number;
  accepted?: number;
  lastSyncAt?: string;
}

interface SofyHealthPlugin {
  status(): Promise<PhoneHealthStatus>;
  /** 弹 Health Connect 的授权页，回来以后的状态。 */
  requestPermission(): Promise<PhoneHealthStatus>;
  configure(options: { token: string; ingestUrl: string; account: string; deviceId: string }): Promise<void>;
  sync(options: { account: string; force?: boolean }): Promise<SyncResult>;
  disconnect(): Promise<void>;
  openInstall(): Promise<void>;
  openSettings(): Promise<void>;
}

const native = SHELL === "android";
const SofyHealth = registerPlugin<SofyHealthPlugin>("SofyHealth");

/** 现在登着的号：连的时候交给原生，回前台推数据时对一下，换了号就不往上一个号里推。 */
let account = "";
/** 这次刚连上的令牌：健康数据页那份状态可能是连之前取的，里面还没有它，别当成被断开了。 */
const fresh = new Set<string>();

/** 登录以后挂在对话页上：进来和每次回前台各推一次（原生那边两次之间至少隔 20 分钟，没连就什么都不做）。 */
export function usePhoneHealth(userId: string): void {
  useEffect(() => {
    if (!native || !userId) return;
    account = userId;
    const sync = () => void SofyHealth.sync({ account: userId }).catch(() => {});
    sync();
    const listener = App.addListener("resume", sync);
    return () => void listener.then((handle) => handle.remove());
  }, [userId]);
}

/** 健康数据页里「这台手机」那一节。status 是那一页从后端取的状态，onChange 让那一页重新取。只有安卓 App 里有。 */
export function PhoneHealthSection(props: { status: HealthStatus | null; onChange: () => Promise<void> }) {
  return native ? <PhoneHealth {...props} /> : null;
}

function PhoneHealth(props: { status: HealthStatus | null; onChange: () => Promise<void> }) {
  const hub = useHub();
  const { status, onChange } = props;
  const [phone, setPhone] = useState<PhoneHealthStatus | null>(null);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** 授权页回来一样都没给（或者拒过两次，系统不再弹）：带他去 Health Connect 里自己打开。 */
  const [denied, setDenied] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setPhone(await SofyHealth.status());
    } catch {
      setPhone({ available: "no", granted: false, connected: false });
    }
  }, []);

  useEffect(() => {
    void refresh();
    // 去装 Health Connect、去设置里给权限，回来时重新看一眼。
    const listener = App.addListener("resume", () => void refresh());
    return () => void listener.then((handle) => handle.remove());
  }, [refresh]);

  // 他在下面的设备列表里断开了这台手机（或者把健康数据整个关了）：后端已经作废了令牌，这边也忘掉。
  useEffect(() => {
    const id = phone?.connected ? phone.deviceId : undefined;
    if (!status || !id) return;
    if (status.tokens.some((token) => token.id === id)) {
      fresh.delete(id);
      return;
    }
    if (fresh.has(id)) return;
    void SofyHealth.disconnect()
      .catch(() => {})
      .finally(() => void refresh());
  }, [status, phone, refresh]);

  const connect = async () => {
    if (working) return;
    setWorking(true);
    setFailure(null);
    setDenied(false);
    try {
      let current = await SofyHealth.status();
      if (current.available === "yes" && !current.granted) current = await SofyHealth.requestPermission();
      if (current.available !== "yes") return;
      if (!current.granted) {
        setDenied(true);
        return;
      }
      const created = await hub.api.healthToken(t("native.health.tokenLabel"));
      fresh.add(created.device.id);
      await SofyHealth.configure({ token: created.token, ingestUrl: created.ingestUrl, account, deviceId: created.device.id });
      // 先推一次（第一次是往前 7 天），推不上也算连上了，回前台时再推。
      const synced = await SofyHealth.sync({ account, force: true });
      if (!synced.ok && synced.reason === "network") setFailure(t("common.networkDown"));
      hub.store.sendHub({ type: "list_tools" });
      await onChange();
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setWorking(false);
      await refresh();
    }
  };

  const disconnect = async () => {
    if (working) return;
    setWorking(true);
    setFailure(null);
    try {
      if (phone?.deviceId) {
        await hub.api.healthRevoke(phone.deviceId).catch((error: unknown) => {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        });
      }
      await SofyHealth.disconnect();
      hub.store.sendHub({ type: "list_tools" });
      await onChange();
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setWorking(false);
      await refresh();
    }
  };

  const open = (action: () => Promise<void>) => void action().catch(() => setFailure(t("common.failed")));

  if (!phone) return null;
  let line: ReactNode;
  if (phone.connected) {
    const detail = !phone.granted ? t("native.health.denied") : phone.lastSyncAt ? t("native.health.lastSync", { ago: agoText(phone.lastSyncAt) }) : t("native.health.notSynced");
    line = (
      <ToolsLine text={t("native.health.connected")} detail={detail}>
        <HubChip title={t("hub.tools.disconnect")} soft disabled={working} onClick={() => void disconnect()} />
      </ToolsLine>
    );
  } else if (phone.available === "no") {
    line = <ToolsLine text={t("native.health.unavailable")} detail={t("native.health.unavailableDetail")} />;
  } else if (phone.available === "needs_install") {
    line = (
      <ToolsLine text={t("native.health.install")} detail={t("native.health.installDetail")}>
        <HubChip title={t("native.health.installAction")} onClick={() => open(() => SofyHealth.openInstall())} />
      </ToolsLine>
    );
  } else if (denied && !phone.granted) {
    line = (
      <ToolsLine text={t("native.health.denied")} detail={t("native.health.deniedDetail")}>
        <HubChip title={t("native.health.openSettings")} onClick={() => open(() => SofyHealth.openSettings())} />
      </ToolsLine>
    );
  } else {
    line = (
      <ToolsLine text={t("native.health.offer")} detail={t("native.health.offerDetail")}>
        <HubChip title={working ? t("native.health.connecting") : t("hub.tools.connect")} disabled={working} onClick={() => void connect()} />
      </ToolsLine>
    );
  }
  return (
    <ToolsSection title={t("native.health.title")}>
      {line}
      {failure ? <ToolsLine text={failure} /> : null}
    </ToolsSection>
  );
}
