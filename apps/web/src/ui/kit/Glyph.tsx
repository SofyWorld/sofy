/**
 * 骨架上的图标（照 apps/apple/Sofy/Design/SofyGlyph.swift），颜色跟着文字走（currentColor）。四条规矩：
 * 1. 图标在玻璃层上，一屏的主角是 Sofy 或内容，所以只用一种墨色，不上颜色、不做立体。
 * 2. 和 Sofy 同一种料：实心墨块，细节靠挖空（像 Sofy 的眼睛），不画细线框。
 * 3. 同一套几何：24 格里画，线宽全套只有 2.9，圆头圆角；挖空留缝和圆钮一个尺度。
 * 4. 一眼看懂，不靠比喻。
 * hub 到 report 照 iPhone 一笔一笔搬过来；down 以后是网页版新加的，照同样四条画。
 * 默认 20，放在 44 的玻璃圆按钮里；跟字排在一行时用 16 到 18。
 */
import { useId, type ReactElement, type ReactNode } from "react";

/** 一笔：d 是 24 格里的路径；fill 为真就填实，line 给了就按这个线宽描（圆头圆角）。 */
interface Stroke {
  d: string;
  fill?: boolean;
  line?: number;
}

/** 墨是画上去；挖空只挖掉它之前画过的东西，之后再画的不受影响。 */
type Layer = { ink: Stroke[] } | { cut: Stroke[] };

const weight = 2.9;

const num = (value: number): string => String(Math.round(value * 1000) / 1000);

type Pair = readonly [number, number];

function path(points: readonly Pair[], close = false): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${num(x)} ${num(y)}`).join("") + (close ? "Z" : "");
}

/** 一笔圆头圆角的线。 */
const line = (...points: Pair[]): Stroke => ({ d: path(points), line: weight });

const solid = (d: string): Stroke => ({ d, fill: true });

/** 实心再描一圈 1.6 的圆角边，尖角就变圆了（喇叭、旗子）。 */
const rounded = (points: readonly Pair[]): Stroke => ({ d: path(points, true), fill: true, line: 1.6 });

function circle(cx: number, cy: number, r: number): string {
  const [left, right, radius, y] = [num(cx - r), num(cx + r), num(r), num(cy)];
  return `M${left} ${y}A${radius} ${radius} 0 1 0 ${right} ${y}A${radius} ${radius} 0 1 0 ${left} ${y}Z`;
}

function roundRect(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2);
  const [a, b, c, d, rr] = [num(x + r), num(x + width - r), num(y + r), num(y + height - r), num(r)];
  return (
    `M${a} ${num(y)}H${b}A${rr} ${rr} 0 0 1 ${num(x + width)} ${c}V${d}A${rr} ${rr} 0 0 1 ${b} ${num(y + height)}` +
    `H${a}A${rr} ${rr} 0 0 1 ${num(x)} ${d}V${c}A${rr} ${rr} 0 0 1 ${a} ${num(y)}Z`
  );
}

const capsule = (x: number, y: number, width: number, height: number): string => roundRect(x, y, width, height, height / 2);

/** 一段圆弧，从 from 度顺时针转到 to 度（0 度朝右，屏幕上 y 朝下）。 */
function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const a = (from * Math.PI) / 180;
  const b = (to * Math.PI) / 180;
  const large = to - from > 180 ? 1 : 0;
  return `M${num(cx + r * Math.cos(a))} ${num(cy + r * Math.sin(a))}A${num(r)} ${num(r)} 0 ${large} 1 ${num(cx + r * Math.cos(b))} ${num(cy + r * Math.sin(b))}`;
}

/** 滑杆：一根横杆，圆钮四周挖出一圈缝，圆钮中间再挖一个小孔。 */
const slider = (y: number, knob: number): Layer[] => [
  { ink: [solid(capsule(3.3, y - 1.4, 17.4, 2.8))] },
  { cut: [solid(circle(knob, y, 4.6))] },
  { ink: [solid(circle(knob, y, 3.6))] },
  { cut: [solid(circle(knob, y, 1.25))] },
];

/** 回形针：一根线来回弯两道，竖着画好再转 45 度。 */
function paperclip(): string {
  const turn = (x: number, y: number): string => {
    const [dx, dy] = [x - 12, y - 12];
    const c = Math.SQRT1_2;
    return `${num(12 + dx * c - dy * c)} ${num(12 + dx * c + dy * c)}`;
  };
  // 三道竖线间隔 4.2（线宽 2.9，中间留 1.3 的缝）：中间那道从上往下，底下小弯接右边那道往上，顶上大弯接左边那道往下。
  const [left, middle, right] = [7.8, 12, 16.2];
  const small = num((right - middle) / 2);
  const big = num((right - left) / 2);
  return (
    `M${turn(middle, 11.25)}L${turn(middle, 16.25)}A${small} ${small} 0 0 0 ${turn(right, 16.25)}` +
    `L${turn(right, 9.85)}A${big} ${big} 0 0 0 ${turn(left, 9.85)}L${turn(left, 17.85)}`
  );
}

/** 圆弧箭头的头：实心三角，顶在弧的终点上、朝顺时针方向（一个箭头折线在弧上会糊成一团）。 */
function arrowHead(cx: number, cy: number, r: number, degrees: number): Stroke {
  const t = (degrees * Math.PI) / 180;
  const [x, y] = [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  const [nx, ny] = [Math.cos(t), Math.sin(t)];
  const [dx, dy] = [-Math.sin(t), Math.cos(t)];
  return rounded([
    [x + nx * 3, y + ny * 3],
    [x + dx * 3.6, y + dy * 3.6],
    [x - nx * 3, y - ny * 3],
  ]);
}

/** 一页纸：右上角折过来一角，另外三个角和复制、照片一样圆。 */
function page(): string {
  const [left, top, right, bottom, fold, r] = [6, 4, 18, 20, 5.6, 2.2];
  return (
    `M${left + r} ${top}H${right - fold}L${right} ${top + fold}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}` +
    `H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`
  );
}

const glyphs = {
  hub: [{ ink: [solid(capsule(3.5, 7.1, 17, 3.2)), solid(capsule(3.5, 13.7, 10.5, 3.2))] }],
  // 故事：线条画的翻开的书，和左上角两条线一样轻。
  stories: [
    {
      ink: [
        {
          d: "M12 7.2C9.8 5.6 6.6 5.1 3.9 5.7L3.9 18.2C6.6 17.6 9.8 18.1 12 19.7C14.2 18.1 17.4 17.6 20.1 18.2L20.1 5.7C17.4 5.1 14.2 5.6 12 7.2ZM12 7.4L12 19.4",
          line: 2.2,
        },
      ],
    },
  ],
  settings: [...slider(8, 16.4), ...slider(16, 7.6)],
  close: [{ ink: [line([6.8, 6.8], [17.2, 17.2]), line([17.2, 6.8], [6.8, 17.2])] }],
  plus: [{ ink: [line([12, 5.8], [12, 18.2]), line([5.8, 12], [18.2, 12])] }],
  back: [{ ink: [line([14.4, 5.8], [8.2, 12], [14.4, 18.2])] }],
  more: [{ ink: [5.6, 12, 18.4].map((x) => solid(circle(x, 12, 1.95))) }],
  send: [{ ink: [line([12, 18.6], [12, 6]), line([6.6, 11], [12, 5.6], [17.4, 11])] }],
  you: [
    {
      ink: [
        solid(circle(12, 8.3, 3.9)),
        solid("M4.4 19.2C4.4 15.5 7.8 13.4 12 13.4C16.2 13.4 19.6 15.5 19.6 19.2C19.6 19.9 19.1 20.4 18.4 20.4L5.6 20.4C4.9 20.4 4.4 19.9 4.4 19.2Z"),
      ],
    },
  ],
  // 两张叠着的纸：后面一张实心，前面一张四周挖出一圈缝压在上面。
  copy: [
    { ink: [solid(roundRect(8.6, 3.4, 12, 12, 3.2))] },
    { cut: [solid(roundRect(1.7, 6.9, 15.4, 15.4, 4.6))] },
    { ink: [solid(roundRect(3.4, 8.6, 12, 12, 3.2))] },
  ],
  share: [
    {
      ink: [
        line([12, 14.2], [12, 3.8]),
        line([8, 7.6], [12, 3.6], [16, 7.6]),
        line([8.4, 10.6], [6.4, 10.6], [5.4, 11.6], [5.4, 19.4], [6.4, 20.4], [17.6, 20.4], [18.6, 19.4], [18.6, 11.6], [17.6, 10.6], [15.6, 10.6]),
      ],
    },
  ],
  // 实心的喇叭，前面两道声波。
  listen: [
    {
      ink: [
        rounded([[3.6, 9.4], [7.4, 9.4], [12, 5.4], [12, 18.6], [7.4, 14.6], [3.6, 14.6]]),
        { d: arc(13, 12, 3.6, -42, 42), line: weight },
        { d: arc(13, 12, 7.4, -46, 46), line: weight },
      ],
    },
  ],
  // 一面小旗：竖杆，杆顶一面燕尾实心旗。
  report: [
    {
      ink: [line([6.4, 3.6], [6.4, 20.4]), rounded([[6.4, 4.2], [18.6, 4.2], [15.4, 8.6], [18.6, 13], [6.4, 13]])],
    },
  ],

  // —— 以下是网页版新加的 ——
  // 回到最新：发送的箭头倒过来。
  down: [{ ink: [line([12, 5.4], [12, 18]), line([6.6, 13], [12, 18.4], [17.4, 13])] }],
  // 停下 Sofy 正在说的这句：一块圆角方墨。
  stop: [{ ink: [solid(roundRect(6.8, 6.8, 10.4, 10.4, 2.6))] }],
  check: [{ ink: [line([5.4, 12.6], [9.8, 17], [18.6, 7.4])] }],
  chevronRight: [{ ink: [line([9.6, 5.8], [15.8, 12], [9.6, 18.2])] }],
  chevronDown: [{ ink: [line([5.8, 9.6], [12, 15.8], [18.2, 9.6])] }],
  // 再试一次：顺时针转回来的一圈，箭头在左上朝右。
  retry: [{ ink: [{ d: arc(12, 12.6, 7, -40, 250), line: weight }, arrowHead(12, 12.6, 7, 250)] }],
  // 出错了：实心圆里挖出一个感叹号。
  alert: [
    { ink: [solid(circle(12, 12, 9.2))] },
    { cut: [line([12, 6.9], [12, 12.2]), solid(circle(12, 16.6, 1.7))] },
  ],
  // 文件：实心的一页，右上角折过来一角，折角四周挖出一道缝。
  doc: [{ ink: [{ d: page(), fill: true, line: 1.6 }] }, { cut: [{ d: path([[12.4, 1.6], [12.4, 9.6], [20.4, 9.6]]), line: 1.6 }] }],
  // 照片：实心的一幅，挖出太阳和一道山脊。
  photo: [
    { ink: [solid(roundRect(3.2, 4.6, 17.6, 14.8, 3.4))] },
    { cut: [solid(circle(8.6, 9.6, 1.9)), { d: path([[1.6, 18.6], [8.8, 12.4], [12.6, 15.6], [15.4, 13.2], [22.4, 19]]), line: 1.6 }] },
  ],
  // 加照片、文件：回形针。
  attach: [{ ink: [{ d: paperclip(), line: weight }] }],
  // 在新窗口打开：朝右上的箭头。
  linkOut: [{ ink: [line([6.8, 17.2], [16.6, 7.4]), line([9.4, 7], [17, 7], [17, 14.6])] }],
  // 日历：实心的一页，日子挖成两排小孔；顶上两个挂环插进去，四周挖出一圈缝（和滑杆的圆钮一样）。
  calendar: [
    { ink: [solid(roundRect(3.6, 5.2, 16.8, 15.2, 3.4))] },
    { cut: [8.2, 12, 15.8].flatMap((x) => [solid(circle(x, 12.4, 1.2)), solid(circle(x, 16.4, 1.2))]) },
    { cut: [8.2, 15.8].map((x) => ({ d: path([[x, 2], [x, 7.6]]), line: 5.2 })) },
    { ink: [8.2, 15.8].map((x) => ({ d: path([[x, 3.2], [x, 7]]), line: 2.2 })) },
  ],
  search: [{ ink: [{ d: circle(10.6, 10.6, 5.9), line: weight }, line([15.2, 15.2], [19.4, 19.4])] }],
  // 麦克风：实心的话筒，外面一道托架和一根杆。
  mic: [
    {
      ink: [solid(capsule(8.6, 2.6, 6.8, 11.2)), { d: arc(12, 10.4, 6.4, 0, 180), line: weight }, line([12, 16.8], [12, 20.2])],
    },
  ],
  // 存到本机：箭头落进托盘（和分享的盒子同一种转角）。
  download: [
    {
      ink: [
        line([12, 3.6], [12, 14.6]),
        line([8, 10.8], [12, 14.8], [16, 10.8]),
        line([5.4, 15], [5.4, 19.4], [6.4, 20.4], [17.6, 20.4], [18.6, 19.4], [18.6, 15]),
      ],
    },
  ],
  // 通知（设置页的通知开关）：实心的铃，底下隔一道缝挂着铃舌。
  bell: [
    {
      ink: [
        solid("M12 3.6C8.5 3.6 6.4 6.3 6.4 9.9V13.4L4.8 16C4.4 16.7 4.9 17.4 5.6 17.4H18.4C19.1 17.4 19.6 16.7 19.2 16L17.6 13.4V9.9C17.6 6.3 15.5 3.6 12 3.6Z"),
        solid("M9.4 18.8H14.6A2.6 2.6 0 0 1 9.4 18.8Z"),
      ],
    },
  ],
  // 登录电脑：一块屏幕，屏幕挖空只留一圈边；底下隔一道缝是键盘那一条。
  laptop: [
    { ink: [solid(roundRect(4.4, 4.6, 15.2, 10.8, 2.4))] },
    { cut: [solid(roundRect(6.9, 7.1, 10.2, 5.8, 0.9))] },
    { ink: [solid(capsule(2.4, 16.8, 19.2, 2.9))] },
  ],
  // 退出登录：从半开的门框里往右走出去。
  signOut: [
    {
      ink: [
        line([10.8, 4.4], [6.4, 4.4], [5.4, 5.4], [5.4, 18.6], [6.4, 19.6], [10.8, 19.6]),
        line([10.4, 12], [19.2, 12]),
        line([15.6, 8.4], [19.4, 12], [15.6, 15.6]),
      ],
    },
  ],
} satisfies Record<string, Layer[]>;

export type GlyphName = keyof typeof glyphs;

export const glyphNames = Object.keys(glyphs) as GlyphName[];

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

export function Glyph({ name, size = 20, className }: { name: GlyphName; size?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const masks: ReactElement[] = [];
  let content: ReactNode[] = [];
  glyphs[name].forEach((layer: Layer, index) => {
    if ("cut" in layer) {
      // 挖空：之前画过的东西整组套一层遮罩，遮罩里白底、要挖掉的地方画黑。
      const mask = `glyph-${id}-${index}`;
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
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={{ flexShrink: 0 }} aria-hidden="true" focusable="false">
      {masks.length > 0 && <defs>{masks}</defs>}
      {content}
    </svg>
  );
}
