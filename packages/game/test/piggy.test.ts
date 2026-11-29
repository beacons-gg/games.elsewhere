import { describe, expect, test } from "bun:test";
import { cellOf } from "../src/cells.js";
import {
  bankArea,
  bankCell,
  bankLevel,
  bankSpec,
  drawText,
  drawWinner,
  isBankOf,
  isDmBank,
  prizeSpec,
} from "../src/piggy.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

describe("piggy banks", () => {
  test("one a week in each 4-character area, hidden in a cell of it", () => {
    const area = bankArea(HERE);
    expect(area).toHaveLength(4);
    const cell = bankCell(HERE, 3000);
    expect(cell.startsWith(area)).toBe(true);
    expect(bankCell(HERE, 3000)).toBe(cell);
    expect(bankCell(HERE, 3001)).not.toBe(cell);
    const room = { id: `${bankSpec(cell, 3000, "dm").unique}@h`, location: { lat: 0, lng: 0 } };
    expect(isBankOf({ ...room, location: bankSpec(cell, 3000, "dm").location }, 3000)).toBe(true);
    expect(isBankOf({ ...room, location: bankSpec(cell, 3000, "dm").location }, 3001)).toBe(false);
  });

  test("the level goes by the coins: three a level, five at most", () => {
    expect([0, 1, 3, 4, 6, 7, 10, 13, 99].map(bankLevel)).toEqual([0, 1, 1, 2, 2, 3, 4, 5, 5]);
  });

  test("the winner is one of the entrants, the same however often drawn; the prize is theirs", () => {
    const bank = { id: "0BANK@h", state: { contributors: { b: ["1"], a: ["2", "3"], c: ["4"] } } };
    const winner = drawWinner(bank, "signature");
    expect(["a", "b", "c"]).toContain(winner!);
    expect(drawWinner(bank, "signature")).toBe(winner);
    // another signature, another pick: across many, every entrant wins some
    const picks = new Set(Array.from({ length: 64 }, (_, i) => drawWinner(bank, `s${i}`)));
    expect([...picks].sort()).toEqual(["a", "b", "c"]);
    expect(drawWinner({ state: {} }, "signature")).toBeUndefined();
    expect(drawText("0BANK@h")).toBe("elsewhere-mud:draw:0BANK@h");
    const prize = prizeSpec("dm", "a", 3000, HERE);
    expect(prize.policy.ops.take.role).toEqual(["a"]);
    expect(prize.policy.ops.add.role).toEqual(["dm"]);
    expect(prizeSpec("dm", "a", 3001, HERE).unique).not.toBe(prize.unique);
    // a bank is the DM's only when the DM alone may empty it
    expect(isDmBank({ policy: { ops: { take: { role: ["dm"] } } } }, "dm")).toBe(true);
    expect(isDmBank({ policy: { ops: { take: { role: ["dm", "me"] } } } }, "dm")).toBe(false);
  });
});
