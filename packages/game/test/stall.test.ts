import { describe, expect, test } from "bun:test";
import { OBJECT_KINDS } from "../src/objects.js";
import { GRANT_POOL, grantedTo, poolLeft } from "../src/puzzles.js";
import { stallPolicy, stallUnique, stallWares } from "../src/stall.js";

const DM = "did:key:z6MkDM";

describe("the peddler's stall", () => {
  test("one stall per DM per week, stocked the same whoever places it", () => {
    expect(stallUnique(DM, 2970)).toHaveLength(26);
    expect(stallUnique(DM, 2970)).not.toBe(stallUnique(DM, 2971));
    expect(stallUnique(DM, 2970)).not.toBe(stallUnique("did:key:zOther", 2970));
    const wares = stallWares(DM, 2970);
    expect(wares).toHaveLength(12);
    expect(new Set(wares.map((w) => w.unique)).size).toBe(12);
    for (const w of wares) expect(OBJECT_KINDS).toContain(w.kind);
    expect(stallWares(DM, 2970)).toEqual(wares);
    expect(stallWares(DM, 2971).map((w) => w.kind)).not.toEqual(wares.map((w) => w.kind));
    expect(stallWares("did:key:zOther", 2970).map((w) => w.unique)).not.toEqual(
      wares.map((w) => w.unique),
    );
  });

  test("the policy: give anything, as many givers as wares, collect as a contributor, paid once", () => {
    const p = stallPolicy();
    expect(p.ops.contribute?.role).toBe("public");
    expect(p.ops.collect?.role).toBe("contributor");
    expect(p.accept?.class).toEqual(["object"]);
    expect(p.maxContributors).toBe(12);
    expect(p.grant).toMatchObject({ op: "collect", from: GRANT_POOL, count: 1 });
  });

  test("the ledger says who has traded and what is left", () => {
    const wares = stallWares(DM, 1).map((w) => ({ unique: w.unique, birth: {} }));
    const fresh = { state: { [GRANT_POOL]: wares, granted: {} } };
    expect(poolLeft(fresh)).toBe(12);
    expect(grantedTo(fresh, "did:key:zA")).toBe(false);
    const after = {
      state: {
        [GRANT_POOL]: wares,
        granted: { "did:key:zA": { [GRANT_POOL]: [wares[0]?.unique] } },
      },
    };
    expect(poolLeft(after)).toBe(11);
    expect(grantedTo(after, "did:key:zA")).toBe(true);
    expect(grantedTo(after, "did:key:zB")).toBe(false);
  });
});
