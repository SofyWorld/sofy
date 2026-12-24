/**
 * 卡片上的几个小记号，自己画（不依赖界面那套图标）：箭头、对勾、日历、放大镜、星、书页、闹钟、关闭。
 * 照 iPhone 上 SF Symbols 的样子和粗细，颜色跟着字（currentColor），读屏不念。
 */
import type { CSSProperties } from "react";

interface MarkProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

function svgProps(size: number, props: MarkProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    "aria-hidden": true,
    focusable: false,
    className: `sc-mark ${props.className ?? ""}`,
    style: props.style,
  } as const;
}

const STROKE = { stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

const CHEVRONS = {
  down: "M3.5 6 8 10.5 12.5 6",
  up: "M3.5 10 8 5.5 12.5 10",
  right: "M6 3.5 10.5 8 6 12.5",
  left: "M10 3.5 5.5 8 10 12.5",
} as const;

/** chevron.down / chevron.up / chevron.right / chevron.left，13 号半粗。 */
export function Chevron(props: MarkProps & { direction: keyof typeof CHEVRONS }) {
  const size = props.size ?? 13;
  return (
    <svg {...svgProps(size, props)}>
      <path d={CHEVRONS[props.direction]} strokeWidth={2} {...STROKE} />
    </svg>
  );
}

/** checkmark。 */
export function Check(props: MarkProps & { weight?: number }) {
  const size = props.size ?? 13;
  return (
    <svg {...svgProps(size, props)}>
      <path d="M3.2 8.7 6.5 11.8 12.8 4.6" strokeWidth={props.weight ?? 2.2} {...STROKE} />
    </svg>
  );
}

/** calendar：一页日历，上面一道实的。 */
export function CalendarMark(props: MarkProps) {
  const size = props.size ?? 13;
  return (
    <svg {...svgProps(size, props)}>
      <rect x="1.6" y="2.6" width="12.8" height="11.8" rx="2.6" strokeWidth={1.5} {...STROKE} />
      <path d="M1.6 5.4a2.8 2.8 0 0 1 2.8-2.8h7.2a2.8 2.8 0 0 1 2.8 2.8v1.4H1.6z" fill="currentColor" />
      <path d="M5 1.2v2.4M11 1.2v2.4" strokeWidth={1.5} {...STROKE} />
    </svg>
  );
}

/** magnifyingglass。 */
export function Magnifier(props: MarkProps) {
  const size = props.size ?? 14;
  return (
    <svg {...svgProps(size, props)}>
      <circle cx="6.9" cy="6.9" r="4.9" strokeWidth={1.7} {...STROKE} />
      <path d="m10.6 10.6 3.6 3.6" strokeWidth={1.9} {...STROKE} />
    </svg>
  );
}

/** 五角星的十个角，从最上面那个起顺时针。 */
function starPoints(): [number, number][] {
  return Array.from({ length: 10 }, (_, index) => {
    const angle = ((-90 + index * 36) * Math.PI) / 180;
    const radius = index % 2 === 0 ? 7.4 : 3.1;
    return [8 + Math.cos(angle) * radius, 8.5 + Math.sin(angle) * radius] as [number, number];
  });
}

const STAR = starPoints();
const STAR_PATH = `M${STAR.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`;
// 左半颗：最上面的角、左边四个角、最下面那个凹进去的角。
const HALF_PATH = `M${[0, 9, 8, 7, 6, 5].map((index) => STAR[index]!.map((value) => value.toFixed(2)).join(" ")).join("L")}Z`;

/** star.fill / star.leadinghalf.filled / star。 */
export function Star(props: MarkProps & { fill: "full" | "half" | "empty" }) {
  const size = props.size ?? 11;
  return (
    <svg {...svgProps(size, props)}>
      {props.fill === "full" ? (
        <path d={STAR_PATH} fill="currentColor" stroke="currentColor" strokeWidth={1} strokeLinejoin="round" />
      ) : (
        <>
          {props.fill === "half" && <path d={HALF_PATH} fill="currentColor" />}
          <path d={STAR_PATH} strokeWidth={1.3} {...STROKE} />
        </>
      )}
    </svg>
  );
}

/** book.pages：摊开的一本书。 */
export function BookPages(props: MarkProps) {
  const size = props.size ?? 12;
  return (
    <svg {...svgProps(size, props)}>
      <path
        d="M8 4.3C6.5 3.1 4.3 2.7 1.8 2.9v9.6c2.5-.2 4.7.2 6.2 1.4 1.5-1.2 3.7-1.6 6.2-1.4V2.9c-2.5-.2-4.7.2-6.2 1.4ZM8 4.3v9.6"
        strokeWidth={1.4}
        {...STROKE}
      />
    </svg>
  );
}

/** alarm.fill：实心的闹钟，指针是底色。 */
export function Alarm(props: MarkProps & { hands: string }) {
  const size = props.size ?? 15;
  return (
    <svg {...svgProps(size, props)}>
      <circle cx="8" cy="9" r="5.6" fill="currentColor" />
      <path d="M1.5 4.7a2.6 2.6 0 0 1 3.6-3.4zM14.5 4.7a2.6 2.6 0 0 0-3.6-3.4z" fill="currentColor" />
      <path d="m4.3 14.6.9-1.2M11.7 14.6l-.9-1.2" strokeWidth={1.5} {...STROKE} />
      <path d="M8 6.1v3.1l2 1.2" style={{ stroke: props.hands }} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** xmark。 */
export function CloseMark(props: MarkProps) {
  const size = props.size ?? 14;
  return (
    <svg {...svgProps(size, props)}>
      <path d="m4 4 8 8M12 4l-8 8" strokeWidth={2} {...STROKE} />
    </svg>
  );
}
