import { getAgentByName, type Connection } from "agents";
import type { OpenWorldRequest, WorldSummary } from "@sofy/protocol";
import { getGenre } from "@sofy/world";
import type { JourneyMemory } from "../../domains/conversation/persona.ts";
import { ToolInputError, type InviteInput, type Turn } from "../../domains/tools/index.ts";
import { hostView, type JourneyReport } from "../../domains/world/world-doc.ts";
import { log } from "../../platform/log.ts";
import { INVITE_LOOKBACK, MAX_SEEN_SEEDS, RECENT_JOURNEYS, type InviteData } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 故事世界这一头：世界页「继续」的列表、邀请卡、开世界、
 * 他从世界回来记进旅行志。世界本身在各自的 WorldAgent 里。
 */
export class AgentWorlds {
  constructor(private readonly wiring: SofyWiring) {}

  /** WorldAgent 在世界有变化时调用，更新世界页"继续"里的那一项。 */
  updated(summary: WorldSummary): void {
    this.wiring.host.sql`INSERT INTO worlds (id, summary, visited_at) VALUES (${summary.id}, ${JSON.stringify(summary)}, ${summary.lastVisitedAt})
      ON CONFLICT(id) DO UPDATE SET summary = excluded.summary, visited_at = excluded.visited_at`;
  }

  list(): WorldSummary[] {
    return this.wiring.host.sql<{ summary: string }>`SELECT summary FROM worlds ORDER BY visited_at DESC`.map((row) => JSON.parse(row.summary) as WorldSummary);
  }

  /** 他去过的世界（清空数据时一起拆掉）。 */
  visitedIds(): string[] {
    return this.wiring.host.sql<{ id: string }>`SELECT id FROM worlds UNION SELECT world_id AS id FROM journeys`.map((row) => row.id);
  }

  /** 开一个新世界，或者回到已有的世界。世界开始生成后马上告诉客户端去连它。 */
  async open(connection: Connection, requestId: string, request: OpenWorldRequest & { purpose: "fun" | "reality"; reality?: string; worldId?: string }): Promise<string | undefined> {
    const { host } = this.wiring;
    try {
      if (request.worldId) {
        if (!this.list().some((world) => world.id === request.worldId)) throw new Error("没有这个世界");
        host.send(connection, { type: "world_opened", requestId, worldId: request.worldId });
        return request.worldId;
      }
      const worldId = crypto.randomUUID();
      const seen = host.sql<{ seed: string }>`SELECT seed FROM seen_seeds`.map((row) => row.seed);
      const world = await getAgentByName(host.env.WorldAgent, worldId);
      const { seedsUsed } = await world.create({
        worldId,
        ownerId: host.name,
        purpose: request.purpose,
        seenSeeds: seen,
        ...(request.genreId ? { genreId: request.genreId } : {}),
        ...(request.presetTitle ? { presetTitle: request.presetTitle } : {}),
        ...(request.wish ? { wish: request.wish } : {}),
        ...(request.reality ? { reality: request.reality } : {}),
      });
      this.rememberSeeds(seedsUsed);
      host.send(connection, { type: "world_opened", requestId, worldId });
      return worldId;
    } catch (error) {
      log.error("sofy.open_world_failed", {}, error);
      host.send(connection, { type: "error", code: "internal", message: this.wiring.profile.uiMsg("error.storyFailed") });
      return undefined;
    }
  }

  private rememberSeeds(seeds: string[]): void {
    const { sql } = this.wiring.host;
    const at = new Date().toISOString();
    for (const seed of seeds) {
      sql`INSERT INTO seen_seeds (seed, at) VALUES (${seed}, ${at}) ON CONFLICT(seed) DO UPDATE SET at = excluded.at`;
    }
    sql`DELETE FROM seen_seeds WHERE seed NOT IN (SELECT seed FROM seen_seeds ORDER BY at DESC LIMIT ${MAX_SEEN_SEEDS})`;
  }

  async acceptInvite(connection: Connection, inviteId: string, requestId: string): Promise<void> {
    const { host } = this.wiring;
    const [row] = host.sql<{ data: string }>`SELECT data FROM invites WHERE id = ${inviteId}`;
    if (!row) {
      host.send(connection, { type: "error", code: "bad_message", message: this.wiring.profile.uiMsg("error.inviteExpired") });
      return;
    }
    const invite = JSON.parse(row.data) as InviteData;
    host.sql`DELETE FROM invites WHERE id = ${inviteId}`;
    const worldId = await this.open(connection, requestId, invite);
    // 邀请卡标记成去过了，记下通往哪个世界：以后这张卡就是那个世界的存档。别的设备上也一起变。
    const card = this.wiring.stores.feed.recent(INVITE_LOOKBACK).find((item) => item.body.type === "invite" && item.body.inviteId === inviteId);
    if (card && card.body.type === "invite") this.wiring.pages.update({ ...card, body: { ...card.body, accepted: true, ...(worldId ? { worldId } : {}) } });
  }

  /**
   * 他从世界回来：只记进旅行志，不在对话里留卡片、也不主动说话（游戏是独立的模块，
   * 和 Sofy 的对话不互相串）。Sofy 的系统提示里带着最近的旅程，他下次聊起时它知道。
   */
  async returned(worldId: string): Promise<void> {
    const { host } = this.wiring;
    let report: JourneyReport | undefined;
    try {
      const world = await getAgentByName(host.env.WorldAgent, worldId);
      report = await world.journey();
    } catch (error) {
      log.error("sofy.journey_report_failed", {}, error);
    }
    if (!report) return;
    const at = new Date().toISOString();
    const memory: JourneyMemory = {
      at,
      worldTitle: report.title,
      hostName: report.host.name,
      summary: report.summary,
      highlights: report.highlights,
      observations: report.observations,
      ...(report.practice ? { practice: report.practice } : {}),
    };
    host.sql`INSERT INTO journeys (world_id, at, data) VALUES (${worldId}, ${at}, ${JSON.stringify(memory)})`;
    // 通往这个世界的邀请卡原地变成存档：写上停在哪。
    const { profile } = this.wiring;
    const status = report.ended ? profile.msg("invite.ended") : profile.msg("invite.stoppedAt", { scene: report.scene });
    for (const item of this.wiring.stores.feed.recent(INVITE_LOOKBACK * 4)) {
      if (item.body.type !== "invite" || item.body.worldId !== worldId) continue;
      this.wiring.pages.update({ ...item, body: { ...item.body, status } });
    }
  }

  recentJourneys(): JourneyMemory[] {
    return this.wiring.host.sql<{ data: string }>`SELECT data FROM journeys ORDER BY id DESC LIMIT ${RECENT_JOURNEYS}`
      .map((row) => JSON.parse(row.data) as JourneyMemory)
      .reverse();
  }

  /** 回话里的 invite 工具：摆一张邀请卡，他点「去看看」才出发。 */
  invite(input: InviteInput, turn: Turn): string {
    if (turn.invited) throw new ToolInputError("这一轮已经邀请过了");
    const existing = input.worldId ? this.list().find((world) => world.id === input.worldId) : undefined;
    if (input.worldId && !existing) throw new ToolInputError(`没有 id 为 ${input.worldId} 的世界`);
    const genre = existing ? undefined : (input.genreId ? getGenre(input.genreId) : undefined) ?? getGenre("changan");
    if (!existing && !genre) throw new ToolInputError("没有这个题材");
    const preset = input.presetTitle ? genre?.presetScenarios.find((candidate) => candidate.title === input.presetTitle) : undefined;
    if (input.presetTitle && !preset) throw new ToolInputError(`${genre?.name}没有叫${input.presetTitle}的预设剧本`);

    const inviteId = crypto.randomUUID();
    const data: InviteData = {
      purpose: input.purpose,
      ...(genre && input.genreId ? { genreId: genre.id } : {}),
      ...(preset ? { presetTitle: preset.title } : {}),
      ...(input.wish ? { wish: input.wish } : {}),
      ...(input.reality ? { reality: input.reality } : {}),
      ...(existing ? { worldId: existing.id } : {}),
    };
    this.wiring.host.sql`INSERT INTO invites (id, data) VALUES (${inviteId}, ${JSON.stringify(data)})`;
    const title = existing?.title ?? (preset ? preset.title : genre?.name ?? "另一个世界");
    const host = existing?.host ?? (genre ? hostView(genre) : undefined);
    if (!host) throw new ToolInputError("找不到主持人");
    this.wiring.pages.post({ type: "invite", inviteId, title, reason: input.reason, host, purpose: input.purpose, accepted: false, ...(existing ? { worldId: existing.id } : {}) });
    turn.invited = true;
    turn.acted = true;
    return "邀请卡已经摆在他面前了，他点\"去看看\"才会出发。你用一句平常的话带过就行，别重复卡片上的话。";
  }
}
