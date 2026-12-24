import { useState, type PointerEvent, type ReactNode } from "react";
import type { FormBody } from "@sofy/client/things/forms";
import { ClayObject } from "../../kit/kit.tsx";
import { t } from "../../i18n.ts";
import { chartNumber, FormFooter, minuteText, numberText, type FormState } from "./FormContent.tsx";

/** 走势、圈、柱、排行、打卡、量（照 iPhone FormCharts、FormDials、FormMoreCharts）。鼠标移到一根柱子、一个点上，大标题换成那一期的数。 */

type Of<K extends FormBody["kind"]> = Extract<FormBody, { kind: K }>;

function eyebrowOf(state: FormState): string | undefined {
  const title = state.face.title;
  return title.kind === "words" ? title.text : title.eyebrow;
}

/** 一串数画成一条线：viewBox 100×40，最低点贴底、最高点贴顶。 */
function pathOf(series: readonly number[], height = 40, low?: number, high?: number): { d: string; points: [number, number][] } {
  const min = low ?? Math.min(...series);
  const max = high ?? Math.max(...series);
  const span = max - min || 1;
  const step = series.length > 1 ? 100 / (series.length - 1) : 0;
  const points = series.map((value, index): [number, number] => [index * step, height - ((value - min) / span) * (height - 4) - 2]);
  return { d: points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" "), points };
}

// 1.1.1 一天的走势

/** 鼠标在图上移动时读数（照 iPhone 按住拖着读数）：点一下照样进详情，移开回原样。 */
function useScrub(count: number, read: (index: number) => void, reset: () => void) {
  const [picked, setPicked] = useState<number>();
  const handlers = {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType !== "mouse" || count === 0) return;
      const box = event.currentTarget.getBoundingClientRect();
      const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
      const index = Math.min(Math.floor(share * count), count - 1);
      if (index === picked) return;
      setPicked(index);
      read(index);
    },
    onPointerLeave: () => {
      setPicked(undefined);
      reset();
    },
  };
  return [picked, handlers] as const;
}

export function SparkForm(props: { spark: Of<"spark">; state: FormState }) {
  const { spark, state } = props;
  const format = chartNumber(spark.series);
  const { d, points } = pathOf(spark.series);
  const eyebrow = eyebrowOf(state);
  const [picked, scrub] = useScrub(
    spark.series.length,
    (index) => state.toggle(minuteText(spark.startMinute + index * spark.stepMinutes), { kind: "figure", ...(eyebrow ? { eyebrow } : {}), value: format(spark.series[index]!), unit: spark.unit }),
    state.reset,
  );
  const at = picked !== undefined ? points[picked] : undefined;
  return (
    <>
      <div className="form-chart" {...scrub}>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
          <path d={`${d} L100,40 L0,40 Z`} className="form-area" />
          <path d={d} className="form-stroke" vectorEffect="non-scaling-stroke" />
        </svg>
        {at ? <span className="form-cursor" style={{ left: `${at[0]}%` }} /> : null}
      </div>
      <div className="form-axis thing-digits">
        <span>{minuteText(spark.startMinute)}</span>
        <span>{minuteText(spark.startMinute + (spark.series.length - 1) * spark.stepMinutes)}</span>
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 1.1.2 做了几件（圈）、1.1.5 喝了几杯

export function RingForm(props: { ring: Of<"ring">; cups: boolean; state: FormState }) {
  const { ring, state } = props;
  const share = ring.total > 0 ? Math.min(ring.done / ring.total, 1) : 0;
  return (
    <>
      <div className="form-center">
        {props.cups ? (
          <div className="form-cups" aria-label={`${ring.done}/${ring.total}`}>
            {Array.from({ length: Math.min(ring.total, 10) }, (_, index) => (
              <span key={index} className={index < ring.done ? "on" : ""} />
            ))}
          </div>
        ) : (
          <Dial share={share} size={state.large ? 120 : 84}>
            <span className="form-value">{ring.done}</span>
            <span className="form-tiny">/{ring.total}</span>
          </Dial>
        )}
      </div>
      <FormFooter state={state} label={state.label ?? t("thing.form.done", { done: ring.done, total: ring.total, item: ring.itemName })} />
    </>
  );
}

function Dial(props: { share: number; size: number; children?: ReactNode; stroke?: number }) {
  const stroke = props.stroke ?? 8;
  const radius = (props.size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  return (
    <span className="form-dial" style={{ width: props.size, height: props.size }}>
      <svg width={props.size} height={props.size} aria-hidden>
        <circle cx={props.size / 2} cy={props.size / 2} r={radius} className="form-track" strokeWidth={stroke} fill="none" />
        <circle cx={props.size / 2} cy={props.size / 2} r={radius} className="form-fill" strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${length * props.share} ${length}`} transform={`rotate(-90 ${props.size / 2} ${props.size / 2})`} />
      </svg>
      {props.children ? <span className="form-dial-inner">{props.children}</span> : null}
    </span>
  );
}

// 1.1.3 离目标多远

export function ProgressForm(props: { progress: Of<"progress">; state: FormState }) {
  const { progress, state } = props;
  const share = progress.target > 0 ? Math.min(progress.current / progress.target, 1) : 0;
  return (
    <>
      <span className="thing-spacer" />
      <p className="form-note">
        <span className="mute">{progress.remainingLead}</span> <strong>{progress.remainingText}</strong>
      </p>
      <span className="thing-meter form-meter">
        <span style={{ width: `${share * 100}%` }} />
      </span>
      <div className="form-axis thing-digits">
        <span>{numberText(progress.format, progress.current, progress.unit)}</span>
        <span>{numberText(progress.format, progress.target, progress.unit)}</span>
      </div>
      <FormFooter state={state} label={state.label ?? progress.paceText} />
    </>
  );
}

// 1.2.1 几期的柱子、1.3.3 横条

export function ColumnsForm(props: { columns: Of<"columns">; state: FormState }) {
  const { columns, state } = props;
  const text = (value: number) => numberText(columns.format, value);
  const [picked, scrub] = useScrub(
    columns.items.length,
    (index) => {
      const item = columns.items[index]!;
      state.toggle(item.detail ?? item.label, { kind: "figure", eyebrow: item.label, value: text(item.value) });
    },
    state.reset,
  );
  const top = Math.max(...columns.items.map((item) => item.value), 1e-6);
  const lit = picked ?? columns.highlight ?? columns.items.length - 1;
  return (
    <>
      <div className="form-columns" {...scrub}>
        {columns.items.map((item, index) => (
          <span key={index} className={`form-column ${index === lit ? "on" : ""}`}>
            <span className="form-column-bar" style={{ height: `${Math.max(item.value / top, 0.04) * 100}%` }} />
            <span className="form-tiny">{item.label}</span>
          </span>
        ))}
      </div>
      <FormFooter state={state} />
    </>
  );
}

export function BarsForm(props: { bars: Of<"bars">; state: FormState }) {
  const { bars, state } = props;
  const text = (value: number) => numberText(bars.format, Math.abs(value));
  const top = Math.max(...bars.items.map((item) => Math.abs(item.value)), 1e-6);
  return (
    <>
      <div className="form-bars">
        {bars.items.slice(0, 4).map((item, index) => {
          const negative = item.value < 0;
          return (
            <div key={index} className="form-bar-row">
              <span className="form-note">{item.label}</span>
              <span className="form-bar-track">
                <span className={`form-bar ${negative ? "minus" : ""}`} style={{ width: `${(Math.abs(item.value) / top) * 100}%` }} />
              </span>
              <span className="form-note thing-digits">
                {bars.signed ? (negative ? bars.signed.negative : bars.signed.positive) : null}
                {text(item.value)}
              </span>
            </div>
          );
        })}
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 1.4.1 排行

export function RankingForm(props: { ranking: Of<"ranking">; state: FormState }) {
  const { ranking, state } = props;
  return (
    <>
      <ol className="form-rows">
        {ranking.items.slice(0, 4).map((item, index) => (
          <li key={index} className={index === ranking.highlight ? "on" : ""}>
            <span className="form-rank thing-digits">{index + 1}</span>
            {item.icon ? <ClayObject name={item.icon} size={18} /> : null}
            <span className="form-note grow">{item.label ?? item.detail}</span>
            <span className="form-note thing-digits">{item.valueText}</span>
          </li>
        ))}
      </ol>
      <FormFooter state={state} />
    </>
  );
}

// 1.7.3 连着打卡

export function CheckinForm(props: { checkin: Of<"checkin">; state: FormState }) {
  const { checkin, state } = props;
  const days = checkin.history.slice(-14);
  return (
    <>
      <span className="thing-spacer" />
      <div className="form-dots" aria-label={t("thing.form.streak", { count: checkin.streak })}>
        {days.map((done, index) => (
          <span key={index} className={`${done ? "on" : ""} ${index === days.length - 1 ? "today" : ""}`} />
        ))}
      </div>
      <FormFooter state={state} label={state.label ?? (checkin.doneToday ? checkin.doneLabel : checkin.pendingLabel)} />
    </>
  );
}

// 1.3.1、1.3.2 几天的走势线

export function LineForm(props: { line: Of<"line">; state: FormState }) {
  const { line, state } = props;
  const all = [...line.series, ...(line.plan ?? []), ...(line.target !== undefined ? [line.target] : [])];
  const low = Math.min(...all);
  const high = Math.max(...all);
  const { d, points } = pathOf(line.series, 40, low, high);
  const plan = line.plan && line.plan.length > 1 ? pathOf(line.plan, 40, low, high).d : undefined;
  const target = line.target !== undefined ? pathOf([line.target, line.target], 40, low, high).points[0]![1] : undefined;
  const last = points[points.length - 1];
  return (
    <>
      <div className="form-chart">
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
          {target !== undefined ? <line x1="0" x2="100" y1={target} y2={target} className="form-guide" vectorEffect="non-scaling-stroke" /> : null}
          {plan ? <path d={plan} className="form-guide" vectorEffect="non-scaling-stroke" /> : null}
          <path d={d} className="form-stroke" vectorEffect="non-scaling-stroke" />
        </svg>
        {last ? <span className="form-end" style={{ left: `${last[0]}%`, top: `${(last[1] / 40) * 100}%` }} /> : null}
      </div>
      <div className="form-axis thing-digits">
        <span>{line.labels[0]}</span>
        <span>{line.labels[line.labels.length - 1]}</span>
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 1.2.2 几个圈

export function RingsForm(props: { rings: Of<"rings">; state: FormState }) {
  const size = props.state.large ? 76 : 50;
  return (
    <>
      <div className="form-rings">
        {props.rings.items.map((item, index) => (
          <div key={index} className="form-ring-item">
            <Dial share={item.reference > 0 ? Math.min(item.value / item.reference, 1) : 0} size={size} stroke={6} />
            <span className="form-tiny">{item.label}</span>
          </div>
        ))}
      </div>
      <FormFooter state={props.state} />
    </>
  );
}

// 1.2.5 子弹图、1.4.5 前后、1.4.7 漏斗

export function MetersForm(props: { meters: Of<"meters">; state: FormState }) {
  const { meters, state } = props;
  const top = Math.max(...meters.items.flatMap((item) => [item.value, item.reference]), 1e-6);
  const format = chartNumber(meters.items.flatMap((item) => [item.value, item.reference]));
  return (
    <>
      <div className="form-bars">
        {meters.variant === "dumbbell" && (meters.beforeLabel || meters.afterLabel) ? (
          <p className="form-tiny mute">{[meters.beforeLabel, meters.afterLabel].filter(Boolean).join(" → ")}</p>
        ) : null}
        {meters.items.map((item, index) => {
          const value = (item.value / top) * 100;
          const reference = (item.reference / top) * 100;
          const on = index === meters.highlight;
          return (
            <div key={index} className={`form-bar-row ${on ? "on" : ""}`}>
              <span className="form-note">{item.label}</span>
              <span className={`form-bar-track ${meters.variant}`}>
                {meters.variant === "dumbbell" ? (
                  <>
                    <span className="form-dumbbell" style={{ left: `${Math.min(value, reference)}%`, width: `${Math.abs(value - reference)}%` }} />
                    <span className="form-pip before" style={{ left: `${reference}%` }} />
                    <span className="form-pip" style={{ left: `${value}%` }} />
                  </>
                ) : (
                  <>
                    <span className="form-bar" style={{ width: `${value}%` }} />
                    {meters.variant === "bullet" ? <span className="form-mark" style={{ left: `${reference}%` }} /> : null}
                  </>
                )}
              </span>
              <span className="form-note thing-digits">{format(item.value)}{item.unit ? ` ${item.unit}` : ""}</span>
            </div>
          );
        })}
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 1.5.1 一个饼

export function DonutForm(props: { donut: Of<"donut">; state: FormState }) {
  const { donut, state } = props;
  const size = state.large ? 112 : 76;
  const stroke = 12;
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const total = donut.slices.reduce((sum, slice) => sum + slice.share, 0) || 1;
  let offset = 0;
  return (
    <>
      <div className="form-donut">
        <span className="form-dial" style={{ width: size, height: size }}>
          <svg width={size} height={size} aria-hidden>
            {donut.slices.map((slice, index) => {
              const share = slice.share / total;
              const circle = (
                <circle key={index} cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className={`form-slice s${index}`} strokeDasharray={`${Math.max(length * share - 2, 0)} ${length}`} strokeDashoffset={-offset * length} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
              );
              offset += share;
              return circle;
            })}
          </svg>
          <span className="form-dial-inner form-note thing-digits">{donut.totalText}</span>
        </span>
        <ul className="form-legend">
          {donut.slices.map((slice, index) => (
            <li key={index}>
              <span className={`form-swatch s${index}`} />
              <span className="form-tiny grow">{slice.label}</span>
              <span className="form-tiny thing-digits">{slice.valueText}</span>
            </li>
          ))}
        </ul>
      </div>
      <FormFooter state={state} />
    </>
  );
}

// 1.2.4 几条小走势、1.2.7 几个行情

export function MinisForm(props: { minis: Of<"minis">; state: FormState }) {
  const { minis, state } = props;
  return (
    <>
      <ul className="form-rows">
        {minis.items.map((item, index) => (
          <li key={index} className={index === minis.highlight ? "on" : ""}>
            <span className="form-note grow">{item.label}</span>
            {minis.variant === "spark" && item.series && item.series.length > 1 ? (
              <svg className="form-mini" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
                <path d={pathOf(item.series).d} className="form-stroke" vectorEffect="non-scaling-stroke" />
              </svg>
            ) : item.value ? (
              <span className="form-note thing-digits">{item.value}</span>
            ) : null}
            <span className={`form-tiny thing-digits ${item.change.startsWith("-") || item.change.startsWith("−") ? "accent" : ""}`}>{item.change}</span>
          </li>
        ))}
      </ul>
      <FormFooter state={state} />
    </>
  );
}
