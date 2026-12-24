/**
 * 事卡：提醒、打卡、预约这类「到点要做的一件事」（apps/apple/Sofy/Design/EventCard.swift、HoldKey.swift）。
 * 上半是任务色的色场：小字写哪天，宋体大字写时间，下面一行离现在还有多久；认得出是什么事就在右上角压一件黏土物件，
 * 认不出才放一个巨大的宋体水印字。下半是宋体标题、一行灰字、这一周的七个方块、连续天数，一个主按钮加一个次按钮；
 * 意思是「做完了」的那个按钮做成按住完成的键帽。按满 0.7 秒：色场从键帽那儿铺成完成的绿色，盖一个「完成」，连续天数滚到下一天。
 */
import { useRef, useState, type CSSProperties } from "react";
import { locale, t } from "../i18n.ts";
import { CardActions } from "./actions.tsx";
import { CardBlocks, FoldRow } from "./blocks.tsx";
import { eventCountdown, guessObject, isCompletion, streakOf, type EventCore, type Tone } from "@sofy/client/cards/event";
import { continuationParts } from "@sofy/client/cards/fold";
import { firstChar, type Block, type Card } from "@sofy/client/cards/model";
import { ClayImage, FitText, isFolded, useMorph, useNow, type Context, type Handlers } from "./primitives.tsx";
import { clock, dayNumber, dayWord, firstDayOfWeek, weekOf } from "@sofy/client/cards/time";
import { countdownText, dayUnit, dayWords, foldLabels, hintText, streakSentence, toneName } from "./words.ts";

/** 色场上的字：眉上哪天（是哪一类已经由颜色说了，眉上只写哪天）、宋体大字、大字后面的单位。主控台一行的灰字也用它。 */
export function faceText(core: EventCore, now: Date): { kicker: string; time: string; unit: string | null } {
  const kicker = core.date ? dayWord(core.date, core.zone, now, locale, dayWords) : toneName(core.tone);
  const time = core.time.kind === "clock" ? clock(core.time.date, core.zone, locale) : core.time.kind === "day" ? dayNumber(core.time.date, core.zone) : core.time.text;
  return { kicker, time, unit: core.allDay && dayUnit !== "" ? dayUnit : null };
}

export function EventCardView(props: { card: Card; core: EventCore; context: Context; handlers: Handlers }) {
  const { card, core, context, handlers } = props;
  const now = useNow();
  const [done, setDone] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const detail = context === "detail";
  const folded = isFolded(context);
  const tone: Tone = done ? "done" : core.tone;

  // 意思是「做完了」的那个按钮：做成按住完成的键帽，其余按钮照常。
  const completion = card.actions.find((action) => action.verb === "reply" && isCompletion(action.title));
  const rest = completion ? card.actions.filter((action) => action.id !== completion.id) : card.actions;
  const streak = streakOf(card);
  // 和主控台、近期清单里同一个挑法，同一件事两边是同一件物件。
  const object = guessObject(card.title + (card.detail ?? ""));

  const { kicker, time, unit } = faceText(core, now);
  const countdown = eventCountdown(core, now);
  const line = done ? t("card.event.done") : countdown ? countdownText(countdown) : null;

  /** 完成的绿色从键帽中心铺开：按下去那一刻记下键帽在色场里的位置。 */
  const aim = (key: DOMRect) => {
    const element = field.current;
    if (!element) return;
    const box = element.getBoundingClientRect();
    element.style.setProperty("--sc-done-x", `${key.left + key.width / 2 - box.left}px`);
    element.style.setProperty("--sc-done-y", `${key.top + key.height / 2 - box.top}px`);
  };

  const complete = () => {
    if (!completion || done) return;
    setDone(true);
    handlers.reply(completion.value ?? completion.title);
  };

  return (
    <article className={`sc-card sc-event surface face-${core.tone} now-${tone} ${detail ? "detail" : ""}`}>
      <div ref={field} className={`sc-field ${done ? "is-done" : ""}`}>
        <span className="sc-field-shadow" aria-hidden />
        <div className="sc-field-face">
          <span className="sc-field-done" aria-hidden />
          <span className="sc-field-sheen" aria-hidden />
          {/* 水印：类型名的第一个字，从右下角溢出去。立了物件就不放。 */}
          {!object && (
            <span className="sc-watermark" key={tone} aria-hidden>
              {firstChar(toneName(tone))}
            </span>
          )}
          <div className="sc-field-text">
            <p className="sc-kicker">{kicker}</p>
            <div className="sc-field-time">
              {unit ? (
                <>
                  <span className="sc-big-time">{time}</span>
                  <span className="sc-big-unit">{unit}</span>
                </>
              ) : (
                <FitText className="sc-big-time" text={time} min={0.5} />
              )}
            </div>
            {line !== null && <p className="sc-countdown">{line}</p>}
          </div>
          {done && <span className="sc-stamp">{t("card.event.stamp")}</span>}
        </div>
        {object && <ClayImage name={object} size={detail ? 120 : 104} className={`sc-field-object ${done ? "gone" : ""}`} />}
      </div>
      <div className="sc-event-head">
        <h3 className={`sc-title ${detail ? "page" : ""} ${folded ? "sc-clamp-2" : ""}`}>{card.title}</h3>
        {card.detail !== undefined && <p className={`sc-sub ${folded ? "sc-clamp-2" : ""}`}>{card.detail}</p>}
      </div>
      <WeekStrip date={core.date} done={done} now={now} />
      {streak !== null && <Streak value={streak + (done ? 1 : 0)} />}
      {card.actions.length > 0 ? (
        completion ? (
          <div className="sc-event-actions with-key">
            <HoldKey title={completion.title} latched={done} onBegin={aim} onComplete={complete} />
            {rest.length > 0 && !done && <CardActions card={card} actions={rest} style="event" handlers={handlers} />}
          </div>
        ) : (
          <div className="sc-event-actions">
            <CardActions card={card} style="event" handlers={handlers} />
          </div>
        )
      ) : (
        <span className="sc-event-tail" aria-hidden />
      )}
    </article>
  );
}

/** 这一周的七个方块：这件事那天是实心的任务色，今天一个墨色的框，做完了今天也填上。没发生的日子是浅灰。 */
function WeekStrip(props: { date: Date | undefined; done: boolean; now: Date }) {
  // 一周从这个地区的第一天排起（中国是周一），排的是这件事所在的那一周。
  const days = weekOf(props.date, props.now, firstDayOfWeek(locale));
  const names = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  return (
    <div className="sc-week" role="img" aria-label={t("card.event.week")}>
      {days.map((day, index) => {
        const filled = day.isEvent || (day.isToday && props.done);
        return (
          <span className={`sc-day ${day.isToday ? "today" : ""}`} key={index}>
            <span className={`sc-day-box ${filled ? "filled" : ""}`} />
            <span className="sc-day-name">{names.format(day.date)}</span>
          </span>
        );
      })}
    </div>
  );
}

/** 「连续 6 天」：整句一个译文，数字那一段是会滚动的数。 */
function Streak(props: { value: number }) {
  const sentence = streakSentence();
  return (
    <div className="sc-streak">
      {sentence.before !== "" && <span className="sc-sub">{sentence.before}</span>}
      <RollingNumber value={props.value} />
      {sentence.after !== "" && <span className="sc-sub">{sentence.after}</span>}
    </div>
  );
}

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** 一个数像机械计数器那样滚：每一位是一只竖着的滚筒，最低位先转，往高位每位晚 40ms。按从右数第几位认身份：9 变 10 时个位还是原来那只。 */
function RollingNumber(props: { value: number }) {
  const digits = String(Math.max(0, Math.trunc(props.value))).split("").map(Number);
  return (
    <span className="sc-roll" role="img" aria-label={String(props.value)}>
      {digits.map((digit, index) => {
        const place = digits.length - 1 - index;
        return (
          <span className="sc-drum" key={place}>
            <span className="sc-drum-ghost">0</span>
            <span className="sc-drum-stack" style={{ "--sc-digit": digit, transitionDelay: `${place * 40}ms` } as CSSProperties}>
              {DIGITS.map((number) => (
                <span key={number}>{number}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * 按住完成的键帽：一颗看得见侧面的键，键帽比底座高 5，按下去就沉。按住 0.7 秒，键帽从左往右灌满；灌满就锁住，亮一盏绿色小灯。
 * 中途松手（或者手指挪开 40 以上），弹回去，什么都没发生。键盘按住空格、回车一样；读屏点一下就算做完。
 */
function HoldKey(props: { title: string; latched: boolean; onBegin: (key: DOMRect) => void; onComplete: () => void }) {
  const [pressing, setPressing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
    setPressing(false);
  };
  const begin = () => {
    if (props.latched || timer.current) return;
    if (button.current) props.onBegin(button.current.getBoundingClientRect());
    setPressing(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setPressing(false);
      props.onComplete();
    }, 700);
  };
  const isHoldKey = (key: string) => key === " " || key === "Enter";

  return (
    <button
      ref={button}
      type="button"
      className={`sc-hold ${pressing ? "pressing" : ""} ${props.latched ? "latched" : ""}`}
      aria-label={props.latched ? t("card.hold.done") : props.title}
      aria-description={props.latched ? undefined : t("card.hold.a11y")}
      aria-disabled={props.latched || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        origin.current = { x: event.clientX, y: event.clientY };
        begin();
      }}
      onPointerMove={(event) => {
        const start = origin.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 40) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onKeyDown={(event) => {
        if (!isHoldKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) begin();
      }}
      onKeyUp={(event) => {
        if (isHoldKey(event.key)) cancel();
      }}
      onClick={(event) => {
        // 读屏的「点一下」不带按下松开：直接算做完。
        if (event.detail === 0 && !props.latched && !timer.current) {
          if (button.current) props.onBegin(button.current.getBoundingClientRect());
          props.onComplete();
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="sc-hold-base" aria-hidden />
      <span className="sc-hold-cap" aria-hidden>
        <span className="sc-hold-fill" />
        <span className="sc-hold-label">
          <span className="sc-hold-lamp" />
          <span className="sc-hold-title">{props.latched ? t("card.hold.done") : props.title}</span>
          {!props.latched && <span className="sc-hold-hint">{t("card.hold.hint")}</span>}
        </span>
      </span>
    </button>
  );
}

/** 卡面不动，下面接一块白卡，只写卡面上没有的（事卡用：它的卡面是色场，不能原地往下长）。收着的时候是一行「还有什么」，点开在原地长出来。 */
export function CardContinuation(props: { blocks: Block[]; handlers: Handlers; open?: boolean }) {
  const [open, setOpen] = useState(props.open ?? false);
  const ref = useRef<HTMLElement>(null);
  useMorph(ref, open);
  const always = props.open === true;
  return (
    <section ref={ref} className="sc-card sc-cont surface">
      {open ? (
        <>
          <CardBlocks blocks={props.blocks} folded={false} handlers={props.handlers} onMore={() => {}} />
          {!always && <FoldRow open onClick={() => setOpen(false)} />}
        </>
      ) : (
        <FoldRow open={false} text={hintText(continuationParts(props.blocks, foldLabels.location))} onClick={() => setOpen(true)} />
      )}
    </section>
  );
}
