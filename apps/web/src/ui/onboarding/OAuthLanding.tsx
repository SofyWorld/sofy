import { useEffect, useMemo, useRef, useState } from "react";
import { SofyApi, type SignedIn } from "@sofy/client/api";
import type { Credentials } from "@sofy/client/session";
import { API_BASE } from "../config.ts";
import { failureText } from "../errors.ts";
import { lang, t } from "../i18n.ts";
import { Capsule, InlineError } from "../kit/kit.tsx";
import { NewAccountStep } from "./SignInEmail.tsx";
import { beginOAuth, type OAuthReturn, type Provider } from "./oauth.ts";
import { WelcomeLayout } from "./Welcome.tsx";

/**
 * 从苹果、谷歌的授权页跳回来（/signin/return），或者安卓、Windows 版刚打开（/signin/<家>?handoff=<码>，先跳去授权页）。
 *
 * - 浏览器里自己登：拿 id token 登录，登上了交给 App 那边（onSignedIn）；没见过的账号照邮箱那样先问一句。
 * - 替安卓、Windows 版登：登上以后用这个号认领那台设备的码，那边轮询到就进去了；这个浏览器自己不留登录，
 *   也不带这台浏览器里网页版现在登着的号（不会把新的 Apple、Google 账号接到别人的号上）。
 */
export function OAuthLanding(props: { landing: OAuthLandingKind; api: SofyApi; onSignedIn: (credentials: Credentials) => void; onDone: () => void }) {
  const { landing } = props;
  const handoff = landing.kind === "start" ? landing.handoff : landing.result.handoff;
  // 替别的设备登时用一个不带 token 的接口，登上以后带的是刚登的这个号。
  const handoffToken = useRef<string | null>(null);
  const api = useMemo(() => (handoff ? new SofyApi(API_BASE, () => handoffToken.current, undefined, lang) : props.api), [handoff, props.api]);
  const [state, setState] = useState<LandingState>({ kind: "working" });
  // 一次落地只登一回：开发时 StrictMode 会把 effect 跑两遍，替别的设备认领码第二遍就成了「码不对」。
  const begun = useRef(false);

  const finish = async (signedIn: SignedIn) => {
    if (!handoff) return props.onSignedIn({ token: signedIn.token, userId: signedIn.userId });
    handoffToken.current = signedIn.token;
    try {
      setState({ kind: "handedOff", device: await api.pairClaim(handoff) });
    } catch (failure) {
      setState({ kind: "failed", message: failureText(failure) });
    } finally {
      handoffToken.current = null;
    }
  };

  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    if (landing.kind === "start") return beginOAuth(landing.provider, landing.handoff);
    const { result } = landing;
    if (result.kind === "cancelled") return setState({ kind: "failed", message: t("oauth.cancelled") });
    if (result.kind === "failed") return setState({ kind: "failed", message: t("oauth.failed") });
    api.oauth(result.provider, result.idToken, result.nonce).then(
      (verified) => (verified.kind === "signedIn" ? finish(verified.signedIn) : setState({ kind: "new", pending: verified.pending, provider: result.provider })),
      (failure: unknown) => setState({ kind: "failed", message: failureText(failure) }),
    );
  }, []);

  if (state.kind === "new") {
    return (
      <main className="signin-page onboarding-column">
        <div className="signin-body">
          <NewAccountStep api={api} pending={state.pending} via={state.provider} onSignedIn={(signedIn) => void finish(signedIn)} onScan={handoff ? undefined : props.onDone} />
        </div>
      </main>
    );
  }
  if (state.kind === "handedOff") {
    return <WelcomeLayout mood="happy" title={t("oauth.handedOff")} tagline={state.device ? t("oauth.handedOffDetail", { device: state.device }) : t("oauth.handedOffPlain")} />;
  }
  if (state.kind === "failed") {
    return (
      <WelcomeLayout title={t("oauth.failedTitle")} tagline={handoff ? t("oauth.failedHandoff") : undefined}>
        <InlineError message={state.message} align="center" />
        {handoff ? null : <Capsule onClick={props.onDone}>{t("oauth.again")}</Capsule>}
      </WelcomeLayout>
    );
  }
  return (
    <WelcomeLayout>
      <span className="spinner" aria-hidden />
    </WelcomeLayout>
  );
}

/** start：安卓、Windows 版刚打开，要跳去授权页；returned：从授权页回来了。 */
export type OAuthLandingKind = { kind: "start"; provider: Provider; handoff: string } | { kind: "returned"; result: OAuthReturn };

type LandingState = { kind: "working" } | { kind: "new"; pending: string; provider: Provider } | { kind: "handedOff"; device: string } | { kind: "failed"; message: string };
