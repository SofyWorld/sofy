import { useEffect } from "react";
import type { SkillStarterView } from "@sofy/protocol";
import { connectorGroups, connectorLink, connectorObject } from "@sofy/client/hub/tools";
import { t } from "../../i18n.ts";
import { useHub } from "../context.ts";
import { HubCheck, HubChevron, HubEmptyState, HubGroupLabel, HubListCard, HubMoreRow, HubObject, HubRow, StageSticker, toneOf } from "../kit.tsx";
import { openConnector, openMarket } from "./connectors.tsx";
import { linkDetail } from "./format.ts";
import { openSkillEditor, SkillShelf } from "./skills.tsx";
import "./tools.css";

/**
 * 技能和连接（照 iPhone SkillViews.swift、ConnectionsPage）：从主控台挪进设置，各推一页。
 * 技能是他教过 Sofy 的做法，下面一小组「还能让 Sofy 做」的起头；连接只列开着的，最后一行「添加插件」推进插件市场。
 * Sofy 自己就会的不列。目录和文案来自后端（tools/connectors.ts、skills.ts），这里只管画、连接和断开。
 */
export function SkillsPage() {
  const hub = useHub();
  const skills = hub.snapshot.hub.skills;

  // 打开工具页时要他的技能（能力目录主控台连上时已经要了）。没连上就等连上再要。
  const online = hub.snapshot.status === "online";
  useEffect(() => {
    if (online) hub.store.sendHub({ type: "list_skills" });
  }, [hub.store, online]);

  return (
    <div className="hub-groups">
      {/* 还没教过 Sofy 任何做法：空态顶替技能那组，说清这页是干嘛的；默认开着的连接照常列在下面。 */}
      {skills?.items.length === 0 ? <ToolsEmpty /> : <SkillShelf skills={skills?.items} />}
      <SkillStarters starters={skills?.starters ?? []} />
    </div>
  );
}

/** 设置里的「连接」：日历、健康、账号插件，一个个开关。 */
export function ConnectionsPage() {
  return (
    <div className="hub-groups">
      <Connections />
    </div>
  );
}

/**
 * 「技能」下面一小组：他还没用过的高频模板，最多三行。
 * 这是几个说话的起头，不是功能菜单：点了收起主控台、输入框写好开头，他接着说完，不替他发。用过的那一类后端就不再给。
 */
function SkillStarters(props: { starters: readonly SkillStarterView[] }) {
  const hub = useHub();
  if (props.starters.length === 0) return null;
  return (
    <section className="hub-section">
      <HubGroupLabel text={t("hub.tools.starters")} />
      <HubListCard>
        {props.starters.map((starter) => (
          <button key={starter.id} type="button" className="hub-row-button pressable" onClick={() => hub.startWith(starter.prompt)}>
            <HubRow glyph={starter.object ? { object: starter.object } : { letter: starter.title, tone: toneOf(starter.title) }} title={starter.title} detail={starter.detail} />
          </button>
        ))}
      </HubListCard>
    </section>
  );
}

/**
 * 连接：开着的插件按管什么分组列出来（时间和安排、查资料、身体和身边、你的账号），连上了和自带的一个墨色勾；
 * 授权在手机上的（日历、定位）写一句在手机上授权，点开看怎么办。最后一组的末尾一行「添加插件」写清楚还有几个能连。
 */
function Connections() {
  const hub = useHub();
  const connectors = hub.snapshot.hub.toolkit?.connectors;
  if (!connectors) {
    return (
      <div className="tools-loading" aria-busy>
        <span className="spinner" aria-hidden />
      </div>
    );
  }
  const shown = connectors.filter((connector) => ["connected", "builtin", "phone"].includes(connectorLink(connector)));
  const addable = connectors.filter((connector) => connectorLink(connector) === "off").length;
  const groups = connectorGroups(shown, t("hub.tools.connections"));
  const more = <HubMoreRow key="market" title={t("hub.tools.addPlugin")} detail={addable > 0 ? t("hub.tools.addable", { count: addable }) : undefined} onClick={() => openMarket(hub)} />;
  if (groups.length === 0) {
    return (
      <section className="hub-section">
        <HubGroupLabel text={t("hub.tools.connections")} />
        <HubListCard>{more}</HubListCard>
      </section>
    );
  }
  return (
    <>
      {groups.map((group, index) => (
        <section key={group.id} className="hub-section">
          <HubGroupLabel text={group.title} />
          <HubListCard>
            {group.connectors.map((connector) => {
              const link = connectorLink(connector);
              return (
                <button key={connector.id} type="button" className="hub-row-button pressable" onClick={() => openConnector(hub, connector)}>
                  <HubRow
                    glyph={{ object: connectorObject(connector) }}
                    title={connector.title}
                    detail={linkDetail(connector, link)}
                    accessory={link === "connected" || link === "builtin" ? <HubCheck /> : <HubChevron />}
                  />
                </button>
              );
            })}
            {index === groups.length - 1 ? more : null}
          </HubListCard>
        </section>
      ))}
    </>
  );
}

/**
 * 工具空着时（照 iPhone HubEmptyStates.swift 的 ToolsEmpty）：新用户的连接本来就有默认开着的（上网查），空的是技能，
 * 所以这块只顶替技能那组，连接照常列在下面。样例是两块技能色场和一块拼图；按钮：教一个做法（推进新建技能），看看还能连什么（推进插件市场）。
 */
function ToolsEmpty() {
  const hub = useHub();
  return (
    // 包一层只为让大标题和那一句两行等长断开，不把「能」「办。」一个字甩到第二行。
    <div className="tools-empty">
      <HubEmptyState
        headline={t("hub.tools.empty.headline")}
        line={t("hub.tools.empty.line")}
        actions={[
          { title: t("hub.tools.empty.teach"), primary: true, run: () => openSkillEditor(hub) },
          { title: t("hub.tools.empty.browse"), run: () => openMarket(hub) },
        ]}
        sample={
          <>
            <StageSticker order={0} angle={-5} x={-66} y={10}>
              <SampleSkill tone="study" name={t("hub.tools.empty.sampleWeekly")} when={t("hub.tools.empty.sampleWeeklyWhen")} />
            </StageSticker>
            <StageSticker order={1} angle={5} x={64} y={30}>
              <SampleSkill tone="sport" name={t("hub.tools.empty.sampleRun")} when={t("hub.tools.empty.sampleRunWhen")} />
            </StageSticker>
            <StageSticker order={2} angle={10} x={26} y={-74}>
              <HubObject name="bulb" size={84} />
            </StageSticker>
          </>
        }
      />
    </div>
  );
}

/** 样例里一个技能：这类颜色的色场，名字第一个字做水印，下面写什么时候用。 */
function SampleSkill(props: { tone: "study" | "sport"; name: string; when: string }) {
  return (
    <span className={`tools-sample tone-${props.tone}`}>
      <span className="tools-sample-mark">{[...props.name][0]}</span>
      <span className="tools-sample-name">{props.name}</span>
      <span className="tools-sample-when">{props.when}</span>
    </span>
  );
}
