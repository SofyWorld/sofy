import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { bodyBlocks, clayOf, faceAside, hasCornerSticker, hasVisual, isCentered, isQuoted, isWide, objectBeside, pictureIndex, type FaceAsset, type FaceBlock, type FaceItem, type FaceLayout, type FaceSide } from "@sofy/client/cards/face";
import { t } from "../i18n.ts";
import { ClayObject } from "../kit/kit.tsx";
import "./composed.css";
import { CodeImage, FaceImage, FaceMark, NarrowChange, Numeral, SideBadge, Stickers, WeatherStrip, faceWhenText } from "./ComposedParts.tsx";

/**
 * 一张卡的卡面（照 iPhone apps/apple/Sofy/Home/ComposedCard.swift）：后端排好的排版描述（@sofy/client/cards/face），
 * 一个渲染器到哪都用：近期一期、对话、详情页顶上。底子归这里：字体、字号层级、白边、颜色值；描述里只有放哪样、写什么。
 * 字号就四档：顶上一行小灰字、主体（唯一的大字，唯一用类型色的）、宋体标题（横卡 17、方块卡 15）、其余 14。
 * 纸只有五种类型色和黑白；卡面上的字颜色写死成浅色模式的（纸永远是白纸、色场或黑卡，不跟着深色模式翻）。
 */
export interface ComposedCardProps {
  face: FaceLayout;
  /** 这张卡面用的图（faceAssets），image 积木按序号取。 */
  images: FaceAsset[];
  /** 这件事的时间（卡的 at）：when 积木、票根下面一行现场按它写。 */
  at?: Date | undefined;
  now?: Date;
  /** 点开有更多（详情页）：内容太长的在一个高度截住，真被截了才淡出（照 iPhone）。 */
  opens?: boolean | undefined;
  /**
   * 成片陈列（近期一期、长期）还是单张出现（对话里），卡自己按它决定标不标能点：
   * 成片陈列整张卡就是入口，不标，靠按压手感；单张出现能点的右下角一个胶囊，里面只有 ›。
   */
  placement?: "spread" | "single" | undefined;
  /** 详情里的一块图（card-report 的 plate）：同一套积木，只是条目不截、说明能折行，详情里要看全。 */
  full?: boolean | undefined;
}

export function ComposedCard(props: ComposedCardProps) {
  const { face, images } = props;
  const now = props.now ?? new Date();
  const wide = isWide(face);
  const src = (index: number | undefined) => (index !== undefined ? images[index]?.src : undefined);
  const hero = src(pictureIndex(face, "hero"));
  // 真被截了才淡出：内容比截住的高度高（图晚到撑高了也要重算，所以连里面的块一起看）。
  const main = useRef<HTMLDivElement>(null);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const el = main.current;
    if (!props.opens || !el) {
      setTruncated(false);
      return;
    }
    const check = () => setTruncated(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [props.opens, face]);
  const thumb = src(pictureIndex(face, "thumb"));
  const when = props.at ? faceWhenText(props.at, now) : undefined;
  const blocks = bodyBlocks(face, when);
  const corner = hasCornerSticker(face);
  const quoted = isQuoted(face);
  const centered = isCentered(face);
  const visual = hasVisual(face, hero !== undefined);
  const onField = face.paper !== "white";
  const lead = face.lead === true;
  /** 大字的档：一期的主角最大，别的卡小一档。 */
  const big = (wideSize: number, squareSize: number) => (wide ? wideSize : squareSize) * (lead ? 1 : 0.78);
  const titleSize = wide ? 17 : 15;
  const picture = hero !== undefined || thumb !== undefined;
  const aside = faceAside(face, blocks, picture);
  const beside = aside ? undefined : objectBeside(face, blocks, picture);
  const clay = clayOf(face);

  /** 右上角贴着票根、印章、圆章时，卡上第一行让开贴纸。 */
  const clearance = (index: number): CSSProperties | undefined => (index === 0 && corner ? { paddingRight: wide ? 86 : 52 } : undefined);

  const itemPicture = (item: FaceItem, index: number) => {
    const image = src(item.image);
    return image ? <FaceImage src={image} className={`cf-item-pic ${index % 2 === 0 ? "tilt-l" : "tilt-r"}`} /> : null;
  };

  /** 清单、步骤的一条：卡面上名字和说明一行；详情里的图说明另起一行、能折行（.cf.full）。 */
  const itemText = (item: FaceItem) => (
    <span className="cf-item-text">
      <span className="cf-item-label">{item.label ?? ""}</span>
      {item.note ? <span className="cf-item-note">{item.note}</span> : null}
    </span>
  );

  const sideBadge = (side: FaceSide | undefined) => (
    <span className="cf-side">
      <SideBadge name={side?.name ?? ""} logo={src(side?.image)} size={60} />
      {side?.num ? <span className="cf-side-num">{side.num}</span> : null}
    </span>
  );

  const renderBlock = (block: FaceBlock, key: number, style?: CSSProperties): ReactNode => {
    switch (block.type) {
      case "image": {
        const image = src(block.image);
        return image && (block.role === "logo" || block.role === "icon") ? (
          <span key={key} style={style}>
            <FaceMark src={image} icon={block.role === "icon"} size={44} />
          </span>
        ) : null;
      }
      case "when":
        return when ? (
          <p key={key} className="cf-eyebrow" style={style}>
            {when}
          </p>
        ) : null;
      case "eyebrow": {
        if (!block.text) return null;
        const image = src(block.image);
        return image ? (
          <div key={key} className="cf-eyebrow-row" style={style}>
            <FaceMark src={image} icon={block.role === "icon"} size={36} />
            <p className="cf-eyebrow">{block.text}</p>
          </div>
        ) : (
          <p key={key} className="cf-eyebrow" style={style}>
            {block.text}
          </p>
        );
      }
      case "display":
        if (!block.text) return null;
        return block.face === "serif" ? (
          <p key={key} className="cf-serif-display" style={{ fontSize: wide ? 28 : 22, ...style }}>
            {block.text}
          </p>
        ) : (
          <div key={key} style={style}>
            <Numeral text={block.text} size={big(44, 34)} className="cf-accent one-line" />
          </div>
        );
      case "title": {
        if (!block.text) return null;
        if (quoted) {
          return (
            <div key={key} className="cf-quote-title" style={style}>
              <span className="cf-rule" />
              <p>{block.text}</p>
            </div>
          );
        }
        const mark = block.mark && block.text.includes(block.mark) ? block.mark : undefined;
        const at = mark ? block.text.indexOf(mark) : -1;
        return (
          <p key={key} className={`cf-title ${centered ? "centered" : ""} ${visual ? "" : "loud"}`} style={{ fontSize: titleSize, ...style }}>
            {mark ? (
              <>
                {block.text.slice(0, at)}
                <mark className="cf-mark">{mark}</mark>
                {block.text.slice(at + mark.length)}
              </>
            ) : (
              block.text
            )}
          </p>
        );
      }
      case "body":
        return block.text ? (
          <p key={key} className={`cf-body ${centered ? "centered" : ""}`} style={style}>
            {block.text}
          </p>
        ) : null;
      case "quote":
        return block.text ? (
          <p key={key} className="cf-quote cf-accent" style={{ fontSize: wide ? 20 : 18, ...style }}>
            {block.text}
          </p>
        ) : null;
      case "source":
        return block.text ? (
          <p key={key} className="cf-source" style={style}>
            {block.text}
          </p>
        ) : null;
      case "code":
        return block.text ? (
          <p key={key} className="cf-mono" style={{ fontSize: wide ? 40 : 28, ...style }}>
            {block.text}
          </p>
        ) : null;
      case "facts":
        return block.items && block.items.length > 0 ? (
          <p key={key} className="cf-facts" style={style}>
            {block.items.slice(0, 3).map((item, index) => {
              const value = item.v ?? item.label ?? "";
              const name = item.v !== undefined ? (item.label ?? "") : "";
              const numeric = item.v ? /\d/.test(item.v) : true;
              return (
                <span key={index}>
                  {index > 0 ? <span className="cf-dot">{"  ·  "}</span> : null}
                  {name && !numeric ? <span className="cf-mute">{name} </span> : null}
                  <span>{value}</span>
                  {name && numeric ? <span className="cf-mute"> {name}</span> : null}
                </span>
              );
            })}
          </p>
        ) : null;
      case "bars": {
        const items = (block.items ?? []).slice(-12);
        if (items.length === 0) return null;
        const top = Math.max(1, ...items.map((item) => item.n ?? 0));
        const lit = block.lead ?? items.length - 1;
        return (
          <div key={key} className="cf-bars" style={style}>
            {items.map((item, index) => (
              <span key={index} className="cf-bar">
                <span className="cf-bar-fill" style={{ height: Math.max(5, (40 * (item.n ?? 0)) / top), opacity: index === lit ? 1 : 0.32 }} />
                <span className="cf-bar-label">{item.label ?? ""}</span>
              </span>
            ))}
          </div>
        );
      }
      case "cells": {
        const total = Math.min(Math.max(block.total ?? 0, 1), 14);
        const done = Math.min(block.done ?? 0, total);
        return (
          <div key={key} className="cf-cells" style={{ gridTemplateColumns: `repeat(${Math.min(total, 7)}, 1fr)`, maxWidth: wide ? 260 : undefined, ...style }}>
            {Array.from({ length: total }, (_, index) => (
              <span key={index} className="cf-cell" style={{ opacity: index < done ? 1 : 0.15 }} />
            ))}
          </div>
        );
      }
      case "meter":
        return (
          <div key={key} className="cf-meter" style={style}>
            <span style={{ width: `max(10px, ${Math.min(Math.max(block.value ?? 0, 0), 1) * 100}%)` }} />
          </div>
        );
      case "media": {
        if (block.face === "audio") {
          // 一集播客：是音频文件就在这里直接听（浏览器自带的播放条），不是就去播客的页面（照 iPhone AudioPlate）。
          const cover = src(block.image);
          const playable = block.url !== undefined && /\.(mp3|m4a|aac|wav|ogg|opus)(\?|$)/i.test(block.url);
          return block.url ? (
            <div key={key} className="cf-audio" style={style}>
              <div className="cf-audio-head">
                {cover ? <FaceImage src={cover} className="cf-audio-cover" /> : null}
                <span className="cf-audio-title">{block.text ?? ""}</span>
                {playable ? null : (
                  <a className="cf-audio-open pressable" href={block.url} target="_blank" rel="noopener noreferrer">
                    {t("card.media.podcast")}
                  </a>
                )}
              </div>
              {playable ? <audio className="cf-audio-player" controls preload="none" src={block.url} /> : null}
            </div>
          ) : null;
        }
        // 一段视频：封面加一个播放的圆，点了在新标签页打开原文看（照 iPhone）。
        const cover = src(block.image);
        return cover ? (
          <div key={key} className="cf-media-wrap" style={style}>
            <a className="cf-media pressable" href={block.url} target="_blank" rel="noopener noreferrer" aria-label={t("card.media.play")}>
              <FaceImage src={cover} />
              <span className="cf-media-play" aria-hidden>
                <svg viewBox="0 0 24 24" width="20" height="20">
                  <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
                </svg>
              </span>
            </a>
            {block.text ? <span className="cf-media-title">{block.text}</span> : null}
          </div>
        ) : null;
      }
      case "figures":
        // 几个关键数一格一个（详情里的图）：数是主角，宋体、类型色；说的是什么在下面一行灰字，两列。
        return (
          <div key={key} className="cf-figures" style={style}>
            {(block.items ?? []).slice(0, 8).map((item, index) => (
              <div key={index} className="cf-figure">
                <Numeral text={item.v ?? item.label ?? ""} size={24} className="cf-accent one-line" />
                {item.v !== undefined && item.label ? <span className="cf-figure-label">{item.label}</span> : null}
              </div>
            ))}
          </div>
        );
      case "steps":
        if (block.face === "time") {
          // 时间线：左边是日子（一栏，类型色），右边是那天的事；不写 1 2 3，先后由日子自己说。
          return (
            <div key={key} className="cf-timeline" style={style}>
              {(block.items ?? []).slice(0, props.full ? 12 : 4).map((item, index) => (
                <div key={index} className="cf-time-row">
                  <span className="cf-time-when cf-accent">{item.label ?? ""}</span>
                  <span className="cf-time-what">{item.note ?? ""}</span>
                </div>
              ))}
            </div>
          );
        }
        return (
          <div key={key} className="cf-items" style={style}>
            {(block.items ?? []).slice(0, props.full ? 12 : 4).map((item, index) => (
              <div key={index} className="cf-item">
                <span className="cf-step-n">{index + 1}</span>
                {itemPicture(item, index)}
                {itemText(item)}
              </div>
            ))}
          </div>
        );
      case "list":
        return (
          <div key={key} className="cf-items tight" style={style}>
            {(block.items ?? []).slice(0, props.full ? 12 : 5).map((item, index) => (
              <div key={index} className="cf-item">
                {item.image === undefined ? <span className="cf-bullet" /> : null}
                {itemPicture(item, index)}
                {itemText(item)}
              </div>
            ))}
          </div>
        );
      case "images": {
        const urls = (block.list ?? []).map(src).filter((url): url is string => url !== undefined);
        if (urls.length === 0) return null;
        if (block.face === "fan") {
          // 两三张照片歪着叠成一手牌：每张白边、各歪一点、往右错开，最后一张最上面。
          return (
            <div key={key} className={`cf-fan ${wide ? "wide" : ""}`} style={style}>
              {urls.slice(0, 3).map((url, index) => (
                <span
                  key={index}
                  className="cf-fan-card"
                  style={{ transform: `translate(${index * (wide ? 96 : 40)}px, ${[4, -4, 6][index % 3]}px) rotate(${[-7, 3, 9][index % 3]}deg)` }}
                >
                  <FaceImage src={url} />
                </span>
              ))}
            </div>
          );
        }
        return (
          <div key={key} className={`cf-covers ${wide ? "wide" : ""}`} style={style}>
            {urls.slice(0, 4).map((url, index) => (
              <FaceImage key={index} src={url} className="cf-cover" />
            ))}
          </div>
        );
      }
      case "score": {
        const left = Number(block.a?.num);
        const right = Number(block.b?.num);
        const known = Number.isFinite(left) && Number.isFinite(right);
        const side = (sideOf: FaceSide | undefined, won: boolean, lost: boolean) => (
          <span className={`cf-score-side ${lost ? "lost" : ""}`}>
            <SideBadge name={sideOf?.name ?? ""} logo={src(sideOf?.image)} size={48} />
            <Numeral text={sideOf?.num ?? ""} size={36} className={won ? "cf-accent" : ""} />
          </span>
        );
        return (
          <div key={key} className="cf-score" style={style}>
            <div className="cf-score-row">
              {side(block.a, known && left > right, known && right > left)}
              <Numeral text=":" size={30} className="cf-faint" />
              {side(block.b, known && right > left, known && left > right)}
            </div>
            {block.text ? <p className="cf-eyebrow soft">{block.text}</p> : null}
          </div>
        );
      }
      case "weather": {
        const days = (block.items ?? [])
          .slice(0, 7)
          .filter((item): item is FaceItem & { n: number } => item.n !== undefined)
          .map((item) => ({ label: item.label ?? "", high: item.n, note: item.note }));
        return days.length >= 2 ? <WeatherStrip key={key} days={days} accent={onField ? "currentColor" : "var(--tone-life)"} /> : null;
      }
      case "change":
        return (
          <div key={key} className="cf-change" style={style}>
            {block.text ? <span className="cf-eyebrow">{block.text}</span> : null}
            <Numeral text={block.a?.num ?? ""} size={wide ? 22 : 18} className="cf-struck" />
            <svg className="cf-arrow" viewBox="0 0 14 14" width="14" height="14" aria-hidden>
              <path d="M2 7h9M7.5 3.5L11 7l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <Numeral text={block.b?.num ?? ""} size={big(40, 30)} className="cf-accent one-line" />
          </div>
        );
      case "act":
        return block.text ? (
          <p key={key} className="cf-act" style={style}>
            {`→ ${block.text}`}
          </p>
        ) : null;
      case "qr":
        return block.text ? (
          <div key={key} style={style}>
            <CodeImage text={block.text} bar={block.face === "bar"} />
          </div>
        ) : null;
      case "object":
        return block.text ? (
          <div key={key} className="cf-object" style={style}>
            <ClayObject name={block.text} size={wide ? 64 : 52} />
          </div>
        ) : null;
      case "faceoff":
        return (
          <div key={key} className="cf-faceoff" style={style}>
            {sideBadge(block.a)}
            <span className="cf-faceoff-mid">
              <Numeral text={block.mid ?? "vs"} size={big(40, 40)} className="cf-accent one-line" />
              {block.text ? <span className="cf-eyebrow soft">{block.text}</span> : null}
            </span>
            {sideBadge(block.b)}
          </div>
        );
      case "split":
        return (
          <div key={key} className="cf-split" style={style}>
            {[block.a, block.b].map((side, index) => (
              <span key={index} className={`cf-split-side ${block.pick === index ? "picked" : ""}`}>
                <span className="cf-split-name">{side?.name ?? ""}</span>
                <span className="cf-split-num">{side?.num ?? ""}</span>
                {side?.note ? <span className="cf-split-note">{side.note}</span> : null}
              </span>
            ))}
          </div>
        );
      default:
        return null;
    }
  };

  let body: ReactNode;
  if (aside) {
    // 宽卡的主体是窄的一块：后面的字挪到它右边，不留一大片空白。
    body = (
      <div className="cf-blocks">
        {aside.head.map((block, index) => renderBlock(block, index, clearance(index)))}
        <div className="cf-aside">
          <div className="cf-aside-number">{aside.number.type === "change" ? <NarrowChange block={aside.number} size={big(40, 30)} /> : renderBlock(aside.number, 0)}</div>
          <div className="cf-aside-rest">{aside.beside.map((block, index) => renderBlock(block, index, aside.head.length === 0 ? clearance(index) : undefined))}</div>
        </div>
        {aside.below.map((block, index) => renderBlock(block, index))}
      </div>
    );
  } else if (beside) {
    // 宽卡只有一件物件撑着：物件放在字的右边。
    body = (
      <div className="cf-beside">
        <div className="cf-blocks">{blocks.filter((block) => block.type !== "object").map((block, index) => renderBlock(block, index, clearance(index)))}</div>
        <ClayObject name={beside} size={60} />
      </div>
    );
  } else {
    body = <div className="cf-blocks">{blocks.map((block, index) => renderBlock(block, index, clearance(index)))}</div>;
  }

  const kind = face.kind === "move" ? "sport" : face.kind;
  const marked = Boolean(props.opens) && props.placement === "single";
  return (
    <div className={`cf paper-${face.paper} tone-${kind} ${wide ? "wide" : "square"} ${props.full ? "full" : ""} ${props.opens ? "opens" : ""} ${truncated ? "truncated" : ""}`}>
      {face.paper === "field" ? <span className="cf-field-shadow" aria-hidden /> : null}
      {hero ? (
        <div className="cf-hero" style={{ height: props.full ? 210 : wide ? 150 : 110 }}>
          <FaceImage src={hero} />
        </div>
      ) : null}
      <div className="cf-main" ref={main}>
        {thumb ? (
          <div className="cf-thumb">
            <FaceImage src={thumb} />
          </div>
        ) : null}
        {body}
      </div>
      {marked ? (
        <div className="cf-more" aria-hidden>
          <span className="cf-more-pill">
            <svg viewBox="0 0 8 13" width="7" height="12">
              <path d="M1.5 1.5L6.5 6.5L1.5 11.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
      ) : null}
      <Stickers face={face} at={props.at} now={now} />
      {/* 右下角要留给 ›：卡角也贴着东西时就不放物件了。 */}
      {clay && !(corner && marked) ? <ClayObject name={clay} size={wide ? 64 : 52} className={`cf-clay ${corner ? "low" : ""}`} /> : null}
    </div>
  );
}
