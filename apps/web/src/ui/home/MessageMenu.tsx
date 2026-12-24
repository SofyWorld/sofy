import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBackLayer } from "../back.ts";
import { t } from "../i18n.ts";
import { Glyph, type GlyphName } from "../kit/Glyph.tsx";
import type { MenuRequest } from "./Rows.tsx";
import { canSpeak, speak } from "./speech.ts";

/** 一排常用的回应：赞、喜欢、好笑、感动、谢谢、有点疑问（和 iPhone 一样）。 */
export const REACTIONS = ["👍", "❤️", "😂", "🥹", "🙏", "🤔"] as const;

/** 离屏幕边至少留这么多。 */
const EDGE = 8;

/**
 * 一条消息的菜单（照 iPhone 的 MessageMenu）：Sofy 的话上面一排表情，下面复制、听一下、分享，最后是举报。
 * 复制的是按着的那一条气泡，听的是她这一整段。右键的在指针处打开，长按、点小圆钮的贴着那条气泡打开。
 */
export function MessageMenu(props: {
  request: MenuRequest | null;
  onClose: () => void;
  onReact: (itemId: string, emoji: string) => void;
  onReport: (request: MenuRequest) => void;
  onToast: (text: string) => void;
}) {
  const request = props.request;
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  /** 打开的那一刻：长按时键盘正在收，可见区域还在变，这一会儿的滚动不算。 */
  const openedAt = useRef(0);
  /** 打开以后外面被按下过：长按打开时手指还按着，抬起来那一下的点击不算点了外面。 */
  const armed = useRef(false);

  useLayoutEffect(() => {
    setPlace(null);
    openedAt.current = performance.now();
    armed.current = false;
    if (!request || !menu.current) return;
    const { width, height } = menu.current.getBoundingClientRect();
    setPlace(position(request, width, height));
  }, [request]);

  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useBackLayer(props.request !== null, () => onClose.current());
  useEffect(() => {
    if (!request) return;
    const before = document.activeElement as HTMLElement | null;
    menu.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose.current();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = [...(menu.current?.querySelectorAll<HTMLElement>("button") ?? [])];
        const index = items.indexOf(document.activeElement as HTMLElement);
        items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    // 对话滚了、窗口变了，菜单就不在那条气泡旁边了：收起。刚打开那一下不算（长按时键盘正在收，可见区域还在变）。
    const away = () => {
      if (performance.now() - openedAt.current > 400) onClose.current();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
      before?.focus?.({ preventScroll: true });
    };
  }, [request]);

  if (!request) return null;

  const outside = () => {
    if (armed.current) props.onClose();
  };

  const close = (then: () => void) => () => {
    props.onClose();
    then();
  };
  const items: { glyph: GlyphName; label: string; run: () => void }[] = [
    { glyph: "copy", label: t("menu.copy"), run: () => void copy(request.text).then((done) => done && props.onToast(t("menu.copied"))) },
    ...(request.spoken !== undefined && canSpeak ? [{ glyph: "listen" as const, label: t("menu.listen"), run: () => speak(request.spoken ?? request.text) }] : []),
    ...(typeof navigator.share === "function" ? [{ glyph: "share" as const, label: t("menu.share"), run: () => void navigator.share({ text: request.text }).catch(() => {}) }] : []),
  ];

  return createPortal(
    <>
      <div
        className="menu-backdrop"
        onPointerDown={() => {
          armed.current = true;
        }}
        onClick={outside}
        onContextMenu={(event) => {
          event.preventDefault();
          outside();
        }}
      />
      <div
        ref={menu}
        className="message-menu"
        role="menu"
        aria-label={t("menu.more")}
        style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {request.fromSofy ? (
          <>
            <div className="menu-reactions">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  role="menuitemradio"
                  aria-checked={request.reaction === emoji}
                  className={`pressable ${request.reaction === emoji ? "chosen" : ""}`}
                  onClick={close(() => props.onReact(request.itemId, emoji))}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="menu-divider" />
          </>
        ) : null}
        {items.map((item) => (
          <button key={item.glyph} type="button" role="menuitem" className="menu-item" onClick={close(item.run)}>
            <span>{item.label}</span>
            <Glyph name={item.glyph} size={18} />
          </button>
        ))}
        {request.fromSofy ? (
          <>
            <div className="menu-divider" />
            <button type="button" role="menuitem" className="menu-item" onClick={close(() => props.onReport(request))}>
              <span>{t("menu.report")}</span>
              <Glyph name="report" size={18} />
            </button>
          </>
        ) : null}
      </div>
    </>,
    document.body,
  );
}

/** 菜单放哪：指针处（右键），或者贴着那条气泡下沿（放不下就上沿），Sofy 的靠左、他的靠右；不出屏幕。 */
function position(request: MenuRequest, width: number, height: number): { left: number; top: number } {
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  const anchor = request.anchor;
  let left: number;
  let top: number;
  if ("width" in anchor) {
    left = request.fromSofy ? anchor.left : anchor.right - width;
    top = anchor.bottom + EDGE;
    if (top + height > viewHeight - EDGE) top = anchor.top - height - EDGE;
  } else {
    left = anchor.x + width > viewWidth - EDGE ? anchor.x - width : anchor.x;
    top = anchor.y + height > viewHeight - EDGE ? anchor.y - height : anchor.y;
  }
  return {
    left: Math.min(Math.max(left, EDGE), Math.max(EDGE, viewWidth - width - EDGE)),
    top: Math.min(Math.max(top, EDGE), Math.max(EDGE, viewHeight - height - EDGE)),
  };
}

/** 复制：先用剪贴板接口，不让用（没有 https、老浏览器）就退回老办法。 */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let done = false;
    try {
      done = document.execCommand("copy");
    } catch {
      done = false;
    }
    area.remove();
    return done;
  }
}
