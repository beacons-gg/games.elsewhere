/**
 * Beacons as the screen shows them: a mark on the map where one burns in view, an arrow at the
 * map's edge pointing to one beyond it, and a line saying whose it is, which way and how far.
 */
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import {
  gridOffset,
  namedOne,
  VIEW_COLS,
  VIEW_ROWS,
  walkText,
  whereabouts,
  whereaboutsText,
} from "@elsewhere/game";
import { scoutCell } from "@elsewhere/player";
import { nameOf } from "./people.js";
import { formatDistance, type Units } from "./units.js";

/** An arrow for each compass point, in `COMPASS` order. */
export const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"] as const;
/** Up to this many blocks, a beacon is said to be blocks away; past it, a distance. */
const BLOCKS_SAID = 5;

/** Where a beacon is marked on the map: the row and column of the view, and its mark. */
export interface EdgeMark {
  row: number;
  col: number;
  /** `✦` where it burns in view, else an arrow at the edge pointing to it. */
  ch: string;
}

/**
 * The mark of each of some cells on a view centered on a cell: `ch` on the cell itself when it is
 * in view, else an arrow on the edge cell the line to it crosses.
 */
export function edgeMarks(cells: readonly string[], here: string, ch: string): EdgeMark[] {
  return cells.map((cell) => {
    const offset = gridOffset(here, cell);
    const rows = Math.round(offset.rows);
    const cols = Math.round(offset.cols);
    if (Math.abs(rows) <= VIEW_ROWS && Math.abs(cols) <= VIEW_COLS) {
      return { row: VIEW_ROWS - rows, col: VIEW_COLS + cols, ch };
    }
    const scale = Math.min(
      rows === 0 ? Infinity : VIEW_ROWS / Math.abs(rows),
      cols === 0 ? Infinity : VIEW_COLS / Math.abs(cols),
    );
    const edge = { rows: Math.round(rows * scale), cols: Math.round(cols * scale) };
    const point = Math.round(((Math.atan2(cols, rows) * 180) / Math.PI + 360) / 45) % 8;
    return { row: VIEW_ROWS - edge.rows, col: VIEW_COLS + edge.cols, ch: ARROWS[point] ?? ch };
  });
}

/**
 * Which way and how far a cell lies: "right here", "3 blocks north", "2.4 km south-east". With
 * `walk`, a near cell is the walk there instead: "3 blocks north, then a block west".
 */
export function farText(from: string, to: string, units: Units, walk = false): string {
  const w = whereabouts(from, to);
  if (w.blocks > BLOCKS_SAID) return `${formatDistance(w.meters, units)} ${w.direction}`;
  return walk ? walkText(from, to) : whereaboutsText(w);
}

/** How long a beacon burns yet, in minutes: "40 more minutes", "a minute more". */
function burnText(beacon: ScoutSummary, nowMs: number): string {
  const minutes = Math.max(1, Math.round((Date.parse(beacon.expiresAt) - nowMs) / 60_000));
  return minutes === 1 ? "a minute more" : `${minutes} more minutes`;
}

/** Whose a beacon is, as a line says it: "Your beacon", "Ada's beacon". */
function whose(beacon: ScoutSummary, did: string): string {
  return beacon.owner.id === did ? "Your beacon" : `${nameOf(beacon)}'s beacon`;
}

/** A line for the `beacons` list: "Ada's beacon burns 2.4 km south-east, at Laurelhurst Park, for 40 more minutes." */
export function beaconLine(
  beacon: ScoutSummary,
  here: string,
  place: string,
  did: string,
  units: Units,
  nowMs: number,
): string {
  const cell = scoutCell(beacon);
  const where = cell === here ? "right here" : `${farText(here, cell, units)}, at ${place}`;
  return `${whose(beacon, did)} burns ${where}, for ${burnText(beacon, nowMs)}.`;
}

/** The line when a beacon is first seen: "Ada has lit a beacon 2.4 km south-east. Try: beacons" */
export function beaconNews(beacon: ScoutSummary, here: string, units: Units): string {
  return `${nameOf(beacon)} has a beacon burning ${farText(here, scoutCell(beacon), units)}. Try: beacons`;
}

/**
 * The line for someone's beacon followed: the arrow the map would point it with, whose it is,
 * which way and how far: "↗ Ada's beacon, 2.4 km north-east".
 */
export function trackLine(beacon: ScoutSummary, here: string, units: Units): string {
  const cell = scoutCell(beacon);
  const [mark] = edgeMarks([cell], here, "✦");
  return `${mark?.ch ?? "✦"} ${nameOf(beacon)}'s beacon, ${farText(here, cell, units)}`;
}

/** The beacon of the player a name means, as a whisper finds them: "ad" finds Ada's. */
export function beaconOf(beacons: readonly ScoutSummary[], who: string): ScoutSummary | undefined {
  return namedOne(
    beacons.map((b) => [b, nameOf(b)] as const),
    who,
  );
}

/** The beacons, nearest first. */
export function nearestFirst(beacons: readonly ScoutSummary[], here: string): ScoutSummary[] {
  const away = (b: ScoutSummary) => whereabouts(here, scoutCell(b)).meters;
  return [...beacons].sort((a, b) => away(a) - away(b));
}
