import type { ReactNode } from "react";
import type { ConnectorView } from "@sofy/protocol";
import { connectorObject } from "@sofy/client/hub/tools";
import { t } from "../../i18n.ts";
import { useHub } from "../context.ts";
import { GroupLabel, HubObject } from "../kit.tsx";

/** 工具页里几页共用的几样：插件的贴纸、详情页的页头、一节白卡和卡里的一行字。 */

/** 插件的字形：它的黏土物件，和技能、近期里的物件同一套。快做好了的褪成灰。 */
export function ConnectorGlyph(props: { connector: ConnectorView; size?: number; dimmed?: boolean }) {
  return <HubObject name={connectorObject(props.connector)} size={props.size ?? 40} className={props.dimmed ? "tools-dimmed" : ""} />;
}

/** 从主控台的数据里取最新的这一个插件（推进来以后连上、断开了跟着变）。 */
export function useConnector(id: string): ConnectorView | undefined {
  return useHub().snapshot.hub.toolkit?.connectors.find((connector) => connector.id === id);
}

/** 一节：组名，下面一张白卡，里面一行行的字，行间细线。 */
export function ToolsSection(props: { title: string; children: ReactNode }) {
  return (
    <section className="hub-section tools-detail-section">
      <GroupLabel text={props.title} />
      <div className="tools-card surface">{props.children}</div>
    </section>
  );
}

/** 卡里的一行字：15 的正文，下面可以有一行 14 灰字。 */
export function ToolsLine(props: { text: string; detail?: string | undefined; children?: ReactNode }) {
  return (
    <div className="tools-line">
      <span className="tools-line-text">
        <span className="tools-line-body">{props.text}</span>
        {props.detail ? <span className="tools-line-detail">{props.detail}</span> : null}
      </span>
      {props.children}
    </div>
  );
}

/** 详情页的页头：贴纸、宋体大名字、一行灰字（谁提供的、连没连上），在卡片外面，和下面卡片里的字对齐。 */
export function ConnectorHeader(props: { connector: ConnectorView; title?: string; line: string; dimmed?: boolean; failure?: string | null }) {
  return (
    <header className="tools-head">
      <ConnectorGlyph connector={props.connector} size={52} dimmed={props.dimmed ?? false} />
      <h2 className="display tools-head-title">{props.title ?? props.connector.title}</h2>
      <p className="tools-head-line">{props.line}</p>
      {props.failure ? <p className="tools-head-failure">{props.failure}</p> : null}
    </header>
  );
}

/** 能做的事、会碰到你的什么：普通插件和健康数据的详情页底下都是这两节。 */
export function ConnectorAbout(props: { connector: ConnectorView }) {
  const { connector } = props;
  return (
    <>
      {connector.abilities.length > 0 ? (
        <ToolsSection title={t("hub.tools.detail.abilities")}>
          {connector.abilities.map((ability, index) => (
            <ToolsLine key={index} text={ability} />
          ))}
        </ToolsSection>
      ) : null}
      {connector.privacy ? (
        <ToolsSection title={t("hub.tools.detail.privacy")}>
          <ToolsLine text={connector.privacy} />
        </ToolsSection>
      ) : null}
    </>
  );
}
