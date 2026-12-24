import type { CSSProperties } from "react";
import { locale, t } from "../i18n.ts";
import { HubCompactRow, HubEmptyState, HubObject, StageSticker } from "../hub/kit.tsx";
import "../hub/long/long.css";

/**
 * 长期空着时（照 iPhone HubEmptyStates.swift 的 LongEmpty）：这页替他盯长期的计划和数据。
 * 样例是一行计划、一块睡眠的柱子和一盆植物；按钮：定一个长期计划（跟 Sofy 说），连接手表（推进设置里的连接）。
 */
export function LongEmpty(props: { onConnect: () => void }) {
  return (
    // 包一层只为让大标题两行等长断开，不把「里」一个字甩到第二行。
    <div className="long-empty">
      <HubEmptyState
        headline={t("hub.long.empty.headline")}
        line={t("hub.long.empty.line")}
        actions={[
          { title: t("hub.long.empty.plan"), primary: true, prompt: t("hub.long.empty.planPrompt") },
          { title: t("hub.long.connect.title"), run: props.onConnect },
        ]}
        sample={
          <>
            <StageSticker order={0} angle={-3} x={-14} y={62}>
              <div className="long-sample-list surface">
                <HubCompactRow text={t("hub.long.empty.samplePlan")} />
              </div>
            </StageSticker>
            <StageSticker order={1} angle={4} x={-40} y={-32}>
              <SampleBars />
            </StageSticker>
            <StageSticker order={2} angle={-6} x={86} y={-40}>
              <HubObject name="plant" size={96} />
            </StageSticker>
          </>
        }
      />
    </div>
  );
}

/** 样例里一块睡眠：七根柱子，最后一根是作息色，下面宋体大数和名字。 */
function SampleBars() {
  const heights = [0.55, 0.8, 0.62, 0.9, 0.48, 0.72, 0.86];
  return (
    <div className="long-sample-bars surface">
      <span className="long-sample-columns">
        {heights.map((height, index) => (
          <span key={index} className={index === heights.length - 1 ? "lead" : ""} style={{ height: `${height * 100}%` }} />
        ))}
      </span>
      <span className="long-number" style={{ "--number": "26px" } as CSSProperties}>
        <span className="long-number-value">{new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(7.5)}</span>
        <span className="long-number-unit">{t("hub.long.empty.sampleUnit")}</span>
      </span>
      <span className="long-sample-name">{t("hub.long.empty.sampleName")}</span>
    </div>
  );
}
