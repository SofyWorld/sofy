import type { ConnectorView } from "@sofy/protocol";
import { connectorGroups, connectorLink, pairsDevice, type ConnectorLink } from "@sofy/client/hub/tools";
import { t } from "../../i18n.ts";
import { Glyph } from "../../kit/Glyph.tsx";
import { useHub, type Hub } from "../context.ts";
import { GroupLabel, HubChip } from "../kit.tsx";
import { beginAccount } from "./account.ts";
import { setConnector } from "./actions.ts";
import { linkDetail, providerLine } from "./format.ts";
import { HealthPage } from "./HealthPage.tsx";
import { ConnectorAbout, ConnectorGlyph, ConnectorHeader, useConnector } from "./parts.tsx";

/** 推进一个插件的详情：配对设备的（健康数据）是自己那一页。推进来以后插件变了（连上、断开）跟着换成最新的。 */
export function openConnector(hub: Hub, connector: ConnectorView) {
  hub.push({ key: `connector:${connector.id}`, render: () => (pairsDevice(connector) ? <HealthPage id={connector.id} /> : <ConnectorPage id={connector.id} />) });
}

/** 推进插件市场。 */
export function openMarket(hub: Hub) {
  hub.push({ key: "market", title: t("hub.tools.market.title"), render: () => <ConnectorMarket /> });
}

/**
 * 连接：开上。配对设备的（健康数据）要在详情页里输手表上的码；要手机授权的网页这一版连不了，点进详情页看怎么办。
 * 返回 true 是连上了（详情页随后退回去）。
 */
export function connect(hub: Hub, connector: ConnectorView): boolean {
  const link = connectorLink(connector);
  if (pairsDevice(connector) || link === "phone" || link === "phoneOnly") {
    openConnector(hub, connector);
    return false;
  }
  if (link !== "off") return false;
  // 要登录账号的（Notion）：开对方的授权页，登完回来目录里才算连上，详情页先不退。
  if (connector.via === "account") {
    beginAccount(connector, () => setConnector(hub, connector.id, true));
    return false;
  }
  return setConnector(hub, connector.id, true);
}

/**
 * 插件市场整页（照 iPhone ConnectorMarket）：按管什么分组（时间和安排、查资料、身体和身边、你的账号）两列方块；
 * 老后端没发分组时退回已连接、未连接、快做好了三组。点方块推进详情，点「连接」直接连。
 */
function ConnectorMarket() {
  const hub = useHub();
  const connectors = hub.snapshot.hub.toolkit?.connectors;
  if (!connectors) {
    return (
      <div className="tools-loading" aria-busy>
        <span className="spinner" aria-hidden />
      </div>
    );
  }
  const on = (connector: ConnectorView) => ["connected", "builtin"].includes(connectorLink(connector));
  const groups: [string, ConnectorView[]][] = connectors.every((connector) => connector.group)
    ? connectorGroups(connectors, "").map((group) => [group.title, group.connectors])
    : [
        [t("hub.tools.market.connected"), connectors.filter(on)],
        [t("hub.tools.market.off"), connectors.filter((connector) => !on(connector) && connectorLink(connector) !== "soon")],
        [t("hub.tools.market.soon"), connectors.filter((connector) => connectorLink(connector) === "soon")],
      ];
  return (
    <div className="hub-groups">
      {groups.map(([name, members]) =>
        members.length > 0 ? (
          <section key={name} className="hub-section">
            <GroupLabel text={name} />
            <div className="tools-grid">
              {members.map((connector) => (
                <ConnectorTile key={connector.id} connector={connector} />
              ))}
            </div>
          </section>
        ) : null,
      )}
    </div>
  );
}

/**
 * 一个插件一个方块（照 iPhone ConnectorTile）：左上角它的贴纸，下面宋体名字和一句话。右上角是连接状态：
 * 连上了一个小勾，能连的一个「连接」；授权在手机上的、快做好了的不放按钮，快做好了的字和贴纸灰一点，卡照样是实白。
 */
function ConnectorTile(props: { connector: ConnectorView }) {
  const hub = useHub();
  const { connector } = props;
  const link = connectorLink(connector);
  const soon = link === "soon";
  return (
    <div className="tools-tile-wrap">
      <button type="button" className={`tools-tile surface pressable ${soon ? "soon" : ""}`} onClick={() => openConnector(hub, connector)}>
        <ConnectorGlyph connector={connector} dimmed={soon} />
        <span className="tools-tile-name">{connector.title}</span>
        <span className="tools-tile-detail">{linkDetail(connector, link)}</span>
      </button>
      {link === "connected" || link === "builtin" ? (
        <span className="tools-tile-check" role="img" aria-label={t("hub.kit.connected")}>
          <Glyph name="check" size={13} />
        </span>
      ) : link === "off" ? (
        <span className="tools-tile-corner">
          <HubChip title={t("hub.tools.connect")} onClick={() => connect(hub, connector)} />
        </span>
      ) : null}
    </div>
  );
}

/**
 * 点开一个插件推进来的一页（照 iPhone ConnectorPage）：谁提供的、连没连上、能做什么、会碰到你的什么，底下一个按钮连接或断开。
 * 授权在手机上的（日历、定位）：开着的只给断开，没开的写一句要在手机上连；快做好了的写还没做好。
 */
function ConnectorPage(props: { id: string }) {
  const hub = useHub();
  const connector = useConnector(props.id);
  if (!connector) return null;
  const link: ConnectorLink = connectorLink(connector);
  const disconnect = () => {
    if (setConnector(hub, connector.id, false)) hub.pop();
  };
  return (
    <div className="tools-page">
      <ConnectorHeader connector={connector} line={providerLine(connector, link)} dimmed={link === "soon"} />
      <ConnectorAbout connector={connector} />
      <div className="tools-footer">
        {link === "connected" || link === "phone" ? (
          <button type="button" className="capsule wide soft pressable" onClick={disconnect}>
            {t("hub.tools.disconnect")}
          </button>
        ) : link === "off" ? (
          <button
            type="button"
            className="capsule wide ink pressable"
            onClick={() => {
              if (connect(hub, connector)) hub.pop();
            }}
          >
            {t("hub.tools.connect")}
          </button>
        ) : (
          <p className="tools-footer-note">{link === "soon" ? t("hub.tools.detail.soon") : link === "builtin" ? t("hub.tools.detail.builtin") : t("hub.tools.detail.phoneOnly")}</p>
        )}
      </div>
    </div>
  );
}
