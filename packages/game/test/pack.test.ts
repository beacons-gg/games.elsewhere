import { describe, expect, test } from "bun:test";
import {
  emptyTally,
  PACK_START,
  packProgress,
  slotCost,
  stitches,
  tallied,
  tallySchema,
} from "../src/pack.js";
import { PACK_CAPACITY } from "../src/policies.js";

describe("the pack's growth", () => {
  test("starts small, costs more each slot, and ends at the room's size", () => {
    const none = emptyTally();
    expect(packProgress(none)).toEqual({ slots: PACK_START, next: 1 });
    for (let n = PACK_START; n < PACK_CAPACITY - 1; n++) {
      expect(slotCost(n + 1)).toBeGreaterThan(slotCost(n));
    }
    // about three months of daily play, all told
    let all = 0;
    for (let n = PACK_START; n < PACK_CAPACITY; n++) all += slotCost(n);
    expect(all).toBeGreaterThan(450);
    expect(all).toBeLessThan(550);
    // a thousand feasts: as big as it gets, and nothing more to want
    expect(packProgress({ ...none, feasted: 1000 })).toEqual({ slots: PACK_CAPACITY, next: null });
  });

  test("stitches come every so many of a kind, and the next slot is what is left to pay", () => {
    let tally = emptyTally();
    for (let i = 0; i < 99; i++) tally = tallied(tally, "discovered");
    expect(stitches(tally)).toBe(0); // the hundredth cell is the one that counts
    tally = tallied(tally, "discovered");
    expect(stitches(tally)).toBe(1);
    expect(packProgress(tally)).toEqual({ slots: PACK_START + 1, next: slotCost(PACK_START + 1) });
    tally = tallied(tally, "feasted"); // a feast earns two: the second slot, and nothing over
    expect(packProgress(tally)).toEqual({ slots: PACK_START + 2, next: slotCost(PACK_START + 2) });
    tally = tallied(tally, "answered"); // one each: one fewer to go
    expect(packProgress(tally).next).toBe(slotCost(PACK_START + 2) - 1);
    expect(tallySchema.parse({ caught: 2 })).toMatchObject({ caught: 2, warmed: 0 });
    expect(tallySchema.safeParse({ caught: -1 }).success).toBe(false);
  });
});
