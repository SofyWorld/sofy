/**
 * 长期里他在看的一个数写成字、画成页（照 iPhone BodyViews.swift 的 MetricFormat、MetricPage）。
 * 近期「今天」里冒的那一行也从这里拿，两页说的是同一句话。
 */
import { useState, type CSSProperties } from "react";
import type { TrackedMetricView } from "@sofy/protocol";
import { lastDays, metricLead, niceTicks, plotted, sleepNight, trendFigure } from "@sofy/client/hub/long";
import { useNow, useWidth } from "../../cards/primitives.tsx";
import { t } from "../../i18n.ts";
import { useHub } from "../context.ts";
import { HubCompactRow, HubGroupLabel, HubListCard, SEPARATOR } from "../kit.tsx";
import { alertLine, averageLine, axisText, compare, duration, headline, metricParts, monthDay, nowDetail, weekdayNarrow, when } from "./format.ts";
import "./long.css";

/** 近期那一行的大字：这个数是什么、现在多少（昨晚只睡了 5 小时）。 */
export function metricHeadline(metric: TrackedMetricView): string {
  return headline(metric);
}

/** 近期那一行的灰字：和平常比、和他定的线比。 */
export function metricNowDetail(metric: TrackedMetricView): string | undefined {
  return nowDetail(metric, new Date());
}

/** 主角的数：数字用宋体粗体，单位是 14 半粗的无衬线。「6 时 48 分」「6,842」「58 次/分」。 */
export function MetricNumber(props: { metric: TrackedMetricView; value: number | null; size: number }) {
  return (
    <span className="long-number" style={{ "--number": `${props.size}px` } as CSSProperties}>
      {metricParts(props.metric, props.value).map((part, index) => (
        <span key={index} className={part.unit ? "long-number-unit" : "long-number-value"}>
          {part.text}
        </span>
      ))}
    </span>
  );
}

type Range = "week" | "month";

/**
 * 一个数的页面：推进主控台，近期和长期点开的是同一页。大标题，宋体大数和一句比平常，周、月两档的走势图
 * （最新那根强调色，他定的线是一条虚线），睡眠多一组分期，最后写他定的什么时候告诉他。要改都跟 Sofy 说。
 * 推进来以后手表又推了新数据，页面跟着换成最新的那块。
 */
export function MetricPage(props: { metric: TrackedMetricView }) {
  const hub = useHub();
  const now = useNow();
  const metric = hub.snapshot.hub.tracked?.metrics.find((item) => item.id === props.metric.id) ?? props.metric;
  // 隔一阵才量一次的数，一周里只有一两个点，先看一个月。
  const [range, setRange] = useState<Range>(() => (trendFigure(props.metric, new Date()) === "line" ? "month" : "week"));
  const days = range === "week" ? 7 : 30;
  // 他自己报的数：后端按信息写好的那句（还差 1.8 万，剩 67 天）就是这一页最该说的。
  const line = metric.unit === "custom" ? (metric.line ?? compare(metric, now)) : compare(metric, now);
  const night = sleepNight(metric);
  const stages = night
    ? (
        [
          [t("hub.long.stage.deep"), night.deep],
          [t("hub.long.stage.light"), night.light],
          [t("hub.long.stage.rem"), night.rem],
          [t("hub.long.stage.awake"), night.awake],
        ] as const
      ).flatMap(([name, minutes]) => (minutes !== undefined && minutes > 0 ? [{ name, minutes }] : []))
    : [];
  return (
    <div className="long-page">
      <header className="long-page-head">
        <h2 className="long-page-title">{metric.title}</h2>
        <p className="long-page-when">{when(metric, now)}</p>
        <MetricNumber metric={metric} value={metricLead(metric)} size={56} />
        {line ? <p className="long-page-line">{line}</p> : null}
      </header>

      <section className="long-trend surface">
        <RangePicker range={range} onChange={setRange} />
        <TrendChart metric={metric} days={days} now={now} />
        <p className="long-trend-note">{metric.days.length >= 2 ? averageLine(metric, days, now) : t("hub.long.trend.starting")}</p>
      </section>

      {stages.length > 0 ? (
        <section className="hub-section">
          <HubGroupLabel text={t("hub.long.stage.night")} />
          <HubListCard separatorInset={SEPARATOR.card}>
            {stages.map((stage) => (
              <HubCompactRow key={stage.name} text={stage.name} end={duration(stage.minutes)} />
            ))}
          </HubListCard>
        </section>
      ) : null}

      <section className="hub-section">
        <HubGroupLabel text={metric.target ? t("hub.long.metric.goal") : t("hub.long.metric.alert")} />
        <HubListCard separatorInset={SEPARATOR.card}>
          <HubCompactRow text={alertLine(metric)} />
        </HubListCard>
        {/* 还没设的时候那一行已经在说「跟 Sofy 说一声」，脚注就不重复了。 */}
        {metric.target || metric.alert?.below != null || metric.alert?.above != null ? (
          <p className="hub-note">{t("hub.long.metric.change")}</p>
        ) : null}
      </section>
    </div>
  );
}

/** 周、月两档：和系统的分段切换一样，选中的那段浮起一块白底。左右方向键也能换。 */
function RangePicker(props: { range: Range; onChange: (range: Range) => void }) {
  const ranges: Range[] = ["week", "month"];
  return (
    <div
      className="long-range"
      role="tablist"
      aria-label={t("hub.long.trend.range")}
      style={{ "--at": ranges.indexOf(props.range) } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        props.onChange(props.range === "week" ? "month" : "week");
      }}
    >
      <span className="long-range-thumb" aria-hidden />
      {ranges.map((range) => (
        <button
          key={range}
          type="button"
          role="tab"
          aria-selected={range === props.range}
          tabIndex={range === props.range ? 0 : -1}
          className="long-range-segment"
          onClick={() => props.onChange(range)}
        >
          {range === "week" ? t("hub.long.trend.week") : t("hub.long.trend.month")}
        </button>
      ))}
    </div>
  );
}

const CHART_HEIGHT = 180;
const AXIS = 44;
const LABELS = 24;

/**
 * 走势图：每天一根，最新那根强调色，其余淡墨；没数据的日子是三成高的浅柱，第一天也看得出这是一排每天一根的柱子。
 * 隔一阵量一次的数连成线、每次量的地方一个点；平均类的数平常的区间是一条浅底带子、每天一个点。
 * 累加的数平常一天是一条细虚线；他定了线就再画一条虚线。轴上的字 14，纵轴在右边。
 */
function TrendChart(props: { metric: TrackedMetricView; days: number; now: Date }) {
  const { metric, days } = props;
  const [box, width] = useWidth<HTMLDivElement>(320);
  const points = lastDays(metric, days, props.now);
  const latestDay = points[points.length - 1]?.day;
  const shape = trendFigure(metric, props.now);
  const barred = shape !== "line" && shape !== "band";
  const present = points.flatMap((point) => (point.value === null ? [] : [plotted(metric, point.value)]));
  const ghost = (present.length > 0 ? Math.max(...present) : 1) * 0.3;
  const showsUsual = shape === "progress" && metric.usual !== null && metric.alert === null;
  const rule = metric.alert?.below ?? metric.alert?.above;
  const band = shape === "band" ? metric.band : undefined;
  const scale = [
    ...present,
    ...(barred ? [ghost] : []),
    ...(band ? [plotted(metric, band.low), plotted(metric, band.high)] : []),
    ...(showsUsual ? [plotted(metric, metric.usual!)] : []),
    ...(rule !== undefined ? [plotted(metric, rule)] : []),
  ];
  const includesZero = barred;
  let low = scale.length > 0 ? Math.min(...scale) : 0;
  let high = scale.length > 0 ? Math.max(...scale) : 1;
  if (includesZero) low = Math.min(low, 0);
  else {
    const pad = Math.max((high - low) * 0.15, Math.abs(high) * 0.02, 0.5);
    low -= pad;
    high += pad;
  }
  const ticks = niceTicks(low, high, 3);
  const top = ticks[ticks.length - 1] ?? high;
  const bottom = ticks[0] ?? low;
  const plotRight = Math.max(width - AXIS, 40);
  const plotBottom = CHART_HEIGHT - LABELS;
  const slot = plotRight / days;
  const x = (index: number) => slot * (index + 0.5);
  const y = (value: number) => plotBottom - ((value - bottom) / (top - bottom || 1)) * (plotBottom - 6);
  const barWidth = Math.min(slot * (days > 7 ? 0.62 : 0.46), 28);
  const radius = days > 7 ? 2 : 4;
  const linePoints = points.flatMap((point, index) => (point.value === null ? [] : [{ x: x(index), y: y(plotted(metric, point.value)), lead: point.day === latestDay }]));

  return (
    <div ref={box} className="long-chart">
      <svg width={width} height={CHART_HEIGHT} role="img" aria-label={metric.title}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="long-chart-grid" x1={0} x2={plotRight} y1={y(tick)} y2={y(tick)} />
            <text className="long-chart-label" x={plotRight + 8} y={y(tick)} dominantBaseline="middle">
              {axisText(metric, tick)}
            </text>
          </g>
        ))}
        {band ? <rect className="long-chart-band" x={0} width={plotRight} y={y(plotted(metric, band.high))} height={Math.max(2, y(plotted(metric, band.low)) - y(plotted(metric, band.high)))} rx={4} /> : null}
        {barred
          ? points.map((point, index) => {
              const value = point.value === null ? ghost : plotted(metric, point.value);
              const height = Math.max(point.value === null ? 2 : 3, plotBottom - y(value));
              const kind = point.value === null ? "ghost" : point.day === latestDay ? "lead" : "quiet";
              return <rect key={point.day} className={`long-chart-bar ${kind}`} x={x(index) - barWidth / 2} width={barWidth} y={plotBottom - height} height={height} rx={Math.min(radius, barWidth / 2)} />;
            })
          : null}
        {shape === "line" && linePoints.length > 1 ? <polyline className="long-chart-line" points={linePoints.map((point) => `${point.x},${point.y}`).join(" ")} /> : null}
        {!barred
          ? linePoints.map((point, index) => <circle key={index} className={`long-chart-dot ${point.lead ? "lead" : ""}`} cx={point.x} cy={point.y} r={point.lead ? 5.5 : shape === "band" ? 3.5 : 3} />)
          : null}
        {showsUsual ? <line className="long-chart-rule usual" x1={0} x2={plotRight} y1={y(plotted(metric, metric.usual!))} y2={y(plotted(metric, metric.usual!))} /> : null}
        {rule !== undefined ? <line className="long-chart-rule" x1={0} x2={plotRight} y1={y(plotted(metric, rule))} y2={y(plotted(metric, rule))} /> : null}
        {points.map((point, index) =>
          days <= 7 ? (
            <text key={point.day} className="long-chart-label" x={x(index)} y={CHART_HEIGHT - 4} textAnchor="middle">
              {weekdayNarrow(point.date)}
            </text>
          ) : index % 7 === 0 ? (
            <text key={point.day} className="long-chart-label" x={slot * index} y={CHART_HEIGHT - 4}>
              {monthDay(point.date)}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}
