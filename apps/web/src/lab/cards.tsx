import type { CardAction, CardBody } from "@sofy/protocol";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { CardButton, CardDetail, CardDetailPage, CardShell, CardView, ChartView, CollapsedCards } from "../ui/cards/CardView.tsx";
import { cardFixtures, type CardFixture, type ChartFixture } from "../ui/cards/fixtures.ts";
import { eyebrowText } from "../ui/cards/words.ts";

/**
 * 样张页：卡片（/lab.html?lab=cards，加 &theme=dark 看深色，&only=events 只看一组）。
 * 宽屏上左边一列是 393 宽的手机（页边 20，卡片 353），右边是 700 宽的对话流；窄屏上只有一列。
 * 按钮回的话、交给外面的动作写在右下角，加日历 0.4 秒后算加好。
 */
const css = `
.lab { padding: 32px 0 120px; }
.lab-top { width: min(100%, 1181px); margin: 0 auto 32px; padding: 0 20px; display: grid; gap: 8px; }
.lab-top nav { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.lab-top a { color: var(--ink); font-size: 14px; text-decoration: none; padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
.lab-top a[aria-current="true"] { background: var(--ink); color: var(--canvas); }
.lab-columns { display: grid; justify-content: center; gap: 48px; }
.lab-col { min-width: 0; padding: 0 20px; }
.lab-phone { display: none; }
.lab-wide { width: min(100vw, 740px); }
.lab-col-label { display: none; font-size: 13px; color: var(--mute); margin-bottom: 20px; padding: 0 8px; }
@media (min-width: 1180px) {
  .lab-columns { grid-template-columns: 393px 740px; align-items: start; }
  .lab-phone { display: block; width: 393px; }
  .lab-col-label { display: block; }
}
.lab-section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; margin-bottom: 52px; }
.lab-section > header { display: grid; gap: 4px; padding: 0 8px; }
.lab-h { font-size: 15px; font-weight: 600; }
.lab-note { font-size: 13px; line-height: 18px; color: var(--mute); padding: 0 8px; }
.lab-item { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.lab-say { font-size: 17px; line-height: 1.45; padding: 4px 0; }
.lab-group { font-size: 13px; font-weight: 600; color: var(--mute); padding: 0 8px; }
.lab-paper { background: var(--canvas); border-radius: 28px; box-shadow: 0 0 0 1px var(--line); overflow: hidden; }
.lab-row { display: flex; flex-wrap: wrap; gap: 8px; }
.lab-log {
  position: fixed; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); z-index: 5;
  max-width: min(420px, calc(100vw - 32px)); padding: 10px 16px; border-radius: 20px;
  font-size: 14px; line-height: 20px; animation: fade-in 200ms both;
}
`;

type Log = (line: string) => void;

function Section(props: { title: string; note?: string; say?: string; children: ReactNode }) {
  return (
    <section className="lab-section">
      <header>
        <h2 className="lab-h">{props.title}</h2>
        {props.note && <p className="secondary">{props.note}</p>}
      </header>
      {props.say && <p className="lab-say">{props.say}</p>}
      {props.children}
    </section>
  );
}

function useCallbacks(log: Log) {
  const onReply = useCallback((text: string) => log(`回话：${text}`), [log]);
  const onAction = useCallback(
    (action: CardAction, card: CardBody) => {
      switch (action.do) {
        case "calendar":
          log(`加进日历：${card.event?.title ?? card.title}`);
          return new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 400));
        case "world":
          log(`打开世界：${action.value ?? ""}`);
          return undefined;
        default:
          log(`打开链接：${action.value ?? ""}`);
          return undefined;
      }
    },
    [log],
  );
  return { onReply, onAction };
}

function Item(props: { fixture: CardFixture; log: Log; context?: "chat" | "hub" }) {
  const { onReply, onAction } = useCallbacks(props.log);
  return (
    <div className="lab-item">
      <p className="lab-note">{props.fixture.note}</p>
      <CardView card={props.fixture.card} context={props.context} onReply={onReply} onAction={onAction} />
    </div>
  );
}

/** 协议里还没有关系、结构、分布这几种块：拿骨架和图直接画（和 iPhone 的 LabChartCard 一样，底下两个胶囊）。 */
function ChartItem(props: { fixture: ChartFixture; log: Log }) {
  const { fixture, log } = props;
  return (
    <div className="lab-item">
      <p className="lab-note">{fixture.note}</p>
      <CardShell
        eyebrow={eyebrowText(fixture.eyebrow)}
        title={fixture.title}
        items={[{ key: "chart", canvas: true, node: <ChartView model={fixture.model} /> }]}
        actions={
          <div className="lab-row">
            <CardButton title="换个看法" onClick={() => log("回话：换个看法")} />
            <CardButton title="展开说说" onClick={() => log("回话：展开说说")} />
          </div>
        }
      />
    </div>
  );
}

function Gallery(props: { only: string | null; log: Log }) {
  const { only, log } = props;
  // 每一列各算一份（各自的状态），「现在」按打开页面那一刻。
  const fixtures = useMemo(() => cardFixtures(), []);
  const { onReply, onAction } = useCallbacks(log);
  const [sheet, setSheet] = useState<CardBody | null>(null);
  const shows = (name: string) => only === null || only === name;
  const list = (items: CardFixture[], context?: "chat" | "hub") => items.map((fixture) => <Item key={fixture.id} fixture={fixture} log={log} context={context} />);

  return (
    <>
      {shows("chat") && (
        <Section title="对话里的图卡" note="每种内容块；卡面放不下的折起来，点了在原地往下长。" say="望京那套我帮你问了，下面是几个要点。">
          {list(fixtures.chat)}
        </Section>
      )}
      {shows("events") && (
        <Section title="事卡" note="色场写哪天、几点、还有多久；按住键帽 0.7 秒完成。" say="好，今晚九点半我提醒你，读二十页就行。">
          {list(fixtures.events)}
        </Section>
      )}
      {shows("books") && (
        <Section title="书和在追的事" say="睡前别刷手机了，这两本都不厚，翻几页就能睡。">
          {list(fixtures.books)}
        </Section>
      )}
      {shows("charts") && (
        <Section title="另外几种图" note="关系、结构、分布：协议里还没有对应的块，样张直接画。" say="交稿前这几个人都得过一遍，卡在设计那边。">
          {fixtures.charts.map((fixture) => (
            <ChartItem key={fixture.id} fixture={fixture} log={log} />
          ))}
        </Section>
      )}
      {shows("actions") && (
        <Section title="按钮" note="回话当作他说了那句话；复制就地写「已复制」；链接、世界、日历交给外面。">
          {list(fixtures.actions)}
        </Section>
      )}
      {shows("tiles") && (
        <Section title="方块" note="只露名字和一行灰字；有内容的点开长成整张卡。">
          {list(fixtures.tiles)}
        </Section>
      )}
      {shows("hub") && (
        <Section title="主控台" note="卡底下写几点更新。">
          {list(fixtures.hub, "hub")}
        </Section>
      )}
      {shows("recent") && (
        <Section title="近期" note="折起来的一组：一行一张，点开弹出详情；没东西可看的那行不能点。">
          <p className="lab-group">今天</p>
          <CollapsedCards cards={fixtures.recent.today} onReply={onReply} onAction={onAction} />
          <p className="lab-group">明天</p>
          <CollapsedCards cards={fixtures.recent.tomorrow} onReply={onReply} onAction={onAction} />
        </Section>
      )}
      {shows("details") && (
        <Section title="点开以后" note="详情页直接排在框里（和弹出来的那页一样）；也可以弹出来看。">
          {fixtures.details.map((fixture) => (
            <div className="lab-item" key={fixture.id}>
              <p className="lab-note">{fixture.note}</p>
              <div className="lab-row">
                <button type="button" className="capsule chip soft pressable" onClick={() => setSheet(fixture.card)}>
                  弹出来
                </button>
              </div>
              <div className="lab-paper">
                <CardDetail card={fixture.card} onReply={onReply} onAction={onAction} />
              </div>
            </div>
          ))}
          {sheet && <CardDetailPage card={sheet} open onClose={() => setSheet(null)} onReply={onReply} onAction={onAction} />}
        </Section>
      )}
      {shows("legacy") && (
        <Section title="第一版的日程、计划、整理" note="老对话里还有，经 legacyCard 读成卡。">
          {list(fixtures.legacy)}
        </Section>
      )}
    </>
  );
}

const SECTIONS: [string, string][] = [
  ["chat", "图卡"],
  ["events", "事卡"],
  ["books", "书和目标"],
  ["charts", "图"],
  ["actions", "按钮"],
  ["tiles", "方块"],
  ["hub", "主控台"],
  ["recent", "近期"],
  ["details", "详情"],
  ["legacy", "第一版"],
];

export default function Lab() {
  const params = new URLSearchParams(location.search);
  const only = params.get("only");
  const [line, setLine] = useState<{ text: string; id: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const log = useCallback<Log>((text) => {
    if (timer.current) clearTimeout(timer.current);
    setLine({ text, id: Date.now() });
    timer.current = setTimeout(() => setLine(null), 2600);
  }, []);

  const link = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    return `?${next.toString()}`;
  };
  const theme = params.get("theme");

  return (
    <main className="lab">
      <style>{css}</style>
      <div className="lab-top">
        <h1 className="display">卡片</h1>
        <p className="secondary">宽屏上左边是 393 宽的手机（卡片 353），右边是 700 宽的对话流。</p>
        <nav aria-label="分组">
          <a href={link({ only: null })} aria-current={only === null}>
            全部
          </a>
          {SECTIONS.map(([key, name]) => (
            <a key={key} href={link({ only: key })} aria-current={only === key}>
              {name}
            </a>
          ))}
          <a href={link({ theme: theme === "dark" ? "light" : "dark" })}>{theme === "dark" ? "浅色" : "深色"}</a>
        </nav>
      </div>
      <div className="lab-columns">
        <div className="lab-col lab-phone">
          <p className="lab-col-label">手机 393</p>
          <Gallery only={only} log={log} />
        </div>
        <div className="lab-col lab-wide">
          <p className="lab-col-label">对话流 700</p>
          <Gallery only={only} log={log} />
        </div>
      </div>
      {line && (
        <p className="lab-log glass" key={line.id} role="status">
          {line.text}
        </p>
      )}
    </main>
  );
}
