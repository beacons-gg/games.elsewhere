import { describe, expect, test } from "bun:test";
import { GRANT_POOL, REWARD_KINDS } from "../src/puzzles.js";
import { riddleOf, riddlePolicy, riddleRewards, riddleUnique } from "../src/riddles.js";

const DM = "did:key:z6MkDM";

describe("the troll's riddle", () => {
  test("the day's riddle is the same for everyone who follows a DM, turns with the day, and is never a key", () => {
    const a = riddleOf(DM, "2026-11-20");
    expect(a.question.length).toBeGreaterThan(10);
    expect(riddleOf(DM, "2026-11-20")).toEqual(a);
    const days = Array.from(
      { length: 40 },
      (_, i) => `2026-11-${String((i % 28) + 1).padStart(2, "0")}-${i}`,
    );
    const answers = new Set(days.map((d) => riddleOf(DM, d).answer));
    expect(answers.size).toBeGreaterThan(3);
    expect(answers.has("key")).toBe(false);
    expect(answers.has("lantern")).toBe(false);
    expect(riddleUnique(DM, "2026-11-20")).not.toBe(riddleUnique(DM, "2026-11-21"));
    expect(riddleUnique(DM, "2026-11-20")).not.toBe(riddleUnique("did:key:zOther", "2026-11-20"));
  });

  test("the policy takes only the answer, six answerers, and pays each from the hoard", () => {
    const p = riddlePolicy("mushroom");
    expect(p.accept?.tags?.kind).toEqual(["mushroom"]);
    expect(p.accept?.capacity).toBe(6);
    expect(p.maxContributors).toBe(6);
    expect(p.ops.collect?.role).toBe("contributor");
    expect(p.grant).toMatchObject({ op: "collect", from: GRANT_POOL, count: 1 });
    const hoard = riddleRewards(DM, "2026-11-20");
    expect(hoard).toHaveLength(6);
    for (const h of hoard) expect(REWARD_KINDS).toContain(h.kind);
    expect(new Set(hoard.map((k) => k.unique)).size).toBe(6);
  });

  test("every question fits a room's name, which a server keeps to 64 characters", () => {
    for (let day = 0; day < 400; day++) {
      const q = riddleOf(
        "dm",
        `2026-${String(1 + (day % 12)).padStart(2, "0")}-${String(1 + (day % 28)).padStart(2, "0")}`,
      ).question;
      expect(q.length).toBeLessThanOrEqual(64);
    }
  });
});
