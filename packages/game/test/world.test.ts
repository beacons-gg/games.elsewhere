import { describe, expect, test } from "bun:test";
import { ULID_RE } from "@beaconsgg/protocol-types";
import { cellUnique, deterministicUlid, packUnique } from "../src/ids.js";
import { biomeOf, describeCell } from "../src/naming.js";
import { cellPolicy, jarPolicy, packPolicy, ROOM_TYPES } from "../src/policies.js";
import { paintScene } from "../src/scene.js";
import { rng, seedOf } from "../src/seed.js";

describe("seed", () => {
  test("seedOf is stable and spreads", () => {
    expect(seedOf("c290gnr")).toBe(seedOf("c290gnr"));
    expect(seedOf("c290gnr")).not.toBe(seedOf("c290gnq"));
  });

  test("rng is deterministic and in range", () => {
    const a = rng(42);
    const b = rng(42);
    for (let i = 0; i < 100; i++) {
      const x = a.next();
      expect(x).toBe(b.next());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(rng(7).int(10)).toBeLessThan(10);
    expect(() => rng(1).pick([])).toThrow(RangeError);
  });
});

describe("ids", () => {
  test("deterministic ULIDs are ULID-shaped, stable, and start with 0", () => {
    const a = deterministicUlid("x");
    expect(a).toMatch(ULID_RE);
    expect(a.startsWith("0")).toBe(true);
    expect(deterministicUlid("x")).toBe(a);
    expect(deterministicUlid("y")).not.toBe(a);
  });

  test("cell and pack ids never collide on the same input", () => {
    expect(cellUnique("c290gnr")).not.toBe(packUnique("c290gnr"));
    expect(cellUnique("c290gnr")).toMatch(ULID_RE);
    expect(packUnique("did:key:z6Mk")).toMatch(ULID_RE);
  });
});

describe("naming", () => {
  test("a generated description is deterministic", () => {
    const a = describeCell("c290gnr");
    const b = describeCell("c290gnr");
    expect(a).toEqual(b);
    expect(a.source).toBe("generated");
    expect(a.name.startsWith("the ")).toBe(true);
    expect(a.description.length).toBeGreaterThan(10);
    expect(a.biome).toBe(biomeOf("c290gnr"));
  });

  test("a place hint takes over the name and description", () => {
    const d = describeCell("c290gnr", {
      name: "Clark Park",
      category: "park",
      description: "A park.",
    });
    expect(d.name).toBe("Clark Park");
    expect(d.description).toBe("A park.");
    expect(d.source).toBe("place");
    expect(d.biome).toBe("woods");
  });

  test("a place without a description still gets generated prose", () => {
    const d = describeCell("c290gnr", { name: "Schack Art Center", category: "culture" });
    expect(d.name).toBe("Schack Art Center");
    expect(d.description.length).toBeGreaterThan(10);
    expect(d.biome).toBe("town");
  });
});

describe("policies", () => {
  test("cell policy is public and capped", () => {
    const p = cellPolicy();
    expect(p.type).toBe(ROOM_TYPES.cell);
    expect(p.ops.add?.role).toBe("public");
    expect(p.accept?.capacity).toBe(50);
  });

  test("pack policy names only the owner for contribute and take", () => {
    const p = packPolicy("did:key:zOwner");
    expect(p.ops.contribute?.role).toEqual(["did:key:zOwner"]);
    expect(p.ops.take?.role).toEqual(["did:key:zOwner"]);
    expect(p.ops.list?.role).toBe("public");
    expect(p.ops.add).toBeUndefined();
  });

  test("jar closes when empty", () => {
    expect(jarPolicy("stone", 10).onEmpty).toBe("close");
  });
});

describe("scene", () => {
  test("paints the requested size and is deterministic", () => {
    const a = paintScene("c290gnr", "shore", 36, 24);
    const b = paintScene("c290gnr", "shore", 36, 24);
    expect(a.width).toBe(36);
    expect(a.height).toBe(24);
    expect(a.pixels).toHaveLength(24);
    for (const row of a.pixels) {
      expect(row).toHaveLength(36);
      for (const px of row) for (const c of px) expect(c).toBeGreaterThanOrEqual(0);
    }
    expect(a).toEqual(b);
    expect(paintScene("c290gnq", "shore", 36, 24)).not.toEqual(a);
  });
});
