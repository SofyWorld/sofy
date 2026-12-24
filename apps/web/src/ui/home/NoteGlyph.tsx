import type { ReactNode } from "react";

/**
 * 对话里小灰字前面的图标（设了提醒、记下了、查了资料、来源）：后端给的是 SF Symbols 的名字，
 * 网页上照 SofyGlyph 的规矩（一种墨色、实心块、24 格、2.9 的线、圆头圆角）画常见的几样，认不出来的画一个小圆点。
 */
export function NoteGlyph(props: { symbol: string; size?: number }) {
  const size = props.size ?? 15;
  const shape = SHAPES[family(props.symbol)];
  return (
    <svg className="note-glyph" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {shape}
    </svg>
  );
}

const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;

type Family = "search" | "doc" | "check" | "bell" | "calendar" | "trash" | "pin" | "alert" | "globe" | "heart" | "chart" | "play" | "moon" | "pencil" | "plane" | "list" | "cloud" | "dot";

function family(symbol: string): Family {
  const name = symbol.toLowerCase();
  if (name.startsWith("magnifyingglass")) return "search";
  if (name.startsWith("doc") || name.startsWith("book")) return "doc";
  if (name.startsWith("checkmark")) return "check";
  if (name.startsWith("bell")) return "bell";
  if (name.startsWith("calendar") || name.startsWith("clock") || name.startsWith("alarm")) return "calendar";
  if (name.startsWith("trash")) return "trash";
  if (name.startsWith("location") || name.startsWith("mappin") || name.startsWith("map")) return "pin";
  if (name.startsWith("exclamationmark") || name.startsWith("xmark")) return "alert";
  if (name.startsWith("globe") || name.startsWith("link")) return "globe";
  if (name.startsWith("heart")) return "heart";
  if (name.startsWith("chart")) return "chart";
  if (name === "play" || name === "pause" || name.startsWith("forward") || name.startsWith("play.")) return "play";
  if (name.startsWith("moon") || name.startsWith("bed")) return "moon";
  if (name.startsWith("wand") || name.startsWith("square.and.pencil") || name.startsWith("pencil") || name.startsWith("sparkles")) return "pencil";
  if (name.startsWith("paperplane")) return "plane";
  if (name.startsWith("checklist") || name.startsWith("list")) return "list";
  if (name.startsWith("cloud") || name.includes("rain") || name.startsWith("sun")) return "cloud";
  return "dot";
}

const SHAPES: Record<Family, ReactNode> = {
  search: (
    <>
      <circle cx="10.6" cy="10.6" r="5.6" {...line} />
      <path d="M15 15l4.6 4.6" {...line} />
    </>
  ),
  doc: (
    <>
      <path d="M7 3.4h6.6l4.8 4.8v10.6a1.8 1.8 0 0 1-1.8 1.8H7a1.8 1.8 0 0 1-1.8-1.8V5.2A1.8 1.8 0 0 1 7 3.4z" fill="currentColor" />
      <path d="M8.8 12.6h6.4M8.8 16.2h4" stroke="var(--canvas)" strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  check: <path d="M5.4 12.6l4.2 4.2 9-9.4" {...line} />,
  bell: (
    <>
      <path d="M12 3.6a5.6 5.6 0 0 1 5.6 5.6v3.6l1.6 2.6a1 1 0 0 1-.9 1.6H5.7a1 1 0 0 1-.9-1.6l1.6-2.6V9.2A5.6 5.6 0 0 1 12 3.6z" fill="currentColor" />
      <path d="M9.8 19.4a2.4 2.4 0 0 0 4.4 0" {...line} strokeWidth={2.2} />
    </>
  ),
  calendar: (
    <>
      <rect x="3.6" y="5" width="16.8" height="15.4" rx="3.2" fill="currentColor" />
      <path d="M8 3.4v3M16 3.4v3" {...line} />
      <path d="M7.4 10.6h9.2" stroke="var(--canvas)" strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  trash: (
    <>
      <path d="M4.8 6.6h14.4" {...line} />
      <path d="M9.4 6.4V5a1.6 1.6 0 0 1 1.6-1.6h2A1.6 1.6 0 0 1 14.6 5v1.4" {...line} strokeWidth={2.2} />
      <path d="M6.6 9h10.8l-.8 9.6a1.9 1.9 0 0 1-1.9 1.8H9.3a1.9 1.9 0 0 1-1.9-1.8z" fill="currentColor" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.4-5.6-6.4-11a6.4 6.4 0 0 1 12.8 0c0 5.4-6.4 11-6.4 11z" fill="currentColor" />
      <circle cx="12" cy="10" r="2.3" fill="var(--canvas)" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.6" fill="currentColor" />
      <path d="M12 7.6v5" stroke="var(--canvas)" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="16.2" r="1.35" fill="var(--canvas)" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8" {...line} strokeWidth={2.4} />
      <path d="M4.4 12h15.2M12 4c2.4 2.4 3.4 5 3.4 8s-1 5.6-3.4 8c-2.4-2.4-3.4-5-3.4-8s1-5.6 3.4-8z" {...line} strokeWidth={2} />
    </>
  ),
  heart: <path d="M12 20s-7.6-4.6-7.6-10.2A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 7.6 2.8C19.6 15.4 12 20 12 20z" fill="currentColor" />,
  chart: (
    <>
      <rect x="4.4" y="11" width="4" height="9" rx="1.6" fill="currentColor" />
      <rect x="10" y="4" width="4" height="16" rx="1.6" fill="currentColor" />
      <rect x="15.6" y="8" width="4" height="12" rx="1.6" fill="currentColor" />
    </>
  ),
  play: <path d="M8 5.6v12.8a1 1 0 0 0 1.5.9l10-6.4a1 1 0 0 0 0-1.8l-10-6.4A1 1 0 0 0 8 5.6z" fill="currentColor" />,
  moon: <path d="M19.4 14.6A8 8 0 0 1 9.4 4.6a8 8 0 1 0 10 10z" fill="currentColor" />,
  pencil: (
    <>
      <path d="M15.6 4.8l3.6 3.6L9 18.6l-4.6 1 1-4.6z" fill="currentColor" />
    </>
  ),
  plane: <path d="M20.4 3.6L3.6 10.4l6.6 2.8 2.8 6.8z" fill="currentColor" strokeLinejoin="round" stroke="currentColor" strokeWidth="1.6" />,
  list: (
    <>
      <path d="M10 7h9.4M10 12h9.4M10 17h9.4" {...line} />
      <circle cx="5.4" cy="7" r="1.6" fill="currentColor" />
      <circle cx="5.4" cy="12" r="1.6" fill="currentColor" />
      <circle cx="5.4" cy="17" r="1.6" fill="currentColor" />
    </>
  ),
  cloud: <path d="M7.4 18.6a4.2 4.2 0 0 1-.6-8.4 5.6 5.6 0 0 1 10.8-1.2 4.8 4.8 0 0 1 .2 9.6z" fill="currentColor" />,
  dot: <circle cx="12" cy="12" r="3.2" fill="currentColor" />,
};
