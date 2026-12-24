import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SignedIn, SofyApi } from "@sofy/client/api";
import type { Credentials } from "@sofy/client/session";
import { LEGAL } from "../config.ts";
import { onPhone } from "../device.ts";
import { lang, t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { Capsule, GlassCircle } from "../kit/kit.tsx";
import { AppleGlyph, GoogleGlyph, MailGlyph, ScanGlyph } from "./glyphs.tsx";
import type { Pending } from "./oauth-flow.ts";
import { availableProviders, beginOAuth, needsSystemBrowser, openOAuthPopup, type Provider } from "./oauth.ts";
import { WelcomeLayout } from "./Welcome.tsx";
import { BrowserStep, PairStep, PopupStep } from "./SignInScan.tsx";
import { CodeStep, EmailStep, NewAccountStep } from "./SignInEmail.tsx";

type Step =
  | { name: "welcome" }
  | { name: "pair" }
  | { name: "browser"; provider: Provider }
  | { name: "popup"; started: Pending }
  | { name: "email" }
  | { name: "code"; address: string }
  | { name: "newAccount"; pending: string; via: "email" | Provider };

/**
 * 登录（网页版、安卓、Windows 共用）。首选扫码，手机上的 Sofy 已经登着，扫一下这边就登进同一个号，
 * 不管手机当初是用 Apple、邮箱还是别的登的；其次照 iPhone 的先后：Apple、Google（配了客户端才摆，见 oauth.ts）、邮箱验证码。上线前只给已有账号：新邮箱先问他，后端不给开号时照后端的话说清楚。
 * 每往里走一步记一笔浏览器历史：浏览器和安卓的返回键都是回上一步。
 */
export function SignIn(props: { api: SofyApi; onSignedIn: (credentials: Credentials) => void; enter?: boolean }) {
  const steps = useSteps();
  const step = steps.current;
  // 欢迎页只有第一次出现时 Sofy 落下来，从里面退回来就是落好的样子。
  const entering = useRef(props.enter ?? false);
  const [lastAddress, setLastAddress] = useState("");
  const done = (signedIn: SignedIn | Credentials) => props.onSignedIn({ token: signedIn.token, userId: signedIn.userId });
  const go = (next: Step) => {
    entering.current = false;
    steps.push(next);
  };

  // 浏览器里开小窗去登，拦了就整页跳；安卓、Windows 版去系统浏览器。小窗要在点的这一下里开，所以不等状态更新。
  const startProvider = (provider: Provider) => {
    if (needsSystemBrowser()) return go({ name: "browser", provider });
    const started = openOAuthPopup(provider);
    if (started) go({ name: "popup", started });
    else beginOAuth(provider);
  };

  if (step.name === "welcome") {
    return (
      <WelcomeLayout enter={entering.current}>
        <Capsule onClick={() => go({ name: "pair" })}>
          <ScanGlyph />
          {t(onPhone() ? "signIn.scanFromPhone" : "signIn.scan")}
        </Capsule>
        {availableProviders().map((provider) => (
          <Capsule key={provider} kind="soft" onClick={() => startProvider(provider)}>
            {provider === "apple" ? <AppleGlyph /> : <GoogleGlyph />}
            {t(provider === "apple" ? "signIn.apple" : "signIn.google")}
          </Capsule>
        ))}
        <Capsule kind="soft" onClick={() => go({ name: "email" })}>
          <MailGlyph />
          {t("signIn.email")}
        </Capsule>
        <AgreementNote />
      </WelcomeLayout>
    );
  }
  return (
    <SignInPage key={`${steps.depth}-${step.name}`} back={steps.direction === "back"} onBack={steps.back}>
      {step.name === "pair" ? <PairStep api={props.api} onSignedIn={done} /> : null}
      {step.name === "browser" ? <BrowserStep api={props.api} provider={step.provider} onSignedIn={done} /> : null}
      {step.name === "popup" ? <PopupStep api={props.api} started={step.started} onSignedIn={done} onNew={(pending, via) => steps.replace({ name: "newAccount", pending, via })} /> : null}
      {step.name === "email" ? (
        <EmailStep
          api={props.api}
          initial={lastAddress}
          onSent={(address) => {
            setLastAddress(address);
            go({ name: "code", address });
          }}
        />
      ) : null}
      {step.name === "code" ? <CodeStep api={props.api} address={step.address} onSignedIn={done} onNew={(pending) => steps.replace({ name: "newAccount", pending, via: "email" })} /> : null}
      {step.name === "newAccount" ? <NewAccountStep api={props.api} pending={step.pending} via={step.via} onSignedIn={done} onScan={() => go({ name: "pair" })} /> : null}
    </SignInPage>
  );
}

/** 推进去的一页：左上角一个玻璃圆钮返回，内容靠左。 */
function SignInPage(props: { back: boolean; onBack: () => void; children: ReactNode }) {
  return (
    <main className={`signin-page onboarding-column ${props.back ? "back" : ""}`}>
      <div className="signin-bar">
        <GlassCircle label={t("common.back")} onClick={props.onBack}>
          <Glyph name="back" />
        </GlassCircle>
      </div>
      <div className="signin-body">{props.children}</div>
    </main>
  );
}

/**
 * 登录这几步的栈，和浏览器历史对齐：往里走 pushState，返回就是 history.back()，popstate 时退到那一层。
 * 登好以后（这个组件卸下）把这几笔历史退掉，对话页上按返回不会回到输验证码那页。
 */
function useSteps() {
  const [stack, setStack] = useState<Step[]>([{ name: "welcome" }]);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const depth = useRef(0);
  depth.current = stack.length - 1;

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { signInStep?: unknown } | null;
      const target = typeof state?.signInStep === "number" ? state.signInStep : 0;
      setDirection("back");
      setStack((current) => current.slice(0, Math.max(1, Math.min(target + 1, current.length))));
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (depth.current > 0) history.go(-depth.current);
    };
  }, []);

  return {
    current: stack[stack.length - 1]!,
    depth: stack.length - 1,
    direction,
    push(next: Step) {
      history.pushState({ signInStep: depth.current + 1 }, "");
      setDirection("forward");
      setStack((current) => [...current, next]);
    },
    /** 换掉这一层（输完验证码发现是新邮箱：返回直接回到填邮箱）。 */
    replace(next: Step) {
      setDirection("forward");
      setStack((current) => [...current.slice(0, -1), next]);
    },
    back() {
      history.back();
    },
  };
}

/**
 * 登录按钮下面一段小灰字：点登录就算同意条款、隐私政策和把话交给 DeepSeek 的模型。
 * 整句一条文案，两个链接用 {terms}…{termsEnd}、{privacy}…{privacyEnd} 包着，按标记切开再换成链接。
 */
function AgreementNote() {
  const mark = "\u0000";
  const text = t("signIn.agreement", { terms: `${mark}terms${mark}`, termsEnd: mark, privacy: `${mark}privacy${mark}`, privacyEnd: mark });
  const parts = text.split(mark);
  const nodes: ReactNode[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    const page = part === "terms" || part === "privacy" ? part : null;
    if (page && index + 1 < parts.length) {
      nodes.push(
        <a key={index} href={legalLink(page)} target="_blank" rel="noreferrer">
          {parts[index + 1]}
        </a>,
      );
      index++;
    } else if (part) {
      nodes.push(part);
    }
  }
  return <p className="signin-agreement">{nodes}</p>;
}

function legalLink(page: "terms" | "privacy"): string {
  return `${LEGAL[page]}?lang=${encodeURIComponent(lang)}`;
}
