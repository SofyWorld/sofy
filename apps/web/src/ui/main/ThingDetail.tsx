import type { ThingCard } from "@sofy/client/things/card";
import { relatedThings } from "@sofy/client/things/long";
import { linkedCards } from "@sofy/client/things/today";
import { CardDetail } from "../cards/CardView.tsx";
import { useNow } from "../cards/primitives.tsx";
import { locale, t } from "../i18n.ts";
import { useHub, type HubTab } from "../hub/context.ts";
import { HubListCard } from "../hub/kit.tsx";
import { MetricPage } from "../hub/long/metrics.tsx";
import { GoalEditor, GoalFacts } from "./GoalEditor.tsx";
import { useLongFolders, useReviewCards } from "./MainTabs.tsx";
import { ThingCardView } from "./ThingCard.tsx";
import { ThingTile } from "./ThingGrid.tsx";

/**
 * 详情（照 iPhone ThingDetailView）：点任何一张卡都进它。对话、后台来的卡接原来的卡片详情（卡面、报告、按钮）；
 * 在追的事、提醒、成就是卡放大居中，下面是能改的几格或只看的几格；在看的数是它那一页。
 * 尾部的相关卡片：长期里是它给过的卡和同一个话题的别的事，回顾里是同一个话题的别的成就，今天的不带。
 */
export function ThingDetail(props: { card: ThingCard; origin: HubTab }) {
  const hub = useHub();
  const now = useNow(60_000);
  const folders = useLongFolders();
  const review = useReviewCards();
  const { card } = props;
  const source = card.source;
  const goalKey = source.kind === "card" && source.card.key?.startsWith("goal-") ? source.card.key.slice("goal-".length) : undefined;
  const goal = source.kind === "goal" ? source.goal : goalKey ? hub.snapshot.hub.goals?.goals.find((candidate) => candidate.id === goalKey) : undefined;

  const related: ThingCard[] =
    props.origin === "long"
      ? [...(goal?.cards ? linkedCards(goal.cards, hub.snapshot.hubEntries, now) : []), ...(folders ? relatedThings(folders, card) : [])]
      : props.origin === "review"
        ? review.filter((other) => other.id !== card.id && other.topic === card.topic)
        : [];

  return (
    <div className="thing-detail">
      {source.kind === "card" && card.face?.form && !source.card.blocks?.length && !source.card.actions?.length ? (
        // 样子卡没有卡面以外的东西：顶上放大的那张就是全部。
        <div className="thing-detail-hero">
          <ThingCardView card={card} scale="large" onAction={(action) => hub.cardAction(action, source.card, source.itemId)} />
        </div>
      ) : source.kind === "card" ? (
        <div className="hub-card-page">
          <CardDetail
            card={latestCard(hub.snapshot.hubEntries, source.itemId) ?? source.card}
            onReply={(text) => {
              hub.pop();
              hub.reply(text, source.card.key);
            }}
            onAction={(action) => hub.cardAction(action, source.card, source.itemId)}
          />
        </div>
      ) : source.kind === "tracked" && source.metrics[0] ? (
        <MetricPage metric={source.metrics[0]} />
      ) : (
        <div className="thing-detail-hero">
          <ThingCardView card={card} scale="large" />
        </div>
      )}
      {goal && source.kind !== "achievement" ? <GoalEditor goal={goal} onLeave={hub.pop} /> : null}
      {source.kind === "achievement" ? <GoalFacts goal={source.achievement.goal} /> : null}
      {source.kind === "reminder" ? (
        <HubListCard>
          <div className="hub-row manage goal-row">
            <span className="hub-row-title">{t("thing.when")}</span>
            <span className="goal-value">{whenText(new Date(source.reminder.at), now)}</span>
          </div>
        </HubListCard>
      ) : null}
      {related.length > 0 ? <RelatedThings cards={related} onOpen={(thing) => hub.openThing(thing, props.origin)} /> : null}
    </div>
  );
}

function latestCard(entries: ReturnType<typeof useHub>["snapshot"]["hubEntries"], itemId: string) {
  const entry = entries.find((item) => item.id === itemId);
  return entry?.body.type === "card" ? entry.body : undefined;
}

const TIME = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
const DAY_TIME = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });

/** 今天 20:00、明天 09:00，远的才写日子。 */
function whenText(at: Date, now: Date): string {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return t("thing.when.today", { time: TIME.format(at) });
  if (days === 1) return t("thing.when.tomorrow", { time: TIME.format(at) });
  return DAY_TIME.format(at);
}

/** 详情和回顾尾部的「相关卡片」：一排小方卡，横着滑。 */
export function RelatedThings(props: { cards: readonly ThingCard[]; onOpen: (card: ThingCard) => void }) {
  return (
    <section className="related">
      <h3 className="related-title">{t("thing.related")}</h3>
      <div className="related-row">
        {props.cards.map((card) => (
          <ThingTile key={card.id} card={card} handlers={{ onOpen: props.onOpen }} />
        ))}
      </div>
    </section>
  );
}
