/**
 * 图卡的画布和几种图（apps/apple/Sofy/Design/Charts.swift）。所有的图只有一个做法——「一张卡，一个主角」：
 * 画布铺一层极淡的强调色渐变；主角是强调色、最大的字、带颜色的投影；配角是白色的小物件、柔和的中性投影、墨色字；
 * 线上不写字，关系写在名字下面。图里的节点一个接一个出来（每个晚 170ms）。
 */
import { Fragment, useEffect, useId, useState, type CSSProperties } from "react";
import { locale, t } from "../i18n.ts";
import type { Anatomy, ChartBar, ChartBranch, ChartModel, ChartNode, ChartPoint } from "@sofy/client/cards/anatomy";
import { guessObject, type EventCore } from "@sofy/client/cards/event";
import { Check } from "./icons.tsx";
import { charCount, firstChar, type Card } from "@sofy/client/cards/model";
import { ClayImage, FitText, prefersReducedMotion, useWidth } from "./primitives.tsx";
import { toneName } from "./words.ts";

/** 一个接一个出来：第 index 个晚 index × 170ms。 */
function rise(index: number): CSSProperties {
  return { "--sc-i": index } as CSSProperties;
}

/** 画布里的一张图：外面铺色场，里面留 20。 */
export function ChartView(props: { model: ChartModel; folded?: boolean; onMore?: () => void }) {
  const { model } = props;
  const folded = props.folded ?? true;
  const onMore = props.onMore ?? (() => {});
  return (
    <div className="sc-chart">
      {model.kind === "flow" && <FlowChart steps={model.steps} focus={model.focus} folded={folded} onMore={onMore} />}
      {model.kind === "bars" && <BarsChart bars={model.bars} focus={model.focus} />}
      {model.kind === "network" && <NetworkChart lead={model.lead} others={model.others} ties={model.ties} />}
      {model.kind === "tree" && <TreeChart root={model.root} branches={model.branches} focus={model.focus} />}
      {model.kind === "quadrant" && <QuadrantChart model={model} />}
      {model.kind === "track" && <TrackChart progress={model.progress} lead={model.lead} start={model.start} end={model.end} />}
    </div>
  );
}

/** 一个圆：配角白底墨字，主角强调色白字。里面写名字的第一个字（宋体），或者一个编号；做完的是一个对勾。 */
export function ChartDisc(props: { label: string; size: number; lead?: boolean; done?: boolean }) {
  return (
    <span className={`sc-disc ${props.lead ? "lead" : ""}`} style={{ width: props.size, height: props.size, fontSize: props.size * 0.42 }}>
      {props.done ? <Check size={Math.round(props.size * 0.36 * 1.6)} weight={2.4} /> : <span className="sc-disc-label">{props.label}</span>}
    </span>
  );
}

// MARK: 步骤

/** 竖排的步骤：编号白圆串在一条细线上，现在要做的那一步是强调色的圆、强调色的字。卡片上最多排 4 步：从主角的前一步开始。 */
function FlowChart(props: { steps: ChartNode[]; focus: number | null; folded: boolean; onMore: () => void }) {
  const { steps, focus } = props;
  let start = 0;
  let end = steps.length;
  if (props.folded && steps.length > 4) {
    start = Math.min(Math.max((focus ?? 0) - 1, 0), steps.length - 4);
    end = start + 4;
  }
  const shown = Array.from({ length: end - start }, (_, offset) => start + offset);
  const integer = new Intl.NumberFormat(locale);
  return (
    <div className="sc-flow">
      {start > 0 && <p className="sc-flow-note top">{t("card.steps.done", { count: start })}</p>}
      {shown.map((index, order) => {
        const step = steps[index]!;
        const isLead = index === focus;
        const last = index === end - 1;
        const touchesLead = focus !== null && (focus === index || focus === index + 1);
        return (
          <div className={`sc-flow-row sc-rise ${last ? "last" : ""}`} style={rise(order)} key={index}>
            {!last && <span className={`sc-flow-line ${touchesLead ? "lead" : ""}`} />}
            <span className="sc-flow-disc">
              <ChartDisc label={integer.format(index + 1)} size={isLead ? 36 : 32} lead={isLead} done={step.done ?? false} />
            </span>
            <span className={`sc-flow-text ${isLead ? "lead" : ""}`}>
              <span className={isLead ? "sc-flow-lead" : `sc-node ${step.done ? "muted" : ""}`}>{step.name}</span>
              {step.note !== undefined && <span className="sc-sub">{step.note}</span>}
            </span>
          </div>
        );
      })}
      {end < steps.length && (
        <button type="button" className="sc-flow-note more" onClick={props.onMore}>
          {t("card.more.steps", { count: steps.length - end })}
        </button>
      )}
    </div>
  );
}

// MARK: 柱子

/** 柱子：配角白柱、柔和投影；主角强调色、带颜色的投影。数写在柱子上面，宋体。 */
function BarsChart(props: { bars: ChartBar[]; focus: number }) {
  const top = Math.max(...props.bars.map((bar) => bar.value), 0.0001);
  return (
    <div className="sc-bars">
      {props.bars.map((bar, index) => {
        const isLead = index === props.focus;
        return (
          <div className={`sc-bar sc-rise ${isLead ? "lead" : ""}`} style={rise(index)} key={index}>
            <FitText className="sc-bar-value" text={bar.display} min={0.7} />
            <span className="sc-bar-fill" style={{ height: Math.max((128 * bar.value) / top, 8) }} />
            <FitText className="sc-bar-label" text={bar.label} min={0.8} />
          </div>
        );
      })}
    </div>
  );
}

// MARK: 关系

/** 关系：主角在中间，配角排在一圈很淡的轨道上。主角伸向配角的线从强调色淡出去；配角之间的关系沿着轨道画弧。 */
function NetworkChart(props: { lead: ChartNode; others: ChartNode[]; ties: { from: number; to: number }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>(313);
  const gradient = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const height = 340;
  const cx = width / 2;
  const cy = height / 2;
  // 留出圆的一半和名字的宽、高。
  const radius = Math.max(Math.min(width / 2 - 46, height / 2 - 70), 60);
  const count = Math.max(props.others.length, 1);
  const points = props.others.map((_, index) => {
    const angle = -Math.PI / 2 + (index / count) * 2 * Math.PI;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius, angle };
  });
  const arcs = props.ties.flatMap((tie) => {
    const a = points[tie.from];
    const b = points[tie.to];
    if (!a || !b) return [];
    let delta = b.angle - a.angle;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    return [`M${a.x} ${a.y}A${radius} ${radius} 0 0 ${delta > 0 ? 1 : 0} ${b.x} ${b.y}`];
  });
  const spokes = points.map((point) => {
    const dx = point.x - cx;
    const dy = point.y - cy;
    const length = Math.max(Math.hypot(dx, dy), 1);
    return { x1: cx + (dx / length) * 30, y1: cy + (dy / length) * 30, x2: point.x - (dx / length) * 22, y2: point.y - (dy / length) * 22 };
  });
  return (
    <div ref={ref} className="sc-network" style={{ height }}>
      <svg className="sc-network-lines" width={width} height={height} aria-hidden>
        <defs>
          {spokes.map((spoke, index) => (
            <linearGradient key={index} id={`${gradient}-${index}`} gradientUnits="userSpaceOnUse" x1={spoke.x1} y1={spoke.y1} x2={spoke.x2} y2={spoke.y2}>
              <stop offset="0" className="sc-spoke-from" />
              <stop offset="1" className="sc-spoke-to" />
            </linearGradient>
          ))}
        </defs>
        <circle className="sc-network-ring" cx={cx} cy={cy} r={radius} />
        {arcs.map((d, index) => (
          <path key={index} className="sc-network-tie" d={d} />
        ))}
        {spokes.map((spoke, index) => (
          <line key={index} className="sc-network-spoke" {...spoke} stroke={`url(#${gradient}-${index})`} />
        ))}
      </svg>
      {props.others.map((node, index) => {
        const point = points[index]!;
        // 上半圈的名字挂在圆上面，下半圈的挂在下面，都朝外，不压到中间的主角。
        const above = point.y < cy - radius * 0.25;
        return (
          <Fragment key={index}>
            <span className="sc-at sc-rise" style={{ left: point.x, top: point.y, ...rise(index + 1) }}>
              <ChartDisc label={firstChar(node.name)} size={44} />
            </span>
            <span className={`sc-net-label sc-rise ${above ? "above" : "below"}`} style={{ left: point.x, top: point.y + (above ? -1 : 1) * (22 + 4 + 20), ...rise(index + 1) }}>
              <FitText className="sc-node" text={node.name} min={0.85} />
              {node.note !== undefined && <FitText className="sc-sub" text={node.note} min={0.85} />}
            </span>
          </Fragment>
        );
      })}
      <span className="sc-at sc-rise" style={{ left: cx, top: cy, ...rise(0) }}>
        <ChartDisc label={firstChar(props.lead.name)} size={60} lead />
      </span>
      {/* 主角的名字只有一个字时圆里已经写了，不再重复。 */}
      {charCount(props.lead.name) > 1 && (
        <span className="sc-at sc-net-lead" style={{ left: cx, top: cy + 30 + 12 }}>
          {props.lead.name}
        </span>
      )}
    </div>
  );
}

// MARK: 结构

/** 一行左边的线：一段竖线（从上一行接下来，最后一行只到这行的中线），一段横线伸向这一行。 */
function Connector(props: { x: number; end: number; gap: number; last: boolean; lead: boolean }) {
  const vertical: CSSProperties = props.last ? { left: props.x - 0.75, top: -props.gap, height: props.gap + 10 } : { left: props.x - 0.75, top: -props.gap, bottom: 0 };
  return (
    <>
      <span className="sc-tree-v" style={vertical} aria-hidden />
      <span
        className={`sc-tree-h ${props.lead ? "lead" : ""}`}
        style={{ left: props.x, top: 9, width: Math.max(props.end - props.x, 0), height: props.lead ? 2 : 1.5 }}
        aria-hidden
      />
    </>
  );
}

/** 结构：根是墨色胶囊里的白色宋体字，枝是粗一点的墨色字，叶 15 半粗加灰的注。主角是一片叶：强调色的字，前面一个强调色的点。 */
function TreeChart(props: { root: string; branches: ChartBranch[]; focus: { branch: number; leaf: number } | null }) {
  return (
    <div className="sc-tree">
      <span className="sc-tree-root">{props.root}</span>
      {props.branches.map((branch, index) => (
        <div className="sc-tree-branch sc-rise" style={rise(index)} key={index}>
          <Connector x={18} end={24} gap={12} last={index === props.branches.length - 1} lead={false} />
          <p className="sc-tree-name">{branch.name}</p>
          {branch.leaves.map((leaf, leafIndex) => {
            const isLead = props.focus?.branch === index && props.focus.leaf === leafIndex;
            return (
              <div className={`sc-tree-leaf ${isLead ? "lead" : ""}`} style={{ paddingInlineStart: 28 - (isLead ? 16 : 0) }} key={leafIndex}>
                <Connector x={8} end={28 - (isLead ? 20 : 4)} gap={8} last={leafIndex === branch.leaves.length - 1} lead={isLead} />
                {isLead && <span className="sc-tree-dot" aria-hidden />}
                <span className="sc-tree-leaf-text">
                  <span className="sc-node">{leaf.name}</span>
                  {leaf.note !== undefined && <span className="sc-sub">{leaf.note}</span>}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// MARK: 分布

/** 分布：两条细线分出四块，四头写轴的名字；配角是白色小圆，主角是强调色的圆，名字也是强调色。 */
function QuadrantChart(props: { model: { xLow: string; xHigh: string; yLow: string; yHigh: string; points: ChartPoint[]; focus: number } }) {
  const { model } = props;
  const [ref, width] = useWidth<HTMLDivElement>(313);
  const height = 260;
  // 上下各留出写轴名的地方。
  const plot = { x: 0, y: 24, width, height: height - 48 };
  const midX = plot.x + plot.width / 2;
  const midY = plot.y + plot.height / 2;
  return (
    <div ref={ref} className="sc-quad" style={{ height }}>
      <svg className="sc-quad-cross" width={width} height={height} aria-hidden>
        <path d={`M${midX} ${plot.y}V${plot.y + plot.height}M${plot.x} ${midY}H${plot.x + plot.width}`} />
      </svg>
      <span className="sc-at sc-quad-axis" style={{ left: midX, top: 8 }}>
        {model.yHigh}
      </span>
      <span className="sc-at sc-quad-axis" style={{ left: midX, top: height - 8 }}>
        {model.yLow}
      </span>
      <span className="sc-at sc-quad-axis" style={{ left: 24, top: midY - 12 }}>
        {model.xLow}
      </span>
      <span className="sc-at sc-quad-axis" style={{ left: width - 24, top: midY - 12 }}>
        {model.xHigh}
      </span>
      {model.points.map((point, index) => {
        const isLead = index === model.focus;
        const x = plot.x + plot.width * point.x;
        const y = plot.y + plot.height - plot.height * point.y;
        return (
          <Fragment key={index}>
            <span className={`sc-at sc-quad-dot sc-rise ${isLead ? "lead" : ""}`} style={{ left: x, top: y, ...rise(index) }} />
            <span className={`sc-at sc-quad-name sc-rise ${isLead ? "lead" : ""}`} style={{ left: x, top: y + (isLead ? 22 : 18), ...rise(index) }}>
              {point.name}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}

// MARK: 进度

/** 进度：一条轨道，起点到终点；走过的那段是强调色，「现在」是一个强调色的圆，名字写在上面。出现时从起点走过去。 */
function TrackChart(props: { progress: number; lead: string; start?: string | undefined; end?: string | undefined }) {
  const [ref, width] = useWidth<HTMLDivElement>(273);
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? props.progress : 0));
  useEffect(() => {
    const timer = setTimeout(() => setShown(props.progress), 100);
    return () => clearTimeout(timer);
  }, [props.progress]);
  const x = width * Math.min(Math.max(shown, 0), 1);
  return (
    <div className="sc-track">
      <div ref={ref} className="sc-track-rail">
        <div className="sc-track-bar">
          <span className="sc-track-line" />
          <span className="sc-track-done" style={{ width: x }} />
          <span className="sc-track-dot" style={{ transform: `translateX(${Math.min(Math.max(x - 9, 0), width - 18)}px)` }} />
          <span className="sc-track-lead" style={{ transform: `translateX(${Math.min(Math.max(x - 20, 0), Math.max(width - 80, 0))}px)` }}>
            {props.lead}
          </span>
        </div>
      </div>
      <div className="sc-track-ends">
        {props.start !== undefined && <span>{props.start}</span>}
        {props.end !== undefined && <span className="sc-track-end">{props.end}</span>}
      </div>
    </div>
  );
}

// MARK: 缩略图

/** 近期一行里的缩略图（56，方块里 40）：图卡是淡强调色画布上的剪影，事卡是任务色方块加黏土物件，认不出物件才写类型名的水印字。 */
export function CardThumbnail(props: { card: Card; core: EventCore | null; anatomy: Anatomy; size?: number }) {
  const size = props.size ?? 56;
  const radius = size * 0.3;
  const { core } = props;
  if (core) {
    const object = guessObject(props.card.title + (props.card.detail ?? ""));
    return (
      <span className={`sc-thumb event tone-${core.tone} ${object ? "" : "clip"}`} style={{ width: size, height: size, borderRadius: radius }} aria-hidden>
        {object ? (
          <ClayImage name={object} size={Math.round(size * 0.86)} className="sc-thumb-object" />
        ) : (
          <span className="sc-thumb-mark" style={{ fontSize: size * 0.72, right: -size * 0.1, bottom: -size * 0.16 }}>
            {firstChar(toneName(core.tone))}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className="sc-thumb chart" style={{ width: size, height: size, borderRadius: radius }} aria-hidden>
      <Silhouette anatomy={props.anatomy} size={size * 0.6} />
    </span>
  );
}

/** 剪影：只画形状，一个强调色的主角加几个淡的配角。 */
function Silhouette(props: { anatomy: Anatomy; size: number }) {
  const w = props.size;
  const h = props.size;
  const shapes: { kind: "rect" | "circle" | "line" | "ring"; lead?: boolean; x?: number; y?: number; width?: number; height?: number; r?: number }[] = [];
  switch (props.anatomy.chart?.kind) {
    case "flow":
      shapes.push({ kind: "line", x: w * 0.2, y: h * 0.1, height: h * 0.8 });
      [0.15, 0.5, 0.85].forEach((at, index) => {
        const lead = index === 1;
        shapes.push({ kind: "circle", lead, x: w * 0.2, y: h * at, r: lead ? 5 : 3.5 });
        shapes.push({ kind: "rect", lead, x: w * 0.42, y: h * at - 1.5, width: w * (lead ? 0.55 : 0.4), height: 3, r: 1.5 });
      });
      break;
    case "bars":
      [0.5, 0.95, 0.65].forEach((value, index) => {
        const bw = w / 4.2;
        shapes.push({ kind: "rect", lead: index === 1, x: index * (bw + w * 0.12) + w * 0.04, y: h * (1 - value), width: bw, height: h * value, r: 2 });
      });
      break;
    case "track":
      shapes.push({ kind: "rect", x: 0, y: h / 2 - 1, width: w, height: 2, r: 1 });
      shapes.push({ kind: "rect", lead: true, x: 0, y: h / 2 - 1, width: w * 0.6, height: 2, r: 1 });
      shapes.push({ kind: "circle", lead: true, x: w * 0.6, y: h / 2, r: 5 });
      break;
    case "network":
    case "quadrant":
    case "tree":
      shapes.push({ kind: "ring", x: w / 2, y: h / 2, r: w * 0.4 });
      shapes.push({ kind: "circle", lead: true, x: w / 2, y: h / 2, r: 5 });
      break;
    default:
      if (props.anatomy.key) {
        shapes.push({ kind: "rect", lead: true, x: 0, y: h * 0.25, width: w * 0.7, height: h * 0.32, r: 3 });
        shapes.push({ kind: "rect", x: 0, y: h * 0.7, width: w * 0.9, height: 3, r: 1.5 });
      } else {
        [0.9, 0.75, 0.55].forEach((fraction, index) => {
          shapes.push({ kind: "rect", lead: index === 0, x: 0, y: h * (0.18 + index * 0.3), width: w * fraction, height: 3, r: 1.5 });
        });
      }
  }
  return (
    <svg className="sc-silhouette" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {shapes.map((shape, index) => {
        const className = shape.lead ? "lead" : "faint";
        switch (shape.kind) {
          case "rect":
            return <rect key={index} className={className} x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.r} />;
          case "circle":
            return <circle key={index} className={className} cx={shape.x} cy={shape.y} r={shape.r} />;
          case "line":
            return <rect key={index} className="faint" x={(shape.x ?? 0) - 0.75} y={shape.y} width={1.5} height={shape.height} />;
          case "ring":
            return <circle key={index} className="ring" cx={shape.x} cy={shape.y} r={shape.r} />;
        }
      })}
    </svg>
  );
}
