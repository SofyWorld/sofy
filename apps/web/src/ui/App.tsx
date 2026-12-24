import { useEffect, useMemo, useRef, useState } from "react";
import { CONSENT_VERSION } from "@sofy/protocol";
import { Account, type Stage } from "@sofy/client/account";
import { ApiError, SofyApi } from "@sofy/client/api";
import { FeedCache } from "@sofy/client/cache";
import { ThingKeep } from "@sofy/client/things/keep";
import { CredentialStore, safeStorage, type Credentials } from "@sofy/client/session";
import { API_BASE } from "./config.ts";
import { Home } from "./home/Home.tsx";
import { lang, t } from "./i18n.ts";
import { Consent } from "./onboarding/Consent.tsx";
import { OAuthLanding, type OAuthLandingKind } from "./onboarding/OAuthLanding.tsx";
import { handoffIn, relayPopupReturn, takeOAuthReturn } from "./onboarding/oauth.ts";
import { PairLanding, pairCodeIn } from "./onboarding/PairLanding.tsx";
import { SignIn } from "./onboarding/SignIn.tsx";
import { WelcomeLayout } from "./onboarding/Welcome.tsx";

const storage = safeStorage(() => localStorage);

/**
 * 网页版的总门（照 iPhone 的 AccountGate）：没登录先登录，登录了就是对话页。
 * 登录就算同意把话交给模型（欢迎页登录按钮下面那段小字）；同意页只给这台和后端都没记过这一版的老登录。
 * 网页版只给已经在用 Sofy 的人，没有"认识一下"那几页。扫码登录的链接（/pair/<码>）、苹果谷歌登录的落地（/signin/…）各单独一页。
 */
export function App() {
  const [account] = useState(() => new Account(new CredentialStore(storage), storage, API_BASE));
  const api = useMemo(() => new SofyApi(API_BASE, () => account.token, undefined, lang), [account]);
  const [stage, setStage] = useState<Stage>(account.stage);
  // 这台浏览器没记过同意：先问后端他在别的设备上同意过没有，问清楚之前底下空着，不先摆出「同意并继续」。
  const [checking, setChecking] = useState(account.stage === "consent");
  // 登完回来的小窗：结果交回开窗的页面，自己关掉；关不掉就只留一句话（见 oauth.ts）。
  const [relayed] = useState(() => relayPopupReturn(location));
  const [pairCode, setPairCode] = useState(() => pairCodeIn(location.pathname));
  const [oauthLanding, setOAuthLanding] = useState<OAuthLandingKind | null>(() => {
    const handoff = handoffIn(location);
    if (handoff) return { kind: "start", ...handoff };
    const result = takeOAuthReturn(location);
    return result ? { kind: "returned", result } : null;
  });
  const firstScreen = useRef(stage === "signIn");
  /** 刚退出的那个号：对话页收起时还会把最后一页存一次，等它收起了再删本机的对话。 */
  const leaving = useRef<string | null>(null);

  const signOut = () => {
    leaving.current = account.current?.userId ?? null;
    account.signOut();
    setChecking(false);
    setStage("signIn");
  };

  // 滑动续期：token 发出满一周，进对话页时悄悄换一张新的；换不成就照用旧的，下次打开再换。
  useEffect(() => {
    if (stage !== "home" || !account.needsRenewal) return;
    api.renew().then((renewed) => account.renewed(renewed), () => {});
  }, [stage, account, api]);

  useEffect(() => {
    if (stage === "home" || !leaving.current) return;
    new FeedCache(storage, leaving.current).clear();
    new ThingKeep(storage, leaving.current).clear();
    leaving.current = null;
  }, [stage]);

  const checkConsent = async () => {
    setChecking(true);
    try {
      if ((await api.consentVersion()) === CONSENT_VERSION) account.agreed();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return signOut();
      // 问不到（网络不好）：让他点一下同意，后端那头照样记。
    }
    setStage(account.stage);
    setChecking(false);
  };

  /** 登录时的同意送到后端；送不成就留着，下次打开悄悄再送，不弹任何东西（后端不拿同意拦人）。 */
  const sendConsent = async () => {
    if (!account.unsentConsent) return;
    try {
      await api.recordConsent(account.unsentConsent);
      account.consentSent();
    } catch {
      // 留着待补。
    }
  };

  useEffect(() => {
    if (account.stage === "consent") void checkConsent();
    void sendConsent();
    // 只在打开页面时问一次。
  }, []);

  const signedIn = (credentials: Credentials) => {
    firstScreen.current = false;
    account.signIn(credentials);
    account.agreedBySigningIn();
    setStage(account.stage);
    void sendConsent();
  };

  if (relayed) return <WelcomeLayout mood="happy" title={t("popup.relayed")} tagline={t("popup.relayedDetail")} />;
  if (oauthLanding) {
    const leave = () => {
      history.replaceState(null, "", "/");
      setOAuthLanding(null);
    };
    return (
      <OAuthLanding
        landing={oauthLanding}
        api={api}
        onDone={leave}
        onSignedIn={(credentials) => {
          leave();
          signedIn(credentials);
        }}
      />
    );
  }
  if (pairCode) {
    return (
      <PairLanding
        code={pairCode}
        api={api}
        signedIn={account.current !== null}
        onSignedOut={signOut}
        onDone={() => {
          history.replaceState(null, "", "/");
          setPairCode(null);
        }}
      />
    );
  }
  if (stage === "signIn") return <SignIn api={api} onSignedIn={signedIn} enter={firstScreen.current} />;
  if (stage === "consent") {
    if (checking) return <WelcomeLayout />;
    return (
      <Consent
        api={api}
        onSignedOut={signOut}
        onDecline={signOut}
        onAgreed={() => {
          account.agreed();
          setStage("home");
        }}
      />
    );
  }
  return <Home key={account.current?.userId} api={api} account={account} storage={storage} onSignedOut={signOut} />;
}
