/** The real places around a cell, nearest first, in the steps a player walks. */
import { whereabouts, type Whereabouts } from "@elsewhere/game";
import type { PlaceMark } from "./world.js";

export interface Nearby extends PlaceMark {
  cell: string;
  /** Center to center, so an exit's place is exactly a block away. */
  offset: Whereabouts;
}

export function nearbyPlaces(cell: string, places: ReadonlyMap<string, PlaceMark>): Nearby[] {
  return [...places]
    .map(([at, mark]) => ({ ...mark, cell: at, offset: whereabouts(cell, at) }))
    .sort((a, b) => a.offset.meters - b.offset.meters);
}
