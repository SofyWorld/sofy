import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { HomeSnapshot } from "@sofy/client/home";
import { rowGap, speakerOf, type Row } from "@sofy/client/feed";
import { t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { FeedRowView, type RowActions } from "./Rows.tsx";

/** 离底不到这么多就算停在最底下：新来的、流式长高的都跟着往下走。 */
const NEAR_BOTTOM = 80;

/**
 * 对话那一栏（照 iPhone HomeView 的对话部分）：最上面取更早的一页，占位的气泡，一条条消息，
 * 末尾是重试或者正在输入。内容不满一屏时贴着输入框排。
 */
export function FeedColumn(props: { snapshot: HomeSnapshot; actions: RowActions; onRetry: () => void }) {
  const { snapshot, actions } = props;
  const rows = snapshot.rows;
  const fresh = useFreshRows(rows, snapshot.landingTick);
  return (
    <div className="feed-column" aria-busy={snapshot.showsSkeleton || undefined}>
      {snapshot.olderAvailable ? (
        <div className="older-loader" aria-hidden={!snapshot.loadingOlder}>
          {snapshot.loadingOlder ? <span className="spinner" /> : null}
        </div>
      ) : null}
      {snapshot.showsSkeleton ? <FeedSkeleton /> : null}
      {rows.map((row, index) => (
        <RowShell key={row.key} enter={fresh.get(row.key)} gap={index === 0 ? 0 : 3 + rowGap(rows, index)}>
          <FeedRowView row={row} live={snapshot.showsTyping && index === rows.length - 1} actions={actions} />
        </RowShell>
      ))}
      {showsRetry(snapshot) ? (
        <RowShell enter="insert" gap={9}>
          <button type="button" className="retry-row pressable" onClick={props.onRetry}>
            <Glyph name="alert" size={15} />
            <span>{t("feed.retry")}</span>
          </button>
        </RowShell>
      ) : null}
      {snapshot.showsTyping ? (
        <RowShell enter="insert" gap={rows.length === 0 ? 0 : snapshot.typingFollowsSofy ? 8 : 24}>
          <div className="typing-bubble" role="status" aria-label={t(snapshot.thinking ? "feed.thinking" : "feed.typing")}>
            <i />
            <i />
            <i />
          </div>
        </RowShell>
      ) : null}
    </div>
  );
}

/** 回话失败时跟在他那句话底下（查资料那几行不算，查完没答上来照样跟在后面）。 */
function showsRetry(snapshot: HomeSnapshot): boolean {
  if (!snapshot.replyFailed || snapshot.showsTyping) return false;
  const last = snapshot.rows.findLast((row) => row.kind !== "steps");
  return last !== undefined && speakerOf(last) === "user";
}

/** 一行：新来的才有进场动画，挂上以后就不变（流式出字时这一行会重画很多次，动画不能被打断）。 */
function RowShell(props: { enter?: "insert" | "send" | undefined; gap: number; children: ReactNode }) {
  const [enter] = useState(props.enter);
  return (
    <div className={`feed-row ${enter ? `enter-${enter}` : ""}`} style={props.gap ? { marginTop: props.gap } : undefined}>
      {props.children}
    </div>
  );
}

/**
 * 哪几行是刚接在末尾的新消息：他发的从输入框方向推上来，别的浮上来。
 * 整页换掉（刚打开、重连后服务端给了最近一页）、往上补旧消息都不算。
 */
function useFreshRows(rows: readonly Row[], landingTick: number): ReadonlyMap<string, "insert" | "send"> {
  const seen = useRef<{ keys: ReadonlySet<string>; landing: number } | null>(null);
  const previous = seen.current;
  const fresh = new Map<string, "insert" | "send">();
  if (previous && previous.landing === landingTick) {
    let lastKnown = -1;
    rows.forEach((row, index) => {
      if (previous.keys.has(row.key)) lastKnown = index;
    });
    for (const row of rows.slice(lastKnown + 1)) fresh.set(row.key, speakerOf(row) === "user" ? "send" : "insert");
  }
  useLayoutEffect(() => {
    seen.current = { keys: new Set(rows.map((row) => row.key)), landing: landingTick };
  });
  return fresh;
}

/** 本机没存过、服务端那页还没到：几条灰色的气泡轻轻地呼吸，形状照真对话排，换成真内容时不跳。 */
function FeedSkeleton() {
  const shapes: { mine: boolean; width: number; lines: number }[] = [
    { mine: true, width: 46, lines: 1 },
    { mine: false, width: 78, lines: 3 },
    { mine: false, width: 52, lines: 1 },
    { mine: true, width: 62, lines: 2 },
    { mine: false, width: 70, lines: 2 },
  ];
  return (
    <div className="feed-skeleton" role="status" aria-label={t("feed.loading")}>
      {shapes.map((shape, index) => {
        const changed = index > 0 && shapes[index - 1]!.mine !== shape.mine;
        return (
          <span
            key={index}
            className={shape.mine ? "mine" : undefined}
            style={{ width: `${shape.width}%`, height: 20 + shape.lines * 22, marginTop: index === 0 ? 0 : changed ? 24 : 3 }}
          />
        );
      })}
    </div>
  );
}

/**
 * 对话的滚动（照 iPhone 的 ChatScrolling）：
 * - 贴着底的时候，新来一条、流式长高、底栏变高、键盘弹起都跟到底；他往上翻着看旧消息时不去拽他，底下出一个回到底部。
 * - 自己刚发的话总是滚到底。
 * - 刚打开、整页换掉时直接落到最新一条；长消息、卡片、照片排完高度还会变，所以过一会儿再落两次。
 * - 翻到离顶还有两屏就去要更早的一页，补上以后停在原来看的那条上。
 */
export function useChatScroll(options: {
  scroller: RefObject<HTMLDivElement | null>;
  snapshot: HomeSnapshot;
  loadOlder: () => void;
}): { atBottom: boolean; toBottom: (smooth: boolean) => void } {
  const { scroller, snapshot } = options;
  const pinned = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  /** 正在平滑地滚到底：这期间滚动事件不算他自己翻上去。 */
  const gliding = useRef(0);
  /** 上次量到的内容高度：往上补旧消息时，差多少往下挪多少。 */
  const height = useRef(0);
  const nearTop = useRef(false);
  const loadOlder = useRef(options.loadOlder);
  loadOlder.current = options.loadOlder;

  const toBottom = useCallback(
    (smooth: boolean) => {
      const element = scroller.current;
      if (!element) return;
      pinned.current = true;
      setAtBottom(true);
      if (smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        gliding.current = performance.now() + 600;
        element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
      } else {
        element.scrollTop = element.scrollHeight;
      }
    },
    [scroller],
  );

  // 滚动：在不在底、近不近顶。
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const onScroll = () => {
      const near = element.scrollHeight - element.scrollTop - element.clientHeight <= NEAR_BOTTOM;
      if (near || performance.now() > gliding.current) {
        pinned.current = near;
        setAtBottom(near);
      }
      nearTop.current = element.scrollTop < element.clientHeight * 2;
      if (nearTop.current) loadOlder.current();
      height.current = element.scrollHeight;
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [scroller]);

  // 内容和可见区域变了（流式长高、照片排好、底栏多了一排待发的照片、键盘弹起）：贴着底就跟到底。
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) element.scrollTop = element.scrollHeight;
      height.current = element.scrollHeight;
      nearTop.current = element.scrollTop < element.clientHeight * 2;
    });
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [scroller]);

  // 往上补了更早的一页：第一行换了，他又没贴着底，就把多出来的高度补回去，停在原来看的地方。
  const firstKey = snapshot.rows[0]?.key ?? null;
  const lastFirstKey = useRef(firstKey);
  useLayoutEffect(() => {
    const element = scroller.current;
    const before = lastFirstKey.current;
    lastFirstKey.current = firstKey;
    if (!element) return;
    if (before !== null && firstKey !== before && !pinned.current) element.scrollTop += element.scrollHeight - height.current;
    height.current = element.scrollHeight;
  }, [firstKey, scroller]);

  // 整页摆上：直接落到最新一条，排完再落两次。
  useLayoutEffect(() => {
    toBottom(false);
    const timers = [120, 450].map((delay) =>
      window.setTimeout(() => {
        if (pinned.current) toBottom(false);
      }, delay),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [snapshot.landingTick, toBottom]);

  // 末尾换了一条（新来一条、正在输入出现、重试出现）：贴着底，或者是他自己刚说的，平滑地滚到底。
  const rows = snapshot.rows;
  const last = rows[rows.length - 1];
  const endKey = snapshot.showsTyping ? "typing" : showsRetry(snapshot) ? "retry" : (last?.key ?? null);
  const endIsMine = last !== undefined && speakerOf(last) === "user";
  const lastEndKey = useRef(endKey);
  useEffect(() => {
    if (endKey === lastEndKey.current) return;
    lastEndKey.current = endKey;
    if (endKey !== null && (pinned.current || endIsMine)) toBottom(true);
  }, [endKey, endIsMine, toBottom]);

  // 流式每贴一段字：贴着底就跟着走（不带动画，每次只挪几个像素）。
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [snapshot.revealTick, scroller]);

  // 取回来还在顶上（内容不满两屏）：接着要。
  useEffect(() => {
    if (snapshot.olderAvailable && !snapshot.loadingOlder && nearTop.current) loadOlder.current();
  }, [snapshot.olderAvailable, snapshot.loadingOlder]);

  return { atBottom, toBottom };
}
