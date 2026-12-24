import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "../i18n.ts";

/** 后面那张至少露出多宽，一眼看得出后面还有。 */
export const STACK_PEEK = 44;
/** 方块的边长（ModuleGrid.unit）：一摞默认这么高。 */
export const TILE = 170;

/**
 * 同一类的几张大卡横着叠成一摞（照 iPhone CategoryStack.swift）：
 * 最前面那张完整露出，后面的从右边探出一截、压在它后面；左右划着翻（吸附到一张），底下的点说一共几张、翻到第几张。
 * 卡可以不一样宽，后面的稍微歪一点、退后一点。滚的时候只改 transform 和 opacity，不重新排版，也不重画 React。
 * 管和改的行照样是行，这个只给大卡用。
 */
export function CategoryStack<Item>(props: {
  items: readonly Item[];
  itemKey: (item: Item) => string;
  /** 每张卡占这一排多宽（给的是这一排的宽度）。 */
  width?: (item: Item, row: number, index: number) => number;
  /** 这一排多高，默认一块方块高；"auto" 跟着卡自己的高度（近期一期里的卡面高矮不一）。 */
  height?: number | "auto";
  /** 翻到的那张变了（外面要知道「点的是不是最前面那张」时用）。 */
  onFront?: (key: string) => void;
  /** 画一张卡。front 是现在最前面那张。 */
  card: (item: Item, info: { front: boolean; index: number; bringToFront: () => void }) => ReactNode;
}) {
  const { items } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(0);
  const [front, setFront] = useState(0);
  const onFront = useRef(props.onFront);
  onFront.current = props.onFront;
  const keys = items.map(props.itemKey).join("|");

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setRow(element.clientWidth - paddingOf(element));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 翻的时候：右边还没翻到的压进前一张后面一截、退后一点、歪一点；已经翻过去的往左退。
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const start = element.scrollLeft;
      const cards = [...element.children] as HTMLElement[];
      let nearest = 0;
      let best = Number.POSITIVE_INFINITY;
      cards.forEach((card, index) => {
        const offset = card.offsetLeft - paddingStart(element) - start;
        const phase = Math.max(-1, Math.min(1, offset / Math.max(card.offsetWidth, 1)));
        if (Math.abs(offset) < best) {
          best = Math.abs(offset);
          nearest = index;
        }
        const settled = Math.abs(phase) < 0.02;
        card.style.transform = settled
          ? ""
          : phase > 0
            ? `translateX(${-phase * 28}px) scale(${1 - 0.06 * phase}) rotate(${phase * 2}deg)`
            : `scale(${1 + 0.06 * phase})`;
        card.style.transformOrigin = phase > 0 ? "0% 100%" : "100% 50%";
        card.style.opacity = settled ? "" : String(1 - 0.45 * Math.abs(phase));
      });
      setFront((current) => (current === nearest ? current : nearest));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    element.addEventListener("scroll", schedule, { passive: true });
    return () => {
      element.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [keys, row]);

  const frontKey = items[front] ? props.itemKey(items[front]!) : "";
  useEffect(() => {
    if (frontKey) onFront.current?.(frontKey);
  }, [frontKey]);

  const bringToFront = (index: number) => {
    const element = scroller.current;
    const card = element?.children[index] as HTMLElement | undefined;
    if (!element || !card) return;
    element.scrollTo({ left: card.offsetLeft - paddingStart(element), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const width = props.width ?? ((_item: Item, rowWidth: number) => rowWidth - STACK_PEEK);
  return (
    <div className="hub-stack-wrap">
      <div
        ref={scroller}
        className={`hub-stack ${items.length < 2 ? "single" : ""} ${props.height === "auto" ? "auto" : ""}`}
        style={props.height === "auto" ? undefined : ({ "--stack-height": `${props.height ?? TILE}px` } as CSSProperties)}
      >
        {items.map((item, index) => (
          <div
            key={props.itemKey(item)}
            className="hub-stack-card"
            style={{ width: row > 0 ? Math.max(0, items.length < 2 ? row : width(item, row, index)) : undefined, zIndex: items.length - index }}
          >
            {props.card(item, { front: index === front, index, bringToFront: () => bringToFront(index) })}
          </div>
        ))}
      </div>
      {items.length > 1 ? <StackDots count={items.length} current={front} /> : null}
    </div>
  );
}

/** 一摞卡底下的点：一张卡一个点，翻到的那个是墨色的长条，后面写「2 / 5」。 */
function StackDots(props: { count: number; current: number }) {
  return (
    <div className="hub-stack-dots" role="img" aria-label={t("hub.stack.position", { current: props.current + 1, count: props.count })}>
      {Array.from({ length: props.count }, (_, index) => (
        <span key={index} className={`hub-stack-dot ${index === props.current ? "on" : ""}`} />
      ))}
      <span className="hub-stack-count">
        {props.current + 1} / {props.count}
      </span>
    </div>
  );
}

function paddingStart(element: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(element).paddingLeft) || 0;
}

function paddingOf(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
}
