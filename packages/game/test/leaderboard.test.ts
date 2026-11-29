import { describe, expect, test } from "bun:test";
import {
  GIVEN_CLASS,
  givenBirth,
  givenOf,
  givenUnique,
  leaderboardUnique,
  monthOf,
  standingsOn,
} from "../src/leaderboard.js";

const record = (by: string, name: string, bowls: number, minter = "dm") => ({
  unique: givenUnique(`${by}:${bowls}:${Math.random()}`),
  birth: givenBirth({ by, name, bowls }),
  mintedBy: { id: minter, sig: "" },
  match: { class: GIVEN_CLASS },
});

describe("the leaderboard", () => {
  test("one board a month per DM", () => {
    expect(monthOf(Date.UTC(2026, 10, 30, 23, 59))).toBe("2026-11");
    expect(monthOf(Date.UTC(2026, 11, 1))).toBe("2026-12");
    expect(leaderboardUnique("dm", "2026-11")).not.toBe(leaderboardUnique("dm", "2026-12"));
    expect(givenUnique("feeding-1")).toBe(givenUnique("feeding-1"));
  });

  test("the sum per giver, most first; only the DM's records count; names made plain", () => {
    const board = {
      state: {
        contents: [
          record("a", "ada", 1),
          record("b", "bo", 5),
          record("a", "ada\u001b[2J", 1),
          record("c", "cy", 50, "cheat"),
          record("a", "", 1), // given unseen: the name from another record stands
          record("d", "", 1), // never seen by name
        ],
      },
    };
    expect(standingsOn(board, "dm")).toEqual([
      { by: "b", name: "bo", bowls: 5 },
      { by: "a", name: "ada", bowls: 3 },
      { by: "d", name: "a stranger", bowls: 1 },
    ]);
    expect(
      givenOf({ birth: { kind: "given", by: "a", bowls: 1.5 }, match: { class: GIVEN_CLASS } }),
    ).toBeUndefined();
  });
});
