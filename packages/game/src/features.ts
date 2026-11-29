/**
 * Which room is a cell's feature now. Doors and hearths are renewed each week (`weekOf`): a new
 * room with a new id, so an emptied door fills again and a hearth's pot is fresh. Last week's room
 * stays on the server and is passed over. A wall is never renewed: its postcards are memories.
 */
import { parseGlobalId } from "@beaconsgg/protocol-types";
import type { LatLng } from "@beaconsgg/protocol-types";
import { cellOf } from "./cells.js";
import { HEARTH_TYPE, hearthUnique } from "./hearth.js";
import { doorUnique } from "./ids.js";
import { weekOf } from "./npcs.js";
import { DOOR_TYPE, type FeatureKind } from "./puzzles.js";
import { WALL_TYPE, wallUnique } from "./wall.js";

/** The room type of each kind of feature. */
export const FEATURE_TYPES: Record<FeatureKind, string> = {
  door: DOOR_TYPE,
  hearth: HEARTH_TYPE,
  wall: WALL_TYPE,
};

const KIND_OF_TYPE = new Map(
  Object.entries(FEATURE_TYPES).map(([kind, type]) => [type, kind as FeatureKind]),
);

/** The kind of feature a room type is, if it is one. */
export function featureKindOf(type: string): FeatureKind | undefined {
  return KIND_OF_TYPE.get(type);
}

/** The feature of a kind at a cell in a week. */
export function featureUnique(kind: FeatureKind, cell: string, week: number): string {
  switch (kind) {
    case "door":
      return doorUnique(cell, week);
    case "hearth":
      return hearthUnique(cell, week);
    case "wall":
      return wallUnique(cell);
  }
}

/** Whether a room is a feature of an earlier week, to be passed over. Anything else is current. */
export function isStaleFeature(
  room: { id: string; type: string; location: LatLng },
  nowMs: number,
): boolean {
  const kind = featureKindOf(room.type);
  if (!kind) return false;
  let unique: string;
  try {
    unique = parseGlobalId(room.id).unique;
  } catch {
    return true;
  }
  return unique !== featureUnique(kind, cellOf(room.location), weekOf(nowMs));
}
