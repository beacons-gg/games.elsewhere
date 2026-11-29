/**
 * Cities, for the doors' city picker: the GeoNames `cities15000` list (CC BY 4.0, https://www.geonames.org),
 * built by Watchfire's `scripts/build-cities.ts` and copied here as `data/cities.json`. The 2 MB
 * list loads once, on first use; the search index is built when someone first searches.
 */
import { distanceMeters } from "@beaconsgg/geo";
import type { GeocodeResult, LatLng } from "@beaconsgg/protocol-types";
import { cellCenter, compassPoint, type Compass } from "@elsewhere/game";

export interface City extends LatLng {
  name: string;
  /** "Edinburgh, Scotland, United Kingdom": what `searchCities` takes back to find this one. */
  label: string;
  countryCode: string;
  population: number;
}

interface CityData {
  countries: Record<string, string>;
  cities: [string, string, string, string, number, number, number][];
}
type Row = CityData["cities"][number];

interface Indexed {
  row: Row;
  /** Folded names to match against. */
  keys: string[];
  /** Folded "admin1 country countryCode". */
  where: string;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The fewest letters a name is searched by prefix with; fewer match only a whole name. */
export const CITY_QUERY_MIN = 2;

let data: Promise<CityData> | null = null;
let index: Indexed[] | null = null;

const load = () =>
  (data ??= import("../data/cities.json", { with: { type: "json" } }).then(
    (m) => (m as unknown as { default: CityData }).default,
  ));

function cityOf(d: CityData, [name, , admin1, cc, lat, lng, population]: Row): City {
  const country = d.countries[cc] ?? cc;
  const label = [name, admin1 && admin1 !== name ? admin1 : "", country].filter(Boolean).join(", ");
  return { name, label, countryCode: cc, lat, lng, population };
}

async function searchIndex(): Promise<Indexed[]> {
  const d = await load();
  return (index ??= d.cities.map((row) => {
    const [name, ascii, admin1, cc] = row;
    return {
      row,
      keys: [fold(name), ...(ascii ? [fold(ascii)] : [])],
      where: fold(`${admin1} ${d.countries[cc] ?? cc} ${cc}`),
    };
  }));
}

/** Load the list and build its index ahead of the first search, so that one is not slow. */
export function warmCities(): void {
  void searchIndex().catch(() => undefined);
}

/**
 * Find cities for what a player typed: "edinburgh", "portland, oregon", "sao paulo". Exact
 * names first, then prefixes of two letters or more, then substrings of three or more; bigger
 * cities first within each.
 */
export async function searchCities(
  query: string,
  limit = 6,
  /** Only names that begin as typed, not ones that merely hold it: for a pick that is kept. */
  prefixOnly = false,
): Promise<City[]> {
  const [namePart = "", ...rest] = query.split(",");
  const q = fold(namePart);
  const where = fold(rest.join(" "));
  if (!q) return [];
  const d = await load();
  const all = await searchIndex();
  const scored: { c: Indexed; score: number }[] = [];
  for (const c of all) {
    if (where && !c.where.includes(where)) continue;
    let score = 0;
    for (const k of c.keys) {
      if (k === q) score = Math.max(score, 3);
      else if (q.length >= CITY_QUERY_MIN && k.startsWith(q)) score = Math.max(score, 2);
      else if (!prefixOnly && q.length >= 3 && k.includes(q)) score = Math.max(score, 1);
    }
    if (score > 0) scored.push({ c, score });
  }
  // The list is sorted by population, so a stable sort by score keeps big cities first.
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => cityOf(d, s.c.row));
}

/** The city whose heart lies nearest a point, and how far off that is. */
export async function nearestCity(at: LatLng): Promise<{ city: City; meters: number } | null> {
  const d = await load();
  let best: { row: Row; meters: number } | undefined;
  for (const row of d.cities) {
    const meters = distanceMeters(at, { lat: row[4], lng: row[5] });
    if (!best || meters < best.meters) best = { row, meters };
  }
  return best ? { city: cityOf(d, best.row), meters: best.meters } : null;
}

/**
 * The servers' reverse-geocoded name for where a cell is: "Pearl District, Portland, Oregon,
 * United States", each part where the provider has one, a part said once. Without the
 * neighborhood it reads as a door's city does. Whoever shows it shows its credit too.
 */
export function placeName(
  where: Pick<GeocodeResult, "neighborhood" | "city" | "state" | "country">,
  withNeighborhood = true,
): string {
  const parts = [
    withNeighborhood ? where.neighborhood : "",
    where.city,
    where.state,
    where.country,
  ];
  return [...new Set(parts.filter((p): p is string => !!p))].join(", ");
}

/** Within this of a city's heart, a place is near it; further off, how far and which way. */
export const NEAR_CITY_M = 10_000;

/** Where in the world a cell is: a city the servers name, near a known one, or off from it. */
export type Located =
  { named: string } | { near: City } | { from: City; meters: number; direction: Compass };

/**
 * Where in the world a cell is, the way a door names a city: by the servers' reverse geocoding
 * when it names a city there, else by the nearest city of the list.
 */
export async function locate(cell: string, where: GeocodeResult | null): Promise<Located> {
  if (where?.city) return { named: placeName(where, false) };
  const at = cellCenter(cell);
  const nearest = await nearestCity(at);
  if (!nearest) throw new Error("the list of cities is empty");
  const { city, meters } = nearest;
  return meters < NEAR_CITY_M
    ? { near: city }
    : { from: city, meters, direction: compassPoint(city, at) };
}
