import { useState, type MouseEvent } from "react";
import type { SkillView } from "@sofy/protocol";
import { SKILL_LIMITS, showsCount, skillObjects, skillReady, textLength } from "@sofy/client/hub/tools";
import { t } from "../../i18n.ts";
import { useHub, type Hub } from "../context.ts";
import { HubDialog } from "../dialog.tsx";
import { GroupLabel, HubCompactRow, HubGroupLabel, HubListCard, HubMoreRow, HubRow, HubSwitch, SEPARATOR, toneOf } from "../kit.tsx";
import { removeSkill, removeSkillNote, saveSkill, setSkillEnabled } from "./actions.ts";
import { lastRunEyebrow, skillWhen } from "./format.ts";

/** 编辑页里的一份草稿：新建时没有 skillId。 */
export interface SkillDraft {
  skillId?: string;
  name: string;
  when: string;
  steps: string;
  enabled: boolean;
}

function draftOf(skill: SkillView): SkillDraft {
  return { skillId: skill.id, name: skill.name, when: skill.when, steps: skill.steps, enabled: skill.enabled };
}

const EMPTY_DRAFT: SkillDraft = { name: "", when: "", steps: "", enabled: true };

/** 推进编辑页：改一个技能，或者新建（不给 skill）。 */
export function openSkillEditor(hub: Hub, skill?: SkillView) {
  const draft = skill ? draftOf(skill) : EMPTY_DRAFT;
  hub.push({
    key: skill ? `skill:${skill.id}` : "skill:new",
    title: skill ? skill.name : t("hub.tools.skill.new"),
    render: () => <SkillEditor draft={draft} />,
  });
}

/**
 * 工具页的「技能」（照 iPhone SkillShelf）：他自己定的做法，一张清单卡，一个技能一行，左边是它的物件，关着的灰掉；
 * 最后一行「新建技能」。点一行推进编辑页；右键或长按（iPhone 上的长按菜单）弹出先不用、删掉。
 */
export function SkillShelf(props: { skills: readonly SkillView[] | undefined }) {
  const hub = useHub();
  const [menu, setMenu] = useState<SkillView | null>(null);
  const skills = props.skills;
  // 同一张清单里一件物件只用一次，认不出或重了的从备用物件里挑。
  const objects = skills ? skillObjects(skills) : {};
  return (
    <section className="hub-section">
      <HubGroupLabel text={t("hub.tools.skill.section")} />
      {skills ? (
        <HubListCard>
          {skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              className="hub-row-button pressable tools-holdable"
              onClick={() => openSkillEditor(hub, skill)}
              onContextMenu={(event: MouseEvent) => {
                event.preventDefault();
                setMenu(skill);
              }}
            >
              <SkillRow skill={skill} object={objects[skill.id]} />
            </button>
          ))}
          <HubMoreRow key="new" title={t("hub.tools.skill.new")} onClick={() => openSkillEditor(hub)} />
        </HubListCard>
      ) : (
        <div className="tools-loading" aria-busy>
          <span className="spinner" aria-hidden />
        </div>
      )}
      <HubDialog
        open={menu !== null}
        onClose={() => setMenu(null)}
        title={menu?.name ?? ""}
        buttons={
          menu
            ? [
                {
                  title: menu.enabled ? t("hub.tools.skill.pause") : t("hub.tools.skill.resume"),
                  onClick: () => {
                    setMenu(null);
                    setSkillEnabled(hub, menu.id, !menu.enabled);
                  },
                },
                {
                  title: t("hub.tools.skill.remove"),
                  kind: "danger",
                  onClick: () => {
                    setMenu(null);
                    removeSkill(hub, menu.id);
                  },
                },
                { title: t("common.cancel"), onClick: () => setMenu(null) },
              ]
            : []
        }
      />
    </section>
  );
}

/**
 * 一个技能一行：认得出是什么事就立一件物件（周报是铅笔），认不出从备用物件里挑一件；先不用的是灰的，行尾写「先不用」。
 * 到点自己跑的技能，灰字写它什么时候动（「每个工作日 09:00」），比「什么时候用」更要紧。编辑页上的预览点不开，不画箭头。
 */
export function SkillRow(props: { skill: Pick<SkillView, "id" | "name" | "when" | "enabled" | "schedule">; object?: string | undefined; preview?: boolean }) {
  const { skill } = props;
  const object = props.object ?? skillObjects([skill])[skill.id];
  return (
    <HubRow
      glyph={object ? { object } : { letter: skill.name, tone: toneOf(skill.name + skill.when), dimmed: !skill.enabled }}
      title={skill.name}
      detail={skill.schedule ?? (skill.when.trim() || undefined)}
      dimmed={!skill.enabled}
      accessory={skill.enabled ? props.preview ? null : undefined : <span className="tools-row-state">{t("hub.tools.skill.paused")}</span>}
    />
  );
}

/**
 * 新建或改一个技能（照 iPhone SkillEditor）：上面是存好以后在清单里那一行的样子；改的时候接着是自己跑的时间和结果、账本；
 * 下面三格：叫什么、什么时候用、怎么做。改的时候还能先不用、删掉（删掉要再问一遍）。底下一个存的按钮。
 */
function SkillEditor(props: { draft: SkillDraft }) {
  const hub = useHub();
  const [draft, setDraft] = useState(props.draft);
  const [confirmsDelete, setConfirmsDelete] = useState(false);
  // 后端最新的这个技能：到点的时间、上次的结果、账本跟着刷新，不跟草稿走。
  const live = draft.skillId ? hub.snapshot.hub.skills?.items.find((skill) => skill.id === draft.skillId) : undefined;
  const ready = skillReady(draft);
  const edit = (patch: Partial<SkillDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const save = () => {
    if (!ready) return;
    const sent = saveSkill(hub, { id: draft.skillId, name: draft.name.trim(), when: draft.when.trim(), steps: draft.steps.trim(), enabled: draft.enabled });
    if (sent) hub.pop();
  };

  return (
    <div className="tools-page">
      <div className="hub-groups">
        {/* 预览：存好以后在工具页清单里那一行的样子。名字还空着时不摆一行空的。 */}
        {draft.name.trim() ? (
          <HubListCard>
            <SkillRow skill={{ id: draft.skillId ?? "draft", name: draft.name, when: draft.when, enabled: draft.enabled, ...(live?.schedule ? { schedule: live.schedule } : {}) }} preview />
          </HubListCard>
        ) : null}
        {live ? <SkillRunsSection skill={live} /> : null}
        {live ? <SkillNotesSection skill={live} /> : null}
        <SkillField title={t("hub.tools.field.name")} hint={t("hub.tools.field.nameHint")} value={draft.name} limit={SKILL_LIMITS.name} onChange={(name) => edit({ name })} />
        <SkillField title={t("hub.tools.field.when")} hint={t("hub.tools.field.whenHint")} value={draft.when} limit={SKILL_LIMITS.when} onChange={(when) => edit({ when })} />
        <SkillField title={t("hub.tools.field.steps")} hint={t("hub.tools.field.stepsHint")} value={draft.steps} limit={SKILL_LIMITS.steps} rows={6} onChange={(steps) => edit({ steps })} />
        {draft.skillId ? (
          <HubListCard separatorInset={SEPARATOR.card}>
            <div className="hub-row tools-toggle-row">
              <span className="hub-row-line">{t("hub.tools.skill.use")}</span>
              <HubSwitch on={draft.enabled} label={t("hub.tools.skill.use")} onChange={(enabled) => edit({ enabled })} />
            </div>
            <button type="button" className="hub-row-button pressable" onClick={() => setConfirmsDelete(true)}>
              <span className="hub-row tools-toggle-row tools-danger">{t("hub.tools.skill.delete")}</span>
            </button>
          </HubListCard>
        ) : null}
      </div>
      <div className="tools-footer">
        <button type="button" className="capsule wide ink pressable" disabled={!ready} onClick={save}>
          {draft.skillId ? t("hub.tools.skill.save") : t("hub.tools.skill.create")}
        </button>
      </div>
      <HubDialog
        open={confirmsDelete}
        onClose={() => setConfirmsDelete(false)}
        title={t("hub.tools.skill.deleteConfirm", { name: draft.name.trim() || live?.name || "" })}
        buttons={[
          { title: t("common.cancel"), onClick: () => setConfirmsDelete(false) },
          {
            title: t("hub.tools.skill.remove"),
            kind: "danger",
            onClick: () => {
              setConfirmsDelete(false);
              if (draft.skillId && removeSkill(hub, draft.skillId)) hub.pop();
            },
          },
        ]}
      />
    </div>
  );
}

/** 一格：组名，白卡里一个输入框（怎么做是多行的）；快写满了右下角写字数，超了变红。 */
function SkillField(props: { title: string; hint: string; value: string; limit: number; rows?: number; onChange: (value: string) => void }) {
  const length = textLength(props.value);
  const multiline = (props.rows ?? 1) > 1;
  return (
    <section className="hub-section">
      <GroupLabel text={props.title} />
      <label className="tools-field surface">
        {multiline ? (
          <textarea className="tools-input" rows={props.rows} value={props.value} placeholder={props.hint} aria-label={props.title} onChange={(event) => props.onChange(event.target.value)} />
        ) : (
          <input className="tools-input" value={props.value} placeholder={props.hint} aria-label={props.title} onChange={(event) => props.onChange(event.target.value)} />
        )}
        {showsCount(props.value, props.limit) ? (
          <span className={`tools-count ${length > props.limit ? "over" : ""}`}>
            {length}/{props.limit}
          </span>
        ) : null}
      </label>
    </section>
  );
}

/** 到点自己跑的技能：什么时候跑、下一次、到点说的那句话、上一次跑出了什么。没有定时也没跑过就不出现。 */
function SkillRunsSection(props: { skill: SkillView }) {
  const { skill } = props;
  if (!skill.schedule && !skill.lastRun) return null;
  const next = skill.nextAt ? skillWhen(skill.nextAt) : "";
  const run = skill.lastRun;
  return (
    <section className="hub-section">
      <GroupLabel text={t("hub.tools.runs.title")} />
      <HubListCard separatorInset={SEPARATOR.card}>
        {skill.schedule ? (
          <HubCompactRow key="schedule" text={skill.schedule} end={skill.enabled ? (next ? t("hub.tools.runs.next", { when: next }) : undefined) : t("hub.tools.skill.paused")} />
        ) : null}
        {skill.say ? <SkillTextRow key="say" eyebrow={t("hub.tools.runs.say")} text={skill.say} /> : null}
        {run ? <SkillTextRow key="run" eyebrow={lastRunEyebrow(run)} text={run.summary} warns={run.outcome === "failed" || run.outcome === "skipped"} /> : null}
      </HubListCard>
    </section>
  );
}

/** 账本：Sofy 替这件事记下的一笔一笔，新的在前。记错的右键或长按删掉（再问一遍）。 */
function SkillNotesSection(props: { skill: SkillView }) {
  const hub = useHub();
  const [removing, setRemoving] = useState<number | null>(null);
  const notes = props.skill.notes ?? [];
  if (notes.length === 0) return null;
  return (
    <section className="hub-section">
      <GroupLabel text={t("hub.tools.notes.title")} />
      <HubListCard separatorInset={SEPARATOR.card}>
        {notes.map((note) => (
          <div
            key={note.id}
            className="tools-holdable"
            onContextMenu={(event) => {
              event.preventDefault();
              setRemoving(note.id);
            }}
          >
            <SkillTextRow eyebrow={skillWhen(note.at)} text={note.text} />
          </div>
        ))}
      </HubListCard>
      <HubDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("hub.tools.notes.removeConfirm")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setRemoving(null) },
          {
            title: t("hub.tools.notes.remove"),
            kind: "danger",
            onClick: () => {
              if (removing !== null) removeSkillNote(hub, props.skill.id, removing);
              setRemoving(null);
            },
          },
        ]}
      />
    </section>
  );
}

/** 一行说明：上面一行 14 灰字（什么时候、什么事），下面 15 的正文，最多三行。 */
function SkillTextRow(props: { eyebrow: string; text: string; warns?: boolean }) {
  return (
    <div className="tools-text-row">
      <span className={`tools-text-eyebrow ${props.warns ? "warns" : ""}`}>{props.eyebrow}</span>
      <span className="tools-text-body">{props.text}</span>
    </div>
  );
}
