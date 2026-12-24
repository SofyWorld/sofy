import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SignedIn, SofyApi } from "@sofy/client/api";
import { onPhone } from "../device.ts";
import { failureText } from "../errors.ts";
import { t } from "../i18n.ts";
import { Capsule, InlineError } from "../kit/kit.tsx";
import { ScanGlyph } from "./glyphs.tsx";
import type { Provider } from "./oauth.ts";
import { OnboardingHeading } from "./Welcome.tsx";

/** 登录里用邮箱的几步：填邮箱、填验证码、新邮箱起名字。 */

// MARK: 邮箱

export function EmailStep(props: { api: SofyApi; initial: string; onSent: (address: string) => void }) {
  const [address, setAddress] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = address.trim();
  // 本地先粗看一眼格式，不像的不让点；真正的校验在后端。
  const looksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!looksValid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await props.api.sendCode(trimmed);
      props.onSent(trimmed);
    } catch (failure) {
      setError(failureText(failure));
      setBusy(false);
    }
  };

  return (
    <form className="signin-form" onSubmit={send} noValidate>
      <OnboardingHeading title={t("email.title")} detail={t("email.detail")} />
      <label className="field recessed signin-field">
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          placeholder={t("email.placeholder")}
          aria-label={t("email.placeholder")}
          value={address}
          autoFocus
          onChange={(event) => {
            setAddress(event.target.value);
            setError(null);
          }}
        />
      </label>
      <InlineError message={error} />
      <div className="signin-spacer" />
      <Capsule type="submit" busy={busy} disabled={!looksValid}>
        {t("email.send")}
      </Capsule>
    </form>
  );
}

// MARK: 验证码

export function CodeStep(props: { api: SofyApi; address: string; onSignedIn: (signedIn: SignedIn) => void; onNew: (pending: string) => void }) {
  const length = 6;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [focused, setFocused] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + 60_000);
  const now = useSecondTicks();
  const input = useRef<HTMLInputElement>(null);

  const verify = async (digits: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await props.api.verify(props.address, digits);
      if (result.kind === "signedIn") props.onSignedIn(result.signedIn);
      else props.onNew(result.pending);
    } catch (failure) {
      setError(failureText(failure));
      setCode("");
      setShaking(true);
      setBusy(false);
      input.current?.focus();
    }
  };

  const change = (value: string) => {
    if (busy) return;
    // 粘贴进来的「123 456」、短信里带的字一并去掉，只留数字。
    const digits = value.replace(/\D/g, "").slice(0, length);
    setCode(digits);
    if (digits) setError(null);
    if (digits.length === length) void verify(digits);
  };

  const resend = async () => {
    setError(null);
    setResendAt(Date.now() + 60_000);
    try {
      await props.api.sendCode(props.address);
    } catch (failure) {
      setError(failureText(failure));
      setResendAt(Date.now());
    }
    input.current?.focus();
  };

  const remaining = Math.ceil((resendAt - now) / 1000);
  const active = Math.min(code.length, length - 1);
  return (
    <>
      <OnboardingHeading title={t("code.title")} detail={t("code.sentTo", { address: props.address })} />
      <div className={`code-boxes signin-field ${shaking ? "shake" : ""}`} onAnimationEnd={() => setShaking(false)}>
        {Array.from({ length }, (_, index) => (
          <div key={index} className={`code-box recessed ${focused && index === active ? "active" : ""}`} aria-hidden>
            {code[index] ?? ""}
          </div>
        ))}
        <input
          ref={input}
          className="code-input"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          aria-label={t("code.label")}
          value={code}
          autoFocus
          readOnly={busy}
          onChange={(event) => change(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </div>
      <InlineError message={error} />
      <div className="code-resend">
        {remaining > 0 ? (
          <p className="secondary">{t("code.resendIn", { count: remaining })}</p>
        ) : (
          <button type="button" className="text-button pressable" onClick={resend}>
            {t("code.resend")}
          </button>
        )}
      </div>
      <div className="signin-spacer" />
      {busy ? (
        <div className="code-busy">
          <span className="spinner" aria-hidden />
        </div>
      ) : null}
    </>
  );
}

/** 每秒走一下的现在：倒数用。 */
function useSecondTicks(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

// MARK: 新邮箱

/**
 * 这个邮箱（或 Apple、Google 账号）没有 Sofy 账号：多半是手机上用别的方式登的，引他去扫码；真要用它新开一个，后端没开放时会说清楚。
 * 替安卓、Windows 版在浏览器里登录时没有扫码这一步（onScan 不给），扫码要回 App 里扫。
 */
export function NewAccountStep(props: { api: SofyApi; pending: string; via: "email" | Provider; onSignedIn: (signedIn: SignedIn) => void; onScan?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      props.onSignedIn(await props.api.confirm(props.pending));
    } catch (failure) {
      setError(failureText(failure));
      setBusy(false);
    }
  };
  const email = props.via === "email";
  return (
    <>
      <OnboardingHeading title={t(email ? "newAccount.title" : "newAccount.titleAccount")} detail={t(email ? "newAccount.detail" : "newAccount.detailAccount")} />
      <div className="signin-spacer" />
      <InlineError message={error} />
      <div className="signin-actions">
        {props.onScan ? (
          <Capsule onClick={props.onScan}>
            <ScanGlyph />
            {t(onPhone() ? "signIn.scanFromPhone" : "signIn.scan")}
          </Capsule>
        ) : null}
        <Capsule kind="soft" busy={busy} onClick={create}>
          {t(email ? "newAccount.create" : "newAccount.createAccount")}
        </Capsule>
      </div>
    </>
  );
}
