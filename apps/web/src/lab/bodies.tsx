import type { Choice, FileRef } from "@sofy/protocol";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { DocumentCard, DoorCard, DraftCard, FileReaderSheet, FileRowLabel, FileTile, HostBadge, JourneyCard, MarkdownView, PageCard, TicketPicker, fileSubtitle } from "../ui/bodies/index.ts";
import { Glyph } from "../ui/kit/Glyph.tsx";
import { GlassCircle } from "../ui/kit/kit.tsx";
import { COACH, DOCUMENT, DRAFTS, DRESSED, FILES, INVITES, JOURNEYS, LI_BAI, PAGES, THREE, TOKYO, TWO, YAN_ZI, api } from "./bodies-samples.ts";

/**
 * 样张页：对话里不走卡片数据的那几样（/lab.html?lab=bodies，加 &theme=dark 看深色，&only=files 只看一组，
 * &open=<文件 id> 一打开就弹出那个文件的阅读器，比如 &open=md-1、csv-1、html-1、png-1、docx-1、gone-1）。
 * 宽屏上左边是 393 宽的手机，右边是 700 宽的对话流；窄屏上只有一列。
 * 文件不连后端：原件在页面里现做（Markdown、表格、网页、PDF、图片、Word…），gone-1 回 404。
 * Sofy 排的卡要后端的 /cards/runtime：先找本机后端（127.0.0.1:8795），没开再找线上。
 */
const css = `
.lab { padding: 72px 0 120px; }
.lab-hub { position: fixed; top: calc(var(--top-safe) + 6px); left: 14px; z-index: 6; display: block; width: 44px; height: 44px; }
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
.lab-bubble { width: 78%; padding: 2px 0; }
.lab-user { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; margin-left: auto; max-width: 78%; }
.lab-user-text { padding: 10px 14px; border-radius: var(--r-bubble); background: var(--ink); color: var(--canvas); font-size: 17px; line-height: 1.45; }
.lab-strip { display: flex; gap: var(--inline); flex-wrap: wrap; }
.lab-strip-file { max-width: 240px; padding: 10px calc(var(--card-pad) + var(--row)) 10px var(--row); border-radius: 16px; background: var(--panel); }
.lab-badges { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 20px; padding: 0 8px; }
.lab-badges figure { display: grid; justify-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--mute); }
.lab-paper { background: var(--canvas); border-radius: 28px; box-shadow: 0 0 0 1px var(--line); overflow: hidden; padding: var(--card-pad); }
.lab-row { display: flex; flex-wrap: wrap; gap: 8px; }
.lab-chip { font-size: 14px; padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.lab-log {
  position: fixed; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); z-index: 5;
  max-width: min(420px, calc(100vw - 32px)); padding: 10px 16px; border-radius: 20px;
  font-size: 14px; line-height: 20px; animation: fade-in 200ms both;
}
`;

type Log = (line: string) => void;

// MARK: 摆出来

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

function Item(props: { note: string; children: ReactNode }) {
  return (
    <div className="lab-item">
      <p className="lab-note">{props.note}</p>
      {props.children}
    </div>
  );
}

/** 挑完以后对话会把这排票换掉；样张里过一会儿重新摆一排，好再试。 */
function Tickets(props: { choices: Choice[]; log: Log }) {
  const [round, setRound] = useState(0);
  return (
    <TicketPicker
      key={round}
      choices={props.choices}
      onChoose={(choice) => {
        props.log(`挑了：${choice.title}`);
        window.setTimeout(() => setRound((value) => value + 1), 1400);
      }}
    />
  );
}

function Gallery(props: { only: string | null; log: Log; onOpen: (file: FileRef) => void }) {
  const { only, log } = props;
  const shows = (name: string) => only === null || only === name;
  return (
    <>
      {shows("tickets") && (
        <Section title="票根" note="几个方案挑一个带走。点一张：拿起来，飞进左上角的按钮，那儿冒一个 +1。" say="周六下午空着，三个走法你挑一个：">
          <Item note="三个方案">
            <Tickets choices={THREE} log={log} />
          </Item>
          <Item note="两个方案">
            <Tickets choices={TWO} log={log} />
          </Item>
        </Section>
      )}
      {shows("worlds") && (
        <Section title="任意门" note="占气泡的宽（78%）。" say="这周开会总插不上话的事，我想到一个地方。">
          {INVITES.map(({ note, invite }) => (
            <Item key={invite.inviteId} note={note}>
              <div className="lab-bubble">
                <DoorCard invite={invite} onOpen={() => log(`推开门：${invite.title}`)} onContinue={(worldId) => log(`接着玩：${worldId}`)} />
              </div>
            </Item>
          ))}
          <Item note="主持人的小像（26、44、64）">
            <div className="lab-badges">
              {[LI_BAI, YAN_ZI, COACH, DRESSED].map((host) => (
                <figure key={host.id}>
                  <span className="lab-row" style={{ alignItems: "flex-end" }}>
                    <HostBadge host={host} size={26} />
                    <HostBadge host={host} size={44} />
                    <HostBadge host={host} size={64} />
                  </span>
                  <figcaption>{host.name}</figcaption>
                </figure>
              ))}
            </div>
          </Item>
        </Section>
      )}
      {shows("journeys") && (
        <Section title="旅程" note="从世界回来，现实对话里留一块浅灰的。">
          {JOURNEYS.map(({ note, journey }) => (
            <Item key={journey.worldId} note={note}>
              <JourneyCard journey={journey} />
            </Item>
          ))}
        </Section>
      )}
      {shows("drafts") && (
        <Section title="写好的一段话" note="复制以后按钮写「已复制」；浏览器能分享时多一个分享。">
          {DRAFTS.map(({ note, draft }) => (
            <Item key={draft.title} note={note}>
              <div className="lab-bubble">
                <DraftCard draft={draft} onToast={log} />
              </div>
            </Item>
          ))}
        </Section>
      )}
      {shows("files") && (
        <Section title="文件" note="他发来的靠右，浅灰底，最宽 280；点了全屏读。最后一个取不到（404）。">
          <Item note="每一种文件">
            <div className="lab-user">
              {FILES.map((file) => (
                <FileTile key={file.id} file={file} api={api} />
              ))}
              <p className="lab-user-text">这几个你帮我看看</p>
            </div>
          </Item>
          <Item note="输入框上方待发的文件（FileRowLabel）：还在传的不知道类型，画通用的纸">
            <div className="lab-strip">
              <div className="lab-strip-file">
                <FileRowLabel name="IMG_2043 扫描件.pdf" kind={null} subtitle="正在上传…" />
              </div>
              <div className="lab-strip-file">
                <FileRowLabel name={FILES[5]!.name} kind={FILES[5]!.kind} subtitle={fileSubtitle(FILES[5]!)} />
              </div>
            </div>
          </Item>
          <Item note="Sofy 整理好递给他的资料：点卡或「打开」">
            <DocumentCard file={DOCUMENT} summary="按你说的节奏排的：每天一个片区，下午留空，雨天有备选。" api={api} />
          </Item>
          <Item note="阅读器（也可以在地址后面加 &open=文件 id）">
            <div className="lab-row">
              {[DOCUMENT, ...FILES].map((file) => (
                <button key={file.id} type="button" className="lab-chip pressable" onClick={() => props.onOpen(file)}>
                  {file.id}
                </button>
              ))}
            </div>
          </Item>
        </Section>
      )}
      {shows("markdown") && (
        <Section title="Markdown 排版" note="阅读器里那一栏，直接摆出来。">
          <div className="lab-paper">
            <MarkdownView source={TOKYO} />
          </div>
        </Section>
      )}
      {shows("pages") && (
        <Section title="Sofy 排的卡" note="网页按卡宽 + 40 排，再缩放到对话的宽；393 宽的手机上正好是 1。" say="明早的事我排好了。">
          {PAGES.map(({ id, note, page }) => (
            <Item key={id} note={note}>
              <PageCard
                itemId={id}
                page={page}
                api={api}
                onReply={(text) => log(`回话：${text}`)}
                onSignal={(signal, distilled) => log(`反应：${signal}${distilled ? `（带模板：${Object.keys(distilled).join("、")}）` : ""}`)}
              />
            </Item>
          ))}
        </Section>
      )}
    </>
  );
}

const SECTIONS: [string, string][] = [
  ["tickets", "票根"],
  ["worlds", "任意门"],
  ["journeys", "旅程"],
  ["drafts", "写好的"],
  ["files", "文件"],
  ["markdown", "Markdown"],
  ["pages", "排的卡"],
];

export default function Lab() {
  const params = new URLSearchParams(location.search);
  const only = params.get("only");
  const theme = params.get("theme");
  const [line, setLine] = useState<{ text: string; id: number } | null>(null);
  const [reading, setReading] = useState<FileRef | null>(() => [DOCUMENT, ...FILES].find((file) => file.id === params.get("open")) ?? null);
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

  return (
    <main className="lab">
      <style>{css}</style>
      <span className="lab-hub" data-ticket-target>
        <GlassCircle label="主控台" onClick={() => log("主控台")}>
          <Glyph name="hub" size={20} />
        </GlassCircle>
      </span>
      <div className="lab-top">
        <h1 className="display">对话里的小东西</h1>
        <p className="secondary">票根、任意门、旅程、写好的一段话、文件和阅读器、Sofy 排的卡。</p>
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
          <Gallery only={only} log={log} onOpen={setReading} />
        </div>
        <div className="lab-col lab-wide">
          <p className="lab-col-label">对话流 700</p>
          <Gallery only={only} log={log} onOpen={setReading} />
        </div>
      </div>
      {reading && <FileReaderSheet file={reading} api={api} open onClose={() => setReading(null)} />}
      {line && (
        <p className="lab-log glass" key={line.id} role="status">
          {line.text}
        </p>
      )}
    </main>
  );
}
