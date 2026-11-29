/**
 * The bulletin board: a room at the spawn where the DM pins one notice a day, door-game style,
 * written from what the server shows: how much of the world has been walked, which doors stand
 * open, what lies about, where the characters were seen. Anyone may read it; only the DM writes.
 */
import type { OpaqueItem, Policy } from "@beaconsgg/protocol-types";
import { cellCenter } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { NPCS, type NpcName } from "./npcs.js";
import { capital, companyText, count, plainText } from "./prose.js";
import { listIn } from "./objects.js";

export const BOARD_TYPE = `${GAME_SLUG}-board`;
export const NOTICE_CLASS = "notice";
/** How many notices the board keeps: two weeks of them. */
export const BOARD_CAPACITY = 14;
/** How many told feasts a notice carries forward. */
const FEASTS_KEPT = 200;

/** The board of one DM at a cell: a new DM account gets a board of its own, never a locked one. */
export function boardUnique(cell: string, dmDid: string): string {
  return deterministicUlid(`${GAME_SLUG}:board:${dmDid}:${cell}`);
}

export function noticeUnique(day: string): string {
  return deterministicUlid(`${GAME_SLUG}:notice:${day}`);
}

/** The board's policy: the DM pins and unpins, anyone reads. */
export function boardPolicy(dmDid: string): Policy {
  return {
    type: BOARD_TYPE,
    ops: {
      add: { role: [dmDid] },
      take: { role: [dmDid] },
      list: { role: "public" },
    },
    accept: { class: [NOTICE_CLASS], capacity: BOARD_CAPACITY },
  };
}

/** The signed body of a notice: the day, the lines, and the counts the next day compares to. */
export interface NoticeBirth {
  kind: "notice";
  day: string;
  lines: string[];
  explored: number;
  /** The hearths whose feasts have been told of, by room id: a pot never empties, so once each. */
  feasts: string[];
}

/** What the DM can see when it writes the day's notice. */
export interface WorldFacts {
  day: string;
  /** Cells with a room. */
  explored: number;
  /** The previous notice, to say how much is new since it, and which feasts it has told of. */
  before: Pick<NoticeBirth, "day" | "explored" | "feasts"> | undefined;
  doors: number;
  doorsOpen: number;
  hearths: number;
  hearthsLit: number;
  /** What the troll is asking today. */
  riddle: string;
  /** Watchfires burning within reach, another game's. */
  watchfires: number;
  /** How many things the night left. */
  supplied: number;
  /** Where each character was seen, by the name of the place. */
  sightings: { npc: NpcName; place: string }[];
  /** Full pots from three cooks or more, by room id and the name of the place, with the cooks as known. */
  feasts: { id: string; place: string; cooks: string[]; strangers: number }[];
}

export function boardSpec(cell: string, dmDid: string) {
  return {
    unique: boardUnique(cell, dmDid),
    type: BOARD_TYPE,
    policy: boardPolicy(dmDid),
    location: cellCenter(cell),
    name: "the bulletin board",
  };
}

/** The day's notice, in the voice of a small-town paper. */
export function writeNotice(facts: WorldFacts): NoticeBirth {
  const lines: string[] = [];
  const fresh = facts.before ? facts.explored - facts.before.explored : 0;
  const since =
    facts.before && (isYesterday(facts.before.day, facts.day) ? "yesterday" : facts.before.day);
  lines.push(
    facts.explored === 0
      ? "Nobody has walked anywhere yet. The map is all fog."
      : `${count(facts.explored, "place has", "places have")} been walked${
          fresh > 0 && since ? `, ${fresh} of them since ${since}` : ""
        }.`,
  );
  if (facts.doors > 0) {
    lines.push(
      facts.doorsOpen === 0
        ? `${count(facts.doors, "iron door has", "iron doors have")} been found. None stands open.`
        : `${facts.doorsOpen} of ${count(facts.doors, "iron door", "iron doors")} stand open.`,
    );
  }
  lines.push(`The troll is asking: ${facts.riddle}`);
  if (facts.watchfires > 0) {
    lines.push(
      `${count(facts.watchfires, "watchfire burns", "watchfires burn")} within reach, kept by players of another game.`,
    );
  }
  if (facts.hearths > 0) {
    lines.push(
      facts.hearthsLit === 0
        ? `${count(facts.hearths, "hearth has", "hearths have")} been found, all cold.`
        : `${facts.hearthsLit} of ${count(facts.hearths, "hearth is", "hearths are")} lit.`,
    );
  }
  if (facts.supplied > 0) {
    lines.push(`The night left ${count(facts.supplied, "thing", "things")} lying about.`);
  }
  const told = facts.before?.feasts ?? [];
  const untold = facts.feasts.filter((f) => !told.includes(f.id));
  for (const f of untold) {
    lines.push(`A feast at ${f.place}: ${companyText(f)} filled the pot.`);
  }
  for (const s of facts.sightings) {
    lines.push(`${capital(NPCS[s.npc].name)} was seen near ${s.place}.`);
  }
  // A hearth is new each week, so the oldest of those told of drop off in time.
  const feasts = [...told, ...untold.map((f) => f.id)].slice(-FEASTS_KEPT);
  return { kind: "notice", day: facts.day, lines, explored: facts.explored, feasts };
}

function isYesterday(day: string, today: string): boolean {
  return Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`) === 86_400_000;
}

/** The notice an item carries, or undefined for anything else. */
export function noticeOf(item: { birth: Record<string, unknown> }): NoticeBirth | undefined {
  const b = item.birth;
  if (b.kind !== "notice" || typeof b.day !== "string" || !Array.isArray(b.lines)) return undefined;
  const lines = b.lines.filter((l): l is string => typeof l === "string").map(plainText);
  const explored = typeof b.explored === "number" ? b.explored : 0;
  const feasts = Array.isArray(b.feasts)
    ? b.feasts.filter((f): f is string => typeof f === "string")
    : [];
  return { kind: "notice", day: b.day, lines, explored, feasts };
}

/** The notices on a board, newest first. */
export function noticesOn(board: { state: Record<string, unknown> }): NoticeBirth[] {
  return listIn<OpaqueItem>(board.state, "contents")
    .map(noticeOf)
    .filter((n): n is NoticeBirth => n !== undefined)
    .sort((a, b) => b.day.localeCompare(a.day));
}
