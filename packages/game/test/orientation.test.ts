import { describe, expect, test } from "bun:test";
import { cellCenter, cellOf, offsetCell, step } from "../src/cells.js";
import {
  bearingDeg,
  compassPoint,
  walkText,
  whereabouts,
  whereaboutsText,
} from "../src/orientation.js";

const EVERETT = { lat: 47.979, lng: -122.2021 };
const HERE = cellOf(EVERETT);

describe("orientation", () => {
  test("bearings point the right way", () => {
    const c = cellCenter(HERE);
    expect(Math.round(bearingDeg(c, cellCenter(step(HERE, "north"))))).toBe(0);
    expect(Math.round(bearingDeg(c, cellCenter(step(HERE, "east"))))).toBe(90);
    expect(Math.round(bearingDeg(c, cellCenter(step(HERE, "south"))))).toBe(180);
    expect(Math.round(bearingDeg(c, cellCenter(step(HERE, "west"))))).toBe(270);
    expect(compassPoint(c, cellCenter(step(step(HERE, "north"), "east")))).toBe("north-east");
  });

  test("whereabouts counts blocks along the grid", () => {
    let there = HERE;
    for (let i = 0; i < 3; i++) there = step(there, "south");
    there = step(there, "west");
    const w = whereabouts(HERE, there);
    expect(w.blocks).toBe(3);
    expect(w.direction).toBe("south"); // three south and one west is still mostly south
    expect(w.meters).toBeGreaterThan(400);
    expect(whereaboutsText(w)).toBe("3 blocks south");
    const diagonal = whereabouts(HERE, step(step(HERE, "south"), "west"));
    expect(diagonal.blocks).toBe(1);
    expect(diagonal.direction).toBe("south-west");
    expect(whereaboutsText(whereabouts(HERE, HERE))).toBe("right here");
    expect(whereaboutsText(whereabouts(HERE, step(HERE, "north")))).toBe("a block north");
  });

  test("a walk: a leg north or south, then east or west, in blocks; far off, about the nearest five", () => {
    const walk = (north: number, east: number) => walkText(HERE, offsetCell(HERE, north, east));
    expect(walk(0, 0)).toBe("");
    expect(walk(1, 0)).toBe("a block north");
    expect(walk(-3, -1)).toBe("3 blocks south, then a block west");
    expect(walk(0, 19)).toBe("19 blocks east");
    expect(walk(20, 0)).toBe("20 blocks north"); // round already: no "about"
    expect(walk(-23, 102)).toBe("about 25 blocks south, then about 100 blocks east");
    expect(walk(97, -98)).toBe("about 95 blocks north, then about 100 blocks west");
  });

  test("across the antimeridian a neighbor is still a block away", () => {
    const edge = cellOf({ lat: 0, lng: 179.9999 });
    const over = step(edge, "east");
    expect(whereabouts(edge, over)).toMatchObject({ blocks: 1, direction: "east" });
  });
});
