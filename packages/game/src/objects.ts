/**
 * The things a player can pick up. An object is a signed Beacon item: its `birth` is what never
 * changes (its kind and where it was made), its `match` is what room policies read. Which objects
 * lie in a cell when it is first placed comes from the cell's seed, so every client agrees.
 */
import { dishName } from "./dishes.js";
import { objectUnique, starterUnique } from "./ids.js";
import { biomeOf, BIOMES, type Biome } from "./naming.js";
import { rng, seedOf, type Rng } from "./seed.js";

export const OBJECT_CLASS = "object";

export interface ObjectKind {
  /** The name as it reads in a sentence: "a brass lantern". */
  name: string;
  /** What `look` says. */
  description: string;
  /** How heavy it feels, 1 to 5. Nothing enforces it yet; it reads in the pack. */
  weight: number;
  /** How often it turns up lying around, relative to the others. 0 is never. */
  rarity: number;
  /** One character for a list. */
  glyph: string;
  /** Something to eat, raw: the hearth takes it. The dog eats it too. */
  ingredient?: true;
  /** Something to eat, cooked: the dog eats it. */
  food?: true;
  /** Where it grows: foraging there finds it more often. */
  biomes?: readonly Biome[];
  /** Where to look for it, in words: "mushrooms in woods and on moors". */
  forage?: string;
  /** A name that depends on where the thing was made, when it has one. */
  named?: (origin: string) => string;
  /** The word a player types for it, when not its kind: a bowl of soup is "soup". */
  word?: string;
  /** Three short lines of a picture, for the pack. */
  art: readonly [string, string, string];
}

export const OBJECTS = {
  lantern: {
    name: "a brass lantern",
    description: "A brass lantern, dented, with a stub of candle in it. It has been carried far.",
    weight: 2,
    rarity: 0,
    glyph: "⚲",
    art: ["  _n_  ", " |(o)| ", "  '-'  "],
  },
  stone: {
    name: "a smooth stone",
    description: "A gray stone, worn smooth by water. It fits the hand exactly.",
    weight: 1,
    rarity: 6,
    glyph: "●",
    art: ["       ", " .-==-.", " '-..-'"],
  },
  feather: {
    name: "a gull feather",
    description: "A long gray feather. Something about it suggests it was left on purpose.",
    weight: 1,
    rarity: 4,
    glyph: "ʃ",
    art: ["    ,/ ", "  ,/   ", " /     "],
  },
  bottle: {
    name: "a green bottle",
    description: "A green glass bottle, empty, with a cork. A note could go in it.",
    weight: 2,
    rarity: 3,
    glyph: "ȣ",
    art: ["  [=]  ", "  | |  ", "  |_|  "],
  },
  coin: {
    name: "an old coin",
    description: "A coin too worn to read. Someone dropped it a long time ago.",
    weight: 1,
    rarity: 3,
    glyph: "¤",
    art: ["  .--. ", " ( ¤ ) ", "  '--' "],
  },
  key: {
    name: "an iron key",
    description: "A heavy iron key with a worn bow. It must open something.",
    weight: 2,
    rarity: 0, // only near a door
    glyph: "⚿",
    art: ["  .-.  ", "  (o)==", "  '-'  "],
  },
  medal: {
    name: "a tarnished medal",
    description: "A medal on a faded ribbon. The inscription is in a language you half know.",
    weight: 1,
    rarity: 0,
    glyph: "✪",
    art: ["  \\ /  ", "  (*)  ", "   v   "],
  },
  marble: {
    name: "a glass marble",
    description: "A marble with a twist of blue in it. Held to the light it looks like weather.",
    weight: 1,
    rarity: 0,
    glyph: "◉",
    art: ["       ", "  (◉)  ", "       "],
  },
  mushroom: {
    name: "a brown mushroom",
    description:
      "A fat brown mushroom with a cap like a bun. It smells of wet leaves and would go well in a pot.",
    weight: 1,
    rarity: 2,
    ingredient: true,
    biomes: ["woods", "moor"],
    forage: "mushrooms in woods and on moors",
    glyph: "ϙ",
    art: [" .---. ", "(_____)", "  | |  "],
  },
  berries: {
    name: "a handful of berries",
    description: "Dark berries, a little past their best, staining the hand that holds them.",
    weight: 1,
    rarity: 2,
    ingredient: true,
    biomes: ["hills", "woods"],
    forage: "berries on hills and in woods",
    glyph: "∴",
    art: ["  o o  ", " o o o ", "   Y   "],
  },
  herb: {
    name: "a sprig of wild herb",
    description:
      "A sprig of something sharp and green that grows in cracks and verges. Rub it and the smell stays.",
    weight: 1,
    rarity: 2,
    ingredient: true,
    biomes: ["town", "marsh"],
    forage: "herbs in town and in marsh",
    glyph: "ψ",
    art: ["  .|.  ", " .)|(. ", "   |   "],
  },
  fish: {
    name: "a small fish",
    description:
      "A small silver fish, stiff and cold, eye still bright. Somebody caught it; somebody dropped it.",
    weight: 1,
    rarity: 2,
    ingredient: true,
    biomes: ["shore", "marsh"],
    forage: "fish by the shore and in marsh",
    glyph: "∝",
    art: ["  ___  ", " <_o_>~", "       "],
  },
  rod: {
    name: "a fishing rod",
    description:
      "A hazel rod with a line wound round it and a hook stuck in the cork of the grip. It wants water: the shore, or a marsh.",
    weight: 2,
    rarity: 0, // the peddler's alone: a new kind that lay about would change what every seed scatters
    glyph: "⟋",
    art: ["     / ", "    /~ ", "   /   "],
  },
  stew: {
    name: "a bowl of soup",
    description:
      "A bowl of soup, thick and steaming, with whatever went into the pot where it was ladled. It is still warm.",
    weight: 1,
    rarity: 0, // only from a hearth
    food: true,
    named: (origin) => `a bowl of ${dishName(origin)}`,
    word: "soup",
    glyph: "∪",
    art: [" ~ ~ ~ ", "(_____)", " '---' "],
  },
} as const satisfies Record<string, ObjectKind>;

export type ObjectKindName = keyof typeof OBJECTS;

export const OBJECT_KINDS = Object.keys(OBJECTS) as ObjectKindName[];
/** The table by kind, for reading the optional fields. */
const KIND: Record<ObjectKindName, ObjectKind> = OBJECTS;

/** What a pool or a scatter is made from: an id, a kind and, for a bowl, its level. */
export interface ObjectSpec {
  unique: string;
  kind: ObjectKindName;
  level?: number;
}

/** The signed, unchanging part of an object. What it is called comes from the table, never from here. */
export interface ObjectBirth extends Record<string, unknown> {
  kind: ObjectKindName;
  /** The cell it was made in. */
  origin: string;
  /** A bowl's soup level (`soupLevelOf`); nothing else carries one. */
  level?: number;
}

/** What a room's `accept` rule and formulas read. Unsigned, so never trusted for fairness. */
export function objectMatch(kind: ObjectKindName) {
  return { class: OBJECT_CLASS, tags: { kind: [kind] }, levels: { weight: OBJECTS[kind].weight } };
}

export function objectBirth(kind: ObjectKindName, origin: string, level?: number): ObjectBirth {
  return level === undefined ? { kind, origin } : { kind, origin, level };
}

/** The best a soup can be (`doc/lore.md`): 1 cooked alone, 2 cooked together, 3 to 5 won. */
export const SOUP_LEVEL_MAX = 5;

/** The level a bowl's birth states, 1 to 5; none for a bowl from before soups had levels. */
export function statedSoupLevel(item: { birth: Record<string, unknown> }): number | undefined {
  const level = item.birth.level;
  return objectKindOf(item.birth) === "stew" &&
    typeof level === "number" &&
    Number.isInteger(level) &&
    level >= 1
    ? Math.min(level, SOUP_LEVEL_MAX)
    : undefined;
}

/** A bowl's soup level: what it states, and 1 for a bowl from before levels. Nothing else has one. */
export function soupLevelOf(item: { birth: Record<string, unknown> }): number | undefined {
  return objectKindOf(item.birth) === "stew" ? (statedSoupLevel(item) ?? 1) : undefined;
}

/** What to call an item: the table's name for its kind, so a minter's text is never shown. */
export function objectName(item: { birth: Record<string, unknown> }): string {
  const kind = objectKindOf(item.birth);
  if (!kind) return "something";
  const { named } = KIND[kind];
  const origin = item.birth.origin;
  const name = named && typeof origin === "string" ? named(origin) : OBJECTS[kind].name;
  return kind === "stew" ? `${name} (level ${soupLevelOf(item)})` : name;
}

/** The word a player types for a kind: "soup" for a bowl, else the kind itself. */
export function kindWord(kind: ObjectKindName): string {
  return KIND[kind].word ?? kind;
}

/** The word a player types for an item, or "something" for one not ours. */
export function wordOf(item: { birth: Record<string, unknown> }): string {
  const kind = objectKindOf(item.birth);
  return kind ? kindWord(kind) : "something";
}

/** The words a player types for some items that are objects of ours, in order. */
export function wordsOf(items: readonly { birth: Record<string, unknown> }[]): string[] {
  return kindsOf(items).map(kindWord);
}

/** The name of a kind by itself, "a brown mushroom", or "something" for a kind not ours. */
export function kindName(kind: string): string {
  return objectKindOf({ kind }) ? OBJECTS[kind as ObjectKindName].name : "something";
}

/** What `look <thing>` says: the table's prose and where the thing was made. */
export function describeObject(item: { birth: Record<string, unknown> }): string {
  const kind = objectKindOf(item.birth);
  const where =
    typeof item.birth.origin === "string" ? ` It was made at ${item.birth.origin}.` : "";
  return kind ? `${OBJECTS[kind].description}${where}` : "You can't make it out.";
}

/** A list under a key of a room's state, or nothing. */
export function listIn<T>(state: Record<string, unknown>, key: string): T[] {
  const value = state[key];
  return Array.isArray(value) ? (value as T[]) : [];
}

/** The objects of ours a room holds, in order; anything else in it is ignored. */
export function objectsIn<T extends { birth: Record<string, unknown> }>(room: {
  state: Record<string, unknown>;
}): T[] {
  return listIn<T>(room.state, "contents").filter((item) => objectKindOf(item.birth) !== undefined);
}

/** The kinds of some items that are objects of ours, in order. */
export function kindsOf(items: readonly { birth: Record<string, unknown> }[]): ObjectKindName[] {
  return items
    .map((item) => objectKindOf(item.birth))
    .filter((kind): kind is ObjectKindName => kind !== undefined);
}

/** The kinds of the objects a room holds, in order. */
export function kindsIn(room: { state: Record<string, unknown> }): ObjectKindName[] {
  return kindsOf(objectsIn(room));
}

/** What every account starts with: a lantern, with one fixed id per account. */
export function starterObject(
  did: string,
  homeCell: string,
): { unique: string; kind: ObjectKindName; origin: string } {
  return { unique: starterUnique(did), kind: "lantern", origin: homeCell };
}

/** The kind of an item, when it is one of ours. */
export function objectKindOf(birth: Record<string, unknown>): ObjectKindName | undefined {
  const kind = birth.kind;
  return typeof kind === "string" && kind in OBJECTS ? (kind as ObjectKindName) : undefined;
}

/** How many objects at most a cell starts with. */
const SCATTER_MAX = 2;
/** The chance a cell starts with anything at all. */
const SCATTER_CHANCE = 0.35;
/** What the hearth takes. */
export const INGREDIENT_KINDS = OBJECT_KINDS.filter((k) => KIND[k].ingredient);

/** Where things to eat are found, for a hint: "mushrooms in woods and on moors; berries ...". */
export const FORAGE_TEXT = INGREDIENT_KINDS.map((k) => KIND[k].forage)
  .filter((t): t is string => t !== undefined)
  .join("; ");

/** Whether a pack, or any list, holds a thing of a kind. */
export function holds(items: readonly { birth: Record<string, unknown> }[], kind: ObjectKindName) {
  return items.some((item) => objectKindOf(item.birth) === kind);
}

/** Whether a thing is something to eat, raw. */
export function isIngredient(item: { birth: Record<string, unknown> }): boolean {
  const kind = objectKindOf(item.birth);
  return kind !== undefined && KIND[kind].ingredient === true;
}

/** What the dog eats: anything raw, and anything cooked. */
export const FOOD_KINDS = OBJECT_KINDS.filter((k) => KIND[k].ingredient || KIND[k].food);

export function isFood(item: { birth: Record<string, unknown> }): boolean {
  const kind = objectKindOf(item.birth);
  return kind !== undefined && FOOD_KINDS.includes(kind);
}

/** How much likelier a thing is where it grows. */
const HOME_BIOME_WEIGHT = 4;

/** Kinds repeated by rarity, and by more where they grow, so one pick is a weighted draw. */
const WEIGHTED_BY_BIOME = new Map(
  BIOMES.map((biome) => [
    biome,
    OBJECT_KINDS.flatMap((k) => {
      const kind = KIND[k];
      const weight = kind.rarity * (kind.biomes?.includes(biome) ? HOME_BIOME_WEIGHT : 1);
      return Array<ObjectKindName>(weight).fill(k);
    }),
  ]),
);

/** One kind, drawn by rarity and by what grows in a biome. */
export function pickKind(r: Rng, biome: Biome): ObjectKindName {
  return r.pick(WEIGHTED_BY_BIOME.get(biome) ?? []);
}

/**
 * What lies in a cell when it is first placed: zero to two objects, with stable ids per slot so a
 * placement that is retried mints the same items.
 */
export function scatteredObjects(cell: string): { unique: string; kind: ObjectKindName }[] {
  const r = rng(seedOf(`scatter:${cell}`));
  const out: { unique: string; kind: ObjectKindName }[] = [];
  if (!r.chance(SCATTER_CHANCE)) return out;
  const count = 1 + r.int(SCATTER_MAX);
  const biome = biomeOf(cell);
  for (let slot = 0; slot < count; slot++) {
    out.push({ unique: objectUnique(cell, slot), kind: pickKind(r, biome) });
  }
  return out;
}

const ARTICLES = new Set(["the", "a", "an"]);

/** The words a player typed that can name something: lower case, no articles. */
function typedWords(text: string): string[] {
  return (
    text
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w && !ARTICLES.has(w))
      // spelled the British way, as names once were: "grey" finds the gray cat
      .map((w) => (w === "grey" ? "gray" : w))
  );
}

/** The words of a name: "a bowl of Long Lane soup (level 2)" is bowl, of, long, lane, soup... */
function nameWords(name: string): string[] {
  return name.toLowerCase().split(/[\s()]+/);
}

/**
 * Whether what the player typed names a thing: its kind ("lantern"), or any word of its name
 * ("brass", "the brass lantern"). Articles count for nothing.
 */
export function nameMatches(text: string, kind: string, name: string): boolean {
  const want = typedWords(text);
  const words = [kind, ...nameWords(name)];
  return want.some((w) => words.includes(w));
}

/**
 * Pick an object by what the player typed: a kind ("lantern"), a word of its name ("brass"), and
 * for a soup, where it was made and its level: "Long Lane soup", "soup 3", "level 3 soup". The
 * one that fits the most words typed wins, then, of soups, the lowest level, so a plain "soup"
 * never gives away the one that would make a stand. An item's own id picks it outright, as the
 * pack screen does.
 */
export function findObject<T extends { birth: Record<string, unknown>; unique?: string }>(
  items: readonly T[],
  text: string,
): T | undefined {
  const ours = items.flatMap((item) => {
    const kind = objectKindOf(item.birth);
    return kind ? [{ item, kind }] : [];
  });
  const id = text.trim();
  const byId = ours.find(({ item }) => item.unique === id);
  if (byId) return byId.item;
  // A number typed is a soup's level, and only a soup's: "take 1 apple" is still the apple.
  const typed = typedWords(text);
  const digits = typed.find((w) => /^\d+$/.test(w));
  const level = digits === undefined ? undefined : Number(digits);
  const named = typed.filter((w) => w !== digits && w !== "level");
  if (named.length === 0 && level === undefined) return undefined;
  const fitting = ours.flatMap(({ item, kind }) => {
    const soup = soupLevelOf(item);
    if (level !== undefined && soup !== undefined && soup !== level) return [];
    const words = new Set([kind, kindWord(kind), ...nameWords(objectName(item))]);
    const fits = named.filter((w) => words.has(w)).length;
    // some word must fit; a level alone names only a soup
    if (named.length ? fits === 0 : soup === undefined) return [];
    return [{ item, fits, level: soup ?? Infinity }];
  });
  // the most words that fit; then, between soups, the lowest level; else the first
  return fitting.sort((a, b) => b.fits - a.fits || a.level - b.level)[0]?.item;
}
