import { useState } from "react";
import type { FormBody } from "@sofy/client/things/forms";
import type { FaceTitle } from "@sofy/client/things/face";
import { locale, t } from "../../i18n.ts";
import { ThingTitle } from "../ThingCard.tsx";
import { FormButton, FormFooter, HandoffButton, type FormState } from "./FormContent.tsx";

/** 字为主的样子：一句、一个数、一个词、几条、几步、日程、月历、标签、进度、选择题、天气、表格（照 iPhone FormTexts、FormLists、FormMoreTexts）。 */

type Of<K extends FormBody["kind"]> = Extract<FormBody, { kind: K }>;

// 2.1.1 一句话

export function HeadlineForm(props: { headline: Of<"headline">; state: FormState }) {
  return (
    <>
      <p className="form-headline">{props.headline.text}</p>
      <span className="thing-spacer" />
      <FormFooter state={props.state}>
        <HandoffButton handoff={props.headline.handoff} state={props.state} />
      </FormFooter>
    </>
  );
}

// 2.1.2 一个大数（分数、钟点、取件码）

export function FigureForm(props: { figure: Of<"figure">; state: FormState }) {
  const { figure, state } = props;
  return (
    <>
      {figure.subline ? <p className="form-note mute">{figure.subline}</p> : null}
      <span className="thing-spacer" />
      {figure.breakdown.length > 0 ? (
        <div className="form-breakdown">
          {figure.breakdown.slice(0, 4).map((item, index) => (
            <p key={index}>
              <span className="form-tiny mute">{item.label}</span>
              <span className="form-note thing-digits">{item.value}</span>
            </p>
          ))}
        </div>
      ) : null}
      <FormFooter state={state}>
        <HandoffButton handoff={figure.handoff} state={state} />
      </FormFooter>
    </>
  );
}

// 2.1.3 一个词

export function WordForm(props: { word: Of<"word">; state: FormState }) {
  const { word } = props;
  const [playing, setPlaying] = useState(false);
  return (
    <>
      {word.phonetic ? <p className="form-note mute">{word.phonetic}</p> : null}
      <p className="form-text">{word.meaning}</p>
      <span className="thing-spacer" />
      <FormFooter state={props.state}>
        {word.audio ? (
          <FormButton
            title={t("thing.media.listen")}
            done={playing}
            onClick={() => {
              const audio = new Audio(word.audio);
              audio.onended = () => setPlaying(false);
              void audio.play().then(() => setPlaying(true), () => setPlaying(false));
            }}
          />
        ) : undefined}
      </FormFooter>
    </>
  );
}

// 2.1.4 一句引语

export function QuoteForm(props: { quote: Of<"quote">; state: FormState }) {
  const { quote } = props;
  return (
    <>
      <blockquote className="form-quote">{quote.text}</blockquote>
      <span className="thing-spacer" />
      <FormFooter state={props.state} label={props.state.label ?? [quote.source, quote.sourceNote].filter(Boolean).join(" ")} />
    </>
  );
}

// 2.1.8 一张券

const DAY = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });

export function CouponForm(props: { coupon: Of<"coupon">; state: FormState; title: FaceTitle }) {
  const { coupon, state } = props;
  const [shown, setShown] = useState(false);
  return (
    <>
      <ThingTitle title={props.title} />
      <div className="form-coupon">
        {shown ? <p className="form-code thing-digits">{coupon.code}</p> : <p className="form-note mute">{coupon.codeNote ?? t("thing.form.expires", { date: DAY.format(coupon.expiresAt) })}</p>}
      </div>
      <span className="thing-spacer" />
      <FormFooter state={state}>
        <FormButton title={shown ? t("thing.form.hideCode") : t("thing.form.showCode")} done={shown} onClick={() => setShown(!shown)} />
      </FormFooter>
    </>
  );
}

// 2.2.1 几条要点

export function PointsForm(props: { points: Of<"points">; state: FormState }) {
  const { points } = props;
  return (
    <>
      <ol className="form-points">
        {points.items.slice(0, 4).map((item, index) => (
          <li key={index} className={index === points.highlight ? "on" : ""}>
            <span className="form-rank thing-digits">{index + 1}</span>
            <span className="form-note">{item.text}</span>
          </li>
        ))}
      </ol>
      <FormFooter state={props.state} />
    </>
  );
}

// 2.2.3 几行名和值

export function PairsForm(props: { pairs: Of<"pairs">; state: FormState }) {
  return (
    <>
      <dl className="form-pairs">
        {props.pairs.rows.slice(0, 4).map((row, index) => (
          <div key={index}>
            <dt className="form-tiny mute">{row.key}</dt>
            <dd className="form-note">{row.value}</dd>
          </div>
        ))}
      </dl>
      <span className="thing-spacer" />
      <FormFooter state={props.state}>
        <HandoffButton handoff={props.pairs.handoff} state={props.state} />
      </FormFooter>
    </>
  );
}

// 2.2.5 待办

export function TodoForm(props: { todo: Of<"todo">; state: FormState }) {
  const { todo } = props;
  const done = todo.items.filter((item) => item.done).length;
  return (
    <>
      <ul className="form-todo">
        {todo.items.slice(0, 4).map((item, index) => (
          <li key={index} className={item.done ? "done" : ""}>
            <span className="form-box" aria-hidden />
            <span className="form-note grow">{item.text}</span>
            {item.tag ? <span className={`form-tag ${item.tagRed ? "accent" : ""}`}>{item.tag}</span> : null}
          </li>
        ))}
      </ul>
      <span className="thing-spacer" />
      <FormFooter state={props.state} label={props.state.label ?? t("thing.steps", { done, total: todo.items.length })} />
    </>
  );
}

// 2.3.1 几步

export function StepsForm(props: { steps: Of<"steps">; state: FormState }) {
  const { steps } = props;
  return (
    <>
      <ol className="form-steps">
        {steps.steps.slice(0, 5).map((step, index) => (
          <li key={index} className={index < steps.current ? "past" : index === steps.current ? "now" : ""}>
            <span className="form-step-dot" aria-hidden />
            <span className="form-note">{step}</span>
          </li>
        ))}
      </ol>
      <span className="thing-spacer" />
      <FormFooter state={props.state}>
        <HandoffButton handoff={steps.handoff} state={props.state} />
      </FormFooter>
    </>
  );
}

// 2.3.2 今天的日程

export function TimelineForm(props: { timeline: Of<"timeline">; state: FormState }) {
  return (
    <>
      <ol className="form-timeline">
        {props.timeline.events.slice(0, 4).map((event, index) => (
          <li key={index} className={event.state}>
            <span className="form-note thing-digits">{event.time}</span>
            <span className="form-note grow">{event.text}</span>
          </li>
        ))}
      </ol>
      <span className="thing-spacer" />
      <FormFooter state={props.state} />
    </>
  );
}

// 2.5.5 一个月

const WEEKDAY = new Intl.DateTimeFormat(locale, { weekday: "narrow" });

export function MonthForm(props: { month: Of<"month">; state: FormState }) {
  const { month } = props;
  const first = new Date(month.year, month.month - 1, 1);
  const days = new Date(month.year, month.month, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const marks = new Map(month.marks.map((mark) => [mark.day, mark]));
  const heads = Array.from({ length: 7 }, (_, index) => WEEKDAY.format(new Date(2024, 0, 1 + index)));
  return (
    <>
      <div className="form-month">
        {heads.map((head, index) => (
          <span key={`h${index}`} className="head">{head}</span>
        ))}
        {Array.from({ length: lead }, (_, index) => (
          <span key={`b${index}`} />
        ))}
        {Array.from({ length: days }, (_, index) => {
          const day = index + 1;
          const mark = marks.get(day);
          return (
            <span key={day} className={`${mark ? (mark.red ? "mark red" : "mark") : ""} ${day === month.today ? "today" : ""}`} title={mark?.note}>
              {day}
            </span>
          );
        })}
      </div>
      <FormFooter state={props.state} />
    </>
  );
}

// 2.2.2 标签、2.3.3 排好的几项

export function TagsForm(props: { tags: Of<"tags">; state: FormState }) {
  const { tags, state } = props;
  return (
    <>
      <div className={`form-tags ${tags.ranked ? "ranked" : ""}`}>
        {tags.items.map((item, index) => (
          <button
            key={index}
            type="button"
            className={`form-tag ${index === tags.highlight ? "on" : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              state.toggle(item.detail, undefined, state.label === item.detail);
            }}
          >
            {tags.ranked ? <span className="thing-digits">{index + 1}</span> : null}
            {item.text}
            {item.score ? <span className="thing-digits mute">{item.score}</span> : null}
          </button>
        ))}
      </div>
      <span className="thing-spacer" />
      <FormFooter state={state} />
    </>
  );
}

// 2.3.5 走到哪一步

export function TrackerForm(props: { tracker: Of<"tracker">; state: FormState }) {
  const stages = props.tracker.stages;
  const now = stages.find((stage) => stage.state === "now");
  return (
    <>
      <span className="thing-spacer" />
      <div className="form-tracker" aria-hidden>
        {stages.map((stage, index) => (
          <span key={index} className={stage.state} />
        ))}
      </div>
      <div className="form-axis">
        {stages.map((stage, index) => (
          <span key={index} className={`form-tiny ${stage.state === "now" ? "" : "mute"}`}>{stage.name}</span>
        ))}
      </div>
      <FormFooter state={props.state} label={props.state.label ?? now?.detail} />
    </>
  );
}

// 2.4.2 分组的清单

export function GroupsForm(props: { groups: Of<"groups">; state: FormState }) {
  return (
    <>
      <div className="form-groups">
        {props.groups.groups.map((group, index) => (
          <div key={index}>
            <p className="form-tiny mute">{group.name}</p>
            <ul className="form-todo">
              {group.items.slice(0, 3).map((item, row) => (
                <li key={row} className={item.done ? "done" : ""}>
                  <span className="form-box" aria-hidden />
                  <span className="form-note grow">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <span className="thing-spacer" />
      <FormFooter state={props.state} />
    </>
  );
}

// 2.5.4 选择题：点一个就判对错，再点同一个回原样

export function ChoiceForm(props: { choice: Of<"choice">; state: FormState }) {
  const { choice, state } = props;
  const [picked, setPicked] = useState<number>();
  return (
    <>
      <div className="form-choices">
        {choice.options.slice(0, 4).map((option, index) => {
          const result = picked === undefined ? "" : index === choice.answer ? "right" : index === picked ? "wrong" : "";
          return (
            <button
              key={index}
              type="button"
              className={`form-choice ${result}`}
              onClick={(event) => {
                event.stopPropagation();
                const same = picked === index;
                setPicked(same ? undefined : index);
                state.toggle(index === choice.answer ? choice.rightText ?? t("thing.form.right") : choice.wrongText ?? t("thing.form.wrong"), undefined, same);
              }}
            >
              {option}
            </button>
          );
        })}
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 2.1.6 倒计时

export function CountdownForm(props: { countdown: Of<"countdown">; state: FormState }) {
  const { countdown } = props;
  return (
    <>
      <span className="thing-spacer" />
      <FormFooter state={props.state} label={props.state.label ?? countdown.dateText ?? DAY.format(countdown.target)} />
    </>
  );
}

// 6.2.7 天气

const SKY_GLYPHS: Record<string, string> = { sun: "☀︎", cloud: "☁︎", rain: "☂︎", snow: "❄︎", wind: "≋", fog: "≡", moon: "☾" };

export function WeatherForm(props: { weather: Of<"weather">; state: FormState }) {
  const { weather } = props;
  return (
    <>
      <div className="form-weather">
        <p>
          <span className="form-sky" aria-hidden>{SKY_GLYPHS[weather.today.icon]}</span>
          <span className="form-value">{weather.today.value}</span>
        </p>
        {weather.today.text ? <p className="form-note">{weather.today.text}</p> : null}
        {weather.tomorrow ? (
          <p className="form-note mute">
            {t("thing.form.tomorrow")} {SKY_GLYPHS[weather.tomorrow.icon]} {weather.tomorrow.value}
          </p>
        ) : null}
      </div>
      <span className="thing-spacer" />
      <FormFooter state={props.state} />
    </>
  );
}

// 1.7.1 一张小表

export function TableForm(props: { table: Of<"table">; state: FormState }) {
  const { table } = props;
  return (
    <>
      <table className="form-table">
        <thead>
          <tr>
            {table.rows.some((row) => row.name) ? <th /> : null}
            {table.columns.map((column, index) => (
              <th key={index} className={index === table.highlightColumn ? "on" : ""}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index}>
              {table.rows.some((candidate) => candidate.name) ? <th>{row.name}</th> : null}
              {row.cells.map((cell, column) => (
                <td key={column} className={column === table.highlightColumn ? "on" : ""}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <span className="thing-spacer" />
      <FormFooter state={props.state} />
    </>
  );
}
