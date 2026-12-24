import type { ClientMessage, SkillView, SkillsMessage, ToolkitMessage } from "@sofy/protocol";
import { t } from "../../i18n.ts";
import type { Hub } from "../context.ts";

/**
 * 工具页上改东西（照 iPhone HomeModel 的 setConnector、saveSkill、setSkillEnabled、removeSkill、removeSkillNote）：
 * 先发给服务端，发出去了就在这里先改掉，界面马上有反应，服务端存好回的那份再整份盖上。没连上什么都不改，顶上说一句。
 */
function send(hub: Hub, message: ClientMessage): boolean {
  if (hub.store.sendHub(message)) return true;
  hub.toast(t("common.networkDown"));
  return false;
}

function editSkills(hub: Hub, edit: (items: SkillView[]) => SkillView[]) {
  hub.store.updateHub("skills", (value: SkillsMessage | undefined) => (value ? { ...value, items: edit(value.items) } : value));
}

/** 连上或断开一个插件。要登录账号的，连上要等他在对方那里登录完，不先改成已连接。 */
export function setConnector(hub: Hub, id: string, enabled: boolean): boolean {
  if (!send(hub, { type: "set_tool", id, enabled })) return false;
  hub.store.updateHub("toolkit", (value: ToolkitMessage | undefined) =>
    value
      ? {
          ...value,
          connectors: value.connectors.map((connector) => (connector.id === id && !(enabled && connector.via === "account") ? { ...connector, status: enabled ? "on" : "off" } : connector)),
        }
      : value,
  );
  return true;
}

/** 新建（没有 id）或改一个技能。新建的等服务端回来才出现（id 由服务端定）；改的只改三格和开关，到点的时间、账本照旧。 */
export function saveSkill(hub: Hub, draft: { id?: string | undefined; name: string; when: string; steps: string; enabled: boolean }): boolean {
  const { id, name, when, steps, enabled } = draft;
  if (!send(hub, { type: "set_skill", ...(id ? { id } : {}), name, when, steps, enabled })) return false;
  if (id) editSkills(hub, (items) => items.map((skill) => (skill.id === id ? { ...skill, name, when, steps, enabled } : skill)));
  return true;
}

/** 先不用、用起来：只给 id 和开关。 */
export function setSkillEnabled(hub: Hub, id: string, enabled: boolean): boolean {
  if (!send(hub, { type: "set_skill", id, enabled })) return false;
  editSkills(hub, (items) => items.map((skill) => (skill.id === id ? { ...skill, enabled } : skill)));
  return true;
}

export function removeSkill(hub: Hub, id: string): boolean {
  if (!send(hub, { type: "remove_skill", id })) return false;
  editSkills(hub, (items) => items.filter((skill) => skill.id !== id));
  return true;
}

/** 账本里记错的一笔。 */
export function removeSkillNote(hub: Hub, skillId: string, noteId: number): boolean {
  if (!send(hub, { type: "remove_skill_note", skillId, noteId })) return false;
  editSkills(hub, (items) => items.map((skill) => (skill.id === skillId && skill.notes ? { ...skill, notes: skill.notes.filter((note) => note.id !== noteId) } : skill)));
  return true;
}
