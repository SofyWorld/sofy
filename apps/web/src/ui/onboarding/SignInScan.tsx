import { useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import type { PairStarted, SignedIn, SofyApi } from "@sofy/client/api";
import type { Credentials } from "@sofy/client/session";
import { PAIR_LINK } from "../config.ts";
import { deviceLabel, onPhone } from "../device.ts";
import { failureText } from "../errors.ts";
import { t } from "../i18n.ts";
import { Capsule, InlineError } from "../kit/kit.tsx";
import type { Pending } from "./oauth-flow.ts";
import { beginOAuth, handoffURL, listenForPopupReturn, openOAuthPopup, type Provider } from "./oauth.ts";
import { OnboardingHeading } from "./Welcome.tsx";

/** 登录里不用打字的几步：扫码、小窗登录、系统浏览器登录，和它们用的配对码、二维码。 */

// MARK: 扫码

type PairState =
  | { kind: "starting" }
  | { kind: "ready"; started: PairStarted }
  | { kind: "expired"; started: PairStarted }
  | { kind: "failed"; message: string };

/**
 * 要一个登录码，每两秒问一次那头认领了没有（手机扫了码，或者浏览器里登好了替它认领），认领了就登进去。
 * 码 10 分钟过期，过期了不自动换（后端限每个网络一小时要 10 次），他点「换一个码」再要（renew）。
 */
function usePairCode(api: SofyApi, onSignedIn: (credentials: Credentials) => void, onReady?: (started: PairStarted) => void): { state: PairState; renew: () => void } {
  const [state, setState] = useState<PairState>({ kind: "starting" });
  const [round, setRound] = useState(0);
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    let alive = true;
    let timer = 0;
    setState({ kind: "starting" });
    api.pairStart(deviceLabel()).then(
      (started) => {
        if (!alive) return;
        setState({ kind: "ready", started });
        ready.current?.(started);
        const expiresAt = Date.parse(started.expiresAt);
        const every = Math.max(1, started.pollIntervalSeconds) * 1000;
        const poll = async () => {
          if (!alive) return;
          if (Date.now() >= expiresAt) return setState({ kind: "expired", started });
          try {
            const polled = await api.pairPoll(started.secret);
            if (!alive) return;
            if (polled.status === "bound") return signedIn.current({ token: polled.token, userId: polled.userId });
            if (polled.status === "expired") return setState({ kind: "expired", started });
          } catch {
            // 网络抖了一下：接着问，码过期了自然停。
          }
          timer = window.setTimeout(poll, every);
        };
        timer = window.setTimeout(poll, every);
      },
      (error: unknown) => {
        if (alive) setState({ kind: "failed", message: failureText(error) });
      },
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api, round]);

  return { state, renew: () => setRound((value) => value + 1) };
}

/** 扫码登录：屏幕上一个码，手机相机扫到后在 Sofy 里点一下，这边就登进同一个号；扫不了在手机设置里输码下面那 6 位。 */
export function PairStep(props: { api: SofyApi; onSignedIn: (credentials: Credentials) => void }) {
  const { state, renew } = usePairCode(props.api, props.onSignedIn);
  const started = state.kind === "ready" || state.kind === "expired" ? state.started : null;
  return (
    <>
      {onPhone() ? <OnboardingHeading title={t("pair.titlePhone")} detail={t("pair.detailPhone")} /> : <OnboardingHeading title={t("pair.title")} detail={t("pair.detail")} />}
      <div className="pair-card surface">
        <div className={`pair-qr ${state.kind === "expired" ? "faded" : ""}`}>
          {started ? <QrCode text={`${PAIR_LINK}${started.code}`} /> : null}
          {state.kind === "starting" ? <span className="spinner pair-spinner" aria-hidden /> : null}
          {state.kind === "expired" || state.kind === "failed" ? (
            <div className="pair-overlay" role="alert">
              <p className="emphasis">{state.kind === "expired" ? t("pair.expired") : state.message}</p>
              <button type="button" className="capsule small ink pressable" onClick={renew}>
                {t("pair.renew")}
              </button>
            </div>
          ) : null}
        </div>
        <PairCode code={started?.code ?? null} live={state.kind === "ready"} />
      </div>
    </>
  );
}

// MARK: 小窗

/**
 * 网页版的 Apple、Google 登录：小窗开着，这页等它交回结果（见 oauth.ts），拿到令牌在这页登录。
 * 他把小窗关了、没登完，点「重新打开窗口」再开一个；旧窗口回来的结果不认。浏览器这回拦了小窗就整页跳过去。
 */
export function PopupStep(props: { api: SofyApi; started: Pending; onSignedIn: (signedIn: SignedIn) => void; onNew: (pending: string, via: Provider) => void }) {
  const [current, setCurrent] = useState(props.started);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handlers = useRef({ onSignedIn: props.onSignedIn, onNew: props.onNew });
  handlers.current = { onSignedIn: props.onSignedIn, onNew: props.onNew };

  useEffect(() => {
    let alive = true;
    const stop = listenForPopupReturn(current, (result) => {
      if (result.kind !== "token") return setError(t(result.kind === "cancelled" ? "oauth.cancelled" : "oauth.failed"));
      setBusy(true);
      setError(null);
      props.api.oauth(result.provider, result.idToken, result.nonce).then(
        (verified) => {
          if (!alive) return;
          if (verified.kind === "signedIn") handlers.current.onSignedIn(verified.signedIn);
          else handlers.current.onNew(verified.pending, result.provider);
        },
        (failure: unknown) => {
          if (!alive) return;
          setBusy(false);
          setError(failureText(failure));
        },
      );
    });
    return () => {
      alive = false;
      stop();
    };
  }, [current, props.api]);

  const reopen = () => {
    setError(null);
    const started = openOAuthPopup(current.provider);
    if (started) setCurrent(started);
    else beginOAuth(current.provider);
  };
  const name = current.provider === "apple" ? "Apple" : "Google";
  return (
    <>
      <OnboardingHeading title={t("popup.title", { provider: name })} detail={t("popup.detail", { provider: name })} />
      <div className="signin-spacer" />
      <InlineError message={error} />
      <div className="signin-actions">
        <Capsule kind="soft" busy={busy} onClick={reopen}>
          {t("popup.reopen")}
        </Capsule>
      </div>
    </>
  );
}

// MARK: 系统浏览器

/**
 * 安卓、Windows 版的 Apple、Google 登录：两家都不让在 App 的 WebView 里登，打开系统浏览器去登（见 oauth.ts），
 * 这边拿着一个登录码等浏览器那头登好了替它认领。浏览器关了、没打开，点按钮再开一次；码过期了换一个再开。
 */
export function BrowserStep(props: { api: SofyApi; provider: Provider; onSignedIn: (credentials: Credentials) => void }) {
  const open = (started: PairStarted) => window.open(handoffURL(props.provider, started.code), "_blank", "noopener,noreferrer");
  const { state, renew } = usePairCode(props.api, props.onSignedIn, open);
  const name = props.provider === "apple" ? "Apple" : "Google";
  return (
    <>
      <OnboardingHeading title={t("browser.title", { provider: name })} detail={t("browser.detail", { provider: name })} />
      <div className="signin-spacer" />
      <InlineError message={state.kind === "failed" ? state.message : state.kind === "expired" ? t("browser.expired") : null} />
      <div className="signin-actions">
        {state.kind === "ready" ? (
          <Capsule kind="soft" onClick={() => open(state.started)}>
            {t("browser.reopen")}
          </Capsule>
        ) : (
          <Capsule kind="soft" busy={state.kind === "starting"} onClick={renew}>
            {t("browser.retry")}
          </Capsule>
        )}
      </div>
    </>
  );
}

/** 码下面那 6 位，三位一组空开一点，复制出来还是连着的。 */
function PairCode(props: { code: string | null; live: boolean }) {
  const code = props.code ?? "······";
  return (
    <p className={`pair-code ${props.live ? "" : "waiting"}`} aria-label={props.code ? `${t("pair.codeLabel")} ${props.code}` : undefined}>
      <span>{code.slice(0, 3)}</span>
      <span style={{ marginLeft: "0.32em" }}>{code.slice(3)}</span>
    </p>
  );
}

/**
 * 二维码：点阵画成小圆点，三个定位角和右下的校准块画成圆角方环，和整个界面一个气质；白底黑点、四周留两格白，手机相机一扫就认。
 * 定位角、校准块是扫码时找位置用的，画成散点有的扫码器就找不准了，所以这两种整块画。
 * 纠错用 M：码里只有一条地址，点阵小（29×29），每一格画得大，隔得远也扫得出。
 */
function QrCode(props: { text: string }) {
  const drawn = useMemo(() => {
    const qr = encode(props.text, { ecc: "M", border: 0 });
    const size = qr.size;
    // uqr 的 QrCodeDataType：2 是定位角，4 是校准块。
    const kind = (x: number, y: number) => (x >= 0 && y >= 0 && x < size && y < size ? qr.types[y]![x] : -1);
    let dots = "";
    let marks = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // 校准块的左上角：5×5 一整块画。
        if (kind(x, y) === 4 && kind(x - 1, y) !== 4 && kind(x, y - 1) !== 4) {
          marks += roundedRect(x, y, 5, 5, 1.6) + roundedRect(x + 1, y + 1, 3, 3, 1) + roundedRect(x + 2, y + 2, 1, 1, 0.5);
        }
        if (!qr.data[y]![x] || kind(x, y) === 2 || kind(x, y) === 4) continue;
        dots += `M${x + 0.04} ${y + 0.5}a0.46 0.46 0 1 0 0.92 0a0.46 0.46 0 1 0 -0.92 0`;
      }
    }
    for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]] as const) {
      marks += roundedRect(x, y, 7, 7, 2.2) + roundedRect(x + 1, y + 1, 5, 5, 1.5) + roundedRect(x + 2, y + 2, 3, 3, 1);
    }
    return { size, dots, marks };
  }, [props.text]);
  const margin = 2;
  return (
    <svg viewBox={`${-margin} ${-margin} ${drawn.size + margin * 2} ${drawn.size + margin * 2}`} aria-hidden shapeRendering="geometricPrecision">
      <path d={drawn.dots} fill="currentColor" />
      <path d={drawn.marks} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

function roundedRect(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2);
  return `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(width - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(height - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
}
