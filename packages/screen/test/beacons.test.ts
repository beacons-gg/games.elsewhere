import { describe, expect, test } from "bun:test";
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { cellCenter, cellOf, step } from "@elsewhere/game";
import { beaconLine, beaconNews, edgeMarks, farText, nearestFirst } from "../src/beacons.js";
import { scoutCell } from "@elsewhere/player";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const NOW = Date.UTC(2026, 10, 21, 20);

function walk(from: string, dir: "north" | "east" | "south" | "west", n: number): string {
  let cell = from;
  for (let i = 0; i < n; i++) cell = step(cell, dir);
  return cell;
}

const beaconAt = (cell: string, name = "ada", owner = "did:key:zada"): ScoutSummary =>
  ({
    id: `beacon-${cell}`,
    owner: { id: owner },
    config: { kind: "beacon" },
    mintedBy: { id: owner, sig: "" },
    name,
    game: "elsewhere-mud",
    movement: {
      lastKnownLocation: cellCenter(cell),
      locationTimestamp: new Date(NOW).toISOString(),
      speedKmh: 0,
    },
    expiresAt: new Date(NOW + 40 * 60_000).toISOString(),
  }) satisfies ScoutSummary;

describe("beacons on the map", () => {
  test("one in view is marked where it burns; one beyond is an arrow at the edge, pointing to it", () => {
    const near = walk(walk(HERE, "north", 2), "east", 3);
    const north = walk(HERE, "north", 30);
    const southWest = walk(walk(HERE, "south", 40), "west", 70);
    const east = walk(HERE, "east", 50);
    expect(edgeMarks([beaconAt(near)].map(scoutCell), HERE, "✦")).toEqual([
      { row: 2, col: 10, ch: "✦" },
    ]);
    expect(edgeMarks([beaconAt(north)].map(scoutCell), HERE, "✦")).toEqual([
      { row: 0, col: 7, ch: "↑" },
    ]);
    expect(edgeMarks([beaconAt(east)].map(scoutCell), HERE, "✦")).toEqual([
      { row: 4, col: 14, ch: "→" },
    ]);
    expect(edgeMarks([beaconAt(southWest)].map(scoutCell), HERE, "✦")).toEqual([
      { row: 8, col: 0, ch: "↙" },
    ]);
  });

  test("lines say whose, which way and how far, and how long it burns", () => {
    const near = walk(HERE, "north", 3);
    const far = walk(HERE, "east", 40);
    expect(farText(HERE, near, "km")).toBe("3 blocks north");
    expect(farText(HERE, far, "km")).toMatch(/^\d+\.\d km east$/);
    expect(beaconLine(beaconAt(near), HERE, "the Gray Yard", "did:key:zme", "km", NOW)).toBe(
      "ada's beacon burns 3 blocks north, at the Gray Yard, for 40 more minutes.",
    );
    expect(
      beaconLine(beaconAt(HERE, "me", "did:key:zme"), HERE, "x", "did:key:zme", "km", NOW),
    ).toBe("Your beacon burns right here, for 40 more minutes.");
    expect(beaconNews(beaconAt(near, "bo\u001b[2J"), HERE, "km")).toBe(
      "bo has a beacon burning 3 blocks north. Try: beacons",
    );
    expect(nearestFirst([beaconAt(far), beaconAt(near)], HERE).map((b) => b.id)).toEqual([
      `beacon-${near}`,
      `beacon-${far}`,
    ]);
  });
});
