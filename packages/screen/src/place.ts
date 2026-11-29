/**
 * Where in the world the player is, in words: the line said on starting, the `where` command,
 * and the line said on walking into another city or neighborhood. Names come from the servers'
 * reverse geocoding (OpenStreetMap's, credited on the arrival screen and in help), else from the
 * city list's nearest city.
 */
import type { GeocodeResult } from "@beaconsgg/protocol-types";
import { cellCenter, cellHour, weatherAt, type Weather } from "@elsewhere/game";
import { locate, placeName, type Here } from "@elsewhere/player";
import { formatDistance, type Units } from "./units.js";

/** The data's credits, shown where place names are: the arrival screen and help. */
export const PLACE_CREDITS =
  "Place names © OpenStreetMap contributors (ODbL), openstreetmap.org/copyright. Cities from GeoNames (CC BY 4.0).";

/** Geocoding providers whose data is OpenStreetMap's, credited by `PLACE_CREDITS`. */
const OSM_SOURCES: ReadonlySet<string> = new Set(["nominatim"]);

/** Whether a geocode's credit is already in the credits; any other shows its own beside it. */
export const creditedAlready = (where: Pick<GeocodeResult, "source">) =>
  OSM_SOURCES.has(where.source);

/** Said on arriving anywhere, through a door or at the start: "Portland, Oregon, United States". */
export const elsewhereText = (place: string) => `You are elsewhere: ${place}.`;

/** The place in words, as a door names a city: by name, near one, or how far from one. */
async function placeText(here: Here, units: Units): Promise<string> {
  const at = await locate(here.cell, here.where);
  if ("named" in at) return at.named;
  if ("near" in at) return `near ${at.near.label}`;
  return `${formatDistance(at.meters, units)} ${at.direction} of ${at.from.label}`;
}

/** Where the player starts, said the way a door's city is. */
export const startText = async (here: Here, units: Units) =>
  elsewhereText(await placeText(here, units));

const PART_OF_DAY: readonly [number, string][] = [
  [5, "night"],
  [8, "early morning"],
  [12, "morning"],
  [14, "midday"],
  [17, "afternoon"],
  [21, "evening"],
];

const WEATHER_TEXT: Record<Weather, string> = {
  clear: "the sky is clear",
  overcast: "overcast",
  rain: "raining",
  fog: "foggy",
};

/** "45.5265° N, 122.6826° W" */
function coordinates(cell: string): string {
  const { lat, lng } = cellCenter(cell);
  const ns = `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}`;
  return `${ns}, ${Math.abs(lng).toFixed(4)}° ${lng < 0 ? "W" : "E"}`;
}

/** The `where` command: the place with its neighborhood, the hour and the weather, the point. */
export async function whereText(here: Here, units: Units, nowMs: number): Promise<string[]> {
  const hour = cellHour(here.cell, nowMs);
  const part = PART_OF_DAY.find(([until]) => hour < until)?.[1] ?? "night";
  const weather = WEATHER_TEXT[weatherAt(here.cell, nowMs)];
  return [
    elsewhereText(here.where?.city ? placeName(here.where) : await placeText(here, units)),
    `It is ${part} here, and ${weather}. ${coordinates(here.cell)}, cell ${here.cell}.`,
  ];
}

type Named = Pick<GeocodeResult, "neighborhood" | "city" | "state" | "country">;

/**
 * Said on walking from one named place into another: "You come into Gresham.", "You come into
 * Vancouver, Washington.", "You come into Pearl District, Portland.", "You leave Portland behind."
 * The state and country are said only where they change. Nothing when a server could not say.
 */
export function crossingText(from: Named | null, to: Named | null): string | null {
  if (!from || !to) return null;
  if (to.city && to.city !== from.city) {
    const changed = (part: "state" | "country") =>
      to[part] !== from[part] ? (to[part] ?? "") : "";
    return `You come into ${placeName({ city: to.city, state: changed("state"), country: changed("country") }, false)}.`;
  }
  if (!to.city && from.city) return `You leave ${from.city} behind.`;
  if (to.city && to.neighborhood && to.neighborhood !== from.neighborhood) {
    return `You come into ${placeName({ neighborhood: to.neighborhood, city: to.city })}.`;
  }
  return null;
}
