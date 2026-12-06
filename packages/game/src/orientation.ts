/**
 * Telling a player where they are in words: which way and how far another cell lies, in the
 * cells they walk, and the compass point between two places. Something near, in sight, is a
 * compass point and a count (`whereaboutsText`); something far, like the piggy bank, is a walk, a
 * leg north or south and one east or west (`walkText`), as a compass point is too rough there.
 */
import { cellBounds, distanceMeters } from "@beaconsgg/geo";
import type { LatLng } from "@beaconsgg/protocol-types";
import { cellCenter, wrapLng } from "./cells.js";

export const COMPASS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
] as const;
export type Compass = (typeof COMPASS)[number];

const RAD = Math.PI / 180;

/** The initial bearing from one point to another, in degrees clockwise from north. */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const φ1 = from.lat * RAD;
  const φ2 = to.lat * RAD;
  const Δλ = (to.lng - from.lng) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (((Math.atan2(y, x) / RAD) % 360) + 360) % 360;
}

/** The compass point from one place to another. */
export function compassPoint(from: LatLng, to: LatLng): Compass {
  return COMPASS[Math.round(bearingDeg(from, to) / 45) % 8] as Compass;
}

export interface Whereabouts {
  /** Steps along the grid, the larger of the north-south and east-west counts. */
  blocks: number;
  meters: number;
  direction: Compass;
}

/**
 * How many cells north and east another cell lies, center to center, in the first cell's widths:
 * negative for south and west. Longitude wraps the short way round.
 */
export function gridOffset(from: string, to: string): { rows: number; cols: number } {
  const here = cellCenter(from);
  const there = cellCenter(to);
  const b = cellBounds(from);
  return {
    rows: (there.lat - here.lat) / (b.maxLat - b.minLat),
    cols: wrapLng(there.lng - here.lng) / (b.maxLng - b.minLng),
  };
}

/** How many cells apart two cells are, center to center, along the grid's longer way. */
export function cellsApart(from: string, to: string): number {
  const { rows, cols } = gridOffset(from, to);
  return Math.max(Math.abs(rows), Math.abs(cols));
}

/**
 * How far and which way another cell lies, center to center, so the count agrees with the grid:
 * an exit is always exactly a block away.
 */
export function whereabouts(from: string, to: string): Whereabouts {
  const here = cellCenter(from);
  const there = cellCenter(to);
  const unwrapped = { lat: there.lat, lng: here.lng + wrapLng(there.lng - here.lng) };
  return {
    blocks: Math.round(cellsApart(from, to)),
    meters: distanceMeters(here, unwrapped),
    direction: compassPoint(here, unwrapped),
  };
}

/** "right here", "a block north", "3 blocks south-west". */
export function whereaboutsText(w: Whereabouts): string {
  if (w.blocks === 0) return "right here";
  if (w.blocks === 1) return `a block ${w.direction}`;
  return `${w.blocks} blocks ${w.direction}`;
}

/**
 * How to walk from one cell to another, as the map is walked: a leg north or south, then one east
 * or west, in blocks, a step each, so the words fit a player in miles and one in kilometers alike.
 * "3 blocks north, then 2 blocks west", "a block east"; far off, about a round number. Empty for
 * the same cell.
 */
export function walkText(from: string, to: string): string {
  const { rows, cols } = gridOffset(from, to);
  return [leg(rows, "north", "south"), leg(cols, "east", "west")].filter(Boolean).join(", then ");
}

/** One leg of a walk: exactly while few, about the nearest five past twenty. */
function leg(offset: number, ahead: string, back: string): string {
  const blocks = Math.round(Math.abs(offset));
  const way = offset > 0 ? ahead : back;
  if (blocks === 0) return "";
  if (blocks === 1) return `a block ${way}`;
  const said = blocks < 20 ? blocks : Math.round(blocks / 5) * 5;
  return `${said === blocks ? "" : "about "}${said} blocks ${way}`;
}

/** Of some cells, the one nearest another, center to center. */
export function closest(cells: readonly string[], to: string): string {
  return cells.reduce((best, c) =>
    whereabouts(c, to).meters < whereabouts(best, to).meters ? c : best,
  );
}
