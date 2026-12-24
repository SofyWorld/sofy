import { useState, type ReactNode } from "react";
import type { CardAction } from "@sofy/protocol";
import type { CardForm, Handoff, NumberFormat } from "@sofy/client/things/forms";
import type { FaceTitle, ThingFace } from "@sofy/client/things/face";
import { locale, t } from "../../i18n.ts";
import { ClayObject } from "../../kit/kit.tsx";
import { apiURL } from "../../config.ts";
import { guessObject } from "@sofy/client/cards/event";
import { ThingTitle, whyText } from "../ThingCard.tsx";
import { BarsForm, CheckinForm, ColumnsForm, DonutForm, LineForm, MetersForm, MinisForm, ProgressForm, RankingForm, RingForm, RingsForm, SparkForm } from "./FormCharts.tsx";
import { ChoiceForm, CountdownForm, FigureForm, GroupsForm, HeadlineForm, MonthForm, PairsForm, PointsForm, QuoteForm, StepsForm, TableForm, TagsForm, TimelineForm, TodoForm, TrackerForm, WeatherForm, WordForm, CouponForm } from "./FormTexts.tsx";
import { ClipForm, EntryForm, EpisodeForm, PhotoForm } from "./FormMedia.tsx";
import "./forms.css";

/**
 * 有样子的卡的标题、内容和最下面一行（照 iPhone FormCardView）。底、圆角、置顶点还是 ThingFaceView 画。
 * 样子里只留真做事的：播放、交给别的 App、答题、按住读数（改左下角那句和标题），不假装事情办成了。
 */

export interface FormState {
  /** 这张卡的名字：提醒的标识、读屏、猜黏土物件。 */
  name: string;
  large: boolean;
  face: ThingFace;
  buttonText?: string | undefined;
  onAction?: ((action: CardAction) => boolean | void) | undefined;
  /** 左下角现在写什么。 */
  label: string | undefined;
  /** 点一项时左下角、标题换成这一项的；再点同一项回原样。 */
  toggle: (note: string | undefined, heading?: FaceTitle, same?: boolean) => void;
  reset: () => void;
}

export function FormContent(props: { face: ThingFace; form: CardForm; title: string; large: boolean; onAction?: ((action: CardAction) => boolean | void) | undefined }) {
  const [note, setNote] = useState<string | undefined>();
  const [heading, setHeading] = useState<FaceTitle | undefined>();
  const why = props.face.why ? whyText(props.face.why) : undefined;
  const state: FormState = {
    name: props.title,
    large: props.large,
    face: props.face,
    buttonText: props.form.buttonText,
    onAction: props.onAction,
    label: note ?? why,
    toggle: (next, nextHeading, same = false) => {
      setNote(same ? undefined : next);
      setHeading(same ? undefined : nextHeading);
    },
    reset: () => {
      setNote(undefined);
      setHeading(undefined);
    },
  };
  const title = heading ?? props.face.title;
  if (props.form.body.kind === "coupon") return <div className="thing-layers"><CouponForm coupon={props.form.body} state={state} title={title} /></div>;
  return (
    <div className="thing-layers">
      <ThingTitle title={title} />
      <div className="form-body">{body(props.form, state)}</div>
    </div>
  );
}

function body(form: CardForm, state: FormState): ReactNode {
  const b = form.body;
  switch (b.kind) {
    case "spark": return <SparkForm spark={b} state={state} />;
    case "ring": return <RingForm ring={b} cups={form.id === "1.1.5"} state={state} />;
    case "progress": return <ProgressForm progress={b} state={state} />;
    case "columns": return <ColumnsForm columns={b} state={state} />;
    case "bars": return <BarsForm bars={b} state={state} />;
    case "ranking": return <RankingForm ranking={b} state={state} />;
    case "checkin": return <CheckinForm checkin={b} state={state} />;
    case "headline": return <HeadlineForm headline={b} state={state} />;
    case "figure": return <FigureForm figure={b} state={state} />;
    case "word": return <WordForm word={b} state={state} />;
    case "quote": return <QuoteForm quote={b} state={state} />;
    case "coupon": return null;
    case "points": return <PointsForm points={b} state={state} />;
    case "pairs": return <PairsForm pairs={b} state={state} />;
    case "todo": return <TodoForm todo={b} state={state} />;
    case "steps": return <StepsForm steps={b} state={state} />;
    case "timeline": return <TimelineForm timeline={b} state={state} />;
    case "month": return <MonthForm month={b} state={state} />;
    case "photo": return <PhotoForm state={state} />;
    case "cutout": return <CutoutForm image={b.image} state={state} />;
    case "clip": return <ClipForm clip={b} state={state} />;
    case "episode": return <EpisodeForm episode={b} state={state} />;
    case "entry": return <EntryForm entry={b} state={state} />;
    case "line": return <LineForm line={b} state={state} />;
    case "rings": return <RingsForm rings={b} state={state} />;
    case "meters": return <MetersForm meters={b} state={state} />;
    case "donut": return <DonutForm donut={b} state={state} />;
    case "tags": return <TagsForm tags={b} state={state} />;
    case "tracker": return <TrackerForm tracker={b} state={state} />;
    case "groups": return <GroupsForm groups={b} state={state} />;
    case "choice": return <ChoiceForm choice={b} state={state} />;
    case "countdown": return <CountdownForm countdown={b} state={state} />;
    case "weather": return <WeatherForm weather={b} state={state} />;
    case "table": return <TableForm table={b} state={state} />;
    case "minis": return <MinisForm minis={b} state={state} />;
  }
}

// 最下面一行

/** 最下面一行：左下角一句，右边一个按钮（样子自己的，或卡上原有的）。 */
export function FormFooter(props: { state: FormState; label?: string | undefined; accent?: boolean; lines?: number; children?: ReactNode }) {
  const label = props.label === undefined ? props.state.label : props.label;
  return (
    <div className="thing-footer form-footer">
      {label ? (
        <span className={`thing-why ${props.accent ? "accent" : ""} ${(props.lines ?? 1) > 1 ? "two" : ""}`}>{label}</span>
      ) : (
        <span />
      )}
      {props.children ?? <FormCorner state={props.state} />}
    </div>
  );
}

/** 卡上原有的按钮（对话里给的动作）或黏土贴纸。 */
export function FormCorner(props: { state: FormState }) {
  const [done, setDone] = useState(false);
  const corner = props.state.face.corner;
  if (corner.kind === "action") {
    const onAction = props.state.onAction;
    return (
      <FormButton
        title={done ? t("thing.done") : corner.action.title}
        done={done}
        disabled={!onAction}
        onClick={() => {
          if (done || !onAction) return;
          if (onAction(corner.action)) setDone(true);
        }}
      />
    );
  }
  if (corner.kind === "sticker") {
    const name = corner.name && corner.name !== "bell" ? corner.name : guessObject(props.state.name) ?? corner.name;
    return name ? <ClayObject name={name} size={36} className="thing-sticker" /> : null;
  }
  return null;
}

/** 样子里的按钮：高 26 的胶囊，底上的字色做底；办完是描边。 */
export function FormButton(props: { title: string; done?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`thing-button pressable ${props.done ? "done" : ""}`}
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

function handoffURL(handoff: Handoff): string | undefined {
  if (handoff.kind === "navigate" && handoff.place) {
    const { lat, lng, name } = handoff.place;
    return `https://maps.apple.com/?daddr=${lat},${lng}${name ? `&q=${encodeURIComponent(name)}` : ""}`;
  }
  return handoff.kind === "open" ? handoff.url : undefined;
}

/**
 * 去办：交给别的 App 或地图。网页上订不了到点的系统提醒，提醒这种就不放按钮，退回卡上原有的那个。
 * 交出去以后按钮写已打开，再点回原样。
 */
export function HandoffButton(props: { handoff: Handoff | undefined; state: FormState; label?: string }) {
  const [handed, setHanded] = useState(false);
  const url = props.handoff ? handoffURL(props.handoff) : undefined;
  if (!props.handoff || !url) return <FormCorner state={props.state} />;
  const navigate = props.handoff.kind === "navigate";
  const title = handed ? props.handoff.doneLabel ?? t(navigate ? "thing.handoff.navigated" : "thing.handoff.opened") : props.state.buttonText ?? props.label ?? t(navigate ? "thing.handoff.navigate" : "thing.handoff.open");
  return (
    <FormButton
      title={title}
      done={handed}
      onClick={() => {
        if (handed) return setHanded(false);
        window.open(url, "_blank", "noopener");
        setHanded(true);
      }}
    />
  );
}

// 3.1.3 物件当主角

function CutoutForm(props: { image: string | undefined; state: FormState }) {
  const { state } = props;
  const picture = props.image?.includes("/") ? props.image : undefined;
  const name = picture ? undefined : props.image ?? guessObject(state.name);
  const side = state.large ? 88 * 1.5 : 64 * 1.3;
  return (
    <>
      <div className="form-cutout">
        {picture ? <img src={apiURL(picture)} alt="" width={side} height={side} draggable={false} /> : name ? <ClayObject name={name} size={side} className="tilted" /> : null}
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 数怎么写

const INTEGER = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const ONE = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MONEY = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

export function numberText(format: NumberFormat, value: number, unit?: string): string {
  switch (format) {
    case "money":
      return `¥${MONEY.format(value)}`;
    case "1dp":
      return ONE.format(value);
    case "percent":
      return `${INTEGER.format(value)}%`;
    case "integer":
      return INTEGER.format(value) + (unit ? ` ${unit}` : "");
  }
}

/** 同一张图上的数一个写法：全是整数或跨度不小于 10 就取整，不然一位小数（照 iPhone ChartNumber）。 */
export function chartNumber(values: readonly number[]): (value: number) => string {
  const finite = values.filter(Number.isFinite);
  const span = finite.length ? Math.max(...finite) - Math.min(...finite) : 0;
  const whole = finite.every((value) => value === Math.round(value));
  const format = whole || span >= 10 ? INTEGER : ONE;
  return (value) => format.format(value);
}

/** 几秒写成「6:12」。 */
export function clockText(seconds: number): string {
  const whole = Math.max(Math.round(seconds), 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** 一天里第几分钟写成「07:00」。 */
export function minuteText(minute: number): string {
  const wrapped = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}
