import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceTokenView, HealthStatus } from "@sofy/protocol";
import { ApiError } from "@sofy/client/api";
import { failureText } from "../../errors.ts";
import { t } from "../../i18n.ts";
import { PhoneHealthSection } from "../../native/health.tsx";
import { useHub } from "../context.ts";
import { HubChip } from "../kit.tsx";
import { agoText } from "./format.ts";
import { ConnectorAbout, ConnectorHeader, ToolsLine, ToolsSection, useConnector } from "./parts.tsx";

/**
 * 健康数据插件的详情页（照 iPhone HealthConnectorPage）：手表拿一个设备令牌，把步数、睡眠、心率直接推给后端，不经过这台设备。
 * 连手表像电视登录：手表上显示 6 位码，这里输进去就连上（后端 pairing.ts），网页、安卓上一样能连。
 * 这页还看连没连、最近一次同步，一台台断开设备（最后一台断开就是没连了）。
 */
export function HealthPage(props: { id: string }) {
  const hub = useHub();
  const connector = useConnector(props.id);
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  /** 正在输手表上的码。 */
  const [pairing, setPairing] = useState(false);
  const [code, setCode] = useState("");
  /** 刚用码连上的那块手表。 */
  const [paired, setPaired] = useState<DeviceTokenView | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const api = hub.api;

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.healthStatus());
      setFailure(null);
    } catch (error) {
      setFailure(failureText(error));
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (pairing) field.current?.focus({ preventScroll: false });
  }, [pairing]);

  if (!connector) return null;
  const connected = status?.connected ?? connector.status === "on";

  const claim = async () => {
    if (code.length !== 6 || working) return;
    setWorking(true);
    try {
      setPaired((await api.healthClaim(code)).device);
      setPairing(false);
      setCode("");
      setFailure(null);
      await refresh();
      // 连上了：插件的开关跟着变，工具页那一行也打上勾。
      hub.store.sendHub({ type: "list_tools" });
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setWorking(false);
    }
  };

  const revoke = async (token: DeviceTokenView) => {
    try {
      await api.healthRevoke(token.id);
      if (paired?.id === token.id) setPaired(null);
      await refresh();
      hub.store.sendHub({ type: "list_tools" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) await refresh();
      else setFailure(failureText(error));
    }
  };

  return (
    <div className="tools-page">
      <ConnectorHeader connector={connector} line={connected ? t("hub.tools.health.connected") : t("hub.tools.health.notConnected")} failure={failure} />
      <PhoneHealthSection status={status} onChange={refresh} />
      {pairing ? (
        <ToolsSection title={t("hub.tools.health.pairTitle")}>
          <ToolsLine text={t("hub.tools.health.pairHow")} detail={t("hub.tools.health.pairOther")} />
          <input
            ref={field}
            className="tools-code"
            value={code}
            placeholder="ABC234"
            aria-label={t("hub.tools.health.codeLabel")}
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) =>
              setCode(
                event.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, "")
                  .slice(0, 6),
              )
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") void claim();
            }}
          />
        </ToolsSection>
      ) : null}
      {paired ? (
        <ToolsSection title={t("hub.tools.health.pairedTitle")}>
          <ToolsLine text={paired.label} detail={t("hub.tools.health.pairedDetail")} />
        </ToolsSection>
      ) : null}
      {status ? (
        <ToolsSection title={t("hub.tools.health.sync")}>
          {status.sources.length === 0 ? (
            <ToolsLine text={t("hub.tools.health.noData")} detail={connected ? t("hub.tools.health.noDataDetail") : undefined} />
          ) : (
            status.sources.map((source, index) => (
              <ToolsLine
                key={index}
                text={t("hub.tools.health.lastSync", { ago: agoText(source.lastSyncAt) })}
                detail={t("hub.tools.health.received", { device: source.device ?? source.source, count: source.samples })}
              />
            ))
          )}
        </ToolsSection>
      ) : null}
      {status && status.tokens.length > 0 ? (
        <ToolsSection title={t("hub.tools.health.devices")}>
          {status.tokens.map((token) => (
            <ToolsLine key={token.id} text={token.label} detail={token.lastUsedAt ? t("hub.tools.health.lastPush", { ago: agoText(token.lastUsedAt) }) : t("hub.tools.health.neverPushed")}>
              <HubChip title={t("hub.tools.disconnect")} soft onClick={() => void revoke(token)} />
            </ToolsLine>
          ))}
        </ToolsSection>
      ) : null}
      <ConnectorAbout connector={connector} />
      <div className="tools-footer">
        {pairing ? (
          <>
            <button type="button" className="capsule wide ink pressable" disabled={working || code.length !== 6} aria-busy={working || undefined} onClick={() => void claim()}>
              {working ? <span className="spinner" aria-hidden /> : t("hub.tools.connect")}
            </button>
            <button
              type="button"
              className="tools-text-button pressable"
              onClick={() => {
                setPairing(false);
                setCode("");
              }}
            >
              {t("common.cancel")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={`capsule wide pressable ${connected ? "soft" : "ink"}`}
            onClick={() => {
              setPaired(null);
              setFailure(null);
              setPairing(true);
            }}
          >
            {connected ? t("hub.tools.health.another") : t("hub.tools.health.pair")}
          </button>
        )}
      </div>
    </div>
  );
}
