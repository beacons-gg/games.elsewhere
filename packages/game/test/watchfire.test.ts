import { describe, expect, test } from "bun:test";
import { fireOf, fireText, kindlingOf, WATCHFIRE_CLOCK, warmedBy } from "../src/watchfire.js";

const policy = { ops: {}, ...WATCHFIRE_CLOCK };

describe("watchfires", () => {
  test("warmth is who reacted on the kindling, one per account", () => {
    const kindling = { unique: "0K", birth: { kindling: true } };
    const room = {
      state: {
        contents: [{ unique: "0L", birth: {} }, kindling],
        reactions: [
          { kind: "warm", by: "did:key:a" },
          { kind: "warm", by: "did:key:a" },
          { kind: "wave", by: "did:key:b" },
          { kind: "warm", by: "did:key:c" },
        ],
      },
    };
    expect(warmedBy(room)).toEqual(["did:key:a", "did:key:c"]);
    expect(kindlingOf(room)).toBe("0K");
    expect(kindlingOf({ state: { contents: [{ unique: "0L", birth: {} }] } })).toBeUndefined();
  });

  test("a fire burns until its outAt, by the clock, and the text follows", () => {
    const room = { policy, state: { logs: 3, outAt: 1_800_000_000 } };
    expect(fireOf(room, 1_799_999_999_000)).toEqual({ logs: 3, burning: true, warmth: 0 });
    expect(fireOf(room, 1_800_000_000_000)).toEqual({ logs: 3, burning: false, warmth: 0 });
    // as the server gates it: no `outAt` yet is no move to ash
    expect(fireOf({ policy, state: {} }, 0).burning).toBe(true);
    expect(fireText({ logs: 3, burning: true, warmth: 0 })).toContain("3 logs");
    expect(fireText({ logs: 1, burning: true, warmth: 1 })).toContain("a log on it");
    expect(fireText({ logs: 1, burning: true, warmth: 1 })).toContain("One pair of hands");
    expect(fireText({ logs: 1, burning: true, warmth: 2 })).toContain("2 pairs of hands");
    expect(fireText({ logs: 1, burning: false, warmth: 0 })).toContain("ashes");
  });
});
