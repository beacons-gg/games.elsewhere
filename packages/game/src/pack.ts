/**
 * The pack grows with what its owner does. It starts at twelve and ends at the room's size, and
 * every slot costs as many stitches as the one before or more. A stitch is earned by doing: each kind of thing
 * earns so many stitches every so many times (`STITCH_RATE`). The server's room holds the top
 * size; the game keeps to the size the stitches have bought, as it keeps the day's casts, and a
 * client that says otherwise only cheats itself in a cooperative world.
 */
import { z } from "zod";
import { objectKindOf, objectName, soupLevelOf, type ObjectKindName } from "./objects.js";
import { PACK_CAPACITY } from "./policies.js";

export const PACK_START = 12;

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

/**
 * What the slot after `slots` costs in stitches: the same or more each time. 1, 1, 2, 2, 3, 4 ...
 * 20 for the last, about 155 in all: a month or so of daily play.
 */
export function slotCost(slots: number): number {
  return Math.ceil(0.25 * Math.pow(slots - PACK_START + 1, 1.5));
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

/** The kinds of thing a pack is sorted into, in the order the pack screen lists them. */
export const PACK_GROUPS = ["soup", "food", "keys", "tools", "keepsakes", "other"] as const;
export type PackGroup = (typeof PACK_GROUPS)[number];

/** What each group is called on the pack screen. */
export const PACK_GROUP_NAMES: Record<PackGroup, string> = {
  soup: "Soup",
  food: "To cook",
  keys: "Keys and coins",
  tools: "Tools",
  keepsakes: "Keepsakes",
  other: "Other",
};

/** Which group each kind of thing goes in. Every kind must have one. */
const GROUP_OF: Record<ObjectKindName, PackGroup> = {
  stew: "soup",
  mushroom: "food",
  berries: "food",
  herb: "food",
  fish: "food",
  key: "keys",
  coin: "keys",
  rod: "tools",
  lantern: "tools",
  stone: "keepsakes",
  feather: "keepsakes",
  bottle: "keepsakes",
  medal: "keepsakes",
  marble: "keepsakes",
};

/** The group a thing goes in on the pack screen; anything not known to this game is other. */
export function packGroupOf(item: { birth: Record<string, unknown> }): PackGroup {
  const kind = objectKindOf(item.birth);
  return kind ? GROUP_OF[kind] : "other";
}

/**
 * A pack's things sorted by type: by group, then like with like, the best soup first, then by
 * name, and by id last so the order never jumps between reads.
 */
export function sortPack<T extends { unique: string; birth: Record<string, unknown> }>(
  items: readonly T[],
): T[] {
  const keyed = items.map((item) => ({
    item,
    group: PACK_GROUPS.indexOf(packGroupOf(item)),
    kind: objectKindOf(item.birth) ?? "",
    level: soupLevelOf(item) ?? 0,
    name: objectName(item),
  }));
  keyed.sort(
    (a, b) =>
      a.group - b.group ||
      a.kind.localeCompare(b.kind) ||
      b.level - a.level ||
      a.name.localeCompare(b.name) ||
      a.item.unique.localeCompare(b.item.unique),
  );
  return keyed.map((k) => k.item);
}

/** How long a thing come into the pack is marked new on the pack screen. */
export const PACK_NEW_MS = 2 * 60_000;

/** Whether a thing that came into the pack at `arrived` (ms) is still new at `now`. */
export function isNewInPack(arrived: number | undefined, now: number): boolean {
  return arrived !== undefined && now - arrived < PACK_NEW_MS;
}
