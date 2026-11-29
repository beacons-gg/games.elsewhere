import { describe, expect, test } from "bun:test";
import { cellOf, step, viewCells } from "../src/cells.js";
import {
  doorAt,
  doorIsOpen,
  doorNear,
  doorPolicy,
  doorGrantedTo,
  doorRewards,
  doorRewardsLeft,
  doorText,
  featureAt,
  keyScattered,
} from "../src/puzzles.js";
import { rng, seedOf } from "../src/seed.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

/** A door cell within a long walk east. */
function doorCell(): string {
  let cell = HERE;
  for (let i = 0; i < 2000; i++) {
    if (doorAt(cell)) return cell;
    cell = step(cell, i % 3 ? "east" : "north");
  }
  throw new Error("no door within 2000 steps");
}

describe("doors", () => {
  test("about one cell in a hundred has a door", () => {
    const cells = viewCells(HERE, 20, 20).flat(); // 41x41 = 1681 cells
    const doors = cells.filter(doorAt).length;
    expect(doors).toBeGreaterThan(5);
    expect(doors).toBeLessThan(40);
  });

  test("about one cell in thirty-two has a feature, and the cells that had one before keep it", () => {
    const cells = viewCells(HERE, 20, 20).flat();
    const share = cells.filter((c) => featureAt(c) !== undefined).length / cells.length;
    expect(share).toBeGreaterThan(0.015);
    expect(share).toBeLessThan(0.05);
    // the first two bands are where doors and hearths were before walls came
    for (const c of cells) {
      const x = rng(seedOf(`feature:${c}`)).next();
      if (x < 1 / 100) expect(featureAt(c)).toBe("door");
      else if (x < 1 / 100 + 1 / 60) expect(featureAt(c)).toBe("hearth");
    }
  });

  test("every door has a key within reach, and never a carpet of them", () => {
    let cell = HERE;
    let doors = 0;
    for (let i = 0; i < 4000 && doors < 20; i++) {
      cell = step(cell, i % 3 ? "east" : "north");
      if (!doorAt(cell)) continue;
      doors++;
      const around = viewCells(cell, 3).flat();
      const keys = around.filter((c) => keyScattered(c) !== undefined);
      expect(keys.length).toBeGreaterThanOrEqual(1);
      expect(keys.length).toBeLessThan(16);
      for (const k of keys) expect(doorNear(k)).toBe(true);
    }
    expect(doors).toBe(20);
  });

  test("a legacy ledger entry counts as a draw from the pool", () => {
    const door = { state: { contents: [{}], rewards: [{}, {}], granted: { a: ["x"] } } };
    expect(doorRewardsLeft(door)).toBe(1);
    expect(doorGrantedTo(door, "a")).toBe(true);
  });

  test("the policy accepts only keys, one at a time, and pays once per account", () => {
    const p = doorPolicy();
    expect(p.accept).toEqual({ class: ["object"], tags: { kind: ["key"] }, capacity: 1 });
    expect(p.grant).toEqual({
      op: "collect",
      from: "rewards",
      count: 1,
      when: { count: [{ var: "contents" }] },
    });
    expect(p.ops.collect?.role).toBe("public");
  });

  test("rewards are stable and the door reads open once it holds a key", () => {
    const door = doorCell();
    expect(doorRewards(door, 7)).toEqual(doorRewards(door, 7));
    expect(doorRewards(door, 7)).toHaveLength(6);
    // a new week's door has new things in it
    const ids = (week: number) => doorRewards(door, week).map((r) => r.unique);
    expect(ids(8).some((u) => ids(7).includes(u))).toBe(false);
    expect(doorText({ state: { contents: [] } })).toContain("locked");
    expect(doorIsOpen({ state: { contents: [{ unique: "k" }] } })).toBe(true);
    const open = (granted: Record<string, { rewards: string[] }>) => ({
      state: { contents: [{ unique: "k" }], rewards: [{}, {}], granted },
    });
    expect(doorText(open({}))).toContain("waits");
    expect(doorRewardsLeft(open({ a: { rewards: ["x"] } }))).toBe(1);
    expect(doorText(open({ a: { rewards: ["x"] }, b: { rewards: ["y"] } }))).toContain("taken");
    expect(doorGrantedTo(open({ a: { rewards: ["x"] } }), "a")).toBe(true);
    expect(doorGrantedTo(open({ a: { rewards: ["x"] } }), "b")).toBe(false);
  });
});
