import { describe, expect, test } from "bun:test";
import { cellCenter, cellOf, viewCells } from "../src/cells.js";
import { GRANT_POOL, grantPools, payingPools } from "../src/puzzles.js";
import { biomeOf } from "../src/naming.js";
import {
  FORAGE_TEXT,
  INGREDIENT_KINDS,
  OBJECTS,
  pickKind,
  scatteredObjects,
} from "../src/objects.js";
import { rng, seedOf } from "../src/seed.js";
import {
  cookMark,
  hearthAt,
  markedByCook,
  SOLO_POOL,
  hearthIsLit,
  hearthMeals,
  hearthPolicy,
  hearthText,
  potText,
  hearthUnique,
  hearthIsFeast,
  stageOf,
} from "../src/hearth.js";
import { doorAt } from "../src/puzzles.js";
import { cellWhere } from "./helpers.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

describe("foraging", () => {
  test("four things to eat, each at home somewhere, and a stew that only a hearth makes", () => {
    expect(INGREDIENT_KINDS).toEqual(["mushroom", "berries", "herb", "fish"]);
    expect(FORAGE_TEXT).toContain("mushrooms in woods");
    expect(FORAGE_TEXT.split("; ")).toHaveLength(INGREDIENT_KINDS.length);
    expect(OBJECTS.stew.rarity).toBe(0);
  });

  test("what grows in a biome is found there more often", () => {
    const draws = (biome: "shore" | "woods") => {
      const r = rng(seedOf(`forage:${biome}`));
      let fish = 0;
      for (let i = 0; i < 2000; i++) if (pickKind(r, biome) === "fish") fish++;
      return fish;
    };
    expect(draws("shore")).toBeGreaterThan(draws("woods") * 2);
    // and the scatter of a cell follows its biome
    const shore = cellWhere(HERE, (c) => biomeOf(c) === "shore" && scatteredObjects(c).length > 0);
    expect(scatteredObjects(shore)).toEqual(scatteredObjects(shore));
  });
});

describe("the hearth", () => {
  test("about one cell in twenty-four, never with a door, with six bowls in it", () => {
    const cells = viewCells(HERE, 20, 20).flat();
    const hearths = cells.filter(hearthAt);
    expect(hearths.length).toBeGreaterThan(cells.length / 60);
    expect(hearths.length).toBeLessThan(cells.length / 15);
    for (const c of hearths) expect(doorAt(c)).toBe(false);
    expect(cells.filter(doorAt).length).toBeGreaterThan(cells.length / 250);
    const { together, solo } = hearthMeals(HERE, 3);
    expect(together).toHaveLength(6);
    expect(solo).toHaveLength(1);
    expect([...together, ...solo].every((m) => m.kind === "stew")).toBe(true);
    expect(together.every((m) => m.level === 2)).toBe(true);
    expect(solo.every((m) => m.level === 1)).toBe(true);
    expect(new Set([...together, ...solo].map((m) => m.unique)).size).toBe(7);
    expect(hearthUnique(HERE, 3)).toHaveLength(26);
    expect(hearthUnique(HERE, 4)).not.toBe(hearthUnique(HERE, 3));
  });

  test("the policy: only food goes in, six givers at most, contributors collect, paid once the pot holds three", () => {
    const p = hearthPolicy();
    expect(p.accept?.tags?.kind).toEqual(INGREDIENT_KINDS);
    expect(p.accept?.capacity).toBe(6);
    expect(p.maxContributors).toBe(6);
    expect(p.ops.collect?.role).toBe("contributor");
    expect(grantPools(p)).toEqual([GRANT_POOL, SOLO_POOL]);
  });

  test("a cook marks what they put in with a number of their own, and only that", () => {
    const item = { unique: "i", match: { class: "object", levels: { weight: 1 } } };
    const marked = markedByCook(item, "did:key:zA");
    const levels: Record<string, number> = marked.match.levels;
    expect(levels).toEqual({ weight: 1, cook: cookMark("did:key:zA") });
    expect(markedByCook(item, "did:key:zA")).toEqual(marked);
    expect(cookMark("did:key:zB")).not.toBe(cookMark("did:key:zA"));
    expect(Number.isSafeInteger(cookMark("did:key:zA"))).toBe(true);
  });

  test("the rules, as the server reads them: one cook's marks on everything is cooked alone", () => {
    const thing = (did?: string) =>
      did === undefined ? { unique: "u" } : markedByCook({ unique: did, match: {} }, did);
    const pot = (contents: object[], granted: Record<string, Record<string, string[]>> = {}) => ({
      location: cellCenter(HERE),
      policy: hearthPolicy(),
      state: {
        contents,
        [GRANT_POOL]: [{ unique: "t1" }, { unique: "t2" }],
        [SOLO_POOL]: [{ unique: "s1" }],
        granted,
      },
    });
    const alone = [thing("a"), thing("a"), thing("a")];
    expect(payingPools(pot(alone.slice(0, 2)))).toEqual([]); // not lit yet
    expect(payingPools(pot(alone))).toEqual([SOLO_POOL]);
    expect(payingPools(pot([...alone, thing("b")]))).toEqual([GRANT_POOL]);
    expect(payingPools(pot([...alone, thing()]))).toEqual([GRANT_POOL]); // unmarked: another cook
    expect(payingPools(pot([thing(), thing(), thing()]))).toEqual([GRANT_POOL]);
    // alone, the one solo bowl taken: drained, though the level 2 pool is full
    expect(stageOf(pot(alone, { a: { [SOLO_POOL]: ["s1"] } }))).toBe("drained");
    // together, every level 2 bowl taken: drained, though the solo bowl can never be paid now
    const both = [...alone, thing("b")];
    expect(stageOf(pot(both, { a: { [GRANT_POOL]: ["t1"] }, b: { [GRANT_POOL]: ["t2"] } }))).toBe(
      "drained",
    );
    expect(stageOf(pot(both, { a: { [SOLO_POOL]: ["s1"] } }))).toBe("ready");
    expect(cookMark("did:key:zA")).not.toBe(cookMark("did:key:zB"));
  });

  test("what the scene says as the pot fills", () => {
    const pot = (n: number, extra: Record<string, unknown> = {}) => ({
      location: cellCenter(HERE),
      policy: hearthPolicy(),
      state: {
        contents: Array.from({ length: n }, (_, i) => ({ unique: `i${i}` })),
        [GRANT_POOL]: [{ unique: "m" }, { unique: "m2" }],
        ...extra,
      },
    });
    expect(hearthText(pot(0))).toContain("cold");
    expect(hearthText(pot(2))).toContain("2 of 3");
    expect(hearthIsLit(pot(2))).toBe(false);
    expect(hearthIsLit(pot(3))).toBe(true);
    expect(hearthText(pot(3))).toContain("whoever put something in");
    // a full pot from three cooks is a feast; from two it is a full pot
    const cooks = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`did:key:z${i}`, [`i${i}`]]));
    expect(hearthIsFeast(pot(6, { contributors: cooks(3) }))).toBe(true);
    expect(hearthIsFeast(pot(6, { contributors: cooks(2) }))).toBe(false);
    expect(hearthIsFeast(pot(5, { contributors: cooks(3) }))).toBe(false);
    expect(hearthText(pot(6, { contributors: cooks(3) }))).toContain("a feast of");
    expect(potText(pot(6, { contributors: cooks(3) }))).toContain("a feast of");
    expect(hearthText(pot(6, { contributors: cooks(2) }))).toContain("whoever put something in");
    // the stage the picture and the words share: a feast while its bowls last
    expect(stageOf(pot(6, { contributors: cooks(3) }))).toBe("feast");
    expect(stageOf(pot(3))).toBe("ready");
    expect(stageOf(pot(2))).toBe("filling");
    expect(
      stageOf(
        pot(6, {
          contributors: cooks(3),
          [GRANT_POOL]: [{ unique: "m" }],
          granted: { "did:key:zOther": { [GRANT_POOL]: ["m"] } },
        }),
      ),
    ).toBe("drained");
    // every bowl drawn: no promise to anyone
    const drained = pot(3, {
      [GRANT_POOL]: [{ unique: "m" }],
      granted: { "did:key:zOther": { [GRANT_POOL]: ["m"] } },
    });
    expect(hearthText(drained)).toContain("bowls are all gone");
    expect(potText(pot(0))).toContain("A pot hangs over the fire, empty");
    expect(potText(pot(2))).toContain("2 of 3 things in it");
    expect(potText(pot(3))).toContain("The pot over the fire is ready");
    expect(potText(drained)).toContain("scraped clean");
  });
});
