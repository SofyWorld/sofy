/**
 * 这一组卡片自己要的几个图标：文件类型（照 iPhone 文件卡上的 SF Symbols 的意思）和卡片菜单里的好看、不要这样。
 * 和骨架图标（kit/Glyph.tsx）同一套四条规矩：一种墨色跟着文字走；实心墨块，细节靠挖空；24 格里画，线宽 2.9、圆头圆角；一眼看懂。
 * 文件类型的图标画在一页折了角的纸上（FileGlyph），所以挖空的缝细一点（1.6），小到 15 像素也分得清。
 */
import type { FileKind } from "@sofy/protocol";
import { useId, type CSSProperties, type ReactElement, type ReactNode } from "react";

interface Stroke {
  d: string;
  fill?: boolean;
  line?: number;
}

/** 墨是画上去；挖空只挖掉它之前画过的东西。 */
type Layer = { ink: Stroke[] } | { cut: Stroke[] };

type Pair = readonly [number, number];

const weight = 2.9;
const seam = 1.6;

const num = (value: number): string => String(Math.round(value * 1000) / 1000);

function path(points: readonly Pair[], close = false): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${num(x)} ${num(y)}`).join("") + (close ? "Z" : "");
}

const line = (...points: Pair[]): Stroke => ({ d: path(points), line: weight });
/** 挖出来的一道缝。 */
const slit = (...points: Pair[]): Stroke => ({ d: path(points), line: seam });
const solid = (d: string): Stroke => ({ d, fill: true });

function circle(cx: number, cy: number, r: number): string {
  return `M${num(cx - r)} ${num(cy)}A${num(r)} ${num(r)} 0 1 0 ${num(cx + r)} ${num(cy)}A${num(r)} ${num(r)} 0 1 0 ${num(cx - r)} ${num(cy)}Z`;
}

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${num(cx)} ${num(cy - ry)}A${num(rx)} ${num(ry)} 0 0 1 ${num(cx)} ${num(cy + ry)}A${num(rx)} ${num(ry)} 0 0 1 ${num(cx)} ${num(cy - ry)}Z`;
}

function roundRect(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2);
  const [a, b, c, d, rr] = [num(x + r), num(x + width - r), num(y + r), num(y + height - r), num(r)];
  return (
    `M${a} ${num(y)}H${b}A${rr} ${rr} 0 0 1 ${num(x + width)} ${c}V${d}A${rr} ${rr} 0 0 1 ${b} ${num(y + height)}` +
    `H${a}A${rr} ${rr} 0 0 1 ${num(x)} ${d}V${c}A${rr} ${rr} 0 0 1 ${a} ${num(y)}Z`
  );
}

/** 一页纸，右上角折过来一角（和骨架图标的「文件」同一种折法），折角四周挖一道缝。 */
function page(): string {
  const [left, top, right, bottom, fold, r] = [5.4, 2.8, 18.6, 21.2, 5.4, 2.4];
  return (
    `M${left + r} ${top}H${right - fold}L${right} ${top + fold}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}` +
    `H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`
  );
}

const sheet: Layer[] = [{ ink: [{ d: page(), fill: true, line: seam }] }, { cut: [slit([13.2, 1.2], [13.2, 8.2], [20.2, 8.2])] }];

const symbols = {
  // 一页字：纸上挖出三行。
  text: [...sheet, { cut: [slit([8.6, 12.2], [15.4, 12.2]), slit([8.6, 15.4], [15.4, 15.4]), slit([8.6, 18.4], [12.6, 18.4])] }],
  // 排好版的一页（PDF）：纸上挖出一个太阳和一道山脊。
  rich: [...sheet, { cut: [solid(circle(9.6, 12.4, 1.5)), slit([7.6, 19], [11, 15.2], [13.2, 17.4], [14.6, 16], [16.6, 18.2])] }],
  // 网页：实心的地球，挖出一道经线、一道赤道。
  globe: [{ ink: [solid(circle(12, 12, 9.2))] }, { cut: [{ d: ellipse(12, 12, 3.7, 9.2), line: seam }, slit([1.6, 12], [22.4, 12])] }],
  // 代码：</>。
  code: [{ ink: [line([8.4, 7.2], [3.6, 12], [8.4, 16.8]), line([15.6, 7.2], [20.4, 12], [15.6, 16.8]), line([13.5, 5.2], [10.5, 18.8])] }],
  // 表格：实心的一块，挖成三行三列。
  table: [
    { ink: [solid(roundRect(3.2, 4.4, 17.6, 15.2, 3.2))] },
    { cut: [slit([1.6, 9.4], [22.4, 9.4]), slit([1.6, 14.5], [22.4, 14.5]), slit([9.1, 2.8], [9.1, 21.2]), slit([14.9, 2.8], [14.9, 21.2])] },
  ],
  // 幻灯片：两张横着叠的片子，前面一张四周挖出一圈缝压在上面（和骨架图标的「复制」同一种叠法）。
  slides: [
    { ink: [solid(roundRect(7.6, 4, 13.4, 10, 2.4))] },
    { cut: [solid(roundRect(1.4, 7.6, 16.8, 13.4, 4))] },
    { ink: [solid(roundRect(3, 9.2, 13.6, 10.2, 2.4))] },
  ],
  // 电子书：合上的一本，挖出书脊和底下的书页。
  book: [{ ink: [solid(roundRect(5, 2.8, 14.4, 18.4, 2.6))] }, { cut: [slit([8.4, 1], [8.4, 23]), slit([8.4, 17.4], [21, 17.4])] }],
  // 认不出的文件：一页空白的纸。
  file: sheet,
  // 好看：竖起的大拇指，左边一截袖口，中间留一道缝。
  thumb: [
    {
      ink: [
        solid(roundRect(2.6, 10.4, 4.2, 10.4, 1.6)),
        {
          d: "M9.4 10.8L12.5 4.6C13 3.6 14.5 3.6 15 4.6C15.4 5.4 15.3 6.4 15 7.3L14.4 9.6H18.6C20 9.6 21 10.9 20.7 12.2L19.3 18.8C19 20 18.1 20.8 16.9 20.8H9.4Z",
          fill: true,
          line: seam,
        },
      ],
    },
  ],
} satisfies Record<string, Layer[]>;

type SymbolName = keyof typeof symbols;

function paint(stroke: Stroke, color: string, key: string): ReactElement {
  return (
    <path
      key={key}
      d={stroke.d}
      fill={stroke.fill ? color : "none"}
      stroke={stroke.line ? color : undefined}
      strokeWidth={stroke.line}
      strokeLinecap={stroke.line ? "round" : undefined}
      strokeLinejoin={stroke.line ? "round" : undefined}
    />
  );
}

function Art(props: { name: SymbolName; size: number; className?: string; style?: CSSProperties; flip?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const masks: ReactElement[] = [];
  let content: ReactNode[] = [];
  (symbols[props.name] as Layer[]).forEach((layer, index) => {
    if ("cut" in layer) {
      const mask = `body-glyph-${id}-${index}`;
      masks.push(
        <mask key={mask} id={mask} maskUnits="userSpaceOnUse" x="-1" y="-1" width="26" height="26">
          <rect x="-1" y="-1" width="26" height="26" fill="#fff" />
          {layer.cut.map((stroke, i) => paint(stroke, "#000", String(i)))}
        </mask>,
      );
      content = [
        <g key={mask} mask={`url(#${mask})`}>
          {content}
        </g>,
      ];
    } else {
      content.push(...layer.ink.map((stroke, i) => paint(stroke, "currentColor", `${index}-${i}`)));
    }
  });
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      className={props.className}
      style={{ flexShrink: 0, ...props.style }}
      aria-hidden="true"
      focusable="false"
    >
      {masks.length > 0 && <defs>{masks}</defs>}
      {props.flip ? <g transform="rotate(180 12 12)">{content}</g> : content}
    </svg>
  );
}

const KIND_SYMBOL: Record<FileKind, SymbolName> = {
  pdf: "rich",
  markdown: "text",
  text: "text",
  rtf: "text",
  word: "text",
  html: "globe",
  code: "code",
  csv: "table",
  excel: "table",
  powerpoint: "slides",
  epub: "book",
  other: "file",
};

/** 文件类型的符号。kind 是 null（还在传、不知道是什么）画一页空白的纸。 */
export function FileKindSymbol(props: { kind: FileKind | null; size: number; className?: string; style?: CSSProperties }) {
  return <Art name={props.kind ? KIND_SYMBOL[props.kind] : "file"} size={props.size} className={props.className} style={props.style} />;
}

/** 大拇指：好看朝上，不要这样朝下。 */
export function ThumbGlyph(props: { down?: boolean; size?: number }) {
  return <Art name="thumb" size={props.size ?? 18} flip={props.down} />;
}
