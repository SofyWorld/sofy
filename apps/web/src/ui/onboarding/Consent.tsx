import { useState } from "react";
import { CONSENT_VERSION } from "@sofy/protocol";
import { ApiError, type SofyApi } from "@sofy/client/api";
import { LEGAL } from "../config.ts";
import { failureText } from "../errors.ts";
import { t, type MessageId } from "../i18n.ts";
import { Capsule, ClayObject, InlineError, Sheet } from "../kit/kit.tsx";
import { OnboardingHeading, WelcomeLayout } from "./Welcome.tsx";

/**
 * 登录后先说清楚他的话交给谁（照 iPhone 的 ConsentPage）。授权别变成一道坎，别故意突出。
 * 就是欢迎页往下走一步：同一只 Sofy、同两行字，底下一行灰字说交给谁，「了解更多」里才是细节和不同意的出口。
 * 同意记在账号上（换台设备、换个端同意过这一版都算），这台浏览器也记一份。
 */
export function Consent(props: { api: SofyApi; onAgreed: () => void; onDecline: () => void; onSignedOut: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState(false);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      await props.api.recordConsent(CONSENT_VERSION);
      props.onAgreed();
    } catch (failure) {
      setBusy(false);
      if (failure instanceof ApiError && failure.status === 401) return props.onSignedOut();
      setError(failureText(failure, t("consent.failed")));
    }
  };

  return (
    <WelcomeLayout>
      <div className="consent-note footnote">
        <p>{t("consent.line")}</p>
        <button type="button" className="consent-more pressable" onClick={() => setDetails(true)} disabled={busy}>
          {t("consent.more")}
        </button>
      </div>
      <InlineError message={error} align="center" />
      <Capsule busy={busy} onClick={agree}>
        {t("consent.agree")}
      </Capsule>
      <Sheet open={details} onClose={() => setDetails(false)} label={t("consent.title")}>
        <ConsentDetails
          onDecline={() => {
            setDetails(false);
            props.onDecline();
          }}
        />
      </Sheet>
    </WelcomeLayout>
  );
}

const ITEMS: { object: string; title: MessageId; detail: MessageId }[] = [
  { object: "envelope", title: "consent.words", detail: "consent.wordsDetail" },
  { object: "photos", title: "consent.photos", detail: "consent.photosDetail" },
  { object: "heart", title: "consent.health", detail: "consent.healthDetail" },
  { object: "globe", title: "consent.where", detail: "consent.whereDetail" },
  { object: "folder", title: "consent.stored", detail: "consent.storedDetail" },
];

/** 「了解更多」：交给谁、交什么、存在哪，一样一张白卡；条款链接和不同意的出口放最底下，看完了才碰得到。 */
function ConsentDetails(props: { onDecline: () => void }) {
  return (
    <div className="consent-details">
      <OnboardingHeading title={t("consent.title")} detail={t("consent.detail")} />
      <div className="consent-items">
        {ITEMS.map((item) => (
          <div key={item.title} className="consent-item surface">
            <ClayObject name={item.object} size={40} />
            <div>
              <h3>{t(item.title)}</h3>
              <p className="secondary">{t(item.detail)}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="consent-links">
        <a href={LEGAL.privacy} target="_blank" rel="noopener noreferrer">
          {t("consent.privacy")}
        </a>
        <a href={LEGAL.terms} target="_blank" rel="noopener noreferrer">
          {t("consent.terms")}
        </a>
      </div>
      <button type="button" className="consent-decline pressable" onClick={props.onDecline}>
        {t("consent.decline")}
      </button>
    </div>
  );
}
