/**
 * What a cell is called and how it is described, generated from its seed. A real place, when one
 * is known, overrides the generated name and adds its description; nothing here depends on one.
 */
import { rng, seedOf, type Rng } from "./seed.js";

export const BIOMES = ["town", "woods", "shore", "hills", "moor", "marsh"] as const;
export type Biome = (typeof BIOMES)[number];

/** What a client knows about a real place that lies in a cell. All optional. */
export interface PlaceHint {
  name: string;
  category?: string;
  description?: string;
  descriptionCredit?: string;
}

export interface CellDescription {
  /** The room's name as shown in the scene pane. */
  name: string;
  /** One to three sentences. */
  description: string;
  /** Who the description is owed to, when it came from a place. Shown with the description. */
  credit?: string;
  biome: Biome;
  /** Where the name came from. */
  source: "place" | "generated";
}

const ADJECTIVES = [
  "Gray",
  "Quiet",
  "Broken",
  "Old",
  "Low",
  "Narrow",
  "Long",
  "Bright",
  "Hollow",
  "Still",
];
const NOUNS: Record<Biome, string[]> = {
  town: ["Crossing", "Yard", "Row", "Court", "Lane", "Square"],
  woods: ["Wood", "Thicket", "Grove", "Copse", "Stand"],
  shore: ["Strand", "Jetty", "Shallows", "Flats", "Point"],
  hills: ["Rise", "Ridge", "Knoll", "Brow", "Fell"],
  moor: ["Moor", "Heath", "Waste", "Reach"],
  marsh: ["Marsh", "Fen", "Sedge", "Bog"],
};
const OPENERS: Record<Biome, string[]> = {
  town: [
    "Buildings lean in on both sides.",
    "A street of shut doors and lit windows.",
    "Sidewalk, parked cars, a hum of traffic somewhere.",
  ],
  woods: [
    "Trees close over the path.",
    "Fir and alder, and the smell of wet bark.",
    "Light comes down in pieces here.",
  ],
  shore: [
    "Gulls argue over the water.",
    "The tide has left weed and rope on the stones.",
    "Salt wind. Pilings. A long gray horizon.",
  ],
  hills: [
    "The ground rises under you.",
    "Grass bends in a steady wind.",
    "From here you can see a long way.",
  ],
  moor: [
    "Open ground, and nothing to break the wind.",
    "Heather and stone to the edge of sight.",
    "The sky is most of what there is.",
  ],
  marsh: [
    "The ground gives under each step.",
    "Reeds, standing water, and small loud frogs.",
    "Mud sucks at your boots.",
  ],
};
const DETAILS = [
  "Someone has been here recently.",
  "A path leads off in every direction.",
  "It is quieter than it should be.",
  "Something small moves at the edge of sight.",
  "There is a smell of woodsmoke.",
  "A post leans here, its sign long gone.",
  "The light is doing strange things.",
  "You feel watched, pleasantly.",
];

/** The biome a cell falls in, from its seed. Later this can read real land cover. */
export function biomeOf(cell: string): Biome {
  return rng(seedOf(`biome:${cell}`)).pick(BIOMES);
}

function generatedName(r: Rng, biome: Biome): string {
  return `the ${r.pick(ADJECTIVES)} ${r.pick(NOUNS[biome])}`;
}

/** Describe a cell. Deterministic: the same cell and the same hint always give the same text. */
export function describeCell(cell: string, place?: PlaceHint): CellDescription {
  const r = rng(seedOf(`describe:${cell}`));
  const biome = place?.category ? biomeFromCategory(place.category) : biomeOf(cell);
  const opener = r.pick(OPENERS[biome]);
  const detail = r.chance(0.6) ? ` ${r.pick(DETAILS)}` : "";
  return {
    name: place?.name ?? generatedName(r, biome),
    description: place?.description ?? `${opener}${detail}`,
    ...(place?.descriptionCredit ? { credit: place.descriptionCredit } : {}),
    biome,
    source: place ? "place" : "generated",
  };
}

function biomeFromCategory(category: string): Biome {
  switch (category) {
    case "park":
    case "wildlife":
      return "woods";
    case "nature":
      return "hills";
    default:
      return "town";
  }
}
