import { describe, expect, test } from "bun:test";
import { cellOf, exits, step, viewAround } from "../src/cells.js";
import { GAME_SLUG } from "../src/ids.js";
import {
  NPC_NAMES,
  CHARACTER_NAMES,
  NPC_STEP_MS,
  NPCS,
  npcLeg,
  npcMatch,
  npcMovement,
  npcOf,
  npcRoute,
  npcSays,
  soupNudge,
  npcScoutConfig,
  npcUnique,
  weekOf,
  feedingPolicy,
  feedingUnique,
  feedingFresh,
  isFeedingOf,
  DOG_FOLLOW_MS,
  feedingType,
} from "../src/npcs.js";
import { isFood } from "../src/objects.js";
import { doorAt } from "../src/puzzles.js";
import { cellWhere } from "./helpers.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
/** A small explored patch: a cross of five cells. */
const PATCH = [HERE, ...Object.values(exits(HERE))];

describe("npcs", () => {
  test("a route is the same for the same week and explored set, and differs by week", () => {
    const a = npcRoute("troll", PATCH, 1000);
    const b = npcRoute("troll", [...PATCH].reverse(), 1000);
    expect(a).toEqual(b);
    expect(a).toHaveLength(40);
    expect(npcRoute("troll", PATCH, 1001)).not.toEqual(a);
    expect(npcRoute("dog", PATCH, 1000)).not.toEqual(a);
  });

  test("a route stays on explored cells when it can, and each step is a neighbor", () => {
    const route = npcRoute("lamplighter", PATCH, 7);
    const known = new Set(PATCH);
    for (const cell of route) expect(known.has(cell)).toBe(true);
    for (let i = 1; i < route.length; i++) {
      expect(Object.values(exits(route[i - 1] as string))).toContain(route[i] as string);
    }
  });

  test("one explored cell: the route steps off it and straight back, never further", () => {
    const route = npcRoute("peddler", [HERE], 7, 12);
    expect(route[0]).toBe(HERE);
    expect(route.every((c) => c === HERE || Object.values(exits(HERE)).includes(c))).toBe(true);
    expect(route.filter((c) => c === HERE).length).toBe(6);
    expect(npcRoute("peddler", [], 7)).toEqual([]);
  });

  test("isolated explored cells: a walk steps off one and comes straight back", () => {
    const far = step(step(step(HERE, "east"), "east"), "east");
    const known = new Set([HERE, far]);
    for (const npc of NPC_NAMES) {
      const route = npcRoute(npc, [...known], 3, 30);
      let away = 0;
      for (const cell of route) {
        away = known.has(cell) ? 0 : away + 1;
        expect(away).toBeLessThanOrEqual(1);
      }
    }
  });

  test("a leg follows the clock from the start of the week, and loops", () => {
    const route = [HERE, step(HERE, "north"), step(HERE, "east")];
    const weekStart = weekOf(1_800_000_000_000) * 7 * 86_400_000;
    expect(npcLeg(route, weekStart)).toEqual({
      from: HERE,
      to: route[1] as string,
      startedAt: weekStart,
    });
    const later = weekStart + 4 * NPC_STEP_MS + 1000;
    expect(npcLeg(route, later)).toEqual({
      from: route[1] as string,
      to: route[2] as string,
      startedAt: weekStart + 4 * NPC_STEP_MS,
    });
    const m = npcMovement(npcLeg(route, later));
    expect(m.speedKmh).toBeGreaterThan(1);
    expect(m.speedKmh).toBeLessThan(5);
    expect(m.locationTimestamp).toBe(new Date(weekStart + 4 * NPC_STEP_MS).toISOString());
  });

  test("a feeding takes one piece of food while fresh, and goes stale on the server's clock", () => {
    const p = feedingPolicy("dog");
    // the troll takes only a bowl, in a room of a type and an id of its own
    expect(feedingPolicy("troll").accept?.tags?.kind).toEqual(["stew"]);
    expect(feedingType("troll")).not.toBe(feedingType("dog"));
    expect(p.ops.contribute).toEqual({ role: "public", phase: "fresh" });
    expect(p.accept?.tags?.kind).toContain("stew");
    expect(p.accept?.tags?.kind).toContain("fish");
    expect(p.accept?.capacity).toBe(1);
    expect(p.lifecycle?.phases).toEqual(["fresh", "stale"]);
    expect(p.derived?.staleAt).toEqual({ "+": [{ var: "placedAt" }, DOG_FOLLOW_MS / 1000] });
    expect(isFood({ birth: { kind: "stew" } })).toBe(true);
    expect(isFood({ birth: { kind: "berries" } })).toBe(true);
    expect(isFood({ birth: { kind: "stone" } })).toBe(false);
    const t = 1_800_000_000_000;
    expect(feedingUnique("dm", "me", t, "dog")).toBe(
      feedingUnique("dm", "me", t + DOG_FOLLOW_MS - 1, "dog"),
    );
    expect(feedingUnique("dm", "me", t, "dog")).not.toBe(
      feedingUnique("dm", "me", t + DOG_FOLLOW_MS, "dog"),
    );
    expect(feedingUnique("dm", "me", t, "dog")).not.toBe(feedingUnique("dm", "you", t, "dog"));
    expect(feedingUnique("dm", "me", t, "dog")).not.toBe(feedingUnique("dm", "me", t, "troll"));
    const fed = { policy: feedingPolicy("dog"), state: { staleAt: 1_800_001_200 } };
    expect(feedingFresh(fed, 1_800_001_199_000)).toBe(true);
    expect(feedingFresh(fed, 1_800_001_200_000)).toBe(false);
    // as the server gates it: no `staleAt` yet is no move to stale
    expect(feedingFresh({ policy: fed.policy, state: {} }, t)).toBe(true);
  });

  test("a feeding is the game's when its id is the one derived for its placer and time", () => {
    const t = 1_800_000_000_000;
    const placedAt = Math.floor(t / 1000);
    const mine = {
      id: `${feedingUnique("dm", "me", t, "dog")}@h`,
      placedBy: "me",
      state: { placedAt },
    };
    expect(isFeedingOf("dm", mine, "dog")).toBe(true);
    // placed just before the window turned, stamped just after: still the game's
    const edge = { ...mine, state: { placedAt: placedAt + DOG_FOLLOW_MS / 1000 } };
    expect(isFeedingOf("dm", edge, "dog")).toBe(true);
    expect(isFeedingOf("other", mine, "dog")).toBe(false);
    expect(isFeedingOf("dm", { ...mine, placedBy: "you" }, "dog")).toBe(false);
    expect(isFeedingOf("dm", { ...mine, id: "0FORGED000000000000000000A@h" }, "dog")).toBe(false);
    expect(isFeedingOf("dm", { ...mine, state: {} }, "dog")).toBe(false);
  });

  test("a character's scout is recognized by its signed config, and only in this game", () => {
    for (const npc of CHARACTER_NAMES) {
      expect(npcUnique(npc)).toHaveLength(26);
    }
    for (const npc of NPC_NAMES) {
      expect(npcOf({ game: GAME_SLUG, config: npcScoutConfig(npc) })).toBe(npc);
    }
    expect(npcOf({ game: GAME_SLUG, config: { kind: "player" } })).toBeUndefined();
    // a name it went by before: scouts and stand signs written then still read
    expect(npcOf({ game: GAME_SLUG, config: { kind: "npc", npc: "hare" } })).toBe("rabbit");
    expect(npcOf({ game: GAME_SLUG, config: { kind: "npc", npc: "toString" } })).toBeUndefined();
    expect(npcOf({ game: GAME_SLUG, config: { kind: "npc", npc: "dragon" } })).toBeUndefined();
    expect(npcOf({ game: "other", config: npcScoutConfig("troll") })).toBeUndefined();
  });

  test("a character is named by its kind or any word of its name", () => {
    const here = NPC_NAMES.map((npc) => ({ game: GAME_SLUG, config: npcScoutConfig(npc) }));
    expect(npcMatch(here, "troll")).toBe("troll");
    expect(npcMatch(here, "Stray")).toBe("dog");
    expect(npcMatch(here, "the lamplighter")).toBe("lamplighter");
    expect(npcMatch(here, "the grey cat")).toBe("cat"); // spelled the British way
    expect(npcMatch(here, "the")).toBeUndefined();
    expect(npcMatch(here, "dragon")).toBeUndefined();
    expect(npcMatch(here, "")).toBeUndefined();
  });

  test("talk: a rumor of the nearest door in view, or a line, stable for the day", () => {
    const byDoor = cellWhere(HERE, doorAt);
    const DAY = 86_400_000;
    const noon = Date.UTC(2026, 10, 1, 20);
    const said = new Set<string>();
    for (let d = 0; d < 20; d++) said.add(npcSays("troll", byDoor, noon + d * DAY));
    expect(said.size).toBeGreaterThan(2);
    // standing on the door, the rumor is of the next one, never "right here"
    const rumors = [...said].filter((s) => s.startsWith('"Door," says the troll. "'));
    expect(rumors.length).toBeGreaterThan(0);
    for (const r of rumors) expect(r).toMatch(/"It is (a block|\d+ blocks) /);
    expect(npcSays("troll", byDoor, noon)).toBe(npcSays("troll", byDoor, noon + 3_600_000));
    // with no door in view, only the lines
    const quiet = cellWhere(HERE, (c) => !viewAround(c).flat().some(doorAt));
    for (let d = 0; d < 10; d++) {
      const line = npcSays("dog", quiet, noon + d * DAY);
      expect((NPCS.dog.lines as readonly string[]).includes(line)).toBe(true);
    }
    // an animal sometimes says a soup would tell where the piggy bank is; a character never
    const cat = Array.from({ length: 30 }, (_, d) => npcSays("cat", quiet, noon + d * DAY));
    expect(cat).toContain(soupNudge("cat"));
    expect(cat.some((s) => (NPCS.cat.lines as readonly string[]).includes(s))).toBe(true);
    expect([...said].some((s) => s.includes("a bowl of soup might"))).toBe(false);
  });
});
