/**
 * The hearth: the third puzzle, cooking, an altar of three. Some cells hold a stone
 * hearth. Three things to eat, from anyone, light it, and then everyone who put something in may
 * ladle out a bowl of stew, once. The server holds the rule: the pot takes only ingredients and
 * no more givers than there are bowls, the grant pays contributors once the pot holds three, and
 * each account draws once from a pool.
 *
 * A bowl's level says whether it was cooked alone or together (`doc/lore.md`). The server cannot
 * count the cooks in a pot, so each cook marks what they put in with a number of their own
 * (`cookMark`, in the item's `match.levels`). The pot was cooked alone when everything in it is
 * marked and the highest mark is the lowest; the bowl then comes from the pool of level 1 bowls.
 * Anything else, a second cook's mark or a thing put in unmarked by a game from before marks,
 * is cooking together, and the bowl comes from the pool of level 2. A mark is the cook's own
 * word, like everything in `match`.
 */
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { z } from "zod";
import { dishName } from "./dishes.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { INGREDIENT_KINDS, kindsIn, OBJECT_CLASS, type ObjectSpec } from "./objects.js";
import { seedOf } from "./seed.js";
import { cellOf } from "./cells.js";
import {
  contentsCount,
  contributorsOf,
  drawPool,
  featureAt,
  GRANT_POOL,
  payingPools,
  poolLeft,
} from "./puzzles.js";

export const HEARTH_TYPE = `${GAME_SLUG}-hearth`;
/** How many things to eat light a hearth. */
export const HEARTH_NEEDS = 3;
/** How many bowls a hearth has in it, and so how many may give. */
const HEARTH_MEALS = 6;
/** A full pot from this many cooks or more is a feast. */
export const FEAST_COOKS = 3;

export function hearthAt(cell: string): boolean {
  return featureAt(cell) === "hearth";
}

/** A cell's hearth for a week (`weekOf`): the fire goes out and the pot is scraped each week. */
export function hearthUnique(cell: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:hearth:${cell}:${week}`);
}

/** The level in `match.levels` a cook marks the things they put in a pot with. */
export const COOK_LEVEL = "cook";
/** The pool of bowls cooked alone, level 1; the bowls cooked together are the common pool's. */
export const SOLO_POOL = "solo";

/**
 * A cook's mark: a number of their own, the same on everything they put in a pot. 48 bits, so two
 * cooks at one pot all but never share one (shared, their pot would read as cooked alone).
 */
export function cookMark(did: string): number {
  return seedOf(`cook:${did}`) * 0x10000 + (seedOf(`cook2:${did}`) & 0xffff);
}

/** A thing to put in a pot, marked as this cook's. */
export function markedByCook<T extends { match?: OpaqueItem["match"] }>(item: T, did: string): T {
  const match = item.match ?? {};
  return { ...item, match: { ...match, levels: { ...match.levels, [COOK_LEVEL]: cookMark(did) } } };
}

const POT_LIT = { ">=": [{ count: [{ var: "contents" }] }, HEARTH_NEEDS] };
const ONE_MARK = {
  "==": [{ max: [{ var: "contents" }, COOK_LEVEL] }, { min: [{ var: "contents" }, COOK_LEVEL] }],
};
const ALL_MARKED = {
  "==": [{ count: [{ var: "contents" }, COOK_LEVEL] }, { count: [{ var: "contents" }] }],
};
/** Cooked alone: one cook's mark on everything in the pot. */
const ALONE = { and: [ONE_MARK, ALL_MARKED] };

/**
 * Anyone may put something to eat in the pot, as many as there are bowls; once it holds three,
 * whoever did may collect one bowl: from the level 1 pool when one cook's marks are all that is
 * in the pot, from the level 2 pool otherwise. Each pool pays an account once; a cook who took a
 * level 1 bowl and comes back after someone joined is held to one bowl by the game.
 */
export function hearthPolicy(): Policy {
  return {
    type: HEARTH_TYPE,
    ops: {
      contribute: { role: "public" },
      collect: { role: "contributor" },
      list: { role: "public" },
    },
    accept: { class: [OBJECT_CLASS], tags: { kind: INGREDIENT_KINDS }, capacity: HEARTH_MEALS },
    maxContributors: HEARTH_MEALS,
    grant: [
      { op: "collect", from: GRANT_POOL, count: 1, when: { and: [POT_LIT, { "!": [ALONE] }] } },
      { op: "collect", from: SOLO_POOL, count: 1, when: { and: [POT_LIT, ALONE] } },
    ],
  };
}

/**
 * The bowls a week's hearth is placed with, with stable ids so a retried placement mints the same:
 * a level 2 bowl for each cook who may give, and one level 1 bowl, since only the first cook can
 * ever have the pot to themselves.
 */
export function hearthMeals(
  cell: string,
  week: number,
): { together: ObjectSpec[]; solo: ObjectSpec[] } {
  const bowls = (slot: string, count: number, level: number) =>
    drawPool(`meals:${cell}:${week}`, cell, slot, count, ["stew"]).map((m) => ({ ...m, level }));
  return { together: bowls(`meal:${week}`, HEARTH_MEALS, 2), solo: bowls(`solo:${week}`, 1, 1) };
}

/**
 * Whether a hearth's summary, as discovery and the map list it, says the pot holds enough to be
 * lit: the server puts the count of things in it on the summary.
 */
export function summaryIsLit(summary: Record<string, unknown> | undefined): boolean {
  const n = summary?.count;
  return typeof n === "number" && n >= HEARTH_NEEDS;
}

/** A hearth is lit once the pot holds enough. */
export function hearthIsLit(hearth: Pick<Room, "state">): boolean {
  return contentsCount(hearth) >= HEARTH_NEEDS;
}

/** A feast: the pot full, from three cooks or more. */
export function hearthIsFeast(hearth: Pick<Room, "state">): boolean {
  return contentsCount(hearth) >= HEARTH_MEALS && contributorsOf(hearth).length >= FEAST_COOKS;
}

export type HearthStage = "cold" | "filling" | "ready" | "feast" | "drained";

/** Where a hearth stands: cold, filling, ready to ladle, a feast, or drained of bowls. */
export function stageOf(hearth: Pick<Room, "state" | "policy">): HearthStage {
  const n = contentsCount(hearth);
  if (n === 0) return "cold";
  if (n < HEARTH_NEEDS) return "filling";
  // Drained when no pool the rules would pay from now has a bowl left.
  if (payingPools(hearth).every((pool) => poolLeft(hearth, pool) === 0)) return "drained";
  return hearthIsFeast(hearth) ? "feast" : "ready";
}

type Text = (n: number, dish: string) => string;
const HEARTH_TEXT: Record<HearthStage, Text> = {
  cold: () => "A stone hearth stands here, cold. Three things to eat would light it.",
  filling: (n) => `A stone hearth stands here; ${n} of ${HEARTH_NEEDS} things are in the pot.`,
  ready: (_, dish) => `The hearth is lit. There is ${dish} for whoever put something in.`,
  feast: (_, dish) => `The hearth roars under a full pot: a feast of ${dish} for all who gave.`,
  drained: () => "The hearth is lit, but the bowls are all gone.",
};
const POT_TEXT: Record<HearthStage, Text> = {
  cold: () => "A pot hangs over the fire, empty. Three things to eat would make a soup.",
  filling: (n) => `A pot hangs over the fire with ${n} of ${HEARTH_NEEDS} things in it.`,
  ready: (_, dish) =>
    `The pot over the fire is ready. There is ${dish} for whoever put something in.`,
  feast: (_, dish) =>
    `The pot over the fire is full to the brim: a feast of ${dish} for all who gave.`,
  drained: () => "The pot over the fire is scraped clean; the soup has all gone.",
};

type Hearth = Pick<Room, "state" | "location" | "policy">;

/** What the scene says about a stone hearth of the cell's own, naming its dish. */
export function hearthText(hearth: Hearth): string {
  return HEARTH_TEXT[stageOf(hearth)](contentsCount(hearth), dishName(cellOf(hearth.location)));
}

/** What the scene says about the pot hung over a watchfire: the same hearth, by another name. */
export function potText(hearth: Hearth): string {
  return POT_TEXT[stageOf(hearth)](contentsCount(hearth), dishName(cellOf(hearth.location)));
}

/** A page of a cookbook: a bowl ladled, what the pot held, and who else had given. */
export const recipeSchema = z.object({
  /** "Long Lane soup". */
  dish: z.string(),
  cell: z.string(),
  /** The kinds in the pot when the bowl was ladled, sorted. */
  ingredients: z.array(z.string()),
  /** The other givers the cook knew by name. */
  cooks: z.array(z.string()),
  /** The other givers the cook did not know. */
  strangers: z.number().int().nonnegative(),
  /** The cell's own day. */
  day: z.string(),
});
export type Recipe = z.infer<typeof recipeSchema>;

/** How many pages a cookbook keeps: the newest, since a book is written whole. */
export const COOKBOOK_PAGES = 200;

/** Whether a stored value is a page of a cookbook, as `recipeOf` writes one. */
export function isRecipe(value: unknown): value is Recipe {
  return recipeSchema.safeParse(value).success;
}

/** What a cook writes in their book on ladling: the pot as it stood, and who else gave. */
export function recipeOf(
  hearth: Pick<Room, "state">,
  cell: string,
  did: string,
  day: string,
  nameOf: (did: string) => string | undefined,
): Recipe {
  const ingredients = kindsIn(hearth).sort();
  const others = contributorsOf(hearth).filter((d) => d !== did);
  return { dish: dishName(cell), cell, ingredients, ...companyOf(others, nameOf), day };
}

/** Some accounts as company: by name where known, the rest counted. */
export function companyOf(
  dids: readonly string[],
  nameOf: (did: string) => string | undefined,
): { cooks: string[]; strangers: number } {
  const cooks = dids.map(nameOf).filter((n): n is string => n !== undefined);
  return { cooks, strangers: dids.length - cooks.length };
}

/** Whether a page was written at a feast: the pot full, from three cooks counting the writer. */
export function recipeIsFeast(r: Pick<Recipe, "ingredients" | "cooks" | "strangers">): boolean {
  return r.ingredients.length >= HEARTH_MEALS && r.cooks.length + r.strangers + 1 >= FEAST_COOKS;
}
