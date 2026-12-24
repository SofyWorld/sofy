import { defineMigrations, type Sql } from "@sofy/sql";
import type { PlayableMedia } from "./rules.ts";

/** 每件事取到的能播的东西：挑卡的样子之前就在手上（卡片规格的「Media first」），不用每张卡现取。 */
export const THING_MEDIA_MIGRATIONS = defineMigrations("thing_media", [
  {
    id: 1,
    name: "每件事的视频、音频",
    up(sql) {
      // subject：按什么取的（rules.ts 的 subjectKey），换了就重取。media 是 PlayableMedia 的 JSON，取过但什么都没有就是 {}。
      sql`CREATE TABLE IF NOT EXISTS thing_media (thing_id TEXT PRIMARY KEY, subject TEXT NOT NULL, media TEXT NOT NULL, fetched_at TEXT NOT NULL)`;
    },
  },
]);

export interface StoredMedia {
  subject: string;
  media: PlayableMedia;
  fetchedAt: string;
}

export class ThingMediaStore {
  readonly #sql: Sql;

  /** 表由 THING_MEDIA_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  get(thingId: string): StoredMedia | undefined {
    const [row] = this.#sql<{ subject: string; media: string; fetched_at: string }>`SELECT subject, media, fetched_at FROM thing_media WHERE thing_id = ${thingId}`;
    return row ? { subject: row.subject, media: JSON.parse(row.media) as PlayableMedia, fetchedAt: row.fetched_at } : undefined;
  }

  put(thingId: string, stored: StoredMedia): void {
    this.#sql`INSERT INTO thing_media (thing_id, subject, media, fetched_at) VALUES (${thingId}, ${stored.subject}, ${JSON.stringify(stored.media)}, ${stored.fetchedAt})
      ON CONFLICT(thing_id) DO UPDATE SET subject = excluded.subject, media = excluded.media, fetched_at = excluded.fetched_at`;
  }

  /** 事删了，取到的东西也不留。 */
  delete(thingId: string): void {
    this.#sql`DELETE FROM thing_media WHERE thing_id = ${thingId}`;
  }
}
