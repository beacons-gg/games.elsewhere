/**
 * Dishes. Every hearth's stew has a name of its own, from the world's own name for its cell and
 * the lie of the land there: "Long Lane soup", "Narrow Stand stew", "Bright Fen hotpot". The
 * world's name is the generated one, never the map's, so a bowl can be named for where it was
 * ladled from its birth alone, the same wherever it is looked at. What went into it, and who
 * else gave, is the cook's to remember: a recipe in their cookbook, written when they ladle (see
 * `recipeOf`).
 */
import { describeCell, type Biome } from "./naming.js";

/** What the land makes of a pot: a chowder by the shore, a broth in the hills. */
export const DISH_BY_BIOME: Record<Biome, string> = {
  town: "soup",
  woods: "stew",
  shore: "chowder",
  hills: "broth",
  moor: "pottage",
  marsh: "hotpot",
};

/** The dish of a cell's hearth: "Long Lane soup". */
export function dishName(cell: string): string {
  const { name, biome } = describeCell(cell);
  return `${name.replace(/^the /i, "")} ${DISH_BY_BIOME[biome]}`;
}
