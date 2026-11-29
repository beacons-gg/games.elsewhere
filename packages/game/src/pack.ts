/**
 * The pack grows with what its owner does. It starts small and ends at the room's size, and every
 * slot costs more stitches than the one before. A stitch is earned by doing: each kind of thing
 * earns so many stitches every so many times (`STITCH_RATE`). The server's room holds the top
 * size; the game keeps to the size the stitches have bought, as it keeps the day's casts, and a
 * client that says otherwise only cheats itself in a cooperative world.
 */
import { z } from "zod";
import { PACK_CAPACITY } from "./policies.js";

export const PACK_START = 8;

const count = z.number().int().nonnegative().default(0);
/** How many times the player has done each thing the pack grows by. */
export const tallySchema = z.object({
  discovered: count,
  opened: count,
  ladled: count,
  caught: count,
  feasted: count,
  answered: count,
  traded: count,
  warmed: count,
});
export type Tally = z.infer<typeof tallySchema>;
export type TallyKind = keyof Tally;

/** What earns a stitch: `every` so many of a kind `earns` so many stitches. */
export const STITCH_RATE: Record<TallyKind, { every: number; earns: number }> = {
  discovered: { every: 100, earns: 1 },
  opened: { every: 2, earns: 1 },
  ladled: { every: 3, earns: 1 },
  caught: { every: 5, earns: 1 },
  feasted: { every: 1, earns: 2 },
  answered: { every: 1, earns: 1 },
  traded: { every: 3, earns: 1 },
  warmed: { every: 1, earns: 1 },
};

export const emptyTally = (): Tally => tallySchema.parse({});

export function tallied(tally: Tally, kind: TallyKind): Tally {
  return { ...tally, [kind]: tally[kind] + 1 };
}

/** The stitches the tally has earned, kind by kind. */
export function stitches(tally: Tally): number {
  let sum = 0;
  for (const k of Object.keys(STITCH_RATE) as TallyKind[]) {
    const { every, earns } = STITCH_RATE[k];
    sum += Math.floor(tally[k] / every) * earns;
  }
  return sum;
}

/** What the slot after `slots` costs in stitches: more each time. 1, 2, 3, 4, 6, 8 ... 52 for the last. */
export function slotCost(slots: number): number {
  return Math.ceil(0.5 * Math.pow(slots - PACK_START + 1, 1.5));
}

/**
 * What the stitches have bought: how many things the pack holds, from `PACK_START` to the room's
 * `PACK_CAPACITY`, and how many more stitches the next slot wants, null when the pack is as big as
 * it gets.
 */
export interface PackProgress {
  slots: number;
  next: number | null;
}

export function packProgress(tally: Tally): PackProgress {
  let left = stitches(tally);
  let slots = PACK_START;
  while (slots < PACK_CAPACITY && left >= slotCost(slots)) {
    left -= slotCost(slots);
    slots += 1;
  }
  return { slots, next: slots < PACK_CAPACITY ? slotCost(slots) - left : null };
}
