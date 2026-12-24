import { useState } from "react";
import { ApiError, type SofyApi } from "@sofy/client/api";
import { failureText } from "../errors.ts";
import { t } from "../i18n.ts";
import { Capsule, InlineError } from "../kit/kit.tsx";
import { WelcomeLayout } from "./Welcome.tsx";

/** 地址是扫码登录的链接（/pair/<码>）时取出那串码，不是就 null。 */
export function pairCodeIn(path: string): string | null {
  const match = /^\/pair\/([^/?#]+)\/?$/.exec(path);
  if (!match) return null;
  const code = decodeURIComponent(match[1]!).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  return code || null;
}

/**
 * 有人在浏览器里打开了电脑屏幕上那个码的链接。
 * 这台已经登着 Sofy（安卓上的 Sofy、手机浏览器里的网页版）：照 iPhone 的「登录电脑」，对一眼码，点一下帮那台电脑登进同一个号。
 * 没登着：多半是用没装 Sofy 的手机相机扫的，告诉他要用手机上的 Sofy 扫；他要是本来就想用网页版，给个入口。
 */
export function PairLanding(props: { code: string; api: SofyApi; signedIn: boolean; onDone: () => void; onSignedOut: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<string | null>(null);

  if (!props.signedIn) {
    return (
      <WelcomeLayout title={t("pair.landing")} tagline={t("pair.landingDetail")}>
        <Capsule kind="soft" onClick={props.onDone}>
          {t("pair.openWeb")}
        </Capsule>
      </WelcomeLayout>
    );
  }

  if (device !== null) {
    return (
      <WelcomeLayout mood="happy" title={t("claim.done")} tagline={device ? t("claim.doneDetail", { device }) : t("claim.detail")}>
        <Capsule onClick={props.onDone}>{t("common.ok")}</Capsule>
      </WelcomeLayout>
    );
  }

  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      setDevice(await props.api.pairClaim(props.code));
    } catch (failure) {
      setBusy(false);
      if (failure instanceof ApiError && failure.status === 401) return props.onSignedOut();
      setError(failureText(failure));
    }
  };

  return (
    <WelcomeLayout title={t("claim.title")} tagline={t("claim.detail")}>
      <div className="claim-code">
        <p className="pair-code">
          <span>{props.code.slice(0, 3)}</span>
          <span style={{ marginLeft: "0.32em" }}>{props.code.slice(3)}</span>
        </p>
        <p className="secondary">{t("claim.warning")}</p>
      </div>
      <InlineError message={error} align="center" />
      <Capsule busy={busy} onClick={claim}>
        {t("claim.confirm")}
      </Capsule>
      <Capsule kind="soft" onClick={props.onDone} disabled={busy}>
        {t("common.cancel")}
      </Capsule>
    </WelcomeLayout>
  );
}
