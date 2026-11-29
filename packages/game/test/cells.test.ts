import { describe, expect, test } from "bun:test";
import {
  cellCenter,
  cellOf,
  DIRECTIONS,
  exits,
  opposite,
  parseDirection,
  step,
  stepMeters,
  viewCells,
} from "../src/cells.js";

const EVERETT = { lat: 47.979, lng: -122.2021 };

describe("cells", () => {
  test("cellOf uses the game precision", () => {
    expect(cellOf(EVERETT)).toBe("c290gnr");
  });

  test("every exit is reciprocal", () => {
    const here = cellOf(EVERETT);
    for (const dir of DIRECTIONS) {
      const there = step(here, dir);
      expect(there).not.toBe(here);
      expect(step(there, opposite(dir))).toBe(here);
    }
  });

  test("exits move the center the right way", () => {
    const here = cellOf(EVERETT);
    const c = cellCenter(here);
    const e = exits(here);
    expect(cellCenter(e.north).lat).toBeGreaterThan(c.lat);
    expect(cellCenter(e.south).lat).toBeLessThan(c.lat);
    expect(cellCenter(e.east).lng).toBeGreaterThan(c.lng);
    expect(cellCenter(e.west).lng).toBeLessThan(c.lng);
  });

  test("stepping across the antimeridian wraps", () => {
    const edge = cellOf({ lat: 0, lng: 179.9999 });
    const over = step(edge, "east");
    expect(cellCenter(over).lng).toBeLessThan(0);
  });

  test("stepping off the pole stays put", () => {
    const top = cellOf({ lat: 89.9999, lng: 0 });
    expect(step(top, "north")).toBe(top);
  });

  test("a 9x9 view is row-major from the north-west with the center in the middle", () => {
    const here = cellOf(EVERETT);
    const rows = viewCells(here, 4);
    expect(rows).toHaveLength(9);
    for (const row of rows) expect(row).toHaveLength(9);
    expect(rows[4]?.[4]).toBe(here);
    expect(rows[3]?.[4]).toBe(step(here, "north"));
    expect(rows[4]?.[5]).toBe(step(here, "east"));
    expect(new Set(rows.flat()).size).toBe(81);
  });

  test("a 9x15 view is wider than it is tall", () => {
    const rows = viewCells(cellOf(EVERETT), 4, 7);
    expect(rows).toHaveLength(9);
    for (const row of rows) expect(row).toHaveLength(15);
    expect(rows[4]?.[7]).toBe(cellOf(EVERETT));
    expect(new Set(rows.flat()).size).toBe(135);
  });

  test("a step in Everett is about 150 m north and 100 m east", () => {
    const m = stepMeters(cellOf(EVERETT));
    expect(m.northSouth).toBeGreaterThan(140);
    expect(m.northSouth).toBeLessThan(160);
    expect(m.eastWest).toBeGreaterThan(90);
    expect(m.eastWest).toBeLessThan(110);
  });

  test("parseDirection accepts long and short forms", () => {
    expect(parseDirection("N")).toBe("north");
    expect(parseDirection(" south ")).toBe("south");
    expect(parseDirection("up")).toBeNull();
  });
});
