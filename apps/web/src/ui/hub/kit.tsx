/**
 * 主控台各页共用的几样（照 iPhone HubDesk.swift「页面的几种密度」和 ModulesView 里的行）：
 * 组名、一组行的白卡、几种高度的行、行左边 40 的字形、行尾的箭头、勾、小胶囊、搜索框、计划那一行。
 * 一页里的东西只从这里拿，不各画各的；数都在 hub.css 里。
 */
import { Children, useState, type CSSProperties, type ReactNode } from "react";
import type { CardBody } from "@sofy/protocol";
import { guessObject, guessTone, type Tone } from "@sofy/client/cards/event";
import { readCard, type Card } from "@sofy/client/cards/model";
import { goalOf } from "@sofy/client/hub/digest";
import { cardFacets, infoFigure } from "@sofy/client/hub/info";
import { isInteractive } from "@sofy/client/cards/fold";
import { t } from "../i18n.ts";
import { Glyph, type GlyphName } from "../kit/Glyph.tsx";
import { useHub } from "./context.ts";

/** 一组的名字：14 半粗灰字，和卡片里的字对齐（离页边再缩 20）；右边可以带一个墨色的「全部 5」。 */
export function HubGroupLabel(props: { text: string; trailing?: string; onTrailing?: () => void }) {
  return (
    <div className="hub-group-label">
      <h3>{props.text}</h3>
      {props.trailing ? (
        <button type="button" className="hub-group-trailing pressable" onClick={props.onTrailing}>
          {props.trailing}
        </button>
      ) : null}
    </div>
  );
}

/** 一组的名字（今天、明天、之后），下面留 12。下面直接是一行行的字、不在卡片里时不往里缩。 */
export function GroupLabel(props: { text: string; alignsWithCards?: boolean }) {
  return <h3 className={`hub-group-label solo ${props.alignsWithCards === false ? "flush" : ""}`}>{props.text}</h3>;
}

/** 行间细线从左边多远起：有字形的行从字开始（20 + 40 + 12），没有字形的从卡片内边距起。 */
export const SEPARATOR = { glyph: 72, card: 20 } as const;

/** 一组行的白卡：圆角 32，上下各留 8，行间 0.5 的细线从字的位置起。 */
export function HubListCard(props: { children: ReactNode; separatorInset?: number; className?: string }) {
  const rows = Children.toArray(props.children).filter(Boolean);
  if (rows.length === 0) return null;
  return (
    <div className={`hub-list surface ${props.className ?? ""}`} style={{ "--hub-sep": `${props.separatorInset ?? SEPARATOR.glyph}px` } as CSSProperties}>
      {rows.map((row, index) => (
        <div className="hub-list-row" key={(row as { key?: string | null }).key ?? index}>
          {row}
        </div>
      ))}
    </div>
  );
}

/** 行左边 40 的字形：黏土物件是贴纸（不垫底，认不出就不画），系统字形是墨色，技能没有物件时是类型色上的一个宋体字。 */
export type GlyphFace = { object: string } | { symbol: GlyphName } | { letter: string; tone: Tone; dimmed?: boolean };

export function HubGlyph(props: { face: GlyphFace; size?: number }) {
  const size = props.size ?? 40;
  const face = props.face;
  if ("object" in face) return <HubObject name={face.object} size={size} />;
  if ("symbol" in face) {
    return (
      <span className="hub-glyph symbol" style={{ width: size, height: size }} aria-hidden>
        <Glyph name={face.symbol} size={22} />
      </span>
    );
  }
  return (
    <span className={`hub-glyph letter tone-${face.tone} ${face.dimmed ? "dimmed" : ""}`} style={{ width: size, height: size }} aria-hidden>
      {[...face.letter][0] ?? ""}
    </span>
  );
}

/** 一件黏土物件（/cards/obj/<名字>.webp，和卡片同一套图）。图库里没有的（Sofy 现起的名字）不留空框，整个不画。 */
export function HubObject(props: { name: string; size: number; className?: string }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (missing === props.name) return <span className="hub-glyph" style={{ width: props.size, height: props.size }} aria-hidden />;
  return (
    <img
      className={`hub-glyph object ${props.className ?? ""}`}
      src={`/cards/obj/${props.name}.webp`}
      width={props.size}
      height={props.size}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => setMissing(props.name)}
    />
  );
}

/** 管理用的一行：64 高，字形、名字（15 半粗）和一行说明（14 灰），右边是状态（默认箭头）。 */
export function HubRow(props: { glyph?: GlyphFace; title: string; detail?: string | undefined; dimmed?: boolean; accessory?: ReactNode; danger?: boolean }) {
  return (
    <div className={`hub-row manage ${props.dimmed ? "dimmed" : ""}`}>
      {props.glyph ? <HubGlyph face={props.glyph} /> : null}
      <span className="hub-row-text">
        <span className={`hub-row-title ${props.danger ? "danger" : ""}`}>{props.title}</span>
        {props.detail ? <span className="hub-row-detail">{props.detail}</span> : null}
      </span>
      {props.accessory === undefined ? <HubChevron /> : props.accessory}
    </div>
  );
}

/** 浏览用的紧凑行：48 高，一行字（15 中粗），右边一个灰字；给了时间就在左边一栏写宋体时间。 */
export function HubCompactRow(props: { text: string; time?: string | undefined; end?: ReactNode }) {
  return (
    <div className="hub-row compact">
      {props.time !== undefined ? <span className="hub-row-time">{props.time}</span> : null}
      <span className="hub-row-line">{props.text}</span>
      {props.end !== undefined ? <span className="hub-row-end">{props.end}</span> : null}
    </div>
  );
}

/** 往里走的一行：52 高，没有字形，字 15 中粗，右边一个灰字和箭头（「添加插件」「全部 12 条」）。 */
export function HubMoreRow(props: { title: string; detail?: string | undefined; onClick: () => void }) {
  return (
    <button type="button" className="hub-row more pressable" onClick={props.onClick}>
      <span className="hub-row-line">{props.title}</span>
      {props.detail ? <span className="hub-row-end">{props.detail}</span> : null}
      <HubChevron />
    </button>
  );
}

/** 行尾的箭头。这一行点不开时不画：箭头是承诺，点了要有东西。 */
export function HubChevron() {
  return (
    <svg className="hub-chevron" width="14" height="14" viewBox="0 0 24 24" aria-hidden>
      <path d="M9 5.6l6.4 6.4L9 18.4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 行尾的「连上了」：24 的墨色圆，白勾。 */
export function HubCheck() {
  return (
    <span className="hub-check" role="img" aria-label={t("hub.kit.connected")}>
      <Glyph name="check" size={14} />
    </span>
  );
}

/** 行尾的小胶囊按钮：32 高，墨色实底（「授权」「连接」），soft 是浅底。 */
export function HubChip(props: { title: string; soft?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className={`hub-chip pressable ${props.soft ? "soft" : ""}`}
      disabled={props.disabled}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick();
      }}
    >
      {props.title}
    </button>
  );
}

/** 开关：和系统的一样，墨色是开着。 */
export function HubSwitch(props: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={props.on}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={(event) => {
        event.stopPropagation();
        props.onChange(!props.on);
      }}
    />
  );
}

/** 搜索框：44 高，浅底胶囊，有字时右边一个清掉。 */
export function HubSearchField(props: { prompt: string; text: string; onChange: (text: string) => void }) {
  return (
    <label className="hub-search">
      <Glyph name="search" size={17} />
      <input type="search" value={props.text} placeholder={props.prompt} aria-label={props.prompt} onChange={(event) => props.onChange(event.target.value)} />
      {props.text ? (
        <button type="button" className="hub-search-clear" aria-label={t("hub.kit.clear")} onClick={() => props.onChange("")}>
          <Glyph name="close" size={12} />
        </button>
      ) : null}
    </label>
  );
}

/**
 * 主控台上的一件东西（一行、一块）：卡上还有名字以外的东西，点开推进整张卡的详情；只有名字的只是摆着，不给按下去的样子，
 * 行尾也不画箭头。没有卡（来自提醒）的也只是摆着。
 */
export function DeskOpenable(props: { card?: CardBody | undefined; itemId?: string | undefined; children: ReactNode; className?: string }) {
  const hub = useHub();
  const card = props.card;
  // 有详情报告的、有折掉内容的才点得开，判断只在 isInteractive 一处（和 iPhone CardDetail.interactive 一样）。
  const opens = card !== undefined && isInteractive(readCard(card), "summary");
  if (!card || !opens) return <div className={`hub-openable still ${props.className ?? ""}`}>{props.children}</div>;
  return (
    <button type="button" className={`hub-openable pressable ${props.className ?? ""}`} onClick={() => hub.openCard(card, props.itemId)}>
      {props.children}
    </button>
  );
}

/** 近期里能点开的一行：名字一两行、一行灰字，左边可以有一件物件，右边箭头。 */
export function NowCardRow(props: { title: string; detail?: string | undefined; object?: string | undefined; showsChevron?: boolean }) {
  return (
    <div className="hub-row now">
      {props.object ? <HubObject name={props.object} size={40} /> : null}
      <span className="hub-row-text">
        <span className="hub-row-title two-lines">{props.title}</span>
        {props.detail ? <span className="hub-row-detail">{props.detail}</span> : null}
      </span>
      {props.showsChevron === false ? null : <HubChevron />}
    </div>
  );
}

/**
 * 一个计划一行：报出的信息有终点、走了几成，就在名字和灰字下面画一条轨道，「现在」那一点是这件事的类型色；
 * 只有一句话的就是普通的 64 行。替别人追的事，人名不拿来猜物件（「小雨」不是要带伞）。
 */
export function PlanRow(props: { card: CardBody }) {
  const card = readCard(props.card);
  const facets = cardFacets(card);
  const who = goalOf(card)?.who;
  const words = (text: string) => (who ? text.replaceAll(who, "") : text);
  const object = guessObject(words(card.title)) ?? guessObject(words(card.detail ?? "")) ?? "checklist";
  const detail = planProgress(card);
  if (infoFigure(facets) === "track" && facets.progress !== undefined) {
    return (
      <div className="hub-row plan">
        <HubGlyph face={{ object }} />
        <span className="hub-row-text">
          <span className="hub-row-title">{card.title}</span>
          {detail ? <span className="hub-row-detail">{detail}</span> : null}
          <TrackLine progress={facets.progress} tone={facets.tone} />
        </span>
        <HubChevron />
      </div>
    );
  }
  return <HubRow glyph={{ object }} title={card.title} detail={detail} />;
}

/** 轨道：一条浅墨的细条，走过的部分深一档，「现在」是一个点，用这件事的类型色。 */
export function TrackLine(props: { progress: number; tone?: Tone }) {
  const share = Math.min(Math.max(props.progress, 0), 1);
  return (
    <span className={`hub-track tone-${props.tone ?? "life"}`} style={{ "--share": share } as CSSProperties} role="img" aria-label={t("hub.kit.elapsed", { percent: Math.round(share * 100) })}>
      <span className="hub-track-done" />
      <span className="hub-track-dot" />
    </span>
  );
}

/**
 * 计划那一行的灰字：还剩几天、约好的下一次是哪天；都没有就写现在到哪，再没有用卡上的详情。
 * 下一次要做什么不写进这一行，一行放不下，点开卡里有。每种搭配是一整句，不拼。
 */
export function planProgress(card: Card): string | undefined {
  const goal = goalOf(card);
  if (goal) {
    const days = goal.daysLeft;
    const when = goal.next?.when;
    const level = goal.level;
    if (days !== undefined && when) return t("hub.plan.daysNext", { days, when });
    if (days !== undefined && level) return t("hub.plan.daysLevel", { days, level });
    if (days !== undefined) return t("hub.plan.days", { days });
    if (when) return t("hub.plan.next", { when });
    if (level) return level;
  }
  return card.detail;
}

/** 卡片标题里猜它是哪一类：配色、水印都按它（和 iPhone 的 TaskTone.guess 同一张表）。 */
export function toneOf(text: string): Tone {
  return guessTone(text);
}

/** 空态下面的一个按钮：跟 Sofy 说的给 prompt（收起主控台、开头写进输入框，不替他发），在主控台里往里走的给 run。 */
export interface EmptyAction {
  title: string;
  primary?: boolean;
  prompt?: string;
  run?: () => void;
}

/**
 * 主控台一页空着时的样子（照 iPhone HubEmptyStates.swift）。新用户第一次点开一页只想知道三件事，按这个顺序回答：
 * 这页替我做什么（宋体一句），以后这里长什么样（216 高的一小幅样例，用这页真会出现的卡和行拼，贴纸用 StageSticker），
 * 现在做哪一步能让它不空（一两个按钮）。灰字只讲怎么填进来，不把大字再说一遍。
 */
export function HubEmptyState(props: { headline: string; line: string; actions?: EmptyAction[]; sample?: ReactNode }) {
  const hub = useHub();
  const actions = props.actions ?? [];
  return (
    <div className="hub-empty">
      <div className="hub-empty-stage" aria-hidden>
        {props.sample}
      </div>
      <h3 className="hub-empty-headline">{props.headline}</h3>
      <p className="hub-empty-line">{props.line}</p>
      {actions.length > 0 ? (
        <div className="hub-empty-actions">
          {actions.map((action) => (
            <button
              key={action.title}
              type="button"
              className={`capsule wide pressable ${action.primary ? "ink" : "soft"}`}
              onClick={() => (action.prompt !== undefined ? hub.startWith(action.prompt) : action.run?.())}
            >
              {action.title}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 空态样例里的一张贴纸：按顺序落下来（order 决定先后），之后轻轻浮动；点一下晃两下。x、y 是离样例中心多远。
 * 减少动态效果时只摆着。
 */
export function StageSticker(props: { order: number; angle: number; x?: number; y?: number; children: ReactNode }) {
  const [pokes, setPokes] = useState(0);
  return (
    <span
      className="hub-sticker"
      style={{ "--x": `${props.x ?? 0}px`, "--y": `${props.y ?? 0}px`, "--angle": `${props.angle}deg`, "--order": props.order } as CSSProperties}
      onClick={() => setPokes((count) => count + 1)}
    >
      <span key={pokes} className={`hub-sticker-body ${pokes > 0 ? "poked" : ""}`}>
        {props.children}
      </span>
    </span>
  );
}
