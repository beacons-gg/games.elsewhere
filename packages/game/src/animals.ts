/**
 * The animals: NPCs the DM sends wherever players are (`doc/lore.md`). Six to each area a player
 * is in, about 5 km across; the same six all week; starting a short walk from the player,
 * wandering, and drifting back toward the nearest player when they stray from them. Only the DM moves them: it reports each as a scout, as it does its characters,
 * and a session shows one only when the DM's account reported it.
 *
 * Which animals an area has, and where one starts and steps, come from the seed, the week and
 * where it is now, so a DM that restarts picks up each animal where the server last saw it.
 */
import { coarsen } from "@beaconsgg/geo";
import type { NpcKind } from "./npcs.js";
import {
  cellOf,
  cellCenter,
  exits,
  offsetCell,
  step,
  DIRECTIONS,
  type Direction,
} from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { biomeOf, type Biome } from "./naming.js";
import { FOOD_KINDS } from "./objects.js";
import { cellsApart, closest } from "./orientation.js";
import { rng, seedOf } from "./seed.js";

/** An animal: a character of a kind, the land it is at home in, and how it thanks a feeder. */
export interface AnimalKind extends NpcKind {
  biomes: readonly Biome[];
  /** Said once it has eaten what a player gave it, one picked per feeding. */
  thanks: readonly string[];
}

export const ANIMALS = {
  cat: {
    name: "a gray cat",
    description:
      "A gray cat with one torn ear and a very good opinion of itself. It is on its way somewhere, and has been for years.",
    passing: "A gray cat strolls past with its tail in the air.",
    here: "A gray cat sits here, washing a paw.",
    lines: [
      "The cat looks at you, slowly closes its eyes, and opens them again.",
      "The cat winds once round your ankles and walks off as if it had not.",
      "The cat watches something you cannot see.",
    ],
    rumor: "The cat stares {where}, very still, then looks back at you.",
    thanks: [
      "The cat eats with great dignity, then washes its whiskers at you.",
      "The cat finishes, looks at you a long moment, and purrs once.",
    ],
    eats: FOOD_KINDS,
    biomes: ["town", "marsh"],
  },
  squirrel: {
    name: "a red squirrel",
    description:
      "A red squirrel with a tail bigger than the rest of it. It hides things, forgets them, and hides more.",
    passing: "A red squirrel races past in fits and starts.",
    here: "A red squirrel is here, turning something over in its paws.",
    lines: [
      "The squirrel chatters at you, offended by something.",
      "The squirrel buries nothing in particular and pats the ground flat.",
      "The squirrel freezes, decides you are harmless, and carries on.",
    ],
    rumor: "The squirrel darts a few feet {where}, stops, and looks back.",
    thanks: [
      "The squirrel stuffs its cheeks, chatters something grateful, and bobs its head.",
      "The squirrel eats in tiny, furious bites and looks much happier.",
    ],
    eats: FOOD_KINDS,
    biomes: ["woods", "hills"],
  },
  gull: {
    name: "a gull",
    description:
      "A big gull with a yellow eye and no manners. It has seen every kind of food and wants all of it.",
    passing: "A gull lands, looks about, and flaps on.",
    here: "A gull stands here on one leg, watching your pack.",
    lines: [
      "The gull screams once, for no reason it will share.",
      "The gull sidles closer, as if you would not notice.",
      "The gull looks at the sky, then at you, then at the sky.",
    ],
    rumor: "The gull turns its head {where} and shrieks.",
    thanks: [
      "The gull gulps it down, screams once, and looks almost pleased.",
      "The gull eats, ruffles up, and stops eyeing your pack for a moment.",
    ],
    eats: FOOD_KINDS,
    biomes: ["shore", "marsh"],
  },
  rabbit: {
    name: "a brown rabbit",
    description:
      "A brown rabbit with a white tail and long ears, ready to be somewhere else. It is not as shy as it pretends.",
    passing: "A brown rabbit hops by and is gone.",
    here: "A brown rabbit sits up here, ears turning.",
    lines: [
      "The rabbit thumps the ground once and stays put.",
      "The rabbit nibbles at nothing and keeps one eye on you.",
      "The rabbit sits so still you nearly lose it against the ground.",
    ],
    rumor: "The rabbit's ears swing {where}, and stay there.",
    thanks: [
      "The rabbit eats quietly, ears flat, and lets you sit near.",
      "The rabbit nibbles it all, then thumps the ground once, softly.",
    ],
    eats: FOOD_KINDS,
    biomes: ["hills", "moor"],
  },
  crow: {
    name: "a crow",
    description:
      "A glossy black crow that walks rather than hops, as if it owned the place. It remembers faces.",
    passing: "A crow flies over, low, and says something about you.",
    here: "A crow is here, walking about as if it owned the place.",
    lines: [
      "The crow tilts its head and says a word you nearly understand.",
      "The crow picks up a pebble, considers it, and drops it at your feet.",
      "The crow looks at you as if it remembers you. It probably does.",
    ],
    rumor: "The crow hops {where}, caws, and hops back.",
    thanks: [
      "The crow eats, bows its head, and says a word that sounds like thanks.",
      "The crow finishes and looks at you as if it will remember this.",
    ],
    eats: FOOD_KINDS,
    biomes: ["moor", "town", "woods"],
  },
  heron: {
    name: "a gray heron",
    description:
      "A tall gray heron, patient as a post. It has stood in the same spot for an hour and will stand another.",
    passing: "A gray heron flaps slowly over, legs trailing.",
    here: "A gray heron stands here, still as a post.",
    lines: [
      "The heron does not move. You are not sure it has seen you.",
      "The heron lifts one foot and puts it down again, very slowly.",
      "The heron looks at you down its long beak.",
    ],
    rumor: "The heron points its beak {where}, and keeps it there.",
    thanks: [
      "The heron takes it in one swift jab and nods, slowly.",
      "The heron swallows it whole and stands a little taller.",
    ],
    eats: FOOD_KINDS,
    biomes: ["marsh", "shore"],
  },
} as const satisfies Record<string, AnimalKind>;

export type AnimalName = keyof typeof ANIMALS;
export const ANIMAL_NAMES = Object.keys(ANIMALS) as AnimalName[];

/** The animals by name, any one of them: "a gray cat, a red squirrel ... or a gray heron". */
export const ANIMALS_TEXT = ANIMAL_NAMES.map((a) => ANIMALS[a].name)
  .join(", ")
  .replace(/, ([^,]*)$/, " or $1");

/** The areas animals are kept in: precision 5 cells, about 5 km across. */
export const ANIMAL_AREA_PRECISION = 5;
/**
 * How many animals an area with a player in it has. To tune in play: two was too few to come
 * upon, so players asked for more.
 */
export const ANIMALS_PER_AREA = 6;
/** How far from the nearest player an animal starts, in cells: a short walk to meet it. */
export const ANIMAL_START_CELLS = { min: 4, max: 10 };
/** How far from its area's center an animal strays before it turns back, in cells. */
const ANIMAL_RANGE_CELLS = 24;
/** How far from the nearest player an animal wanders before it mostly heads back their way. */
export const ANIMAL_ROAM_CELLS = 8;
/** How often an animal past its roam heads toward the player rather than wandering on. */
const HOMING_CHANCE = 0.7;

/** The area a cell is in, as animals are kept. */
export function animalArea(cell: string): string {
  return coarsen(cell, ANIMAL_AREA_PRECISION);
}

/** One of an area's animals for a week. */
export interface Animal {
  unique: string;
  kind: AnimalName;
  area: string;
}

/**
 * An animal's scout id: the DM's own, since a server lets one account report a scout id and no
 * other, so two DMs' animals in one area must not share one.
 */
export function animalUnique(dmDid: string, area: string, week: number, slot: number): string {
  return deterministicUlid(`${GAME_SLUG}:animal:${dmDid}:${area}:${week}:${slot}`);
}

/**
 * An area's animals for a week: the same `ANIMALS_PER_AREA` all week, of kinds at home in the land at the area's
 * center where there are any.
 */
export function animalsOf(dmDid: string, area: string, week: number): Animal[] {
  const center = cellOf(cellCenter(area));
  const biome = biomeOf(center);
  const local = ANIMAL_NAMES.filter((a) => (ANIMALS[a].biomes as readonly Biome[]).includes(biome));
  const kinds = local.length ? local : ANIMAL_NAMES;
  return Array.from({ length: ANIMALS_PER_AREA }, (_, slot) => ({
    unique: animalUnique(dmDid, area, week, slot),
    kind: rng(seedOf(`animal:${area}:${week}:${slot}`)).pick(kinds),
    area,
  }));
}

/** Where an animal first appears: a seeded way off from the player it is sent to. */
export function animalStart(unique: string, near: string): string {
  const r = rng(seedOf(`start:${unique}`));
  const distance =
    ANIMAL_START_CELLS.min + r.int(ANIMAL_START_CELLS.max - ANIMAL_START_CELLS.min + 1);
  const angle = r.next() * 2 * Math.PI;
  return offsetCell(
    near,
    Math.round(distance * Math.sin(angle)),
    Math.round(distance * Math.cos(angle)),
  );
}

const TURN: Record<Direction, [Direction, Direction, Direction]> = {
  // straight on, left, right
  north: ["north", "west", "east"],
  east: ["east", "north", "south"],
  south: ["south", "east", "west"],
  west: ["west", "south", "north"],
};

/** The way a step went, from one cell to its neighbor; none for a step that stayed. */
function heading(from: string, to: string): Direction | undefined {
  const around = exits(from);
  return DIRECTIONS.find((d) => around[d] === to);
}

/**
 * An animal's next cell: mostly straight on from the way it came, sometimes a turn, so it covers
 * ground; mostly toward `toward`, the nearest player, once it is more than `ANIMAL_ROAM_CELLS`
 * from them, so animals stay where they can be met; back toward its area's center once it has
 * strayed too far. `turn` numbers the steps, so each is seeded once.
 */
export function animalStep(
  animal: Pick<Animal, "unique" | "area">,
  from: string,
  cameFrom: string | undefined,
  turn: number,
  toward?: string,
): string {
  const r = rng(seedOf(`step:${animal.unique}:${turn}`));
  const around = Object.values(exits(from));
  const center = cellOf(cellCenter(animal.area));
  if (cellsApart(from, center) > ANIMAL_RANGE_CELLS) return closest(around, center);
  const far = toward !== undefined && cellsApart(from, toward) > ANIMAL_ROAM_CELLS;
  if (far && r.chance(HOMING_CHANCE)) return closest(around, toward);
  const was = cameFrom === undefined ? undefined : heading(cameFrom, from);
  const [ahead, left, right] = TURN[was ?? r.pick(DIRECTIONS)];
  const roll = r.next();
  return step(from, roll < 0.6 ? ahead : roll < 0.8 ? left : right);
}
