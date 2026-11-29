/**
 * Fishing: the slow thing to do by the water. With a rod, a player at a shore or marsh cell
 * casts a line and waits; a while later the line is drawn in, and what comes up is the cell's,
 * the day's and the cast's to say, by seed, so a catch is the same however the clock is read. A
 * catch is a small fish of the player's own minting, straight into their pack. The casts a cell
 * gives one player in a day are few, so the water is not emptied.
 */
import { cellCenter } from "./cells.js";
import { objectUnique } from "./ids.js";
import { biomeOf, type Biome } from "./naming.js";
import type { ObjectKindName } from "./objects.js";
import { rng, seedOf } from "./seed.js";
import { cellDay, solarMs } from "./supply.js";

/** How long a line is left out before it can be drawn in. */
export const CAST_MS = 90_000;
/** How many casts one player gets at one cell in a day. */
export const CASTS_PER_DAY = 5;
export const FISHING_BIOMES: readonly Biome[] = ["shore", "marsh"];
const CATCH_CHANCE = 0.6;
const DAY_MS = 86_400_000;

/** A line out: where and since when, and the cast it is: the cell's day and the slot in it. */
export interface Line {
  cell: string;
  at: number;
  day: string;
  /** Which `CAST_MS` slot of the cell's solar day the line went out in: one cast per slot. */
  cast: number;
}

export function canFishAt(cell: string): boolean {
  return FISHING_BIOMES.includes(biomeOf(cell));
}

/**
 * A line cast now: its cast is the slot of the cell's day, which a session that restarts cannot
 * cast in twice, so no two lines ever draw the same catch.
 */
export function lineCast(cell: string, now: number): Line {
  const solar = solarMs(now, cellCenter(cell).lng);
  return { cell, at: now, day: cellDay(cell, now), cast: Math.floor((solar % DAY_MS) / CAST_MS) };
}

/** How much longer a line must stay out, in ms; zero once it may be drawn in. */
export function lineWait(line: Pick<Line, "at">, now: number): number {
  return Math.max(0, line.at + CAST_MS - now);
}

/** What a line brings up for an angler, by the cell, the day and the cast: a fish, or nothing. */
export function catchOf(
  line: Pick<Line, "cell" | "day" | "cast">,
  did: string,
): { unique: string; kind: ObjectKindName } | null {
  const { cell, day, cast } = line;
  const r = rng(seedOf(`fishing:${cell}:${did}:${day}:${cast}`));
  if (!r.chance(CATCH_CHANCE)) return null;
  return { unique: objectUnique(cell, `catch:${did}:${day}:${cast}`), kind: "fish" };
}
