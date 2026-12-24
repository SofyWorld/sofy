import { useState, type CSSProperties, type ReactNode } from "react";
import type { CardAction } from "@sofy/protocol";
import { guessObject } from "@sofy/client/cards/event";
import type { ThingCard } from "@sofy/client/things/card";
import { faceOf, withoutPicture, type FaceContent, type FaceTitle, type FaceWhy, type ThingFace } from "@sofy/client/things/face";
import type { ThingTopic } from "@sofy/client/things/topic";
import { apiURL } from "../config.ts";
import { locale, t, type MessageId } from "../i18n.ts";
import { ClayObject } from "../kit/kit.tsx";
import { FormContent } from "./forms/FormContent.tsx";
import "./main.css";

/**
 * 一张事卡（照 iPhone ThingCardView、ThingFaceView）：今天、长期、回顾、详情头部都是它。五层：底、左上大标题、内容、左下角一句、
 * 右下角按钮或贴纸。卡一律是正方形，圆角 26、内边距 14；有样子的卡由样子画内容（forms/），没有的画兜底的几种内容块。
 * 一张卡最多一处红：红底的卡上按钮、置顶点都不再用红。
 */

export type ThingScale = "tile" | "large" | "peek";

const TOPIC_TITLES: Record<ThingTopic, MessageId> = {
  study: "topic.study",
  interest: "topic.interest",
  life: "topic.life",
  health: "topic.health",
  money: "topic.money",
  work: "topic.work",
  other: "topic.other",
};

export function topicTitle(topic: ThingTopic): string {
  return t(TOPIC_TITLES[topic]);
}

export function whyText(why: FaceWhy): string {
  switch (why.kind) {
    case "said":
      return why.text;
    case "person":
      return t("thing.why.person", { person: why.person, reason: why.reason });
    case "watching":
      return t("thing.why.watching", { person: why.person });
  }
}

const TIME = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });

export function titleLines(title: FaceTitle): { eyebrow?: string; main: string } {
  switch (title.kind) {
    case "figure":
      return { ...(title.eyebrow?.trim() ? { eyebrow: title.eyebrow.trim() } : {}), main: [title.value, title.unit].filter((part) => part?.trim()).join(" ") };
    case "countdown":
      return { ...(title.eyebrow?.trim() ? { eyebrow: title.eyebrow.trim() } : {}), main: t("thing.days", { count: title.days }) };
    case "time":
      return { ...(title.eyebrow?.trim() ? { eyebrow: title.eyebrow.trim() } : {}), main: TIME.format(title.at) };
    case "words":
      return { main: title.text };
  }
}

/** 左上角的大标题：一两行衬线大字；一个数、倒计时、钟点排两行，上一行是它说的事。 */
export function ThingTitle(props: { title: FaceTitle }) {
  const { eyebrow, main } = titleLines(props.title);
  if (!eyebrow) return <h3 className="thing-title">{main}</h3>;
  return (
    <h3 className="thing-title figure">
      <span className="thing-title-line">{eyebrow}</span>
      <span className="thing-title-line">{main}</span>
    </h3>
  );
}

function groundClass(face: ThingFace): string {
  switch (face.ground.kind) {
    case "color":
      return `ground-${face.ground.ground}`;
    case "photo":
      return "ground-photo";
    case "picture":
      return "ground-picture";
  }
}

/** 白纸（白底、完整显示的图的留白纸）上字是墨色，别的底上是白字。 */
function onPaper(face: ThingFace): boolean {
  return (face.ground.kind === "color" && face.ground.ground === "paper") || face.ground.kind === "picture";
}

function Ground(props: { face: ThingFace; onFailed: () => void }) {
  const ground = props.face.ground;
  // 视频的封面由样子自己画在标题下面，底只铺深色。
  if (ground.kind !== "photo" || props.face.form?.id === "4.1.2") return null;
  return (
    <>
      <img className="thing-photo" src={apiURL(ground.src)} alt="" loading="lazy" draggable={false} onError={props.onFailed} />
      <span className="thing-scrim" aria-hidden />
    </>
  );
}

function objectFor(name: string | undefined, title: string): string | undefined {
  if (name && name !== "bell") return name;
  return guessObject(title) ?? name;
}

function Content(props: { block: FaceContent; title: string; scale: ThingScale }) {
  const { block } = props;
  const objectSize = props.scale === "large" ? 88 : 64;
  switch (block.kind) {
    case "text":
      return (
        <div className="thing-text">
          {block.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      );
    case "list":
    case "steps": {
      const items = block.kind === "list" ? block.items : block.next;
      return (
        <div className="thing-lines">
          {block.kind === "steps" ? (
            <>
              <Meter value={block.total > 0 ? block.done / block.total : 0} />
              <p className="thing-small">{t("thing.steps", { done: block.done, total: block.total })}</p>
            </>
          ) : null}
          <ul className={block.kind === "steps" ? "open" : ""}>
            {items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      );
    }
    case "rows":
      return (
        <div className="thing-rows">
          {block.rows.map((row, index) => (
            <p key={index}>
              <span className="thing-digits">{row.time}</span>
              <span>{row.title}</span>
            </p>
          ))}
        </div>
      );
    case "facts":
      return (
        <div className="thing-facts">
          {block.facts.map((fact, index) => (
            <p key={index}>
              {fact.label ? <span className="thing-fact-label">{fact.label}</span> : null}
              <span className="thing-fact-value">{fact.value}</span>
            </p>
          ))}
        </div>
      );
    case "meter":
      return <Meter value={block.value} />;
    case "quote":
      return (
        <div className="thing-quote">
          <p>{block.text}</p>
          {block.who ? <span>{block.who}</span> : null}
        </div>
      );
    case "object": {
      const name = objectFor(block.name, props.title);
      return name ? (
        <div className="thing-object">
          <ClayObject name={name} size={objectSize} />
        </div>
      ) : null;
    }
    case "awaiting": {
      const name = guessObject(props.title);
      return name ? (
        <div className="thing-object">
          <ClayObject name={name} size={objectSize} />
        </div>
      ) : (
        <p className="thing-awaiting">{t("thing.awaiting")}</p>
      );
    }
  }
}

export function Meter(props: { value: number }) {
  const value = Math.min(Math.max(props.value, 0), 1);
  return (
    <span className="thing-meter" role="img" aria-label={`${Math.round(value * 100)}%`}>
      <span style={{ width: `${value * 100}%` }} />
    </span>
  );
}

function actionTitle(action: CardAction): string {
  return action.title;
}

/** 右下角：按钮（点了变成办好的样子）或黏土贴纸，只放一样。 */
function Corner(props: { face: ThingFace; title: string; onAction?: ((action: CardAction) => boolean | void) | undefined }) {
  const [done, setDone] = useState(false);
  const corner = props.face.corner;
  if (corner.kind === "action") {
    return (
      <button
        type="button"
        className={`thing-button pressable ${done ? "done" : ""}`}
        disabled={!props.onAction}
        onClick={(event) => {
          event.stopPropagation();
          if (done || !props.onAction) return;
          if (props.onAction(corner.action)) setDone(true);
        }}
      >
        {done ? t("thing.done") : actionTitle(corner.action)}
      </button>
    );
  }
  if (corner.kind === "sticker") {
    const name = objectFor(corner.name, props.title);
    return name ? <ClayObject name={name} size={36} className="thing-sticker" /> : null;
  }
  return null;
}

export function Footer(props: { face: ThingFace; title: string; onAction?: ((action: CardAction) => boolean | void) | undefined; children?: ReactNode }) {
  const why = props.face.why;
  if (!why && props.face.corner.kind === "none" && !props.children) return null;
  return (
    <div className="thing-footer">
      {props.children ?? (why ? <span className="thing-why">{whyText(why)}</span> : <span />)}
      <Corner face={props.face} title={props.title} onAction={props.onAction} />
    </div>
  );
}

/** 文件夹里探出来的小卡：只放这件事的黏土物件。 */
function PeekObject(props: { face: ThingFace; title: string }) {
  const corner = props.face.corner;
  const named = corner.kind === "sticker" ? corner.name : props.face.content.flatMap((block) => (block.kind === "object" && block.name ? [block.name] : []))[0];
  const name = objectFor(named, props.title);
  return name ? <ClayObject name={name} size={64} className="thing-peek-object" /> : null;
}

/** 画一张卡的五层。 */
export function ThingFaceView(props: { face: ThingFace; title: string; scale?: ThingScale; onAction?: ((action: CardAction) => boolean | void) | undefined; pinned?: boolean }) {
  const [failed, setFailed] = useState(false);
  const scale = props.scale ?? "tile";
  // 底图取不到：照片做底的字样子换回纯色底，照片本身是主角的退成纯色底加大标题。
  const face = failed ? withoutPicture(props.face) : props.face;
  const red = face.ground.kind === "color" && face.ground.ground === "cadmium";
  return (
    <div className={`thing-card ${groundClass(face)} ${onPaper(face) ? "paper" : "dark"} ${scale}`} style={{ "--thing-accent": red ? "currentColor" : "var(--thing-red)" } as CSSProperties}>
      <Ground face={face} onFailed={() => setFailed(true)} />
      {scale === "peek" ? (
        <PeekObject face={face} title={props.title} />
      ) : face.form ? (
        <FormContent face={face} form={face.form} title={props.title} large={scale === "large"} onAction={props.onAction} />
      ) : (
        <div className="thing-layers">
          <ThingTitle title={face.title} />
          {face.content.map((block, index) => (
            <Content key={index} block={block} title={props.title} scale={scale} />
          ))}
          <span className="thing-spacer" />
          <Footer face={face} title={props.title} onAction={props.onAction} />
        </div>
      )}
      {props.pinned ? <span className={`thing-pin ${red ? "white" : ""}`} role="img" aria-label={t("thing.pinned")} /> : null}
    </div>
  );
}

/** 一张事卡：算好的五层画出来；套不进五层的不画。 */
export function ThingCardView(props: { card: ThingCard; scale?: ThingScale; onAction?: ((action: CardAction) => boolean | void) | undefined }) {
  const face = faceOf(props.card, new Date());
  if (!face) return null;
  return <ThingFaceView face={face} title={props.card.title} scale={props.scale ?? "tile"} onAction={props.onAction} pinned={props.card.pinned} />;
}
