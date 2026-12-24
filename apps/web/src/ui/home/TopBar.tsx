import { useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { GlassCircle } from "../kit/kit.tsx";
import { SofyFigure, type SofyMood } from "../sofy/SofyFigure.tsx";

/** 连点两下之间最多隔多久（和系统的双击差不多）。 */
const DOUBLE_TAP_MS = 350;

/**
 * 没有导航栏：左边一个玻璃圆按钮进主控台（电脑上是收起、摆出左栏），中间是 Sofy 和她名字的胶囊（照 iPhone 的 TopBar）。
 * 单击 Sofy 她眨眨眼，连点两下是拍一拍，被拍了（他拍她，或者她拍回他）她晃一下。
 * 右上角在 iPhone 上是故事，网页版还没有，先空着位置，胶囊照样居中。
 */
export function TopBar(props: { name: string; mood: SofyMood; nudgeTick: number; hubOpen: boolean; onHub: () => void; onNudge: () => void }) {
  const figure = useRef<HTMLSpanElement>(null);
  const lastTap = useRef(0);
  const [blink, setBlink] = useState(0);

  useEffect(() => {
    if (props.nudgeTick === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // 照 iPhone 的 NudgeWobble：先往左一歪、一缩，弹回来往右，再小小地往左，落稳。
    figure.current?.animate(
      [
        { transform: "rotate(0deg) scale(1)" },
        { transform: "rotate(-14deg) scale(0.86)", offset: 0.16 },
        { transform: "rotate(11deg) scale(1.08)", offset: 0.38 },
        { transform: "rotate(-6deg) scale(1.03)", offset: 0.58 },
        { transform: "rotate(0deg) scale(1)" },
      ],
      { duration: 700, easing: "ease-out" },
    );
  }, [props.nudgeTick]);

  const tap = () => {
    const now = performance.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      props.onNudge();
      return;
    }
    lastTap.current = now;
    setBlink((value) => value + 1);
  };

  return (
    <header className="top-bar">
      <div className="top-bar-inner">
        <GlassCircle label={t("home.hub")} expanded={props.hubOpen} onClick={props.onHub}>
          <Glyph name="hub" />
        </GlassCircle>
        <button type="button" className="island glass pressable" onClick={tap} aria-label={props.name} aria-description={t("home.nudgeHint")} title={t("home.nudgeHint")}>
          <span ref={figure} className="island-figure">
            <SofyFigure mood={props.mood} variant="badge" width={34} blinkTick={blink} />
          </span>
          <span className="island-name wordmark">{props.name}</span>
        </button>
        <span className="top-bar-spacer" aria-hidden />
      </div>
    </header>
  );
}
