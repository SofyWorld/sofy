/**
 * 卡片上照字排的内容块（apps/apple/Sofy/Design/CardKit.swift 的 CardBlocks、CardBlockView，RichBlocks.swift 的书和在追的事）。
 * 块与块之间一条细线；每块自己上下留 12，一串行的块由每行的 12 撑开。折起来时每种内容有上限，多出来的写一行「还有 N 件」。
 */
import { useState } from "react";
import { apiURL } from "../config.ts";
import { locale, t } from "../i18n.ts";
import type { KeyFigure } from "@sofy/client/cards/anatomy";
import { JACKETS, jacketIndex, peopleCount, ratingText, starFills } from "@sofy/client/cards/books";
import { Alarm, BookPages, Check, Chevron, Star } from "./icons.tsx";
import { textFolds } from "@sofy/client/cards/fold";
import type { Block, Book, Goal, ListItem, Step, TimeRow } from "@sofy/client/cards/model";
import { Fits, type Handlers } from "./primitives.tsx";
import { readingTime } from "./words.ts";

/** 关键数字：宋体 44 + 单位 15 + 一句灰字。 */
export function KeyFigureView(props: { figure: KeyFigure; className?: string }) {
  const { figure } = props;
  return (
    <div className={`sc-key ${props.className ?? ""}`}>
      <span className="sc-key-value">{figure.value}</span>
      {figure.unit ? <span className="sc-key-unit">{figure.unit}</span> : null}
      {figure.note !== undefined && <span className="sc-key-note">{figure.note}</span>}
    </div>
  );
}

/** 折起来的那一行：「还有 N 件」「全部 N 条」「展开」，点了在原地往下长（箭头朝下）；推进一页的箭头朝右。和列表里的一行一样高 44。 */
export function MoreRow(props: { text: string; onClick: () => void; pushes?: boolean }) {
  return (
    <button type="button" className="sc-more" onClick={props.onClick}>
      <span className="sc-more-text">{props.text}</span>
      <Chevron direction={props.pushes ? "right" : "down"} />
    </button>
  );
}

/** 折起来和收回去的那一行：灰字，右边箭头朝下或朝上。 */
export function FoldRow(props: { open: boolean; text?: string; onClick: () => void }) {
  return (
    <button type="button" className="sc-more" aria-expanded={props.open} onClick={props.onClick}>
      <span className="sc-more-text">{props.open ? t("card.collapse") : (props.text ?? t("card.expand"))}</span>
      <Chevron direction={props.open ? "up" : "down"} />
    </button>
  );
}

/** 一张卡上照字排的几块：块与块之间一条细线（不在标题下面画线）。折起来时最多 3 块。 */
/** scale：卡比手机上宽多少（fold.ts 的 foldScale），一段话放不放得下按它估。 */
export function CardBlocks(props: { blocks: Block[]; folded: boolean; handlers: Handlers; onMore: () => void; scale?: number }) {
  const shown = props.folded ? props.blocks.slice(0, 3) : props.blocks;
  if (shown.length === 0) return null;
  return (
    <div className="sc-blocks">
      {shown.map((block, index) => (
        <div className="sc-block" key={index}>
          <CardBlockView block={block} folded={props.folded} handlers={props.handlers} onMore={props.onMore} scale={props.scale} />
        </div>
      ))}
    </div>
  );
}

export function CardBlockView(props: { block: Block; folded: boolean; handlers: Handlers; onMore: () => void; scale?: number | undefined }) {
  const { block, folded, onMore } = props;
  switch (block.type) {
    case "books":
      return <BooksBlock books={block.items} folded={folded} handlers={props.handlers} onMore={onMore} />;
    case "goal":
      return <GoalBlock goal={block.goal} folded={folded} />;
    case "text":
      return (
        <>
          <div className="sc-pad-row">
            <p className={`sc-prose ${folded ? "sc-clamp-4" : ""}`}>{block.text}</p>
          </div>
          {/* 估一下：手机上四行大约 80 个字，再多就给一个「展开」；卡宽了按宽度多放。 */}
          {folded && textFolds(block.text, props.scale) && <MoreRow text={t("card.expand")} onClick={onMore} />}
        </>
      );
    case "rows": {
      const shown = folded ? block.rows.slice(0, 4) : block.rows;
      return (
        <>
          <RowsView rows={shown} />
          {block.rows.length > shown.length && <MoreRow text={t("card.more.rows", { count: block.rows.length - shown.length })} onClick={onMore} />}
        </>
      );
    }
    case "list": {
      const shown = folded ? block.items.slice(0, 4) : block.items;
      return (
        <>
          <div className="sc-list">
            {shown.map((item, index) => (
              <ListRow key={index} item={item} />
            ))}
          </div>
          {block.items.length > shown.length && <MoreRow text={t("card.more.list", { count: block.items.length })} onClick={onMore} />}
        </>
      );
    }
    case "steps":
      return <StepsBlock steps={block.items} folded={folded} onMore={onMore} />;
    case "facts": {
      const shown = folded ? block.rows.slice(0, 5) : block.rows;
      return (
        <div className="sc-facts">
          {shown.map((row, index) => (
            <div className="sc-fact" key={index}>
              {/* 标签列至少 56 宽（中文两三个字刚好），英文、西语长一点的标签按字撑宽，最多分走半行，再长折行。 */}
              <span className="sc-fact-label">{row.label}</span>
              <span className={`sc-fact-value ${folded ? "sc-clamp-2" : ""}`}>{row.value}</span>
            </div>
          ))}
        </div>
      );
    }
    case "figure":
      // 第一个数值是卡片的关键数字（读卡时取走了），第二个起才落到这里。
      return (
        <KeyFigureView
          className="sc-pad-row"
          figure={{ value: block.value, ...(block.unit !== undefined ? { unit: block.unit } : {}), ...(block.caption !== undefined ? { note: block.caption } : {}) }}
        />
      );
    case "quote":
      return (
        <div className="sc-quote">
          <p className="sc-sub">{block.who}</p>
          <p className={`sc-quote-text ${folded ? "sc-clamp-3" : ""}`}>{block.text}</p>
        </div>
      );
  }
}

/** 列表里的一条：正文，下面可以有一行详情。 */
function ListRow(props: { item: ListItem }) {
  return (
    <div className="sc-list-row">
      <p className="sc-list-text">{props.item.text}</p>
      {props.item.detail !== undefined && <p className="sc-sub">{props.item.detail}</p>}
    </div>
  );
}

/** 时间行：左边宋体等宽的时间，右边条目和一行详情，行间细线。时间那一列按这张卡里最宽的时间定宽（最窄 56），时间从不折行。 */
function RowsView(props: { rows: TimeRow[] }) {
  return (
    <div className="sc-rows">
      {props.rows.map((row, index) => (
        <div className="sc-row" key={index}>
          <span className="sc-row-time">{row.time}</span>
          <span className="sc-row-main">
            <span className="sc-item">{row.title}</span>
            {row.detail !== undefined && <span className="sc-sub">{row.detail}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** 步骤：折起来时做完的合成一行「已完成 N 步」放最上面，接着是没做的前 3 步，其余写「还有 N 步」。 */
function StepsBlock(props: { steps: Step[]; folded: boolean; onMore: () => void }) {
  const { steps } = props;
  if (!props.folded) {
    return (
      <div className="sc-steps">
        {steps.map((step, index) => (
          <StepRow key={index} text={step.text} detail={step.detail} done={step.done} />
        ))}
      </div>
    );
  }
  const done = steps.filter((step) => step.done);
  const left = steps.filter((step) => !step.done);
  return (
    <div className="sc-steps">
      {done.length > 0 && <StepRow text={t("card.steps.done", { count: done.length })} done summary />}
      {left.slice(0, 3).map((step, index) => (
        <StepRow key={index} text={step.text} detail={step.detail} done={false} />
      ))}
      {left.length > 3 && <MoreRow text={t("card.more.steps", { count: left.length - 3 })} onClick={props.onMore} />}
    </div>
  );
}

function StepRow(props: { text: string; detail?: string | undefined; done: boolean; summary?: boolean }) {
  return (
    <div className="sc-step">
      <span className={`sc-step-mark ${props.done ? "done" : ""}`} aria-hidden>
        {props.done && <Check size={13} weight={2.6} />}
      </span>
      <span className="sc-step-main">
        <span className={`${props.summary ? "sc-plain" : "sc-item"} ${props.done ? "muted" : ""}`}>{props.text}</span>
        {props.detail !== undefined && <span className="sc-sub">{props.detail}</span>}
      </span>
    </div>
  );
}

// MARK: 书

/** 书：第一本是主角（大封面、强调色的「最推荐」），其余的只用墨色。折起来时最多 3 本。 */
function BooksBlock(props: { books: Book[]; folded: boolean; handlers: Handlers; onMore: () => void }) {
  const { books } = props;
  const shown = props.folded ? books.slice(0, 3) : books;
  return (
    <div className="sc-books">
      {shown.map((book, index) => (
        <BookRow
          key={index}
          book={book}
          featured={index === 0}
          recommended={index === 0 && books.length > 1}
          folded={props.folded}
          onPick={() => props.handlers.reply(t("card.book.pickReply", { title: book.title }))}
        />
      ))}
      {books.length > shown.length && <MoreRow text={t("card.more.books", { count: books.length })} onClick={props.onMore} />}
    </div>
  );
}

function BookRow(props: { book: Book; featured: boolean; recommended: boolean; folded: boolean; onPick: () => void }) {
  const { book, featured } = props;
  const byline =
    book.author !== undefined ? (book.year !== undefined ? t("card.book.byline", { author: book.author, year: book.year }) : book.author) : book.year !== undefined ? t("card.book.year", { year: book.year }) : undefined;
  return (
    <div className="sc-book">
      <BookCover book={book} width={featured ? 76 : 52} />
      <div className="sc-book-main">
        {props.recommended && <p className="sc-book-pick">{t("card.book.recommended")}</p>}
        <p className={`sc-book-title ${featured ? "featured" : ""}`}>{book.title}</p>
        {byline !== undefined && <p className="sc-book-byline">{byline}</p>}
        {(book.rating !== undefined || book.pages !== undefined) && <BookStats book={book} />}
        {featured && book.note !== undefined && <p className={`sc-book-note ${props.folded ? "sc-clamp-4" : ""}`}>{book.note}</p>}
        <button type="button" className={`sc-pick pressable ${featured ? "primary" : ""}`} onClick={props.onPick}>
          {t("card.book.pick")}
        </button>
      </div>
    </div>
  );
}

/** 评分（五颗星 + 分数 + 多少人评）和篇幅（页数、大概几小时读完）。窄的时候放不下就不写多少人评、几小时读完，不截断、不折行。 */
function BookStats(props: { book: Book }) {
  const { book } = props;
  const pages = book.pages;
  return (
    <div className="sc-book-stats">
      {book.rating !== undefined && (
        <div className="sc-book-rating">
          <Stars rating={book.rating} />
          <span className="sc-book-score">{ratingText(book.rating, locale)}</span>
          {book.ratingCount !== undefined && (
            <Fits className="sc-book-people" fallback={null}>
              <span className="sc-nowrap">{t("card.book.ratingCount", { people: peopleCount(book.ratingCount, locale) })}</span>
            </Fits>
          )}
        </div>
      )}
      {pages !== undefined && (
        <Fits className="sc-book-pages" fallback={<PagesLabel text={t("card.book.pages", { count: pages })} />}>
          <PagesLabel
            text={book.minutes !== undefined ? t("card.book.pagesDuration", { count: pages, duration: readingTime(book.minutes) }) : t("card.book.pages", { count: pages })}
          />
        </Fits>
      )}
    </div>
  );
}

function PagesLabel(props: { text: string }) {
  return (
    <span className="sc-label sc-nowrap">
      <BookPages />
      <span>{props.text}</span>
    </span>
  );
}

/** 五颗星，按分数填到半颗。分数是 10 分制。 */
function Stars(props: { rating: number }) {
  return (
    <span className="sc-stars" role="img" aria-label={t("card.book.score", { score: ratingText(props.rating, locale) })}>
      {starFills(props.rating).map((fill, index) => (
        <Star key={index} fill={fill} className={fill === "empty" ? "empty" : ""} />
      ))}
    </span>
  );
}

/** 封面：书脊一侧有一道折痕的高光，带投影，像一本立着的书。没有封面（或者还没加载出来）时按书名配色画一本。 */
function BookCover(props: { book: Book; width: number }) {
  const { book, width } = props;
  const [loaded, setLoaded] = useState(false);
  const url = book.cover ? apiURL(book.cover) : null;
  return (
    <span className="sc-cover" style={{ width, height: Math.round(width * 1.45) }} aria-hidden>
      <PlaceholderCover title={book.title} author={book.author} width={width} />
      {url && <img className={loaded ? "loaded" : ""} src={url} alt="" loading="lazy" decoding="async" draggable={false} onLoad={() => setLoaded(true)} />}
      <span className="sc-cover-spine" />
    </span>
  );
}

/** 没有封面时的书：按书名挑一种书皮颜色（和 iPhone 同一个挑法），宋体书名。 */
function PlaceholderCover(props: { title: string; author?: string | undefined; width: number }) {
  const [top, bottom] = JACKETS[jacketIndex(props.title)] ?? JACKETS[0]!;
  const large = props.width > 70;
  return (
    <span className="sc-jacket" style={{ background: `linear-gradient(${top}, ${bottom})`, paddingInlineStart: props.width * 0.16 }}>
      <span className="sc-jacket-rule" style={{ width: props.width * 0.24 }} />
      <span className={`sc-jacket-title ${large ? "large" : ""}`}>{props.title}</span>
      {/* 画在封面上的字，不是要读的字。 */}
      {props.author !== undefined && large && <span className="sc-jacket-author">{props.author}</span>}
    </span>
  );
}

// MARK: 在追的事

/** 在追的事画在卡片里的字的部分：约好的下一次、现在到哪、卡在哪。还剩几天是关键数字，时间走了多少是进度图，不在这里画。 */
function GoalBlock(props: { goal: Goal; folded: boolean }) {
  const { goal } = props;
  return (
    <div className="sc-goal">
      {goal.daysLeft !== undefined && goal.daysLeft <= 0 && (
        <p className={`sc-goal-day ${goal.daysLeft === 0 ? "" : "past"}`}>{goal.daysLeft === 0 ? t("card.goal.today") : t("card.goal.past")}</p>
      )}
      {goal.next !== undefined && <NextUp when={goal.next.when} what={goal.next.what} />}
      {(goal.level !== undefined || goal.sticking !== undefined) && (
        <div className="sc-goal-notes">
          {goal.level !== undefined && <GoalNote label={t("card.goal.level")} text={goal.level} folded={props.folded} />}
          {goal.sticking !== undefined && <GoalNote label={t("card.goal.sticking")} text={goal.sticking} folded={props.folded} />}
        </div>
      )}
    </div>
  );
}

/** 没约时间时后端只给「下一步」：不再拼成「下一次在下一步」。 */
const UNTIMED: ReadonlySet<string> = new Set(["下一步", "Next"]);

/** 约好的下一次：一个白色的小物件，柔和投影；左边墨色圆里一只闹钟，右边时间和要做的事。 */
function NextUp(props: { when: string; what?: string | undefined }) {
  return (
    <div className="sc-next">
      <span className="sc-next-disc" aria-hidden>
        <Alarm size={17} hands="var(--ink)" />
      </span>
      <span className="sc-next-main">
        <span className="sc-sub">{UNTIMED.has(props.when) ? props.when : t("card.goal.next", { when: props.when })}</span>
        {props.what !== undefined && <span className="sc-node sc-clamp-2">{props.what}</span>}
      </span>
    </div>
  );
}

/** 「现在」「卡在」：左边灰的名目，右边正文。 */
function GoalNote(props: { label: string; text: string; folded: boolean }) {
  return (
    <div className="sc-goal-note">
      <span className="sc-goal-label">{props.label}</span>
      <span className={`sc-goal-text ${props.folded ? "sc-clamp-2" : ""}`}>{props.text}</span>
    </div>
  );
}
