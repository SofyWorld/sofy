/**
 * 几个方案挑一个带走（照 iPhone 的 Home/TicketPicker.swift）：Sofy 排了两三个方案，
 * 画成一张纸上的一排票根。每张票左边是彩色的存根，写大号的序号；右边白色的票身写方案名和一句说明；
 * 存根和票身之间一道虚线的撕口，两头各咬一个半圆缺口。
 * 点一张：它拿起来、微微一歪（落定的弹簧），然后像撕下来一样飞进左上角的按钮，那儿冒一个「+1」；
 * 别的票退后到 82%，原来的位置留一圈虚线框。只给"挑一个方案带走"用，普通的选项还是胶囊。
 *
 * 飞往哪里：页面上标了 data-ticket-target 的那个元素；没有就是顶栏左边那颗玻璃圆按钮；都没有就按 iPhone 的位置（左上角 14 + 22）。
 * 飞的那张直接挂在 <body> 上：选完以后对话把这排票换掉，飞着的那张也不会跟着消失。
 */
import type { Choice } from "@sofy/protocol";
import { useEffect, useRef, useState } from "react";
import { guessTone } from "@sofy/client/cards/event";
import { t } from "../i18n.ts";
import "./bodies.css";

/** 票的高度、存根的宽、圆角、缺口：和 iPhone 一样的数。 */
const HEIGHT = 84;
const STUB = 68;
const RADIUS = 16;
const NOTCH = 6;
/** 拿起来、歪一下，再撕下来飞走；飞一趟是换场的 0.52 秒。 */
const LIFT_MS = 260;
const SCENE_MS = 520;

export function TicketPicker(props: { choices: Choice[]; onChoose: (choice: Choice) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [flown, setFlown] = useState<{ id: string; width: number } | null>(null);
  const slots = useRef(new Map<string, HTMLDivElement>());
  const timers = useRef<number[]>([]);
  const onChoose = useRef(props.onChoose);
  onChoose.current = props.onChoose;

  useEffect(() => () => timers.current.forEach((timer) => clearTimeout(timer)), []);

  const pick = (choice: Choice) => {
    if (picked !== null) return;
    setPicked(choice.id);
    const still = prefersReducedMotion();
    timers.current.push(
      window.setTimeout(
        () => {
          const slot = slots.current.get(choice.id);
          if (slot && !still) launchFlight(slot);
          setFlown({ id: choice.id, width: slot?.offsetWidth ?? 0 });
          timers.current.push(window.setTimeout(() => onChoose.current(choice), still ? 0 : SCENE_MS));
        },
        still ? 0 : LIFT_MS,
      ),
    );
  };

  return (
    <div className={`ticket-picker recessed ${picked !== null ? "has-pick" : ""}`} role="group" aria-label={t("ticket.group")}>
      {props.choices.map((choice, index) => {
        const isPicked = picked === choice.id;
        const gone = flown?.id === choice.id;
        return (
          <div
            key={choice.id}
            className={`ticket-slot ${isPicked ? "picked" : ""}`}
            ref={(element) => {
              if (element) slots.current.set(choice.id, element);
              else slots.current.delete(choice.id);
            }}
          >
            {gone && flown.width > 0 && <TicketOutline width={flown.width} />}
            <button
              type="button"
              className={`ticket pressable ${isPicked ? "lifted" : ""} ${picked !== null && !isPicked ? "stepped-back" : ""} ${gone ? "flown" : ""}`}
              disabled={picked !== null}
              onClick={() => pick(choice)}
            >
              <TicketFace number={index + 1} title={choice.title} detail={choice.detail} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 一张票：彩色存根 + 白色票身，中间虚线撕口。影子挂在票的形状上（外面那层 drop-shadow），缺口处也有。 */
function TicketFace(props: { number: number; title: string; detail?: string }) {
  const tone = guessTone(props.title + (props.detail ?? ""));
  return (
    <span className="ticket-shape">
      <span className="ticket-face">
        <span className={`ticket-stub tone-${tone}`} aria-hidden>
          {props.number}
        </span>
        <span className="ticket-body">
          <span className="ticket-title">{props.title}</span>
          {props.detail && <span className="ticket-detail">{props.detail}</span>}
        </span>
      </span>
      <span className="ticket-perforation" aria-hidden />
    </span>
  );
}

/** 撕走以后原位留的虚线框：票的外形（圆角矩形，存根和票身交界的上下各咬掉一个半圆）。 */
function TicketOutline(props: { width: number }) {
  const w = props.width;
  const h = HEIGHT;
  const r = RADIUS;
  const [a, b] = [STUB - NOTCH, STUB + NOTCH];
  const d =
    `M${r} 0.5H${a}A${NOTCH} ${NOTCH} 0 0 0 ${b} 0.5H${w - r}A${r - 0.5} ${r - 0.5} 0 0 1 ${w - 0.5} ${r}V${h - r}` +
    `A${r - 0.5} ${r - 0.5} 0 0 1 ${w - r} ${h - 0.5}H${b}A${NOTCH} ${NOTCH} 0 0 0 ${a} ${h - 0.5}H${r}` +
    `A${r - 0.5} ${r - 0.5} 0 0 1 0.5 ${h - r}V${r}A${r - 0.5} ${r - 0.5} 0 0 1 ${r} 0.5Z`;
  return (
    <svg className="ticket-outline" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={d} />
    </svg>
  );
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 主控台按钮的中心：飞的那张往这里落。 */
function flightTarget(): { x: number; y: number } {
  const marked = document.querySelector<HTMLElement>("[data-ticket-target]") ?? document.querySelector<HTMLElement>(".top-bar .glass-circle");
  if (marked) {
    const rect = marked.getBoundingClientRect();
    if (rect.width > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return { x: 14 + 22, y: 6 + 22 };
}

/** 撕下来那张：照着原来那张复制一份挂在最上层，从拿起来的样子飞过去，越飞越小、越淡、越歪。落地冒「+1」。 */
function launchFlight(slot: HTMLDivElement) {
  const ticket = slot.querySelector<HTMLElement>(".ticket");
  if (!ticket) return;
  const from = slot.getBoundingClientRect();
  const target = flightTarget();
  const copy = ticket.cloneNode(true) as HTMLElement;
  copy.classList.add("ticket-flying");
  copy.classList.remove("flown", "pressable");
  copy.removeAttribute("disabled");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("tabindex", "-1");
  Object.assign(copy.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(copy);
  const dx = target.x - (from.left + from.width / 2);
  const dy = target.y - (from.top + from.height / 2);
  const flight = copy.animate(
    [
      { transform: "translate(0px, -6px) rotate(-3deg) scale(1.03)", opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) rotate(-12deg) scale(0.12)`, opacity: 0.2 },
    ],
    { duration: SCENE_MS, easing: "cubic-bezier(0.42, 0, 0.58, 1)", fill: "forwards" },
  );
  flight.finished
    .catch(() => undefined)
    .finally(() => {
      copy.remove();
      bump(target);
    });
}

/** 落地时按钮旁边冒的「+1」：落定的弹簧弹出来，1.1 秒后收回去。 */
function bump(target: { x: number; y: number }) {
  const badge = document.createElement("span");
  badge.className = "ticket-bump";
  badge.textContent = "+1";
  badge.setAttribute("aria-hidden", "true");
  Object.assign(badge.style, { left: `${target.x + 22}px`, top: `${target.y - 16}px` });
  document.body.append(badge);
  badge.animate(
    [
      { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
    ],
    { duration: 420, easing: "cubic-bezier(0.34, 1.32, 0.64, 1)", fill: "forwards" },
  );
  window.setTimeout(() => {
    const out = badge.animate(
      [
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
        { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
      ],
      { duration: 300, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)", fill: "forwards" },
    );
    out.finished.catch(() => undefined).finally(() => badge.remove());
  }, 1100);
}
