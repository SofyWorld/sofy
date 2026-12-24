import { REPORT_REASONS, type ReportReason } from "@sofy/client/api";
import { t, type MessageId } from "../i18n.ts";
import { Capsule, Sheet } from "../kit/kit.tsx";

/** 发给后端的原因（固定的中文值）对应界面上显示的字。 */
const REASON_TEXT: Record<ReportReason, MessageId> = {
  不准确: "report.reason.inaccurate",
  冒犯: "report.reason.offensive",
  危险: "report.reason.dangerous",
  别的: "report.reason.other",
};

/** 举报 Sofy 的一条回复：问一句原因就发（照 iPhone 的确认框，App Store 1.2）。 */
export function ReportSheet(props: { open: boolean; onClose: () => void; onSend: (reason: ReportReason) => void }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} label={t("report.title")} size="compact">
      <div className="sheet-heading">
        <h2 className="card-headline">{t("report.title")}</h2>
        <p className="secondary">{t("report.detail")}</p>
      </div>
      <div className="report-reasons">
        {REPORT_REASONS.map((reason) => (
          <Capsule key={reason} kind="soft" onClick={() => props.onSend(reason)}>
            {t(REASON_TEXT[reason])}
          </Capsule>
        ))}
      </div>
    </Sheet>
  );
}
