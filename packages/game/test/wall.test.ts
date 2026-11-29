import { describe, expect, test } from "bun:test";
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import { cellOf, step, viewCells } from "../src/cells.js";
import { isStaleFeature } from "../src/features.js";
import { doorUnique } from "../src/ids.js";
import { weekOf } from "../src/npcs.js";
import { gridOffset } from "../src/orientation.js";
import { plainText } from "../src/prose.js";
import { featureAt } from "../src/puzzles.js";
import {
  POSTCARD_MAX,
  postcardBirth,
  postcardOf,
  postcardsOn,
  postcardText,
  wallAt,
  wallPolicy,
  wallText,
  wallUnique,
  WALL_TYPE,
} from "../src/wall.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

const card = (unique: string, text: unknown, from?: unknown): OpaqueItem =>
  ({
    unique,
    birth: { kind: "postcard", text, from, day: "2026-11-21" },
    owner: "did:key:z",
  }) as OpaqueItem;

describe("plain text", () => {
  test("escape sequences, control characters and reordering marks never reach the terminal", () => {
    expect(plainText("a \u001b[31mred\u001b[0m word")).toBe("a red word");
    expect(plainText("\u001b]0;title\u0007hello")).toBe("hello");
    expect(plainText("one\ntwo\tthree\u0007")).toBe("one two three");
    expect(plainText("abc‮def")).toBe("abcdef");
    expect(plainText("  lots   of   space  ")).toBe("lots of space");
  });
});

describe("the postcard wall", () => {
  test("about one cell in two hundred, never where a door or hearth is", () => {
    const cells = viewCells(HERE, 20, 20).flat();
    const walls = cells.filter(wallAt);
    expect(walls.length).toBeGreaterThan(cells.length / 800);
    expect(walls.length).toBeLessThan(cells.length / 80);
    for (const c of walls) expect(featureAt(c)).toBe("wall");
    expect(wallUnique(HERE)).toHaveLength(26);
  });

  test("the policy: postcards only, forty at most; only a DM named at placement takes one down", () => {
    const open = wallPolicy();
    expect(open.type).toBe(WALL_TYPE);
    expect(open.accept).toEqual({ class: ["postcard"], capacity: 40 });
    expect(open.ops.contribute?.role).toBe("public");
    expect(open.ops.take).toBeUndefined();
    expect(wallPolicy("did:key:zdm").ops.take?.role).toEqual(["did:key:zdm"]);
  });

  test("a postcard's words: plain, not empty, not too long; the name kept short", () => {
    expect(postcardText("  hi  there ")).toEqual({ text: "hi there" });
    expect(postcardText(" \u001b[2J ")).toBe("empty");
    expect(postcardText("x".repeat(POSTCARD_MAX))).toEqual({ text: "x".repeat(POSTCARD_MAX) });
    expect(postcardText("x".repeat(POSTCARD_MAX + 1))).toBe("tooLong");
    expect(postcardBirth("hi", "a".repeat(40), "2026-11-21").from).toHaveLength(32);
    expect(postcardBirth("hi", undefined, "2026-11-21")).toEqual({
      kind: "postcard",
      text: "hi",
      day: "2026-11-21",
    });
  });

  test("cards are read back plain, newest first, and anything else on a wall is passed over", () => {
    const wall = {
      state: {
        contents: [
          card("1", "first", "alex"),
          card("2", "\u001b[1mloud\u001b[0m", "bo\u001b[2J"),
          card("3", 42),
          { unique: "4", birth: { kind: "stone" } },
        ],
      },
    };
    const cards = postcardsOn(wall);
    expect(cards.map((c) => [c.text, c.from])).toEqual([
      ["loud", "bo"],
      ["first", "alex"],
    ]);
    expect(cards[0]?.by).toBe("did:key:z");
    expect(postcardOf(card("5", "   "))).toBeUndefined();
    const hostile = {
      ...card("6", "hi"),
      birth: { kind: "postcard", text: "hi", day: "\u001b[2J\u001b[H" },
    };
    expect(postcardOf(hostile as OpaqueItem)?.day).toBe("");
    expect(wallText({ state: { contents: [] } })).toBe(
      "A bare wall stands here, waiting for postcards.",
    );
    expect(wallText(wall)).toBe("A wall stands here with 2 postcards pinned to it.");
  });
});

describe("the week's features", () => {
  test("a door or hearth from another week is stale; a wall, a cell and anything else never are", () => {
    const now = Date.UTC(2026, 10, 21);
    const week = weekOf(now);
    const location = { lat: 47.979, lng: -122.2021 };
    const door = (w: number) => ({
      id: `${doorUnique(HERE, w)}@h`,
      type: "elsewhere-mud-door",
      location,
    });
    expect(isStaleFeature(door(week), now)).toBe(false);
    expect(isStaleFeature(door(week - 1), now)).toBe(true);
    expect(isStaleFeature({ id: `${wallUnique(HERE)}@h`, type: WALL_TYPE, location }, now)).toBe(
      false,
    );
    expect(isStaleFeature({ id: "x@h", type: "elsewhere-mud-cell", location }, now)).toBe(false);
    expect(isStaleFeature({ id: "nonsense", type: "elsewhere-mud-door", location }, now)).toBe(
      true,
    );
  });

  test("a grid offset counts cells north and east, signed", () => {
    expect(gridOffset(HERE, HERE)).toEqual({ rows: 0, cols: 0 });
    const ne = step(step(HERE, "north"), "east");
    const o = gridOffset(HERE, step(ne, "east"));
    expect([Math.round(o.rows), Math.round(o.cols)]).toEqual([1, 2]);
    const sw = gridOffset(HERE, step(HERE, "south"));
    expect(Math.round(sw.rows)).toBe(-1);
  });
});
