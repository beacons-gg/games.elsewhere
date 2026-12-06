import { describe, expect, test } from "bun:test";
import { OBJECT_KINDS } from "../src/objects.js";
import {
  emptyTally,
  isNewInPack,
  PACK_GROUPS,
  PACK_NEW_MS,
  packGroupOf,
  sortPack,
  PACK_START,
  packProgress,
  slotCost,
  stitches,
  tallied,
  tallySchema,
} from "../src/pack.js";
import { PACK_CAPACITY } from "../src/policies.js";

describe("the pack's growth", () => {
  test("starts at twelve, costs the same or more each slot, and ends at the room's size", () => {
    const none = emptyTally();
    expect(packProgress(none)).toEqual({ slots: PACK_START, next: 1 });
    for (let n = PACK_START; n < PACK_CAPACITY - 1; n++) {
      expect(slotCost(n + 1)).toBeGreaterThanOrEqual(slotCost(n));
    }
    expect(slotCost(PACK_CAPACITY - 1)).toBeGreaterThan(slotCost(PACK_START) * 10);
    // about a month of daily play, all told
    let all = 0;
    for (let n = PACK_START; n < PACK_CAPACITY; n++) all += slotCost(n);
    expect(all).toBeGreaterThan(130);
    expect(all).toBeLessThan(180);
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
    tally = tallied(tally, "feasted"); // a feast earns two: the second slot, and one over
    expect(slotCost(PACK_START + 1)).toBe(1);
    expect(packProgress(tally)).toEqual({
      slots: PACK_START + 2,
      next: slotCost(PACK_START + 2) - 1,
    });
    tally = tallied(tally, "answered"); // one each: the one over and this pay the third
    expect(packProgress(tally)).toEqual({ slots: PACK_START + 3, next: slotCost(PACK_START + 3) });
    expect(tallySchema.parse({ caught: 2 })).toMatchObject({ caught: 2, warmed: 0 });
    expect(tallySchema.safeParse({ caught: -1 }).success).toBe(false);
  });
});

describe("the pack's order", () => {
  const thing = (unique: string, kind: string, level?: number) => ({
    unique,
    birth: { kind, origin: "c23nb62", ...(level === undefined ? {} : { level }) },
  });

  test("every kind of thing has a group", () => {
    for (const kind of OBJECT_KINDS) {
      expect(PACK_GROUPS).toContain(packGroupOf(thing("0", kind)));
      expect(packGroupOf(thing("0", kind))).not.toBe("other");
    }
    expect(packGroupOf(thing("0", "spaceship"))).toBe("other");
  });

  test("sorts by group, like with like, the best soup first, and never jumps", () => {
    const items = [
      thing("1", "stone"),
      thing("2", "key"),
      thing("3", "stew", 1),
      thing("4", "spaceship"),
      thing("5", "fish"),
      thing("6", "coin"),
      thing("7", "stew", 3),
      thing("8", "lantern"),
      thing("9", "key"),
      thing("0", "mushroom"),
    ];
    const order = sortPack(items).map((i) => i.unique);
    expect(order).toEqual(["7", "3", "5", "0", "6", "2", "9", "8", "1", "4"]);
    expect(sortPack([...items].reverse()).map((i) => i.unique)).toEqual(order);
    expect(items[0]?.unique).toBe("1"); // the list given is left as it was
  });

  test("a thing is new for two minutes after it comes in", () => {
    expect(isNewInPack(undefined, 1000)).toBe(false);
    expect(isNewInPack(1000, 1000)).toBe(true);
    expect(isNewInPack(1000, 1000 + PACK_NEW_MS - 1)).toBe(true);
    expect(isNewInPack(1000, 1000 + PACK_NEW_MS)).toBe(false);
  });
});
