/**
 * What the night leaves behind. Once a day the DM drops a few things into cells players have
 * explored, so a street walked yesterday is worth walking again. Which cells and which things
 * come from the day and the seed, with stable ids, so a DM that runs twice drops nothing twice.
 */
import { cellCenter } from "./cells.js";
import { objectUnique } from "./ids.js";
import { biomeOf } from "./naming.js";
import { pickKind, type ObjectKindName } from "./objects.js";
import { rng, seedOf } from "./seed.js";

/** How many cells get something in one night, at most. */
export const SUPPLY_PER_NIGHT = 5;
/** Of the explored cells, about this share gets something, up to the night's maximum. */
const SUPPLY_SHARE = 0.1;

export interface SupplyDrop {
  cell: string;
  unique: string;
  kind: ObjectKindName;
}

/**
 * The day a moment falls on, as `YYYY-MM-DD`, in the solar time of a longitude: midnight there is
 * when the night turns over, so the spawn in Everett gets its supplies around local midnight and
 * not at four in the afternoon. Solar time is UTC shifted by an hour per fifteen degrees.
 */
export function dayOf(ms: number, lng = 0): string {
  return new Date(solarMs(ms, lng)).toISOString().slice(0, 10);
}

/** A moment as the clocks of a longitude read it: UTC shifted by an hour per fifteen degrees. */
export function solarMs(ms: number, lng: number): number {
  return ms + Math.round(lng / 15) * 3_600_000;
}

/** The day a moment falls on in a cell's own solar time: the DM's and its players' shared day. */
export function cellDay(cell: string, ms: number): string {
  return dayOf(ms, cellCenter(cell).lng);
}

/** The night's drops over the explored cells: a few cells, one thing each. */
export function supplyDrops(
  explored: readonly string[],
  day: string,
  max = SUPPLY_PER_NIGHT,
): SupplyDrop[] {
  const cells = [...new Set(explored)].sort();
  if (cells.length === 0) return [];
  const r = rng(seedOf(`supply:${day}`));
  const count = Math.min(max, Math.max(1, Math.round(cells.length * SUPPLY_SHARE)));
  const drops: SupplyDrop[] = [];
  const chosen = new Set<string>();
  while (drops.length < count && chosen.size < cells.length) {
    const cell = r.pick(cells);
    if (chosen.has(cell)) continue;
    chosen.add(cell);
    drops.push({
      cell,
      unique: objectUnique(cell, `supply:${day}`),
      kind: pickKind(r, biomeOf(cell)),
    });
  }
  return drops;
}
