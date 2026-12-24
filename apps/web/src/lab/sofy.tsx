import { useState, type CSSProperties, type ReactNode } from "react";
import { Glyph, glyphNames } from "../ui/kit/Glyph.tsx";
import { SofyFigure, type SofyMood } from "../ui/sofy/SofyFigure.tsx";
import { sofyMoods } from "@sofy/client/sofy/rig";

/**
 * 样张页：Sofy 和骨架图标（/lab.html?lab=sofy，加 &theme=dark 看深色）。
 * 五种状态按欢迎页的 140 宽摆一排，顶栏胶囊里的 34×28，图标取景框；图标放进 44 的玻璃圆按钮，也排在字里看 16 的样子。
 */
const moodNames: Record<SofyMood, string> = { idle: "待机", listen: "听", think: "想", speak: "说", happy: "开心" };

const row: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: "var(--group) var(--card-pad)" };

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gap: "var(--row)" }}>
      <div>
        <h2 className="card-headline">{title}</h2>
        {note && <p className="secondary">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <span className="secondary" style={{ fontSize: 13 }}>{children}</span>;
}

export default function Lab() {
  const [mood, setMood] = useState<SofyMood>("idle");
  const [blinkTick, setBlinkTick] = useState(0);
  const [flat, setFlat] = useState(false);

  return (
    <main style={{ display: "grid", gap: "var(--page)", maxWidth: 980, margin: "0 auto", padding: "var(--group) var(--margin) var(--page)" }}>
      <header style={{ display: "grid", gap: "var(--row)" }}>
        <h1 className="display">Sofy</h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--inline)" }}>
          {sofyMoods.map((m) => (
            <button
              key={m}
              type="button"
              className={`capsule chip pressable ${m === mood ? "ink" : "soft"}`}
              aria-pressed={m === mood}
              onClick={() => setMood(m)}
            >
              {moodNames[m]}
            </button>
          ))}
          <button type="button" className="capsule chip soft pressable" onClick={() => setBlinkTick((tick) => tick + 1)}>
            眨眼
          </button>
          <button type="button" className="capsule chip soft pressable" aria-pressed={flat} onClick={() => setFlat((value) => !value)}>
            {flat ? "扁平" : "黏土"}
          </button>
        </div>
      </header>

      <Section title="五种状态" note="欢迎页的大小：140 宽。">
        <div style={row}>
          {sofyMoods.map((m) => (
            <figure key={m} style={{ margin: 0, display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
              <SofyFigure mood={m} width={140} blinkTick={blinkTick} flat={flat} ariaLabel="Sofy" />
              <Caption>{moodNames[m]}</Caption>
            </figure>
          ))}
        </div>
      </Section>

      <Section title="顶栏和图标" note="上面切换的状态。顶栏胶囊里是 34×28。">
        <div style={row}>
          <div
            className="glass"
            style={{ display: "inline-flex", alignItems: "center", gap: "var(--inline)", height: 44, padding: "0 18px 0 8px", borderRadius: 24 }}
          >
            <SofyFigure mood={mood} variant="badge" width={34} blinkTick={blinkTick} flat={flat} />
            <span className="wordmark">Sofy</span>
          </div>
          <figure style={{ margin: 0, display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
            <SofyFigure mood={mood} variant="badge" width={92} blinkTick={blinkTick} flat={flat} />
            <Caption>胶囊取景，92 宽（开屏）</Caption>
          </figure>
          <figure style={{ margin: 0, display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
            <SofyFigure mood={mood} width={220} blinkTick={blinkTick} flat={flat} />
            <Caption>大图，220 宽</Caption>
          </figure>
          <figure style={{ margin: 0, display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
            <SofyFigure mood={mood} variant="icon" width={96} blinkTick={blinkTick} flat={flat} />
            <Caption>图标取景</Caption>
          </figure>
          <figure style={{ margin: 0, display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
            {/* favicon 跟着浏览器的深浅色走，不跟页面的 data-theme；这里放在浅色、深色两条标签栏上各看一遍。 */}
            {(["light", "dark"] as const).map((scheme) => (
              <div
                key={scheme}
                style={{
                  colorScheme: scheme,
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "var(--row)",
                  padding: "10px 14px",
                  borderRadius: 14,
                  background: scheme === "light" ? "#ffffff" : "#1e1e22",
                  boxShadow: `inset 0 0 0 1px ${scheme === "light" ? "#e5e5ea" : "#2a2a30"}`,
                }}
              >
                {[16, 32, 64].map((size) => (
                  <img key={size} src="/icon.svg" width={size} height={size} alt="" />
                ))}
              </div>
            ))}
            <Caption>favicon 16 / 32 / 64</Caption>
          </figure>
        </div>
      </Section>

      <Section title="图标" note="44 的玻璃圆按钮里画 20；跟字排一行时 16。">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: "var(--card-pad) var(--inline)" }}>
          {glyphNames.map((name) => (
            <div key={name} style={{ display: "grid", justifyItems: "center", gap: "var(--inline)" }}>
              <span className="glass" style={{ display: "grid", placeItems: "center", width: 44, height: 44, borderRadius: "50%" }}>
                <Glyph name={name} />
              </span>
              <Caption>{name}</Caption>
            </div>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "var(--row) var(--card-pad)", paddingTop: "var(--row)" }}>
          {glyphNames.map((name) => (
            <span key={name} className="footnote" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Glyph name={name} size={16} />
              {name}
            </span>
          ))}
        </div>
        <p className="footnote" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 6px", color: "var(--ink2)" }}>
          明天 9:00 面试 <Glyph name="calendar" size={16} /> 已经放进日历 <Glyph name="check" size={16} /> · 简历.pdf
          <Glyph name="doc" size={16} /> · 查看全部 <Glyph name="chevronRight" size={16} />
        </p>
      </Section>
    </main>
  );
}
