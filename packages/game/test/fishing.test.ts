import { describe, expect, test } from "bun:test";
import { cellOf } from "../src/cells.js";
import { canFishAt, CAST_MS, CASTS_PER_DAY, catchOf, lineCast, lineWait } from "../src/fishing.js";
import { biomeOf } from "../src/naming.js";
import { cellWhere } from "./helpers.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const shore = cellWhere(HERE, (c) => biomeOf(c) === "shore");
const NOON = Date.UTC(2026, 10, 20, 20);

describe("fishing", () => {
  test("water is the shore and the marsh", () => {
    expect(canFishAt(shore)).toBe(true);
    expect(canFishAt(cellWhere(HERE, (c) => !canFishAt(c)))).toBe(false);
    expect(CASTS_PER_DAY).toBeGreaterThan(0);
  });

  test("a line is cast in a slot of the cell's day, and waits its while", () => {
    const line = lineCast(shore, NOON);
    expect(line).toMatchObject({ cell: shore, at: NOON, day: "2026-11-20" });
    expect(lineCast(shore, NOON + CAST_MS).cast).toBe(line.cast + 1);
    expect(lineCast(shore, NOON + 1000).cast).toBe(line.cast);
    expect(lineWait(line, NOON)).toBe(CAST_MS);
    expect(lineWait(line, NOON + CAST_MS / 3)).toBe(CAST_MS - CAST_MS / 3);
    expect(lineWait(line, NOON + CAST_MS * 2)).toBe(0);
  });

  test("a cast's catch is the seed's: the same again, a fish more often than not, ids apart", () => {
    const line = lineCast(shore, NOON);
    const first = catchOf(line, "did:key:a");
    expect(catchOf(line, "did:key:a")).toEqual(first);
    const casts = Array.from({ length: 200 }, (_, i) =>
      catchOf(lineCast(shore, NOON + i * CAST_MS), "did:key:a"),
    );
    const fish = casts.filter((c) => c !== null);
    expect(fish.length).toBeGreaterThan(90);
    expect(fish.length).toBeLessThan(150);
    expect(fish.every((f) => f.kind === "fish")).toBe(true);
    expect(new Set(fish.map((f) => f.unique)).size).toBe(fish.length);
    expect(catchOf(line, "did:key:b")).not.toEqual(
      catchOf({ ...line, day: "2026-11-21" }, "did:key:a"),
    );
  });
});
