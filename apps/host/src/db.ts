/**
 * The host's database. One table for now: a player per SSH key fingerprint, holding the sealed
 * recovery phrase of their Beacon account. Migrations run at boot and are idempotent.
 */
import { SQL } from "bun";

export interface PlayerRow {
  fingerprint: string;
  did: string;
  sealed_phrase: string;
  display_name: string | null;
  home_cell: string | null;
  units: string;
  /** Whether the "what to try next" line is shown. */
  hints: boolean;
  /** The picture: color, mono or off. */
  picture: string;
  /** Beacon servers the player added, as a JSON list of addresses, after the host's own. */
  servers: string;
  /** What the player uses each server for, as a JSON record by origin. */
  server_use: string;
  /** The player's order of every server, the host's too, as a JSON list of origins. */
  server_order: string;
  /** The cookbook, as a JSON list of recipes, newest first. */
  recipes: string;
  /** What the player has done, as a JSON record of counts: the pack grows by it. */
  tally: string;
  /** The commands the player has typed, as a JSON list, newest first. */
  history: string;
  created_at: Date;
  last_seen_at: Date;
}

const MIGRATIONS = [
  `create table if not exists players (
     fingerprint   text primary key,
     did           text not null unique,
     sealed_phrase text not null,
     display_name  text,
     home_cell     text,
     created_at    timestamptz not null default now(),
     last_seen_at  timestamptz not null default now()
   )`,
  `alter table players add column if not exists units text not null default 'km'`,
  `alter table players add column if not exists hints boolean not null default true`,
  `alter table players add column if not exists servers text not null default '[]'`,
  `alter table players add column if not exists picture text not null default 'color'`,
  `alter table players add column if not exists recipes text not null default '[]'`,
  `alter table players add column if not exists tally text not null default '{}'`,
  `alter table players add column if not exists server_use text not null default '{}'`,
  `alter table players add column if not exists server_order text not null default '[]'`,
  `alter table players add column if not exists history text not null default '[]'`,
  // the game speaks American English: the picture in "color", as it was once "colour"
  `alter table players alter column picture set default 'color'`,
  `update players set picture = 'color' where picture = 'colour'`,
];

export class HostDb {
  constructor(private readonly sql: SQL) {}

  static async connect(url: string): Promise<HostDb> {
    const sql = new SQL(url);
    const db = new HostDb(sql);
    await db.migrate();
    return db;
  }

  async migrate(): Promise<void> {
    for (const statement of MIGRATIONS) await this.sql.unsafe(statement);
  }

  async player(fingerprint: string): Promise<PlayerRow | null> {
    const rows = await this.sql<
      PlayerRow[]
    >`select * from players where fingerprint = ${fingerprint}`;
    return rows[0] ?? null;
  }

  async createPlayer(
    row: Pick<PlayerRow, "fingerprint" | "did" | "sealed_phrase">,
  ): Promise<PlayerRow> {
    const rows = await this.sql<PlayerRow[]>`
      insert into players (fingerprint, did, sealed_phrase)
      values (${row.fingerprint}, ${row.did}, ${row.sealed_phrase})
      on conflict (fingerprint) do update set last_seen_at = now()
      returning *`;
    return rows[0] as PlayerRow;
  }

  async touch(fingerprint: string): Promise<void> {
    await this.sql`update players set last_seen_at = now() where fingerprint = ${fingerprint}`;
  }

  async setDisplayName(fingerprint: string, name: string | null): Promise<void> {
    await this.sql`update players set display_name = ${name} where fingerprint = ${fingerprint}`;
  }

  async setUnits(fingerprint: string, units: string): Promise<void> {
    await this.sql`update players set units = ${units} where fingerprint = ${fingerprint}`;
  }

  async setHints(fingerprint: string, hints: boolean): Promise<void> {
    await this.sql`update players set hints = ${hints} where fingerprint = ${fingerprint}`;
  }

  async setPicture(fingerprint: string, picture: string): Promise<void> {
    await this.sql`update players set picture = ${picture} where fingerprint = ${fingerprint}`;
  }

  async setServerUse(fingerprint: string, use: string): Promise<void> {
    await this.sql`update players set server_use = ${use} where fingerprint = ${fingerprint}`;
  }

  async setServerOrder(fingerprint: string, order: string): Promise<void> {
    await this.sql`update players set server_order = ${order} where fingerprint = ${fingerprint}`;
  }

  async setServers(fingerprint: string, servers: string): Promise<void> {
    await this.sql`update players set servers = ${servers} where fingerprint = ${fingerprint}`;
  }

  async setTally(fingerprint: string, tally: string): Promise<void> {
    await this.sql`update players set tally = ${tally} where fingerprint = ${fingerprint}`;
  }

  async setRecipes(fingerprint: string, recipes: string): Promise<void> {
    await this.sql`update players set recipes = ${recipes} where fingerprint = ${fingerprint}`;
  }

  async setHistory(fingerprint: string, history: string): Promise<void> {
    await this.sql`update players set history = ${history} where fingerprint = ${fingerprint}`;
  }

  async setHomeCell(fingerprint: string, cell: string): Promise<void> {
    await this.sql`update players set home_cell = ${cell} where fingerprint = ${fingerprint}`;
  }

  async close(): Promise<void> {
    await this.sql.end();
  }
}
