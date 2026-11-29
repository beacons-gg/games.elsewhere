import { describe, expect, test } from "bun:test";
import { noticeOf, noticesOn, writeNotice } from "../src/board.js";
import { cellOf, viewCells } from "../src/cells.js";
import { OBJECT_KINDS } from "../src/objects.js";
import { dayOf, supplyDrops } from "../src/supply.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const TOWN = viewCells(HERE, 3).flat();

describe("supply", () => {
  test("a day turns at solar midnight for the longitude given, UTC by default", () => {
    expect(dayOf(Date.UTC(2026, 10, 20, 23, 59))).toBe("2026-11-20");
    expect(dayOf(Date.UTC(2026, 10, 21, 0, 0))).toBe("2026-11-21");
    // Everett is eight hours behind: its night turns at 08:00 UTC
    expect(dayOf(Date.UTC(2026, 10, 21, 7, 59), -122.2)).toBe("2026-11-20");
    expect(dayOf(Date.UTC(2026, 10, 21, 8, 0), -122.2)).toBe("2026-11-21");
  });

  test("the night's drops are a few explored cells, stable per day, different by day", () => {
    const a = supplyDrops(TOWN, "2026-11-20");
    expect(a.length).toBe(5);
    expect(new Set(a.map((d) => d.cell)).size).toBe(5);
    for (const d of a) {
      expect(TOWN).toContain(d.cell);
      expect(OBJECT_KINDS).toContain(d.kind);
      expect(d.unique).toHaveLength(26);
    }
    expect(supplyDrops([...TOWN].reverse(), "2026-11-20")).toEqual(a);
    expect(supplyDrops(TOWN, "2026-11-21")).not.toEqual(a);
    expect(supplyDrops([HERE], "2026-11-20")).toHaveLength(1);
    expect(supplyDrops([], "2026-11-20")).toEqual([]);
  });
});

describe("board", () => {
  test("a notice reads like a small paper and carries its counts", () => {
    const notice = writeNotice({
      day: "2026-11-20",
      explored: 12,
      before: { day: "2026-11-19", explored: 9, feasts: ["told@h"] },
      doors: 2,
      doorsOpen: 1,
      hearths: 3,
      hearthsLit: 1,
      riddle: "What has a neck and no head?",
      watchfires: 2,
      supplied: 3,
      sightings: [{ npc: "troll", place: "Jetty Island Landing" }],
      feasts: [
        { id: "new@h", place: "the Long Lane", cooks: ["alex", "bo"], strangers: 1 },
        { id: "told@h", place: "the Old Yard", cooks: [], strangers: 3 },
      ],
    });
    expect(notice.lines).toEqual([
      "12 places have been walked, 3 of them since yesterday.",
      "1 of 2 iron doors stand open.",
      "The troll is asking: What has a neck and no head?",
      "2 watchfires burn within reach, kept by players of another game.",
      "1 of 3 hearths are lit.",
      "The night left 3 things lying about.",
      "A feast at the Long Lane: alex, bo and a stranger filled the pot.",
      "A troll was seen near Jetty Island Landing.",
    ]);
    expect(notice.feasts).toEqual(["told@h", "new@h"]);
    expect(notice.explored).toBe(12);
    const first = writeNotice({
      day: "2026-11-20",
      explored: 1,
      before: undefined,
      doors: 1,
      doorsOpen: 0,
      hearths: 1,
      hearthsLit: 0,
      riddle: "What has a neck and no head?",
      watchfires: 0,
      supplied: 0,
      sightings: [],
      feasts: [],
    });
    expect(first.lines).toEqual([
      "1 place has been walked.",
      "1 iron door has been found. None stands open.",
      "The troll is asking: What has a neck and no head?",
      "1 hearth has been found, all cold.",
    ]);
    const gap = writeNotice({
      day: "2026-11-20",
      explored: 5,
      before: { day: "2026-11-16", explored: 1, feasts: [] },
      doors: 0,
      doorsOpen: 0,
      hearths: 0,
      hearthsLit: 0,
      riddle: "?",
      watchfires: 0,
      supplied: 0,
      sightings: [],
      feasts: [],
    });
    expect(gap.lines[0]).toBe("5 places have been walked, 4 of them since 2026-11-16.");
  });

  test("notices are read back from a board, newest first, and junk is ignored", () => {
    const board = {
      state: {
        contents: [
          {
            unique: "a",
            birth: { kind: "notice", day: "2026-11-19", lines: ["old"], explored: 2 },
          },
          { unique: "b", birth: { kind: "stone", origin: HERE } },
          { unique: "c", birth: { kind: "notice", day: "2026-11-20", lines: ["new", 3] } },
        ],
      },
    };
    expect(noticesOn(board).map((n) => [n.day, n.lines, n.explored])).toEqual([
      ["2026-11-20", ["new"], 0],
      ["2026-11-19", ["old"], 2],
    ]);
    expect(noticeOf({ birth: { kind: "notice" } })).toBeUndefined();
  });
});
