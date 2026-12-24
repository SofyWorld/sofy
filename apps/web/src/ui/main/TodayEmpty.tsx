import { clock } from "@sofy/client/cards/time";
import { locale, t } from "../i18n.ts";
import { HubCompactRow, HubEmptyState, HubObject, StageSticker } from "../hub/kit.tsx";

/**
 * 今天空着（照 iPhone HubEmptyStates.swift 的 NowEmpty）：打开 App 那一刻该知道的。不只是日程，Sofy 自己留意到的事
 * （他等的东西有了动静、昨晚睡少了、明早有事该早点睡）也排在这里。样例照这页真会出现的样子画，内容是 Sofy 主动递来的，
 * 不是一串约会。
 * 按钮：跟 Sofy 说说最近在忙什么，她记成提醒、日程和要盯的事，回来就排在这页。
 */
export function TodayEmpty() {
  // 样例色场上的钟点：今晚 23:00，照界面语言的 12/24 小时制写。
  const tonight = new Date();
  tonight.setHours(23, 0, 0, 0);
  return (
    <HubEmptyState
      headline={t("hub.now.empty.headline")}
      line={t("hub.now.empty.line")}
      actions={[{ title: t("hub.now.empty.action"), primary: true, prompt: t("hub.now.empty.prompt") }]}
      sample={
        <>
          <StageSticker order={0} angle={3} x={26} y={62}>
            <div className="now-sample-list surface">
              <HubCompactRow time={t("hub.now.empty.sampleJustNow")} text={t("hub.now.empty.sampleShoes")} />
              <HubCompactRow time={t("hub.now.empty.sampleLastNight")} text={t("hub.now.empty.sampleSleep")} />
            </div>
          </StageSticker>
          <StageSticker order={1} angle={-4} x={-24} y={-44}>
            <div className="now-sample-field tone-rest">
              <p className="now-sample-eyebrow">{t("hub.now.empty.sampleInterview")}</p>
              <p className="now-sample-line">
                <span className="now-sample-number">{clock(tonight, undefined, locale)}</span>
                <span className="now-sample-title">{t("hub.now.empty.sampleBedtime")}</span>
              </p>
            </div>
          </StageSticker>
          <StageSticker order={2} angle={8} x={118} y={-86}>
            <HubObject name="moon" size={78} className="now-object-standing" />
          </StageSticker>
        </>
      }
    />
  );
}
