/**
 * The world's grid. Every geohash cell at the game's precision is a room, and the four cells that
 * share an edge with it are its exits.
 */
import { cellBounds, decode, distanceMeters, encode } from "@beaconsgg/geo";
import type { LatLng } from "@beaconsgg/protocol-types";

/** The precision rooms are placed at. 7 is about 153 m by 153 m at the equator: a city block or two. */
export const CELL_PRECISION = 7;
/** The geohash alphabet. */
export const GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";
const CELL = new RegExp(`^[${GEOHASH_ALPHABET}]{${CELL_PRECISION}}$`);

/** Whether some text is a cell: a geohash of the cells' own precision. */
export function isCell(text: string): boolean {
  return CELL.test(text);
}

export const DIRECTIONS = ["north", "east", "south", "west"] as const;
export type Direction = (typeof DIRECTIONS)[number];

const OPPOSITE: Record<Direction, Direction> = {
  north: "south",
  south: "north",
  east: "west",
  west: "east",
};

/** Steps in cell widths: [rows north, columns east]. */
const OFFSET: Record<Direction, readonly [number, number]> = {
  north: [1, 0],
  south: [-1, 0],
  east: [0, 1],
  west: [0, -1],
};

export function opposite(dir: Direction): Direction {
  return OPPOSITE[dir];
}

/** Parse a direction from what a player typed: full names and the usual one-letter forms. */
export function parseDirection(word: string): Direction | null {
  const w = word.trim().toLowerCase();
  if (w === "n" || w === "north") return "north";
  if (w === "s" || w === "south") return "south";
  if (w === "e" || w === "east") return "east";
  if (w === "w" || w === "west") return "west";
  return null;
}

/** A point written as `lat,lng`, as configuration spells it. Throws on anything else. */
export function parseLatLng(text: string): LatLng {
  const parts = text.split(",").map((p) => Number(p.trim()));
  const [lat, lng] = parts;
  if (
    parts.length !== 2 ||
    lat === undefined ||
    lng === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    throw new Error(`not a lat,lng: ${JSON.stringify(text)}`);
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error(`off the map: ${text}`);
  return { lat, lng };
}

/** The cell a point is in, at the game's precision. */
export function cellOf(point: LatLng, precision = CELL_PRECISION): string {
  return encode(point, precision);
}

/** The center of a cell. */
export function cellCenter(cell: string): LatLng {
  return decode(cell);
}

/**
 * The cell `rows` cell-heights north and `cols` cell-widths east of a cell's center. Off the top
 * or bottom of the world there is no cell, so the row is clamped; longitude wraps.
 */
export function offsetCell(cell: string, rows: number, cols: number): string {
  const b = cellBounds(cell);
  const dLat = b.maxLat - b.minLat;
  const dLng = b.maxLng - b.minLng;
  const lat = (b.minLat + b.maxLat) / 2 + rows * dLat;
  const lng = (b.minLng + b.maxLng) / 2 + cols * dLng;
  if (lat > 90 || lat < -90) return offsetCell(cell, 0, cols);
  return encode({ lat, lng: wrapLng(lng) }, cell.length);
}

/** A longitude brought back into [-180, 180]. */
export function wrapLng(lng: number): number {
  if (lng > 180) return lng - 360;
  if (lng < -180) return lng + 360;
  return lng;
}

/** The cell one step in a direction. At a pole, the same cell. */
export function step(cell: string, dir: Direction): string {
  const [rows, cols] = OFFSET[dir];
  return offsetCell(cell, rows, cols);
}

/** The four exits of a cell. */
export function exits(cell: string): Record<Direction, string> {
  return {
    north: step(cell, "north"),
    east: step(cell, "east"),
    south: step(cell, "south"),
    west: step(cell, "west"),
  };
}

/** The view around a player: this many cells north and south, and east and west: 9 by 15. */
export const VIEW_ROWS = 4;
export const VIEW_COLS = 7;

/** A cell of any precision and the eight beside it. */
export function neighborhood(cell: string): string[] {
  return viewCells(cell, 1).flat();
}

/** The 9 by 15 view around a cell, as `viewCells` lays it out. */
export function viewAround(cell: string): string[][] {
  return viewCells(cell, VIEW_ROWS, VIEW_COLS);
}

/**
 * The cells of a view centered on a cell: `rows` cells north and south of it, `cols` east and
 * west, so (4, 7) is 9 rows by 15 columns. Row-major from the north-west corner, which is the
 * order a map pane draws them in.
 */
export function viewCells(center: string, rows: number, cols = rows): string[][] {
  const out: string[][] = [];
  for (let r = rows; r >= -rows; r--) {
    const row: string[] = [];
    for (let c = -cols; c <= cols; c++) row.push(offsetCell(center, r, c));
    out.push(row);
  }
  return out;
}

/** How far one step is from a cell, in meters: north or south, and east or west. */
export function stepMeters(cell: string): { northSouth: number; eastWest: number } {
  const b = cellBounds(cell);
  const lat = (b.minLat + b.maxLat) / 2;
  const lng = (b.minLng + b.maxLng) / 2;
  return {
    northSouth: distanceMeters({ lat: b.minLat, lng }, { lat: b.maxLat, lng }),
    eastWest: distanceMeters({ lat, lng: b.minLng }, { lat, lng: b.maxLng }),
  };
}
