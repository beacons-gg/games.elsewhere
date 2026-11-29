import { describe, expect, test } from "bun:test";
import { ULID_RE } from "@beaconsgg/protocol-types";
import { cellOf, step } from "../src/cells.js";
import {
  findObject,
  objectBirth,
  objectKindOf,
  objectMatch,
  objectName,
  OBJECTS,
  scatteredObjects,
} from "../src/objects.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

describe("objects", () => {
  test("every kind has a glyph and a three-line picture of the same width", () => {
    for (const kind of Object.values(OBJECTS)) {
      expect(kind.glyph.length).toBeGreaterThan(0);
      for (const line of kind.art) expect(line.length).toBe(7);
    }
  });

  test("births and matches carry the kind", () => {
    const b = objectBirth("stone", HERE);
    expect(b).toEqual({ kind: "stone", origin: HERE });
    expect(objectName({ birth: b })).toBe("a smooth stone");
    expect(objectName({ birth: { kind: "stone", name: "<abuse>" } })).toBe("a smooth stone");
    expect(objectName({ birth: { kind: "dragon" } })).toBe("something");
    expect(objectKindOf(b)).toBe("stone");
    expect(objectKindOf({ kind: "dragon" })).toBeUndefined();
    expect(objectMatch("key")).toEqual({
      class: "object",
      tags: { kind: ["key"] },
      levels: { weight: 2 },
    });
  });

  test("scatter is deterministic, bounded, and never the lantern", () => {
    let cell = HERE;
    let seen = 0;
    const kinds = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const a = scatteredObjects(cell);
      expect(a).toEqual(scatteredObjects(cell));
      expect(a.length).toBeLessThanOrEqual(2);
      for (const o of a) {
        expect(o.unique).toMatch(ULID_RE);
        expect(OBJECTS[o.kind].rarity).toBeGreaterThan(0);
        kinds.add(o.kind);
      }
      seen += a.length;
      cell = step(cell, i % 2 ? "north" : "east");
    }
    expect(seen).toBeGreaterThan(30);
    expect(seen).toBeLessThan(200);
    expect(kinds.size).toBeGreaterThan(2);
  });

  test("findObject matches a kind or a word of the name", () => {
    const items = [
      { birth: objectBirth("stone", HERE) },
      { birth: objectBirth("lantern", HERE) },
      { birth: { kind: "dragon" } },
    ];
    expect(findObject(items, "lantern")?.birth.kind).toBe("lantern");
    expect(findObject(items, "Brass")?.birth.kind).toBe("lantern");
    expect(findObject(items, "stone")?.birth.kind).toBe("stone");
    expect(findObject(items, "dragon")).toBeUndefined();
    expect(findObject(items, "")).toBeUndefined();
  });

  test("a soup is picked by its level or its place; a plain soup is the lowest level", () => {
    let far = HERE;
    for (let i = 0; i < 40; i++) far = step(far, "east");
    const items = [
      { unique: "A", birth: objectBirth("stew", HERE, 1) },
      { unique: "B", birth: objectBirth("stew", far, 3) },
      { unique: "C", birth: objectBirth("stew", HERE, 2) },
      { unique: "D", birth: objectBirth("stone", HERE) },
      { unique: "E", birth: { kind: "dragon" } },
    ];
    // the far bowl's place, by the words its name has and the near ones' do not
    const near = new Set(
      objectName(items[0]!)
        .toLowerCase()
        .split(/[\s()]+/),
    );
    const place = objectName(items[1]!)
      .toLowerCase()
      .split(/[\s()]+/)
      .filter((w) => w && !near.has(w));
    expect(place.length).toBeGreaterThan(0);
    expect(findObject(items, `${place.join(" ")} soup`)?.unique).toBe("B"); // not the lowest
    expect(findObject(items, "soup")?.unique).toBe("A"); // never the stand's soup by chance
    expect(findObject(items, "soup 3")?.unique).toBe("B");
    expect(findObject(items, "level 2 soup")?.unique).toBe("C");
    expect(findObject(items, "the cat soup 2")?.unique).toBe("C");
    expect(findObject(items, "2")?.unique).toBe("C");
    expect(findObject(items, "soup 5")).toBeUndefined();
    expect(findObject(items, "soup 6")).toBeUndefined(); // no such level, so no soup at all
    // a count before a thing is not a level
    expect(findObject(items, "1 stone")?.unique).toBe("D");
    expect(findObject(items, "C")?.unique).toBe("C"); // by its id, as the pack screen gives it
    expect(findObject(items, "E")).toBeUndefined(); // not one of ours, by id or name
  });
});
