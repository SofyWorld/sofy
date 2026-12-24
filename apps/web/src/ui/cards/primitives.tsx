/**
 * 卡片组件共用的几样小东西：卡在哪（context）、按钮交给谁（handlers），
 * 和 SwiftUI 现成、网页要自己补的：minimumScaleFactor（FitText）、ViewThatFits（Fits）、量宽度、
 * 同一个东西换形状时高度跟着弹过去（useMorph）。
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { Action } from "@sofy/client/cards/model";

/** 卡片在哪：对话里、主控台上是折起来的预览，详情页里不折。 */
export type Context = "chat" | "shelf" | "detail";

export function isFolded(context: Context): boolean {
  return context !== "detail";
}

/** 卡上的按钮交给谁：回话交给对话；加日历、打开世界、打开链接交给外面（App 那一层）。 */
export interface Handlers {
  reply: (text: string) => void;
  /** 交出去的动作。返回 true（或者 Promise 给 true）表示已经办成了，比如日程真的加进了日历。 */
  action: (action: Action) => unknown;
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 点在卡里的按钮、链接、输入框上，不算点卡。 */
export function isFromControl(target: EventTarget | null, card: Element): boolean {
  const control = target instanceof Element ? target.closest("button, a, input, textarea, select, label, [role='button']") : null;
  return control !== null && card.contains(control) && control !== card;
}

/** 正在选字（拖着选了一段），不算点卡。 */
export function isSelecting(): boolean {
  const selection = typeof getSelection === "function" ? getSelection() : null;
  return selection !== null && !selection.isCollapsed && selection.toString().trim() !== "";
}

/** 一个元素的宽度，跟着窗口变。量到之前先用给的估计值（353 宽的卡里画布 313）。 */
export function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  return [ref, useWidthOf(ref, fallback)];
}

/** 一个已经有 ref 的元素有多宽；第一次在画出来之前就量好，之后跟着变。 */
export function useWidthOf(ref: RefObject<HTMLElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth || fallback);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth || fallback));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, fallback]);
  return width;
}

/** 现在几点，隔一会儿（默认半分钟）更新一次：倒计时、「今晚」不会停在打开那一刻。 */
export function useNow(interval = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}

/**
 * 一行字放不下就整体缩小，最小缩到 min 倍，还放不下才截成「…」（SwiftUI 的 lineLimit(1) + minimumScaleFactor）。
 * 字号直接写在元素上，不经过 React，免得量一次改一次来回渲染。
 */
export function FitText(props: { text: string; min: number; className?: string; style?: CSSProperties }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = outer.current;
    const text = inner.current;
    if (!box || !text) return;
    let lastWidth = -1;
    const fit = () => {
      const available = box.clientWidth;
      if (available === lastWidth) return;
      lastWidth = available;
      text.style.fontSize = "";
      const natural = text.getBoundingClientRect().width;
      if (natural <= available + 0.5 || natural === 0) return;
      const scale = Math.max(props.min, available / natural);
      text.style.fontSize = `${parseFloat(getComputedStyle(text).fontSize) * scale}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    void document.fonts?.ready.then(() => {
      lastWidth = -1;
      fit();
    });
    return () => observer.disconnect();
  }, [props.text, props.min]);
  return (
    <span ref={outer} className={`sc-fit ${props.className ?? ""}`} style={props.style}>
      <span ref={inner}>{props.text}</span>
    </span>
  );
}

/**
 * 放得下就用第一种写法，放不下换第二种（SwiftUI 的 ViewThatFits）：书的「14.8 万人评」「194 页，约 5 小时读完」。
 * 第一种一直在看不见的地方量着，窗口变宽了能换回来。
 */
export function Fits(props: { children: ReactNode; fallback: ReactNode; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const element = box.current;
    const sample = probe.current;
    if (!element || !sample) return;
    const check = () => setFits(sample.getBoundingClientRect().width <= element.clientWidth + 0.5);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    void document.fonts?.ready.then(check);
    return () => observer.disconnect();
  }, [props.children]);
  return (
    <span ref={box} className={`sc-fits ${props.className ?? ""}`}>
      <span ref={probe} className="sc-fits-probe" aria-hidden>
        {props.children}
      </span>
      {fits ? props.children : props.fallback}
    </span>
  );
}

/** 黏土物件（和 iPhone 同一套图，构建时放在 /cards/obj/）。图已经裁到物件的边，带白边，影子在样式里加。 */
export function ClayImage(props: { name: string; size: number; className?: string; style?: CSSProperties }) {
  return (
    <img
      className={`sc-clay ${props.className ?? ""}`}
      src={`/cards/obj/${props.name}.webp`}
      width={props.size}
      height={props.size}
      style={props.style}
      alt=""
      draggable={false}
      decoding="async"
      // 旧卡上可能写着已经删掉的物件名（删了 sun、pagoda 这几件），图取不到就不占地方，不留破图标。
      onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
    />
  );
}

/**
 * 同一个东西换形状（折起来的卡往下长、方块长成整张卡）：key 变了以后，高度从原来的弹到现在的（Motion.morph，弹簧 0.46 秒）。
 * 只在 key 变的那一下动，内容自己长高（图片加载、窗口变窄）不动。
 */
export function useMorph(ref: RefObject<HTMLElement | null>, key: unknown) {
  const last = useRef<number | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const to = element.getBoundingClientRect().height;
    const from = last.current;
    last.current = to;
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (from === null || Math.abs(from - to) < 1 || prefersReducedMotion() || typeof element.animate !== "function") return;
    const easing = getComputedStyle(element).getPropertyValue("--sc-morph").trim() || "cubic-bezier(0.3, 1.1, 0.5, 1)";
    const overflow = element.style.overflow;
    element.style.overflow = "hidden";
    const animation = element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 600, easing });
    const done = () => {
      element.style.overflow = overflow;
    };
    animation.addEventListener("finish", done);
    animation.addEventListener("cancel", done);
  }, [key]);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      last.current = element.getBoundingClientRect().height;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
}
