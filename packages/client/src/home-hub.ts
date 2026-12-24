import type { ClientMessage, EditGoalMessage, EditMetricMessage, FeedItem, GoalView, ServerMessage } from "@sofy/protocol";
import { ThingKeep } from "./things/keep.ts";
import { isAchieved } from "./things/long.ts";
import type { Entry } from "./feed.ts";
import type { HubData, Profile } from "./home-types.ts";

/**
 * 主控台那一半的状态（照 iPhone HomeModel 里主控台那部分）：几页的数据、他的资料、摆着的卡、收起的几期、「跟 Sofy 说」写进输入框的开头。
 * HomeStore 拥有一个，主控台的服务端消息交给 handle，改了就调 changed 让 HomeStore 出一帧。
 */
export class HubState {
  data: HubData = {};
  /** 服务端连上时先发的还摆着的卡。 */
  shelf: FeedItem[] = [];
  /** 他收起过封面的那几期。 */
  hiddenEditions: ReadonlySet<string> = new Set();
  prefill: { text: string; tick: number } | null = null;
  /** 他的名字、头像、给 Sofy 起的名字（设置页里改）。 */
  profile: Profile = {};

  readonly #send: (message: ClientMessage) => boolean;
  readonly #changed: () => void;
  /** 这一回连上已经补发过收起的那几期，不再发第二遍。 */
  readonly #resentEditions = new Set<string>();
  /** 这次打开已经报过看过的几期。 */
  readonly #reportedEditions = new Set<string>();
  #mergedFor: { entries: readonly Entry[]; shelf: FeedItem[]; merged: FeedItem[] } | null = null;

  /** 置顶、结束的事（记在这台设备上）。 */
  readonly keep: ThingKeep;
  readonly #now: () => Date;

  constructor(send: (message: ClientMessage) => boolean, changed: () => void, keep?: ThingKeep, now: () => Date = () => new Date()) {
    this.#send = send;
    this.#changed = changed;
    this.keep = keep ?? new ThingKeep(undefined, "");
    this.#now = now;
  }

  /** 打开主控台：要还没到点的提醒、在追的事、他在看的数、记忆（设置里的记忆页要用）、能力目录（设置里的连接）。 */
  request(): void {
    for (const type of ["list_upcoming", "list_goals", "list_tracked", "list_memories", "list_tools"] as const) this.#send({ type });
  }

  /** 记在这台设备上的两样，出一帧时带上。 */
  kept(): { pins: readonly string[]; finished: ThingKeep["finished"] } {
    return { pins: this.keep.pins, finished: this.keep.finished };
  }

  /** 今天里置顶或取消置顶一张卡。 */
  togglePin(id: string): void {
    this.keep.togglePin(id);
    this.#changed();
  }

  /**
   * 他在长期页上改一件在追的事：update 只带改了的几格，空字符串是清掉；done 结束（记进回顾），remove 删掉。
   * 先在这里改掉，页面马上跟着变；服务端改好回一份新的 goals，到了以它为准。没连上返回 false，什么都不改。
   */
  editGoal(edit: Omit<EditGoalMessage, "type">): boolean {
    if (!this.#send({ type: "edit_goal", ...edit })) return false;
    const goals = this.data.goals?.goals;
    const goal = goals?.find((candidate) => candidate.id === edit.id);
    if (goals && goal) {
      let next: GoalView[];
      if (edit.action === "update") {
        const changed: GoalView = { ...goal };
        for (const key of ["title", "deadline", "rhythm", "nextStep", "nextAt"] as const) {
          const value = edit[key];
          if (value === undefined) continue;
          if (value === "") delete changed[key];
          else changed[key] = value;
        }
        next = goals.map((candidate) => (candidate.id === edit.id ? changed : candidate));
      } else {
        if (edit.action === "done") this.keep.remember(goal, this.#now());
        next = goals.filter((candidate) => candidate.id !== edit.id);
      }
      this.data = { ...this.data, goals: { type: "goals", goals: next } };
    }
    this.#changed();
    return true;
  }

  /** 他改一块在看的数（改名、提醒线、换看法、不看了）。服务端改好回一份新的 tracked。 */
  editMetric(edit: Omit<EditMetricMessage, "type">): boolean {
    if (!this.#send({ type: "edit_metric", ...edit })) return false;
    const tracked = this.data.tracked;
    if (tracked && edit.action === "remove") {
      this.data = { ...this.data, tracked: { ...tracked, metrics: tracked.metrics.filter((metric) => metric.id !== edit.id) } };
      this.#changed();
    }
    return true;
  }

  /** 主控台里的一个动作（改一条记忆、开关一个技能）原样发给服务端，服务端存好回一份完整的。没连上返回 false。 */
  send(message: ClientMessage): boolean {
    return this.#send(message);
  }

  /**
   * 点开一张卡看详情：要它的报告（服务端写好了直接回，没写就边写边回）。已经写完的、正在写的不再要；
   * 上次没写成的再点开就重新要。没连上返回 false，界面先画卡上的内容块。
   */
  readCard(key: string): boolean {
    const report = this.data.reports?.[key];
    if (report && !report.done) return true;
    return this.#send({ type: "read_card", key });
  }

  /** 先在这里改掉主控台的数据，界面马上有反应；服务端回来的那份再整份盖上。 */
  update<K extends keyof HubData>(key: K, update: (value: HubData[K]) => HubData[K]): void {
    this.data = { ...this.data, [key]: update(this.data[key]) };
    this.#changed();
  }

  /** 主控台里的「跟 Sofy 说」：把开头写进输入框，他接着说完。 */
  startWith(prompt: string): void {
    this.prefill = { text: prompt, tick: (this.prefill?.tick ?? 0) + 1 };
    this.#changed();
  }

  /** 他在主控台里点开一张卡看全文：告诉 Sofy，她按这个学他对什么感兴趣。 */
  cardOpened(key: string): void {
    this.#send({ type: "open_card", key });
  }

  /** 近期页把这一期摆出来了：告诉 Sofy 他在看（前几期都没看的话，她到点先不编）。没连上就等下次摆出来再报。 */
  editionSeen(id: string): void {
    if (this.#reportedEditions.has(id)) return;
    if (this.#send({ type: "edition_seen", id })) this.#reportedEditions.add(id);
  }

  /** 他收起这一期的封面：服务端记着，每台设备上都收起来。没连上时先在这里藏住，下次发来的各期里还有它就补发。 */
  hideEdition(id: string): void {
    this.hiddenEditions = new Set(this.hiddenEditions).add(id);
    this.#send({ type: "dismiss_card", key: `edition-${id}` });
    this.#changed();
  }

  /** 改他的名字、头像或者 Sofy 的名字：先在这里换上，服务端存好发 profile 给他的每一台设备。没连上返回 false，什么都不改。 */
  setProfile(patch: { name?: string; sofyName?: string; photo?: string }): boolean {
    const name = patch.name?.trim();
    const sofyName = patch.sofyName?.trim();
    const message: ClientMessage = {
      type: "set_profile",
      ...(name !== undefined ? { name } : {}),
      ...(sofyName !== undefined ? { sofyName } : {}),
      ...(patch.photo ? { avatar: { photo: patch.photo } } : {}),
    };
    if (!this.#send(message)) return false;
    // 照片等服务端存好、发来新的 id 再换；名字马上换上，空的是清掉（Sofy 的名字清掉就是换回 Sofy）。
    const next: Profile = { ...this.profile };
    if (name !== undefined) {
      if (name) next.name = name;
      else delete next.name;
    }
    if (sofyName !== undefined) {
      if (sofyName) next.sofyName = sofyName;
      else delete next.sofyName;
    }
    this.profile = next;
    this.#changed();
    return true;
  }

  /** 主控台的服务端消息收下来。不是主控台的返回 false，交回 HomeStore。 */
  handle(message: ServerMessage): boolean {
    switch (message.type) {
      case "profile":
        this.profile = {
          ...(message.name ? { name: message.name } : {}),
          ...(message.sofyName ? { sofyName: message.sofyName } : {}),
          ...(message.avatar ? { avatar: message.avatar } : {}),
        };
        return true;
      case "shelf":
        this.shelf = message.items;
        return true;
      case "editions":
        this.data = { ...this.data, editions: message };
        this.#resendHiddenEditions(message.editions.map((edition) => edition.id));
        return true;
      case "card_report":
        this.data = { ...this.data, reports: { ...this.data.reports, [message.key]: message } };
        return true;
      case "goals": {
        // 服务端发来的事里已经结束（做成）的记进回顾，长期只摆还在追的。
        for (const goal of message.goals) if (isAchieved(goal)) this.keep.remember(goal, this.#now());
        this.data = { ...this.data, goals: { type: "goals", goals: message.goals.filter((goal) => !isAchieved(goal)) } };
        return true;
      }
      case "upcoming":
      case "memories":
      case "toolkit":
      case "skills":
      case "learned":
      case "tracked":
        this.data = { ...this.data, [message.type]: message };
        return true;
      default:
        return false;
    }
  }

  /** 服务端撤掉了一条：摆着的卡里也拿掉。 */
  remove(itemId: string): void {
    this.shelf = this.shelf.filter((item) => item.id !== itemId);
  }

  /** 主控台用的流：摆着的卡里对话这一页没有的（更早写的）排在前面，再接对话。对话和摆着的卡都没变就还是上一份。 */
  merged(entries: readonly Entry[]): readonly FeedItem[] {
    if (this.#mergedFor?.entries !== entries || this.#mergedFor.shelf !== this.shelf) {
      const present = new Set(entries.map((entry) => entry.id));
      const older = this.shelf.filter((item) => !present.has(item.id)).sort((a, b) => a.seq - b.seq);
      this.#mergedFor = { entries, shelf: this.shelf, merged: [...older, ...entries] };
    }
    return this.#mergedFor.merged;
  }

  /** 服务端发来的各期里还有收起过的：收起时没连上，没告诉到它，补发一次。不在里面的服务端已经知道了，不用再记。 */
  #resendHiddenEditions(listed: readonly string[]): void {
    const present = new Set(listed);
    const kept = new Set([...this.hiddenEditions].filter((id) => present.has(id)));
    if (kept.size !== this.hiddenEditions.size) this.hiddenEditions = kept;
    for (const id of kept) {
      if (this.#resentEditions.has(id)) continue;
      this.#resentEditions.add(id);
      this.#send({ type: "dismiss_card", key: `edition-${id}` });
    }
  }
}
