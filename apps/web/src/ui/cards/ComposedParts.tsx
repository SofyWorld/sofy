import { useMemo, type CSSProperties, type ReactNode } from "react";
import { encode } from "uqr";
import { faceWhen, isWide, numeralRuns, weatherIcon, type FaceBlock, type FaceLayout, type WeatherIcon } from "@sofy/client/cards/face";
import { apiURL } from "../config.ts";
import { locale, t } from "../i18n.ts";

/** 卡面上的小零件：大字、图、角标、码、天气条、窄排的前后对比、贴纸。ComposedCard 用。 */

/** 这件事落在什么时候，现场按卡的时间写（「今晚」「明天早上」「周五」），卡留几天也不会错。 */
export function faceWhenText(date: Date, now: Date = new Date()): string {
  const when = faceWhen(date, now);
  switch (when.kind) {
    case "today":
      return t(when.part === "evening" ? "card.face.tonight" : when.part === "morning" ? "card.face.thisMorning" : "card.face.thisAfternoon");
    case "tomorrow":
      return t(when.part === "evening" ? "card.face.tomorrowEvening" : when.part === "morning" ? "card.face.tomorrowMorning" : "card.face.tomorrowAfternoon");
    case "yesterday":
      return t(when.part === "evening" ? "card.face.lastNight" : when.part === "morning" ? "card.face.yesterdayMorning" : "card.face.yesterdayAfternoon");
    case "weekday":
      return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(when.date);
    case "date":
      return new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(when.date);
  }
}

/** 一串大字：数字、钟点用宋体数字，夹在中间的中文单位（小时、分、本、天）排小。 */
export function Numeral(props: { text: string; size: number; className?: string; style?: CSSProperties }) {
  return (
    <span className={`cf-numeral ${props.className ?? ""}`} style={{ fontSize: props.size, ...props.style }}>
      {numeralRuns(props.text).map((run, index) =>
        run.unit ? (
          <span key={index} className="cf-unit" style={{ fontSize: Math.max(12, props.size * 0.3) }}>
            {run.text}
          </span>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </span>
  );
}

/** 卡上的真东西：后端取好的图（/media/ 转一道），没取到就是纸色底。 */
export function FaceImage(props: { src: string; className?: string; contain?: boolean }) {
  return <img className={`cf-img ${props.contain ? "contain" : ""} ${props.className ?? ""}`} src={apiURL(props.src)} alt="" loading="lazy" draggable={false} />;
}

/** 对阵里的一方：白色圆片，有标志放标志（留一圈白边），没有写名字。 */
export function SideBadge(props: { name: string; logo: string | undefined; size: number }) {
  return (
    <span className="cf-badge" style={{ width: props.size, height: props.size }} aria-label={props.name}>
      {props.logo ? (
        <FaceImage src={props.logo} contain className="cf-badge-logo" />
      ) : (
        <span className="cf-numeral" style={{ fontSize: Array.from(props.name).length > 3 ? props.size * 0.22 : props.size * 0.3 }}>
          {props.name}
        </span>
      )}
    </span>
  );
}

/** 顶上那行小字前的小图：机构标志做圆章，App、游戏的图标本身是圆角方块，铺满不加白边。 */
export function FaceMark(props: { src: string; icon: boolean; size: number }) {
  if (!props.icon) return <SideBadge name="" logo={props.src} size={props.size} />;
  return <FaceImage src={props.src} className="cf-icon" />;
}

/** 二维码（白底墨点）或条形码要出示的号码：码画不出来时只写号码本身，扫不了就念。 */
export function CodeImage(props: { text: string; bar: boolean }) {
  const qr = useMemo(() => {
    if (props.bar) return null;
    try {
      const code = encode(props.text, { ecc: "M", border: 0 });
      let path = "";
      code.data.forEach((row, y) => row.forEach((on, x) => (path += on ? `M${x} ${y}h1v1h-1z` : "")));
      return { size: code.size, path };
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  }, [props.text, props.bar]);
  return (
    <div className="cf-code">
      {qr ? (
        <span className="cf-qr">
          <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" aria-hidden>
            <path d={qr.path} fill="#111114" />
          </svg>
        </span>
      ) : null}
      <Numeral text={props.text} size={22} className="one-line" />
    </div>
  );
}

const WEATHER_PATHS: Record<WeatherIcon, ReactNode> = {
  sun: <circle cx="8" cy="8" r="4" fill="#F5B800" />,
  partly: (
    <>
      <circle cx="6" cy="6" r="3.2" fill="#F5B800" />
      <path d="M5 13h7a2.5 2.5 0 0 0 0-5 3.5 3.5 0 0 0-6.6 1A2 2 0 0 0 5 13z" fill="#B9BBC4" />
    </>
  ),
  cloud: <path d="M4 12h8a3 3 0 0 0 0-6 4 4 0 0 0-7.6 1.2A2.4 2.4 0 0 0 4 12z" fill="#B9BBC4" />,
  rain: (
    <>
      <path d="M4 9h8a2.6 2.6 0 0 0 0-5.2 3.6 3.6 0 0 0-6.8 1A2.1 2.1 0 0 0 4 9z" fill="#B9BBC4" />
      <path d="M5.5 11l-1 2.5M8.5 11l-1 2.5M11.5 11l-1 2.5" stroke="#2F6BFF" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  storm: (
    <>
      <path d="M4 9h8a2.6 2.6 0 0 0 0-5.2 3.6 3.6 0 0 0-6.8 1A2.1 2.1 0 0 0 4 9z" fill="#8B8C94" />
      <path d="M8.5 9.5l-2 3h2l-1 3" stroke="#F5B800" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  snow: (
    <>
      <path d="M4 9h8a2.6 2.6 0 0 0 0-5.2 3.6 3.6 0 0 0-6.8 1A2.1 2.1 0 0 0 4 9z" fill="#B9BBC4" />
      <circle cx="5.5" cy="12.5" r="1" fill="#8FB7FF" />
      <circle cx="8.5" cy="13.5" r="1" fill="#8FB7FF" />
      <circle cx="11.5" cy="12.5" r="1" fill="#8FB7FF" />
    </>
  ),
  fog: <path d="M3 6h10M2 9h12M4 12h8" stroke="#8B8C94" strokeWidth="1.6" strokeLinecap="round" />,
  wind: <path d="M2 6h8a2 2 0 1 0-2-2M2 10h11a2 2 0 1 1-2 2" stroke="#8B8C94" strokeWidth="1.5" fill="none" strokeLinecap="round" />,
};

/** 几天的天气：最高温连成一条线，每天上面写温度、下面写星期和天气图标。 */
export function WeatherStrip(props: { days: { label: string; high: number; note?: string | undefined }[]; accent: string }) {
  const highs = props.days.map((day) => day.high);
  const low = Math.min(...highs) - 1;
  const top = Math.max(...highs) + 1;
  const step = 100 / props.days.length;
  const point = (index: number) => ({ x: step * (index + 0.5), y: 22 + 54 * (1 - (highs[index]! - low) / Math.max(top - low, 1)) });
  const points = highs.map((_, index) => point(index));
  return (
    <div className="cf-weather">
      <div className="cf-weather-chart">
        <svg viewBox="0 0 100 84" preserveAspectRatio="none" aria-hidden>
          <polyline points={points.map((at) => `${at.x},${at.y}`).join(" ")} fill="none" stroke={props.accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((at, index) => (
          <span key={index} className="cf-weather-point" style={{ left: `${at.x}%`, top: at.y }}>
            <span className="cf-weather-dot" style={{ background: props.accent }} />
            <span className="cf-weather-temp">{Math.round(highs[index]!)}°</span>
          </span>
        ))}
      </div>
      <div className="cf-weather-days">
        {props.days.map((day, index) => {
          const icon = weatherIcon(day.note);
          return (
            <span key={index} className="cf-weather-day">
              {icon ? (
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  {WEATHER_PATHS[icon]}
                </svg>
              ) : null}
              <span>{day.label}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** 前后对比放在字旁边时竖着排：上面一行小字和划掉的原来的，下面写大现在的。 */
export function NarrowChange(props: { block: FaceBlock; size: number }) {
  return (
    <div className="cf-narrow-change">
      <span className="cf-narrow-top">
        {props.block.text ? <span className="cf-eyebrow">{props.block.text}</span> : null}
        <Numeral text={props.block.a?.num ?? ""} size={16} className="cf-struck" />
      </span>
      <Numeral text={props.block.b?.num ?? ""} size={props.size} className="cf-accent one-line" />
    </div>
  );
}

/** 卡角那一张（票根、印章、圆章）和胶带各贴各的位置。 */
export function Stickers(props: { face: FaceLayout; at: Date | undefined; now: Date }) {
  const { face } = props;
  const corner = face.stickers?.find((sticker) => sticker.type === "ticket" || sticker.type === "stamp" || sticker.type === "badge");
  const tape = face.stickers?.some((sticker) => sticker.type === "tape");
  const wide = isWide(face);
  let cornerNode: ReactNode = null;
  if (corner?.type === "ticket") {
    // 下面一行现场算（明天早上、周五），卡留几天也不会写错；算出来和上面一样就用存的那行。
    const live = props.at ? faceWhenText(props.at, props.now) : undefined;
    cornerNode = (
      <span className={`cf-ticket ${wide ? "wide" : "square"}`}>
        <Numeral text={corner.top ?? ""} size={15} />
        <span className="cf-ticket-sub">{live && live !== corner.top ? live : (corner.bottom ?? "")}</span>
      </span>
    );
  } else if (corner?.type === "stamp") {
    cornerNode = <span className="cf-stamp">{corner.text ?? ""}</span>;
  } else if (corner?.type === "badge") {
    cornerNode = (
      <span className="cf-round">
        <Numeral text={corner.big ?? ""} size={21} />
        <span>{corner.small ?? ""}</span>
      </span>
    );
  }
  return (
    <>
      {cornerNode}
      {tape ? <span className="cf-tape" aria-hidden /> : null}
    </>
  );
}
