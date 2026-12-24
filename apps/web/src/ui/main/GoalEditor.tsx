import { useState } from "react";
import type { GoalView } from "@sofy/protocol";
import { locale, t } from "../i18n.ts";
import { CardButton } from "../cards/actions.tsx";
import { HubDialog } from "../hub/dialog.tsx";
import { HubListCard } from "../hub/kit.tsx";
import { useHub } from "../hub/context.ts";

/**
 * 详情里的「在追的事」（照 iPhone GoalEditor）：能改的几格（名字、截止、节奏、下一步、约好的下一次），底下「做完了」「删掉」。
 * 只列有内容的格子，空着的收进「补一项」。每次从 goals 里现算：别处改了这里跟着变；做完、删掉以后退回上一页。
 */

type Field = "title" | "deadline" | "rhythm" | "nextStep" | "nextAt";

const DAY = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short" });
const WHEN = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 「」按本机时区读。 */
function localDay(raw: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : undefined;
}

function dayValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function minuteValue(date: Date): string {
  return `${dayValue(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function goalDeadlineText(raw: string | undefined): string | undefined {
  const date = raw ? localDay(raw) : undefined;
  return date ? DAY.format(date) : undefined;
}

const LABELS: Record<Field, Parameters<typeof t>[0]> = {
  title: "goal.field.title",
  deadline: "goal.field.deadline",
  rhythm: "goal.field.rhythm",
  nextStep: "goal.field.nextStep",
  nextAt: "goal.field.nextAt",
};

export function GoalEditor(props: { goal: GoalView; onLeave: () => void }) {
  const hub = useHub();
  const goal = hub.snapshot.hub.goals?.goals.find((candidate) => candidate.id === props.goal.id) ?? props.goal;
  const [editing, setEditing] = useState<Field>();
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const now = new Date();
  const nextAt = goal.nextAt ? new Date(goal.nextAt) : undefined;

  const values: Record<Field, string | undefined> = {
    title: goal.title,
    deadline: goalDeadlineText(goal.deadline),
    rhythm: goal.rhythm?.trim() || undefined,
    nextStep: goal.nextStep?.trim() || undefined,
    nextAt: nextAt && nextAt > now ? WHEN.format(nextAt) : undefined,
  };
  const missing = (["deadline", "rhythm", "nextStep", "nextAt"] as const).filter((field) => !values[field]);

  const begin = (field: Field) => {
    setAdding(false);
    if (field === "deadline") {
      const date = goal.deadline ? localDay(goal.deadline) : undefined;
      setDraft(dayValue(date ?? new Date(now.getFullYear(), now.getMonth() + 1, now.getDate())));
    } else if (field === "nextAt") {
      setDraft(minuteValue(nextAt && nextAt > now ? nextAt : new Date(now.getTime() + 86_400_000)));
    } else {
      setDraft(field === "title" ? goal.title : (goal[field] ?? ""));
    }
    setEditing(field);
  };

  /** 名字不许清空；别的清空就是不要了。服务端限 30 字；约好的下一次已经过了就不发。 */
  const save = (clear = false) => {
    const field = editing;
    setEditing(undefined);
    if (!field) return;
    const text = clear ? "" : draft.trim().slice(0, 30);
    if (field === "title" && !text) return;
    if (field === "nextAt" && text && new Date(text) <= new Date()) return;
    hub.store.things.editGoal({ id: goal.id, action: "update", [field]: text });
  };

  const dated = editing === "deadline" || editing === "nextAt";
  return (
    <div className="goal-editor">
      <HubListCard>
        {(Object.keys(LABELS) as Field[]).map((field) =>
          values[field] ? (
            <button key={field} type="button" className="hub-row manage hub-row-button pressable goal-row" onClick={() => begin(field)}>
              <span className="hub-row-title">{t(LABELS[field])}</span>
              <span className="goal-value">{values[field]}</span>
            </button>
          ) : null,
        )}
        {missing.length > 0 ? (
          <button type="button" className="hub-row manage hub-row-button pressable goal-row" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <span className="hub-row-title">{t("goal.add")}</span>
          </button>
        ) : null}
        {adding
          ? missing.map((field) => (
              <button key={field} type="button" className="hub-row manage hub-row-button pressable goal-row inset" onClick={() => begin(field)}>
                <span className="hub-row-detail">{t(LABELS[field])}</span>
              </button>
            ))
          : null}
      </HubListCard>
      <div className="goal-actions">
        <CardButton
          title={t("goal.done")}
          primary
          size="large"
          onClick={() => {
            hub.store.things.editGoal({ id: goal.id, action: "done" });
            props.onLeave();
          }}
        />
        <CardButton title={t("goal.remove")} size="large" onClick={() => setRemoving(true)} />
      </div>
      <HubDialog
        open={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title={editing ? t(LABELS[editing]) : ""}
        message={t("goal.edit.note")}
        field={
          <input
            className="hub-dialog-input"
            type={editing === "deadline" ? "date" : editing === "nextAt" ? "datetime-local" : "text"}
            value={draft}
            maxLength={30}
            aria-label={editing ? t(LABELS[editing]) : ""}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              save();
            }}
          />
        }
        buttons={[
          ...(dated && values[editing] ? [{ title: t("goal.clear"), kind: "danger" as const, onClick: () => save(true) }] : []),
          { title: t("common.cancel"), onClick: () => setEditing(undefined) },
          { title: t("goal.save"), kind: "primary" as const, onClick: () => save() },
        ]}
      />
      <HubDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={goal.title}
        message={t("goal.remove.note")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setRemoving(false) },
          {
            title: t("goal.remove.confirm"),
            kind: "danger",
            onClick: () => {
              setRemoving(false);
              hub.store.things.editGoal({ id: goal.id, action: "remove" });
              props.onLeave();
            },
          },
        ]}
      />
    </div>
  );
}

/** 做完了的事（回顾里的成就）的几格：只看不改。 */
export function GoalFacts(props: { goal: GoalView }) {
  const rows = [
    ["goal.field.rhythm", props.goal.rhythm],
    ["goal.field.nextStep", props.goal.nextStep],
    ["goal.field.deadline", goalDeadlineText(props.goal.deadline)],
  ] as const;
  const shown = rows.filter(([, value]) => value?.trim());
  if (shown.length === 0) return null;
  return (
    <HubListCard>
      {shown.map(([label, value]) => (
        <div key={label} className="hub-row manage goal-row">
          <span className="hub-row-title">{t(label)}</span>
          <span className="goal-value">{value}</span>
        </div>
      ))}
    </HubListCard>
  );
}
