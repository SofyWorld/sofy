/**
 * Sofy 的卡片（AUI），照 iPhone 的 AUICardView 画。
 * 卡片只有两种：图卡（问一个问题，画一张图回答，图里只有一个主角）和事卡（到点要做的一件事，铺任务色）。
 * 模型照旧发标题、详情、内容块和按钮，这里按内容块读出该画哪种卡、哪张图，数据格式不变。
 * 卡片是预览：每种内容在卡片上有上限，多出来的折起来；点了以后做什么只问一处（fold.ts 的 tapOf）：
 * 卡面就是全部的不能点；有折掉的在原地接着往下长；只露名字的方块在原地长成整张卡；主控台的一行点开是一页详情。
 *
 * 后端排好卡面的卡（card.face）在哪儿都画同一张卡面（ComposedCard，和 iPhone 一个样）：
 * 对话里卡面没放下的接在下面，详情页顶上还是那张卡面、下面接没放下的。按住完成的事卡和没有卡面的老卡照旧画。
 */
import type { CardAction, CardBody } from "@sofy/protocol";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { locale, t } from "../i18n.ts";
import { CardActions, CardButton } from "./actions.tsx";
import { cardAnatomy, type Anatomy, type ChartModel, type KeyFigure } from "@sofy/client/cards/anatomy";
import { CardBlocks, FoldRow, KeyFigureView } from "./blocks.tsx";
import "./cards.css";
import { CardThumbnail, ChartView } from "./charts.tsx";
import { ComposedCard } from "./ComposedCard.tsx";
import { ReportView, useCardReport } from "./report.tsx";
import { CardContinuation, EventCardView, faceText } from "./event-card.tsx";
import { eventCore, isCompletion, type EventCore } from "@sofy/client/cards/event";
import { beyondFace, chatFace, faceAssets, type FaceLayout } from "@sofy/client/cards/face";
import { eventNotes, extraBlocks, foldScale, hasMore, isInteractive, showsFoldHint, tapOf, type Tap } from "@sofy/client/cards/fold";
import { Chevron, Magnifier } from "./icons.tsx";
import { readCard, searchBlocks, type Card } from "@sofy/client/cards/model";
import { isFolded, isFromControl, isSelecting, useMorph, useNow, useWidthOf, type Context, type Handlers } from "./primitives.tsx";
import { updatedAt } from "@sofy/client/cards/time";
import { anatomyLabels, eyebrowText, foldLabels, updatedText } from "./words.ts";

export { CardButton, ChartView, type ChartModel };

/** 外面接卡片按钮的回调：回话当作他说了那句话；加日历、打开世界、打开链接交给外面。 */
export interface CardCallbacks {
  /** 当作他说了这句话（按钮的 value，没有就是按钮上的字；「就读《…》」；按住完成的那个键）。 */
  onReply?: (text: string) => void;
  /**
   * calendar（把卡上的 event 加进日历）、world（打开 value 指的世界）、open（打开 value 里的链接）。
   * 没给时 open 在新标签页打开。加日历时返回 true（或 Promise 给 true），卡上就地写「已加进日历」；服务端回显 event.added 也一样。
   */
  onAction?: (action: CardAction, card: CardBody) => void | boolean | Promise<boolean | void>;
}

export interface CardViewProps extends CardCallbacks {
  card: CardBody;
  /** chat：对话里（默认）；hub：主控台上，卡底下多一行什么时候更新的。 */
  context?: "chat" | "hub";
}

function useHandlers(body: CardBody, callbacks: CardCallbacks): Handlers {
  const { onReply, onAction } = callbacks;
  return useMemo<Handlers>(
    () => ({
      reply: (text: string) => onReply?.(text),
      action: (action) => {
        if (onAction) return onAction(action.wire, body);
        if (action.verb === "open" && action.value) window.open(action.value, "_blank", "noopener,noreferrer");
        return undefined;
      },
    }),
    [body, onReply, onAction],
  );
}

/** 按卡片数据画一张卡：事卡或者图卡；方块只露名字，有内容才能点，点了在原地长成整张卡。 */
export function CardView(props: CardViewProps) {
  const card = useMemo(() => readCard(props.card), [props.card]);
  const handlers = useHandlers(props.card, props);
  return <AUICard card={card} context={props.context === "hub" ? "shelf" : "chat"} handlers={handlers} />;
}

function AUICard(props: { card: Card; context: Context; handlers: Handlers }) {
  const { card, context, handlers } = props;
  const [unfolded, setUnfolded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useMorph(box, unfolded);
  const core = useMemo(() => eventCore(card), [card]);
  const folded = isFolded(context);
  let content: ReactNode;
  if (card.size === "tile" && folded && !unfolded) {
    content = <TileView card={card} core={core} onOpen={hasMore(card, "summary") ? () => setUnfolded(true) : undefined} />;
  } else if (card.face && !holdsToComplete(card, core)) {
    content = <FaceCard card={card} face={card.face} context={context} handlers={handlers} />;
  } else if (core) {
    // 事卡的卡面是色场，不往里塞；卡面没画的（时间行、地点、说明）接在下面一块里。
    const extra = folded ? extraBlocks(card, "card", foldLabels) : [];
    content = (
      <div className="sc-stack">
        <EventCardView card={card} core={core} context={context} handlers={handlers} />
        {extra.length > 0 && <CardContinuation blocks={extra} handlers={handlers} />}
      </div>
    );
  } else {
    content = <GraphCard card={card} context={context} handlers={handlers} />;
  }
  return (
    <div ref={box} className={`sc-view ${unfolded ? "sc-unfolded" : ""}`}>
      {content}
    </div>
  );
}

/** 按住完成的事卡：键帽要按住，卡面照原样画事卡，不换成排好的卡面。 */
function holdsToComplete(card: Card, core: EventCore | null): boolean {
  return core !== null && card.actions.some((action) => action.verb === "reply" && isCompletion(action.title));
}

/**
 * 排好卡面的卡：对话里方块撑宽、黑卡换白纸、不划马克笔（chatFace）；按钮在最下面。
 * 点开有东西的卡（详情报告，或者卡面没放下的块）：对话里右下角一个只有 › 的胶囊，主控台里不标；真截了才淡出。点了推进一整页详情
 * 主控台里点卡推进详情页，见 hub/kit.tsx 的 DeskOpenable。
 */
function FaceCard(props: { card: Card; face: FaceLayout; context: Context; handlers: Handlers }) {
  const { card, handlers } = props;
  const face = props.context === "chat" ? chatFace(props.face) : props.face;
  const [detail, setDetail] = useState(false);
  const opens = hasReport(card) || beyondFace(card.title, card.detail, card.blocks, face, eventNotes(card, foldLabels)).length > 0;
  return (
    <div className="sc-stack">
      {opens ? (
        <button type="button" className="sc-face-button pressable" aria-haspopup="dialog" onClick={() => setDetail(true)}>
          <ComposedCard face={face} images={faceAssets(face, card.layout)} at={card.at} opens placement={props.context === "chat" ? "single" : "spread"} />
        </button>
      ) : (
        <ComposedCard face={face} images={faceAssets(face, card.layout)} at={card.at} />
      )}
      {card.actions.length > 0 && <CardActions card={card} handlers={handlers} />}
      {opens ? (
        <CardDetailPage
          card={card.body}
          open={detail}
          onClose={() => setDetail(false)}
          onReply={(text) => {
            setDetail(false);
            handlers.reply(text);
          }}
          onAction={(wire) => {
            const action = card.actions.find((candidate) => candidate.wire === wire);
            return action ? (handlers.action(action) as boolean | void) : undefined;
          }}
        />
      ) : null}
    </div>
  );
}

/** 点开有一篇详情报告：后端按卡的用途定（外面的事、替他挑、留着看的有；到点要做的事、他自己的数、在追的事没有）。 */
function hasReport(card: Card): boolean {
  return card.report;
}

/** 详情页卡面下面那一块：这张卡的报告；还没要到、写不成的时候，退回卡上没画进卡面的内容块。 */
function FaceDetailBody(props: { card: Card; face: FaceLayout; handlers: Handlers }) {
  const { card, face, handlers } = props;
  const reading = useCardReport(hasReport(card) ? card.key : undefined);
  const report = reading?.report;
  if (report && !report.error) return <ReportView report={report} />;
  // 外面接了报告、刚要还没回：先画一行「正在写」，不闪一下内容块又换掉。
  if (reading && !report && card.key) return <ReportView report={{ type: "card_report", key: card.key, markdown: "", sources: [], done: false }} />;
  return (
    <div className="sc-page-blocks">
      <CardBlocks blocks={beyondFace(card.title, card.detail, card.blocks, face, eventNotes(card, foldLabels))} folded={false} handlers={handlers} onMore={() => {}} />
    </div>
  );
}

// MARK: 骨架

/** 骨架里的一块内容：画布（铺满，只留卡片的 12），或者字（再往里缩 8，离卡边 20）；首尾是不是自带上下 12 的行。 */
export interface ShellItem {
  key: string;
  node: ReactNode;
  canvas?: boolean;
  /** 这一块的首尾是自带上下 12 的行（列表、时间行、事实、步骤、「还有 N 件」）：贴着卡边时把多出来的让给卡片内边距。 */
  padded?: boolean;
}

/**
 * 所有卡片共用的骨架，五个区顺序固定、每个都可以没有：眉 → 标题（宋体 20，最多两行）→ 关键数字 → 画布和内容 → 说明 → 脚（最多两个胶囊）。
 * 卡片四边留 12，画布贴着这 12 铺满、圆角 20；字再往里缩，离卡边 20。区与区之间 12，眉到标题 8。
 */
export function CardShell(props: {
  ref?: Ref<HTMLElement>;
  eyebrow?: string | undefined;
  title?: string | undefined;
  detail?: string | undefined;
  keyFigure?: KeyFigure | null | undefined;
  context?: Context;
  /** 说明：一行灰字（主控台上什么时候更新的）。 */
  meta?: string | undefined;
  items?: ShellItem[];
  actions?: ReactNode;
  tappable?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const context = props.context ?? "chat";
  const folded = isFolded(context);
  const items = props.items ?? [];
  const hasHeader = Boolean(props.eyebrow || props.title || props.detail || props.keyFigure);
  const first = items[0];
  const last = items[items.length - 1];
  // 某个区没有时，这个区连同它上面的间距一起不占地方。自带 12 的行贴着卡边：12 + 12 − 4 = 20。
  const trimsTop = !hasHeader && Boolean(first?.padded);
  const endsWithBody = !props.meta && !props.actions;
  const trimsBottom = endsWithBody && Boolean(last?.padded);
  // 字贴着卡边时再缩 8，凑够 20；画布贴边时就是 12。
  const top = hasHeader ? 8 : !first || first.canvas || trimsTop ? 0 : 8;
  const bottom = endsWithBody ? (!last || last.canvas || trimsBottom ? 0 : 8) : 8;
  return (
    <article
      ref={props.ref}
      className={`sc-card sc-shell surface ${props.tappable ? "sc-tappable" : ""}`}
      style={{ paddingTop: 12 + top, paddingBottom: 12 + bottom }}
      onClick={props.onClick}
    >
      {hasHeader && (
        <header className="sc-head sc-inset">
          {props.eyebrow && <p className="sc-eyebrow">{props.eyebrow}</p>}
          {props.title && (
            <h3 className={`sc-title ${context === "detail" ? "page" : ""} ${folded ? "sc-clamp-2" : ""}`} style={props.eyebrow ? { marginTop: 8 } : undefined}>
              {props.title}
            </h3>
          )}
          {props.detail && <p className={`sc-detail ${folded ? "sc-clamp-2" : ""}`}>{props.detail}</p>}
          {props.keyFigure && <KeyFigureView figure={props.keyFigure} className={props.title || props.detail ? "sc-key-after" : "sc-key-first"} />}
        </header>
      )}
      {items.length > 0 && (
        <div className={`sc-body ${trimsTop ? "trim-top" : ""} ${trimsBottom ? "trim-bottom" : ""}`}>
          {items.map((item) => (
            <div key={item.key} className={item.canvas ? "sc-canvas" : "sc-inset"}>
              {item.node}
            </div>
          ))}
        </div>
      )}
      {props.meta && <p className="sc-meta sc-inset">{props.meta}</p>}
      {props.actions && <div className="sc-foot sc-inset">{props.actions}</div>}
    </article>
  );
}

// MARK: 图卡

function GraphCard(props: { card: Card; context: Context; handlers: Handlers }) {
  const { card, context, handlers } = props;
  const anatomy = useMemo(() => cardAnatomy(card, anatomyLabels), [card]);
  const [expanded, setExpanded] = useState(false);
  const article = useRef<HTMLElement>(null);
  useMorph(article, expanded);
  // 卡比手机上宽时，同样几行放得下的字多：折不折按卡的宽度估。
  const scale = foldScale(useWidthOf(article, 353));
  const now = useNow(60_000);
  const inFeed = isFolded(context);
  const folded = inFeed && !expanded;
  const tap: Tap = inFeed ? tapOf(card, "card", scale) : { kind: "none" };
  // 已经展开了，点卡就没有新东西了（收起在底下那一行）。
  const tappable = tap.kind === "perform" || (tap.kind === "more" && !expanded);
  const expand = () => setExpanded(true);
  // 主控台上写这张卡什么时候更新的。
  const meta = context === "shelf" && card.updatedAt ? updatedText(updatedAt(card.updatedAt, now, locale)) : undefined;

  const items: ShellItem[] = [];
  if (anatomy.chart) items.push({ key: "chart", canvas: true, node: <ChartView model={anatomy.chart} folded={folded} onMore={expand} /> });
  if ((folded ? anatomy.textBlocks.slice(0, 3) : anatomy.textBlocks).length > 0) {
    items.push({ key: "blocks", padded: true, node: <CardBlocks blocks={anatomy.textBlocks} folded={folded} handlers={handlers} onMore={expand} scale={scale} /> });
  }
  // 折掉了东西、卡面上却没有「还有 N 件」那样的提示：补一行。展开以后是「收起」。
  if (inFeed && hasMore(card, "card", scale) && (expanded || !showsFoldHint(card, scale))) {
    items.push({ key: "fold", padded: true, node: <FoldRow open={expanded} onClick={() => setExpanded((open) => !open)} /> });
  }

  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (!tappable || isFromControl(event.target, event.currentTarget) || isSelecting()) return;
    if (tap.kind === "more") expand();
    else if (tap.kind === "perform") handlers.action(tap.action);
  };

  return (
    <CardShell
      ref={article}
      eyebrow={anatomy.eyebrow ? eyebrowText(anatomy.eyebrow) : undefined}
      title={card.title}
      detail={card.detail}
      keyFigure={anatomy.key}
      context={context}
      meta={meta}
      items={items}
      actions={card.actions.length > 0 ? <CardActions card={card} handlers={handlers} /> : undefined}
      tappable={tappable}
      onClick={onClick}
    />
  );
}

// MARK: 方块和一行

/** 对话里的小卡：只有名字和一行灰字，一屏宽、高度贴着字；左边 40 的缩略图，右边宋体名字和一行详情。 */
function TileView(props: { card: Card; core: EventCore | null; onOpen: (() => void) | undefined }) {
  const { card } = props;
  const anatomy = useMemo(() => cardAnatomy(card, anatomyLabels), [card]);
  const inner = (
    <>
      <CardThumbnail card={card} core={props.core} anatomy={anatomy} size={40} />
      <span className="sc-tile-text">
        <span className="sc-tile-name sc-clamp-2">{card.title}</span>
        {card.detail !== undefined && <span className="sc-sub sc-ellipsis">{card.detail}</span>}
      </span>
    </>
  );
  return props.onOpen ? (
    <button type="button" className="sc-tile surface pressable sc-tappable" onClick={props.onOpen}>
      {inner}
    </button>
  ) : (
    <div className="sc-tile surface">{inner}</div>
  );
}

/** 一行的灰字：事卡写「今晚  19:30」，图卡写详情，没有详情写眉。 */
function rowSubtitle(card: Card, core: EventCore | null, anatomy: Anatomy, now: Date): string | undefined {
  if (core) {
    const face = faceText(core, now);
    const time = face.unit ? t("card.event.timeWithUnit", { time: face.time, unit: face.unit }) : face.time;
    // 「今晚  19:30」中间两个空格：网页会把连着的空格并成一个，换成不并的空格。
    return t("card.event.subtitle", { kicker: face.kicker, time }).replace(/ {2,}/g, (run) => "\u00a0".repeat(run.length));
  }
  return card.detail ?? (anatomy.eyebrow ? eyebrowText(anatomy.eyebrow) : undefined);
}

/**
 * 近期里折起来的一张卡：一行，左边 56 的缩略图，右边名字和一行灰字。卡上只有名字和这行灰字、没东西可看的，就是一行字：不给箭头、不能点。
 * 点开是一页详情（没给 onOpen 时自己弹，给了交给外面推进）。
 */
export function CollapsedCardRow(props: CardCallbacks & { card: CardBody; onOpen?: (card: CardBody) => void }) {
  const card = useMemo(() => readCard(props.card), [props.card]);
  const core = useMemo(() => eventCore(card), [card]);
  const anatomy = useMemo(() => cardAnatomy(card, anatomyLabels), [card]);
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const opens = isInteractive(card, "summary");
  const subtitle = rowSubtitle(card, core, anatomy, now);
  return (
    <>
      <button
        type="button"
        className={`sc-crow ${opens ? "pressable sc-tappable" : ""}`}
        disabled={!opens}
        onClick={() => (props.onOpen ? props.onOpen(props.card) : setOpen(true))}
      >
        <CardThumbnail card={card} core={core} anatomy={anatomy} />
        <span className="sc-crow-text">
          <span className="sc-crow-name sc-ellipsis">{card.title}</span>
          {subtitle !== undefined && <span className="sc-sub sc-ellipsis">{subtitle}</span>}
        </span>
        {opens && <Chevron direction="right" className="sc-crow-chevron" />}
      </button>
      {!props.onOpen && (
        <CardDetailPage card={props.card} open={open} onClose={() => setOpen(false)} onReply={props.onReply} onAction={props.onAction} />
      )}
    </>
  );
}

/** 近期里折起来的一组卡：一张底板，一行一张，行间细线（让开缩略图）。 */
export function CollapsedCards(props: CardCallbacks & { cards: CardBody[]; onOpen?: (card: CardBody) => void }) {
  return (
    <CardShell
      items={[
        {
          key: "rows",
          padded: true,
          node: (
            <div className="sc-crows">
              {props.cards.map((card, index) => (
                <div className="sc-crow-item" key={card.key ?? index}>
                  <CollapsedCardRow card={card} onReply={props.onReply} onAction={props.onAction} onOpen={props.onOpen} />
                </div>
              ))}
            </div>
          ),
        },
      ]}
    />
  );
}

// MARK: 详情页

/**
 * 详情页：一行、一块点开后的那一页。大标题，所有内容不折叠，图画大一号；列表超过 12 条时顶上加搜索框。
 * 事卡是同一张卡放大（色场高 240），卡面没画的地点、备注、时间行接在下面一块里，直接展开。
 */
export function CardDetail(props: CardCallbacks & { card: CardBody }) {
  const card = useMemo(() => readCard(props.card), [props.card]);
  const handlers = useHandlers(props.card, props);
  const core = useMemo(() => eventCore(card), [card]);
  if (card.face && !holdsToComplete(card, core)) {
    // 顶上还是外面那张卡面，点进来不变样；下面只接卡面没放下的。
    const face = card.face;
    return (
      <div className="sc-page">
        <div className="sc-stack">
          <ComposedCard face={face} images={faceAssets(face, card.layout)} at={card.at} />
          <FaceDetailBody card={card} face={face} handlers={handlers} />
          {card.actions.length > 0 && (
            <div className="sc-page-actions">
              <CardActions card={card} handlers={handlers} />
            </div>
          )}
        </div>
      </div>
    );
  }
  if (core) {
    const extra = extraBlocks(card, "card", foldLabels);
    return (
      <div className="sc-page">
        <div className="sc-stack">
          <EventCardView card={card} core={core} context="detail" handlers={handlers} />
          {extra.length > 0 && <CardContinuation blocks={extra} handlers={handlers} open />}
        </div>
      </div>
    );
  }
  return <GraphDetail card={card} handlers={handlers} />;
}

function GraphDetail(props: { card: Card; handlers: Handlers }) {
  const { card, handlers } = props;
  const anatomy = useMemo(() => cardAnatomy(card, anatomyLabels), [card]);
  const [query, setQuery] = useState("");
  const searchable = card.blocks.some((block) => block.type === "list" && block.items.length > 12);
  const blocks = searchBlocks(anatomy.textBlocks, query, locale);
  return (
    <div className="sc-page">
      <div className="sc-page-head">
        {anatomy.eyebrow && <p className="sc-eyebrow">{eyebrowText(anatomy.eyebrow)}</p>}
        <h2 className="sc-title page">{card.title}</h2>
        {card.detail !== undefined && <p className="sc-detail">{card.detail}</p>}
        {anatomy.key && <KeyFigureView figure={anatomy.key} className="sc-key-after" />}
      </div>
      {anatomy.chart && (
        <div className="sc-page-chart">
          <ChartView model={anatomy.chart} folded={false} />
        </div>
      )}
      {searchable && (
        <label className="sc-search glass">
          <Magnifier />
          <input type="search" value={query} placeholder={t("card.search")} onChange={(event) => setQuery(event.target.value)} />
        </label>
      )}
      <div className="sc-page-blocks">
        <CardBlocks blocks={blocks} folded={false} handlers={handlers} onMore={() => {}} />
      </div>
      {card.actions.length > 0 && (
        <div className="sc-page-actions">
          <CardActions card={card} handlers={handlers} />
        </div>
      )}
    </div>
  );
}

/** 详情页弹在最上面：手机上从下面升起来一整页，宽屏上是屏幕中间的一张。点外面、按 Esc、点右上角收起；打开时焦点挪进来，关上还回去。 */
/**
 * 卡片详情是一整页（照 iPhone 推进的二级页面）：盖满窗口，从右边滑进来，左上角返回；浏览器的后退、Esc 也是返回。
 * 打开时往历史里记一笔，后退就关；从页里回话、做事关掉的，把那一笔退掉，不留一个空的后退。
 */
export function CardDetailPage(props: CardCallbacks & { card: CardBody; open: boolean; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const { open, onClose } = props;
  // 外面每次重画都可能给一个新的 onClose：存起来用，不为它重新挪焦点。
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus();
    let popped = false;
    history.pushState({ sofyCard: true }, "");
    const onPop = () => {
      popped = true;
      close.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") history.back();
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (!popped && (history.state as { sofyCard?: boolean } | null)?.sofyCard) history.back();
      before?.focus();
    };
  }, [open]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div ref={panel} className="sc-detail-page" role="dialog" aria-modal="true" aria-label={props.card.title} tabIndex={-1}>
        <div className="sc-sheet-bar">
          <button type="button" className="sc-detail-back glass pressable" aria-label={t("common.back")} title={t("common.back")} onClick={() => history.back()}>
            <Chevron direction="left" />
          </button>
        </div>
        <CardDetail card={props.card} onReply={props.onReply} onAction={props.onAction} />
    </div>,
    document.body,
  );
}
