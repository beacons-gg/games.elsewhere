import { describe, expect, test } from "bun:test";
import type { RoomSummary } from "@beaconsgg/protocol-types";
import {
  cellCenter,
  cellOf,
  featureAt,
  HEARTH_TYPE,
  step,
  viewAround,
  WALL_TYPE,
} from "@elsewhere/game";
import type { View } from "@elsewhere/player";
import { GLYPH, glyphFor } from "../src/ui/MapPane.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

function viewWith(
  features: [string, string, Record<string, unknown>?][],
  explored: string[] = [],
): View {
  const room = (cell: string, type: string, summary?: Record<string, unknown>): RoomSummary => ({
    id: `${cell}-${type}@h`,
    type,
    location: cellCenter(cell),
    ...(summary ? { summary } : {}),
  });
  return {
    rows: viewAround(HERE),
    rooms: new Map(explored.map((c) => [c, room(c, "elsewhere-mud-cell")])),
    features: new Map(features.map(([c, type, summary]) => [c, room(c, type, summary)])),
    players: new Map(),
    npcs: new Map(),
    places: new Map(),
    fires: new Map(),
    stands: new Map(),
    banks: [],
    beacons: [],
  };
}

describe("the map", () => {
  test("a hearth is bright once its pot holds three; a wall has its own mark", () => {
    const a = step(HERE, "north");
    const b = step(HERE, "south");
    const c = step(HERE, "east");
    const view = viewWith([
      [a, HEARTH_TYPE, { count: 1, capacity: 6 }],
      [b, HEARTH_TYPE, { count: 3, capacity: 6 }],
      [c, WALL_TYPE],
    ]);
    expect(glyphFor(view, a, HERE, true)).toEqual(GLYPH.hearth);
    expect(glyphFor(view, b, HERE, true)).toEqual(GLYPH.lit);
    expect(glyphFor(view, c, HERE, true)).toEqual(GLYPH.wall);
  });

  test("a feature nobody has come upon shows gray on known ground or within sight, else fog", () => {
    const cells = viewAround(HERE).flat();
    const seeded = cells.find((c) => c !== HERE && featureAt(c) !== undefined);
    if (!seeded) throw new Error("no feature in view");
    expect(glyphFor(viewWith([]), seeded, HERE, false)).toEqual(GLYPH.fog);
    expect(glyphFor(viewWith([]), seeded, HERE, true).fg).toBe("#777");
    expect(glyphFor(viewWith([], [seeded]), seeded, HERE, false).fg).toBe("#777");
  });
});
