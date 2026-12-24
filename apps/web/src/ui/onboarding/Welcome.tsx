import { useEffect, useState, type ReactNode } from "react";
import { t } from "../i18n.ts";
import { SofyFigure, type SofyMood } from "../sofy/SofyFigure.tsx";
import "./onboarding.css";

/**
 * 欢迎页的样子：中间一只大的 Sofy，一句宋体大标题，一行灰字，底下是这一步要做的事（登录的按钮、同意那一行）。
 * 登录和同意共用这一个摆法，换过去时 Sofy 和两行字像是没动，只有底下换了（照 iPhone 的 WelcomeView、ConsentPage）。
 * 扫码登录的链接页借这个摆法，换上自己的两行字。
 */
export function WelcomeLayout(props: { children?: ReactNode; mood?: SofyMood; enter?: boolean; title?: string; tagline?: string }) {
  const reduceMotion = usePrefersReducedMotion();
  // 出场：Sofy 落下来、字晚半拍淡入，落稳后蹦一下算说"你好"。减弱动态效果时一开始就是落好的样子。
  const [landed, setLanded] = useState(!props.enter || reduceMotion);
  const [hopping, setHopping] = useState(false);
  useEffect(() => {
    if (landed) return;
    const timers = [
      window.setTimeout(() => setLanded(true), 120),
      window.setTimeout(() => setHopping(true), 540),
      window.setTimeout(() => setHopping(false), 1240),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [landed]);

  const greet = () => {
    if (hopping || props.mood) return;
    setHopping(true);
    window.setTimeout(() => setHopping(false), 700);
  };

  return (
    <main className="welcome onboarding-column">
      <div className={`welcome-brand ${landed ? "landed" : ""}`}>
        <button type="button" className="welcome-sofy" onClick={greet} aria-label="Sofy">
          <SofyFigure mood={props.mood ?? (hopping ? "happy" : "idle")} width={140} />
        </button>
        <div className="welcome-lines">
          <h1 className="display">{props.title ?? t("welcome.hello")}</h1>
          <p className="welcome-tagline">{props.tagline ?? t("welcome.tagline")}</p>
        </div>
      </div>
      {props.children ? <div className="welcome-bottom">{props.children}</div> : <div className="welcome-bottom" aria-hidden />}
    </main>
  );
}

export function usePrefersReducedMotion(): boolean {
  const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const [reduce, setReduce] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const update = () => setReduce(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return reduce;
}

/** 页面顶上的一问一答：宋体大标题，下面一行灰字（照 iPhone 的 OnboardingHeading）。 */
export function OnboardingHeading(props: { title: string; detail?: string }) {
  return (
    <div className="onboarding-heading">
      <h1 className="display">{props.title}</h1>
      {props.detail ? <p className="secondary">{props.detail}</p> : null}
    </div>
  );
}
