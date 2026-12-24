/**
 * 画在 <canvas> 上的 Sofy（照 iPhone 的 SofyView）：SofyRig 每帧算几何，draw.ts 画形，clay.ts 加黏土光影。
 * 一页上所有 Sofy 共用一个 requestAnimationFrame 循环和一个 WebGL 上下文；滚出屏幕、切到别的标签页就停，
 * 系统开了减弱动态时一动不动，只在状态、颜色、尺寸变了时重画一次。
 */
import { useEffect, useRef } from "react";
import { labeled, t, type MessageId } from "../i18n.ts";
import { sharedClay } from "./clay.ts";
import { drawClayMasks, drawContactShadow, drawFigure, drawFlatShadow } from "./draw.ts";
import { SofyRig, sofyStyles, type SofyMood } from "@sofy/client/sofy/rig";

export type { SofyMood } from "@sofy/client/sofy/rig";

/** 取景框：大图（欢迎页 140 宽）、顶栏胶囊里的小尺寸（34×28）、图标（正方形）。 */
export type SofyVariant = "portrait" | "badge" | "icon";

export interface SofyFigureProps {
  mood: SofyMood;
  variant?: SofyVariant;
  /** 宽（CSS 像素），高度按取景框的比例跟着走。 */
  width: number;
  className?: string;
  /** 变一次就马上眨一下眼。 */
  blinkTick?: number;
  /** 身体的颜色，默认是界面的墨色 --ink，跟着深浅色走。 */
  color?: string;
  /** 读屏念的名字（一般是 "Sofy"），后面自动接上她现在的状态；不给时这块画布对读屏隐藏。 */
  ariaLabel?: string;
  /** 不加黏土光影，画扁平的墨色团子，眼睛真的挖空、透出后面。没有 WebGL2、或者 WebGL 是软件模拟的时候也自动这样画。 */
  flat?: boolean;
}

const moodLabels: Record<SofyMood, MessageId> = {
  idle: "sofy.idle",
  listen: "sofy.listen",
  think: "sofy.think",
  speak: "sofy.speak",
  happy: "sofy.happy",
};

export function SofyFigure({ mood, variant = "portrait", width, className, blinkTick, color, ariaLabel, flat = false }: SofyFigureProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const figure = useRef<Figure | null>(null);
  const options = useRef<FigureOptions>({ mood, variant, width, color, flat });
  const lastBlink = useRef(blinkTick);

  useEffect(() => {
    options.current = { mood, variant, width, color, flat };
    figure.current?.update(options.current);
  }, [mood, variant, width, color, flat]);

  useEffect(() => {
    if (!canvas.current) return;
    const created = new Figure(canvas.current, options.current);
    figure.current = created;
    return () => {
      created.dispose();
      figure.current = null;
    };
  }, []);

  useEffect(() => {
    if (blinkTick === lastBlink.current) return;
    lastBlink.current = blinkTick;
    figure.current?.blinkNow();
  }, [blinkTick]);

  const box = sofyStyles[variant].viewBox;
  const label = ariaLabel ? labeled(ariaLabel, t(moodLabels[mood])) : undefined;
  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ width, height: (width * box.height) / box.width }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

interface FigureOptions {
  mood: SofyMood;
  variant: SofyVariant;
  width: number;
  color: string | undefined;
  flat: boolean;
}

interface Ink {
  css: string;
  rgb: [number, number, number];
  darkEyes: boolean;
  /** 页面是深色：黏土版身体底下那团影子换成黑的。 */
  darkPage: boolean;
}

/** 一块画布上的一只 Sofy。 */
class Figure {
  readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly rig: SofyRig;
  private options: FigureOptions;
  private ink: Ink | null = null;
  /** 给黏土光影的位置图（不透明，三个通道各管一样）。 */
  private masks: HTMLCanvasElement | null = null;
  private masksContext: CanvasRenderingContext2D | null = null;
  visible = true;
  /** 有东西变了，减弱动态时也要重画一次。 */
  dirty = true;

  constructor(canvas: HTMLCanvasElement, options: FigureOptions) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.options = options;
    this.rig = new SofyRig({ mood: options.mood });
    loop.add(this);
  }

  update(options: FigureOptions): void {
    if (options.color !== this.options.color) this.ink = null;
    this.options = options;
    this.invalidate();
  }

  blinkNow(): void {
    this.rig.blinkNow();
    this.invalidate();
  }

  /** 深浅色换了：颜色重新取。 */
  restyle(): void {
    this.ink = null;
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
    loop.wake();
  }

  dispose(): void {
    loop.remove(this);
    this.masks = null;
    this.masksContext = null;
  }

  render(now: number, still: boolean): void {
    this.dirty = false;
    const ctx = this.context;
    const { mood, variant, width, flat } = this.options;
    if (!ctx || !(width > 0)) return;
    const style = sofyStyles[variant];
    const box = style.viewBox;
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(((width * box.height) / box.width) * ratio));
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    if (this.rig.mood !== mood) this.rig.setMood(mood);
    const frame = this.rig.advance(now, still);
    const ink = this.resolveInk();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);

    const clay = flat ? null : sharedClay();
    if (clay) {
      const masks = this.masksCanvas(pixelWidth, pixelHeight);
      if (masks) {
        drawClayMasks(masks.context, frame, style, pixelWidth, pixelHeight);
        const rendered = clay.render({
          masks: masks.canvas,
          width: pixelWidth,
          height: pixelHeight,
          box,
          dpr: pixelWidth / width,
          ink: ink.rgb,
          darkEyes: ink.darkEyes,
        });
        if (rendered) {
          if (style.showsShadow) drawContactShadow(ctx, frame, style, pixelWidth, pixelHeight, ink.darkPage);
          ctx.drawImage(clay.canvas, 0, clay.canvas.height - pixelHeight, pixelWidth, pixelHeight, 0, 0, pixelWidth, pixelHeight);
          return;
        }
      }
    }

    // 扁平版：画布是空的时候先画身形、挖眼睛，挖空只会挖掉身体；影子再垫到后面去。
    drawFigure(ctx, frame, style, pixelWidth, pixelHeight, ink.css, "cut");
    if (style.showsShadow) {
      ctx.globalCompositeOperation = "destination-over";
      drawFlatShadow(ctx, frame, style, pixelWidth, pixelHeight, ink.css);
      ctx.globalCompositeOperation = "source-over";
    }
  }

  private masksCanvas(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
    if (!this.masks) {
      this.masks = document.createElement("canvas");
      this.masksContext = this.masks.getContext("2d", { alpha: false });
    }
    if (!this.masksContext) return null;
    if (this.masks.width !== width || this.masks.height !== height) {
      this.masks.width = width;
      this.masks.height = height;
    }
    return { canvas: this.masks, context: this.masksContext };
  }

  private resolveInk(): Ink {
    if (this.ink) return this.ink;
    const computed = getComputedStyle(this.canvas);
    const wanted = this.options.color ?? (computed.getPropertyValue("--ink").trim() || computed.color);
    const rgb = parseColor(wanted) ?? [17 / 255, 17 / 255, 20 / 255];
    const css = `rgb(${rgb.map((c) => Math.round(c * 255)).join(" ")})`;
    this.ink = { css, rgb, darkEyes: luminance(rgb) > 0.5, darkPage: pageIsDark() };
    return this.ink;
  }
}

/** 页面现在是不是深色：和 theme.css 同一套判断（<html data-theme> 优先，否则跟系统）。 */
function pageIsDark(): boolean {
  const theme = document.documentElement.dataset.theme;
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return matchMedia("(prefers-color-scheme: dark)").matches;
}

/** 线性亮度：和 iPhone 判断要不要换墨色眼睛的算法一样。 */
function luminance([r, g, b]: readonly [number, number, number]): number {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

let scratch: CanvasRenderingContext2D | null | undefined;

/** CSS 颜色换成 0…1 的 sRGB：交给画布去认，它会规整成 #rrggbb 或 rgba()。认不出来返回 null。 */
function parseColor(value: string): [number, number, number] | null {
  if (!value) return null;
  if (scratch === undefined) scratch = document.createElement("canvas").getContext("2d");
  if (!scratch) return null;
  scratch.fillStyle = "#010203";
  scratch.fillStyle = value;
  const normalized = String(scratch.fillStyle);
  if (normalized === "#010203" && value.trim().toLowerCase() !== "#010203") return null;
  const hex = /^#([0-9a-f]{6})/i.exec(normalized);
  if (hex?.[1]) {
    const n = Number.parseInt(hex[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(normalized);
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255];
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(normalized);
  if (srgb) return [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])];
  return null;
}

/**
 * 所有 Sofy 共用的逐帧循环。看得见（在屏幕里、标签页在前台）的才画；减弱动态时只画变了的那几只，画完就停。
 * 深浅色、减弱动态、缩放这些全局的变化在这里统一盯着，第一只出现时才开始盯。
 */
const loop = {
  figures: new Set<Figure>(),
  frame: 0,
  observer: null as IntersectionObserver | null,
  stillQuery: null as MediaQueryList | null,
  listening: false,

  add(figure: Figure): void {
    this.listen();
    this.figures.add(figure);
    this.observer?.observe(figure.canvas);
    this.wake();
  },

  remove(figure: Figure): void {
    this.figures.delete(figure);
    this.observer?.unobserve(figure.canvas);
  },

  wake(): void {
    if (this.frame !== 0 || typeof document === "undefined" || document.visibilityState === "hidden") return;
    this.frame = requestAnimationFrame((ms) => this.tick(ms));
  },

  tick(ms: number): void {
    this.frame = 0;
    const still = this.stillQuery?.matches ?? false;
    let again = false;
    for (const figure of this.figures) {
      if (!figure.visible || (still && !figure.dirty)) continue;
      figure.render(ms / 1000, still);
      if (!still) again = true;
    }
    if (again) this.wake();
  },

  restyle(): void {
    for (const figure of this.figures) figure.restyle();
  },

  invalidate(): void {
    for (const figure of this.figures) figure.invalidate();
  },

  listen(): void {
    if (this.listening || typeof window === "undefined") return;
    this.listening = true;
    if (typeof IntersectionObserver === "function") {
      this.observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const figure = [...this.figures].find((f) => f.canvas === entry.target);
          if (!figure) continue;
          figure.visible = entry.isIntersecting;
          if (figure.visible) figure.invalidate();
        }
      });
    }
    this.stillQuery = matchMedia("(prefers-reduced-motion: reduce)");
    this.stillQuery.addEventListener("change", () => this.invalidate());
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.restyle());
    new MutationObserver(() => this.restyle()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class", "style"],
    });
    document.addEventListener("visibilitychange", () => this.wake());
    // 缩放、拖到另一块屏幕上，像素密度会变。
    window.addEventListener("resize", () => this.invalidate());
  },
};
