/**
 * Sofy 排的一张卡（照 iPhone 的 Design/PageCard.swift，卡片 1.6）：版面是模型按模板库写的（spec），
 * 清洗、绘制、量尺寸都交给后端 /cards/runtime 给的那套引擎，在一个沙盒 iframe（只许跑脚本，不和这个页面同源）里跑。
 *
 * 网页按卡的设计宽度 + 40 排（左右各留 20 给贴纸和投影，上 40、下 32），再整体缩放到对话的宽：
 * 393 宽的手机上卡宽 353，缩放正好是 1，和别的卡一样宽。上下留给贴纸和投影的那截用负的外边距收回来，不把行距撑大。
 * 还在排（making）、或者网页还没画齐时，先是一张白卡里的骨架，一道浅光从左往右扫过去。
 *
 * 他的反应：卡上的按钮当作他说了那句话；第一次点卡算「点开」；右键或长按出菜单（好看 / 不要这样），
 * 好看时带上引擎从这张卡抽出来的模板；看了 1.5 秒以上、一下没碰就滑过去算「划走」。卡里的链接在新标签页打开。
 * 画过的卡记得高度（本机最多 300 条），往回翻、重新打开时不跳。卡片网页一直是浅色的纸，深色模式下也一样。
 */
import type { PageBody } from "@sofy/protocol";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { SofyApi } from "@sofy/client/api";
import { lang, t } from "../i18n.ts";
import { ThumbGlyph } from "./glyphs.tsx";
import { documentWidth, PAD_BOTTOM, PAD_TOP, pageDocumentHTML, openableLink, readPageMessage, type CardRuntimeScript } from "@sofy/client/bodies/page-document";
import "./bodies.css";

export type PageSignal = "like" | "dislike" | "open" | "save" | "dismiss";

export interface PageCardProps {
  itemId: string;
  page: PageBody;
  api: SofyApi;
  /** 卡上的按钮：当作他说了这句话。 */
  onReply: (text: string) => void;
  /** 他对这张卡的反应。好看时带上引擎从这张卡抽出来的模板。 */
  onSignal: (signal: PageSignal, distilled?: Record<string, unknown>) => void;
}

/** 占位的白卡高 200（不跟着缩放，和 iPhone 一样）。 */
const PLACEHOLDER_HEIGHT = 200;

// MARK: 运行时（模板库 + 引擎 + 样式）：一个页面只取一次，几张卡共用

const runtimes = new Map<string, Promise<CardRuntimeScript>>();
const loaded = new Map<string, CardRuntimeScript>();

function loadRuntime(api: SofyApi): Promise<CardRuntimeScript> {
  let pending = runtimes.get(api.base);
  if (!pending) {
    pending = api.cardRuntime().then((runtime) => {
      loaded.set(api.base, runtime);
      return runtime;
    });
    // 没取到：下一张卡挂上来时再试。
    pending.catch(() => runtimes.delete(api.base));
    runtimes.set(api.base, pending);
  }
  return pending;
}

// MARK: 画过的卡的高度（网页里的 CSS 像素），按条目 id 记在本机，最多 300 条

const HEIGHTS_KEY = "page-card-heights";
let heights: Map<string, number> | null = null;

function heightMap(): Map<string, number> {
  if (heights) return heights;
  heights = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(HEIGHTS_KEY) ?? "{}") as Record<string, unknown>;
    for (const [id, value] of Object.entries(saved)) if (typeof value === "number" && value > 0) heights.set(id, value);
  } catch {
    // 本机存不了（隐身窗口、关了存储）：只在这一次打开里记着。
  }
  return heights;
}

function rememberHeight(id: string, height: number) {
  const map = heightMap();
  if (map.get(id) === height) return;
  map.delete(id);
  map.set(id, height);
  while (map.size > 300) {
    const oldest = map.keys().next().value;
    if (oldest === undefined || oldest === id) break;
    map.delete(oldest);
  }
  try {
    localStorage.setItem(HEIGHTS_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch {
    // 同上。
  }
}

// MARK: 卡

let distillRequests = 0;

export function PageCard(props: PageCardProps) {
  const { page, api, itemId } = props;
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [runtime, setRuntime] = useState<CardRuntimeScript | null>(() => loaded.get(api.base) ?? null);
  const [outerWidth, setOuterWidth] = useState(0);
  const [cssHeight, setCssHeight] = useState(() => heightMap().get(itemId) ?? 0);
  const [drawn, setDrawn] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const touched = useRef(false);
  const shownAt = useRef<number | null>(null);
  /** 卡在不在屏幕上（还没量到是 null），网页报过高度没有。 */
  const onScreen = useRef<boolean | null>(null);
  const measured = useRef(false);
  const pending = useRef(new Map<number, (value: unknown) => void>());
  const latest = useRef(props);
  latest.current = props;

  // 先把运行时取来（还在排的卡也先取，排好时就能马上画）。
  useEffect(() => {
    if (runtime) return;
    let alive = true;
    loadRuntime(api).then(
      (script) => alive && setRuntime(script),
      (error: unknown) => console.warn("[cards] 运行时没取到：", error),
    );
    return () => {
      alive = false;
    };
  }, [api, runtime]);

  // 量对话的宽：外框左右各多出 20，正好是网页的缩放基准。
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setOuterWidth(element.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const ready = page.status === "ready" && page.spec !== undefined && runtime !== null;
  const docWidth = documentWidth(runtime);
  const scale = outerWidth > 0 ? outerWidth / docWidth : 0.98;

  const html = useMemo(() => {
    if (!ready || !runtime || !page.spec) return null;
    return pageDocumentHTML(
      runtime,
      { ask: page.ask, spec: page.spec, assets: page.assets, mine: page.mine, base: `${api.base}/`, playFailed: t("page.playFailed") },
      { lang, assetBase: `${location.origin}/cards/` },
    );
  }, [ready, runtime, page.ask, page.spec, page.assets, page.mine, api.base]);

  // 换了一张卡（模板库换了版本、卡排好了）：等新网页画齐再露出来。
  useEffect(() => {
    measured.current = false;
    setDrawn(false);
  }, [html]);

  // 网页报回来的话。只认自己这个 iframe 发的。
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const message = readPageMessage(event.data);
      if (!message) return;
      switch (message.kind) {
        case "height":
          setCssHeight(message.height);
          rememberHeight(latest.current.itemId, message.height);
          measured.current = true;
          // 屏幕外的卡等不到「画好了」（见下面划走那段），量出高度就露出来，滑进来时直接是卡。
          if (onScreen.current === false) setDrawn(true);
          break;
        case "ready":
          setDrawn(true);
          break;
        case "act":
          latest.current.onReply(message.text);
          break;
        case "touch":
          if (!touched.current) {
            touched.current = true;
            latest.current.onSignal("open");
          }
          break;
        case "failed":
          console.warn("[cards] 卡没画出来：", message.reason);
          break;
        case "open": {
          const link = openableLink(message.href);
          if (link) window.open(link, "_blank", "noopener,noreferrer");
          break;
        }
        case "menu": {
          const rect = frame.current.getBoundingClientRect();
          const zoom = rect.width / (frame.current.offsetWidth || 1);
          setMenu({ x: rect.left + message.x * zoom, y: rect.top + message.y * zoom });
          break;
        }
        case "distilled": {
          const resolve = pending.current.get(message.request);
          pending.current.delete(message.request);
          resolve?.(message.value);
          break;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // 划走：看了一会儿（1.5 秒以上），一下没碰就滑出去了。
  // 同一个观察顺带记下卡在不在屏幕上：浏览器不给屏幕外的跨源 iframe 跑 requestAnimationFrame，
  // 引擎那句「画好了」要等卡滑进来才发；屏幕外量过高度的卡直接算画好，滑进来时不再闪一下骨架。
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        onScreen.current = entry.isIntersecting;
        if (!entry.isIntersecting && measured.current) setDrawn(true);
        if (entry.intersectionRatio >= 0.05) {
          shownAt.current ??= Date.now();
          return;
        }
        const since = shownAt.current;
        shownAt.current = null;
        if (since !== null && latest.current.page.status === "ready" && Date.now() - since > 1500 && !touched.current) latest.current.onSignal("dismiss");
      },
      { threshold: [0, 0.05] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** 向引擎要这张卡抽出来的模板（带空位），1.5 秒没回就算了。 */
  const distill = useCallback(
    () =>
      new Promise<Record<string, unknown> | undefined>((resolve) => {
        const target = frame.current?.contentWindow;
        if (!target) return resolve(undefined);
        const request = ++distillRequests;
        const timer = window.setTimeout(() => {
          pending.current.delete(request);
          resolve(undefined);
        }, 1500);
        pending.current.set(request, (value) => {
          clearTimeout(timer);
          resolve(value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);
        });
        target.postMessage({ sofyDistill: request }, "*");
      }),
    [],
  );

  const like = () => {
    setMenu(null);
    void distill().then((distilled) => latest.current.onSignal("like", distilled));
  };
  const dislike = () => {
    setMenu(null);
    latest.current.onSignal("dislike");
  };

  const shownHeight = cssHeight > 0 ? cssHeight : PAD_TOP + PLACEHOLDER_HEIGHT + PAD_BOTTOM;
  const outer: CSSProperties = {
    marginTop: -(PAD_TOP - 8) * scale,
    marginBottom: -(PAD_BOTTOM - 8) * scale,
    height: html ? shownHeight * scale : PLACEHOLDER_HEIGHT + (PAD_TOP + PAD_BOTTOM) * scale,
  };
  const placeholder: CSSProperties = { top: PAD_TOP * scale, left: 20 * scale, right: 20 * scale };

  return (
    <div ref={box} className={`page-card ${drawn ? "drawn" : ""}`} style={outer}>
      {html && (
        <iframe
          ref={frame}
          className="page-card-frame"
          sandbox="allow-scripts"
          srcDoc={html}
          title={page.ask}
          scrolling="no"
          style={{ width: docWidth, height: shownHeight, transform: `scale(${scale})` }}
        />
      )}
      {!(html && drawn) && (
        <div className="page-card-placeholder" style={placeholder}>
          <PagePlaceholder />
        </div>
      )}
      {menu && <PageMenu at={menu} onLike={like} onDislike={dislike} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** 卡还在排：一张白卡里先画出卡的骨架（眉、标题、几行字），一道浅光从左往右扫过去。 */
export function PagePlaceholder() {
  return (
    <div className="page-placeholder" role="img" aria-label={t("page.making")}>
      <div className="page-placeholder-bars" aria-hidden>
        <span style={{ width: 56, height: 10 }} />
        <span style={{ width: 200, height: 20, marginTop: 14 }} />
        <span style={{ height: 10, marginTop: 22 }} />
        <span style={{ height: 10, marginTop: 10 }} />
        <span style={{ width: 150, height: 10, marginTop: 10 }} />
      </div>
    </div>
  );
}

/** 右键、长按卡片弹出的小菜单：好看、不要这样。点外面、按 Esc、滚动就收起。 */
function PageMenu(props: { at: { x: number; y: number }; onLike: () => void; onDislike: () => void; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    const margin = 12;
    const left = Math.min(Math.max(props.at.x, margin), window.innerWidth - width - margin);
    const top = props.at.y + height + margin > window.innerHeight ? Math.max(margin, props.at.y - height) : props.at.y;
    setPlace({ left, top });
  }, [props.at.x, props.at.y]);

  // 摆好位置（看得见）以后才能把焦点挪进来：方向键、Esc 才归菜单管，不留在卡片网页里。
  const placed = place !== null;
  useEffect(() => {
    if (placed) panel.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    const close = () => onClose.current();
    const onPointer = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = [...(panel.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
        next?.focus();
        event.preventDefault();
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, []);

  return createPortal(
    <div
      ref={panel}
      className="page-menu glass"
      role="menu"
      aria-label={t("page.menu")}
      style={place ? { left: place.left, top: place.top } : { left: props.at.x, top: props.at.y, visibility: "hidden" }}
    >
      <button type="button" role="menuitem" onClick={props.onLike}>
        <span>{t("page.like")}</span>
        <ThumbGlyph />
      </button>
      <button type="button" role="menuitem" onClick={props.onDislike}>
        <span>{t("page.dislike")}</span>
        <ThumbGlyph down />
      </button>
    </div>,
    document.body,
  );
}
