import { describe, expect, test } from "bun:test";
import { cellOf } from "../src/cells.js";
import {
  signBirth,
  signOf,
  standBowls,
  standSoup,
  standText,
  trustedSoupLevel,
} from "../src/stand.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const bowl = (level: number, minter: string) => ({
  unique: "0BOWL",
  birth: { kind: "stew", origin: HERE, level },
  mintedBy: { id: minter, sig: "" },
});

describe("soup stands", () => {
  test("5, 10 or 20 bowls for a soup of level 3, 4 or 5; none below", () => {
    expect([1, 2, 3, 4, 5, 9].map(standBowls)).toEqual([0, 0, 5, 10, 20, 20]);
  });

  test("a soup is good for a stand only when the DM made it", () => {
    expect(trustedSoupLevel(bowl(5, "dm"), "dm")).toBe(5);
    expect(trustedSoupLevel(bowl(5, "a player"), "dm")).toBe(2);
    expect(trustedSoupLevel(bowl(2, "a player"), "dm")).toBe(2);
    expect(trustedSoupLevel({ ...bowl(1, "dm"), birth: { kind: "stone" } }, "dm")).toBeUndefined();
  });

  test("a stand's sign counts only as the DM put it up, and says who keeps it", () => {
    const sign = {
      keeper: "0CAT",
      npc: "cat" as const,
      by: "bo",
      name: "bo",
      soup: standSoup("bo", "Long Lane soup"),
    };
    const stand = (minter: string) => ({
      state: {
        contents: [{ unique: "s", birth: signBirth(sign), mintedBy: { id: minter, sig: "" } }],
        rewards: [{ unique: "b1" }, { unique: "b2" }],
        granted: {},
      },
    });
    expect(signOf(stand("dm"), "dm")).toEqual(sign);
    expect(signOf(stand("bo"), "dm")).toBeUndefined();
    expect(standText(stand("dm"), sign)).toBe(
      "A gray cat minds bo's soup stand here: 2 bowls of bo's Long Lane soup, free to all.",
    );
  });
});
