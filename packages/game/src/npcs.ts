/**
 * The people who live here when no player does. Each is a scout the DM reports walking a loop
 * over cells players have explored; the loop and the pace come from the seed and the week, so
 * every client, and every DM that restarts, agrees on where a character is right now. The
 * animals (`animals.ts`) are NPCs too, many of each kind, which the DM sends to wherever players
 * are; they share this table, so a session names, shows and hears them as it does a character.
 */
import { distanceMeters } from "@beaconsgg/geo";
import type { Policy, ScoutSummary } from "@beaconsgg/protocol-types";
import { ANIMALS, type AnimalName } from "./animals.js";
import { cellCenter, exits, viewAround } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import {
  FOOD_KINDS,
  nameMatches,
  OBJECT_CLASS,
  objectKindOf,
  type ObjectKindName,
} from "./objects.js";
import { closest, whereabouts, whereaboutsText } from "./orientation.js";
import { doorAt, stateMs } from "./puzzles.js";
import { capital } from "./prose.js";
import { rng, seedOf } from "./seed.js";
import { cellDay } from "./supply.js";

export interface NpcKind {
  /** How the character is named in a list: "a troll". */
  name: string;
  /** What `look troll` says. */
  description: string;
  /** Said when the character walks into the player's cell. */
  passing: string;
  /** Said when the player finds the character already here. */
  here: string;
  /** What the character says when spoken to, one picked a day. */
  lines: readonly string[];
  /** How the character tells of a door: `{where}` is "2 blocks north" or the like. */
  rumor: string;
  /** What the character will eat, when it eats at all. */
  eats?: readonly ObjectKindName[];
}

/** The DM's own characters: one of each, walking a loop near the spawn. */
export const CHARACTERS = {
  troll: {
    name: "a troll",
    description:
      "Gray as a curbstone and about as talkative. It counts on its fingers, loses its place, and starts again. It does not seem to mind you.",
    passing: "A troll lumbers through, counting something on its fingers.",
    here: "A troll sits on its heels here, counting something on its fingers.",
    lines: [
      "The troll holds up seven fingers, frowns, and folds one down.",
      '"Bridges," says the troll. "There used to be bridges. Now it is all doors."',
      "The troll looks at your pack for a long moment and says nothing.",
    ],
    rumor: '"Door," says the troll. "It is {where}. Key is not mine. Never was."',
    eats: ["stew"],
  },
  lamplighter: {
    name: "the lamplighter",
    description:
      "A small woman with a long pole and a tin of oil at her hip. The lamps she tends are not ones you can see. She knows every street by how dark it gets.",
    passing: "The lamplighter passes with her pole on her shoulder, and nods.",
    here: "The lamplighter is here, trimming a wick that does not need it.",
    lines: [
      '"Mind the dark patches," says the lamplighter. "Something always gets left in them."',
      '"I light them, they go out, I light them. You get used to it."',
      '"Walk the same street twice and it is a different street. That is the trick of this place."',
    ],
    rumor: '"There is an iron door {where}," says the lamplighter, "if you have the key for it."',
  },
  dog: {
    name: "a stray dog",
    description:
      "A rangy dog of no particular color, ribs showing, tail up. It has been everywhere and belongs nowhere, and it looks at you as if you might be worth following.",
    passing: "A stray dog trots past, busy with somewhere to be.",
    here: "A stray dog is here, sniffing at the ground.",
    lines: [
      "The dog wags once, politely, and goes back to sniffing.",
      "The dog looks at your pack, then at you, then at your pack.",
      "The dog yawns enormously.",
    ],
    rumor: "The dog looks {where}, whines, and looks back at you.",
    eats: FOOD_KINDS,
  },
  peddler: {
    name: "a peddler",
    description:
      "A stooped figure under a pack twice his size, hung with pans, bottles and things with no names. He sells nothing you ask for and everything you did not.",
    passing: "A peddler goes by, pack clinking, and does not stop.",
    here: "A peddler is resting here on an upturned pack.",
    lines: [
      '"Buying? No. Selling? Also no. Resting," says the peddler.',
      '"Everything in this pack was lying about somewhere once. Same as everything in yours."',
      '"Coins, medals, marbles. People will carry anything if a door gave it to them."',
    ],
    rumor: '"Doors? There is one {where}," says the peddler. "I do not sell keys. Nobody does."',
  },
} as const satisfies Record<string, NpcKind>;

/** Every NPC: the characters and the animals. */
export const NPCS = { ...CHARACTERS, ...ANIMALS };

export type CharacterName = keyof typeof CHARACTERS;
export type NpcName = keyof typeof NPCS;
export const CHARACTER_NAMES = Object.keys(CHARACTERS) as CharacterName[];
export const NPC_NAMES = Object.keys(NPCS) as NpcName[];

/** An NPC as the sentence that follows calls it: "the gray cat", "the troll". */
export function npcCalled(npc: NpcName): string {
  return `the ${NPCS[npc].name.replace(/^(a|an|the) /, "")}`;
}

/** Whether an NPC is an animal: one of many the DM sends to players, not a character. */
export function isAnimal(npc: NpcName): npc is AnimalName {
  return npc in ANIMALS;
}

/** The signed, unchanging config of a character's scout. */
export type NpcScoutConfig = { kind: "npc"; npc: NpcName };

export function npcScoutConfig(npc: NpcName): NpcScoutConfig {
  return { kind: "npc", npc };
}

/** The scout id of a character: one per character, whoever the DM is. */
export function npcUnique(npc: CharacterName): string {
  return deterministicUlid(`${GAME_SLUG}:npc:${npc}`);
}

/**
 * Which character a scout claims to be, or undefined for a player's scout or another game's. The
 * config is signed by whoever reported the scout, so this says what it claims, not who reported
 * it: a session shows a character only when the DM's account reported it.
 */
export function npcOf(scout: Pick<ScoutSummary, "game" | "config">): NpcName | undefined {
  if (scout.game !== GAME_SLUG || scout.config.kind !== "npc") return undefined;
  return npcNamed(scout.config.npc);
}

/** Names an NPC went by before, which things written then still carry: the hare is a rabbit. */
const FORMERLY: ReadonlyMap<string, NpcName> = new Map([["hare", "rabbit"]]);

/** The NPC a name read from the world is, by the name it goes by now; undefined for none. */
export function npcNamed(name: unknown): NpcName | undefined {
  if (typeof name !== "string") return undefined;
  return Object.hasOwn(NPCS, name) ? (name as NpcName) : FORMERLY.get(name);
}

/**
 * The character the player names among some scouts: by the kind ("troll") or any word of the
 * name ("stray dog", "the troll"), as things are named. The first match wins.
 */
export function npcMatch(
  scouts: readonly Pick<ScoutSummary, "game" | "config">[],
  text: string,
): NpcName | undefined {
  for (const scout of scouts) {
    const npc = npcOf(scout);
    if (npc && nameMatches(text, npc, NPCS[npc].name)) return npc;
  }
  return undefined;
}

/**
 * What a character says when spoken to: often a rumor of the nearest iron door in the player's
 * view (not one in this very cell, which the player can see), told from where the player stands;
 * otherwise one of its lines. The pick turns with the day, in the cell's own time, and with the
 * cell, so the same character says different things on different corners.
 */
export function npcSays(
  npc: NpcName,
  playerCell: string,
  nowMs: number,
  /** News the character may pass on instead, such as last week's lottery win. */
  gossip?: string,
): string {
  const day = cellDay(playerCell, nowMs);
  const r = rng(seedOf(`talk:${npc}:${day}:${playerCell}`));
  // The roll first: the scan for doors is a hundred and thirty-five hashes.
  const rumor = r.chance(0.6);
  const line = r.pick(NPCS[npc].lines);
  // An animal knows where the piggy bank is, and says, in its way, that a soup would tell it.
  if (isAnimal(npc) && r.chance(NUDGE_CHANCE)) return soupNudge(npc);
  if (gossip && r.chance(GOSSIP_CHANCE)) return gossip;
  return (rumor && doorRumor(npc, playerCell)) || line;
}

/** How often a character with news passes it on. */
const GOSSIP_CHANCE = 0.4;

/** How often an animal spoken to hints that a soup would tell where the piggy bank is. */
const NUDGE_CHANCE = 0.35;

/** An animal's look that says a soup might get the piggy bank out of it. */
export function soupNudge(animal: AnimalName): string {
  return `${capital(npcCalled(animal))} looks at you, as if a bowl of soup might set it telling of something shiny.`;
}

/**
 * A character's word of the nearest iron door in view of a cell, told from there; none when no
 * door is in view but the cell's own.
 */
export function doorRumor(npc: NpcName, cell: string): string | undefined {
  const door = viewAround(cell)
    .flat()
    .filter(doorAt)
    .map((c) => whereabouts(cell, c))
    .filter((w) => w.blocks > 0)
    .sort((a, b) => a.blocks - b.blocks)[0];
  return door && NPCS[npc].rumor.replace("{where}", whereaboutsText(door));
}

/**
 * A feeding: a small room a player places where they feed the dog, with the food in it. It is
 * `fresh` for a while by the server's clock, then `stale`; the DM follows the newest fresh one's
 * placer, so nothing about the dog's loyalty lives anywhere but on the server.
 */
export const FEEDING_TYPE = `${GAME_SLUG}-feeding`;
/** How long the dog follows the last to feed it. */
export const DOG_FOLLOW_MS = 20 * 60_000;

/** The table by name, for reading the optional fields. */
const KIND: Record<NpcName, NpcKind> = NPCS;

/** What a character eats, when it eats at all. */
export function dietOf(npc: NpcName): readonly ObjectKindName[] | undefined {
  return KIND[npc].eats;
}

/** Whether a character eats a thing: by its diet, which the dog has whole and the troll cooked. */
export function eats(npc: NpcName, item: { birth: Record<string, unknown> }): boolean {
  const kind = objectKindOf(item.birth);
  return kind !== undefined && (dietOf(npc)?.includes(kind) ?? false);
}

/**
 * What tells one character's feedings from another's in their ids and types. The dog's feedings
 * came first and have none, so a client on an older build and a newer one still place and read
 * the same rooms for the dog.
 */
function feedingSuffix(npc: NpcName): string {
  return npc === "dog" ? "" : `-${npc}`;
}

/** One feeding per DM, player, character and follow window, so a second feed in the window is the same room. */
export function feedingUnique(
  dmDid: string,
  playerDid: string,
  nowMs: number,
  npc: NpcName,
): string {
  const kind = `feeding${feedingSuffix(npc)}`;
  return deterministicUlid(`${GAME_SLUG}:${kind}:${dmDid}:${playerDid}:${feedingWindow(nowMs)}`);
}

/** The follow window a moment falls in. */
export function feedingWindow(nowMs: number): number {
  return Math.floor(nowMs / DOG_FOLLOW_MS);
}

/**
 * Whether a room is a feeding of one of this DM's characters as the game
 * places them: its id is the one the game derives for its placer at its placement time (or a
 * window either side, for a placement on the boundary), so a room of the type with a policy of
 * its own is not.
 */
export function isFeedingOf(
  dmDid: string,
  feeding: { id: string; placedBy: string; state: Record<string, unknown> },
  npc: NpcName,
): boolean {
  return placedInWindow(feeding, (at) => feedingUnique(dmDid, feeding.placedBy, at, npc));
}

/**
 * Whether a feeding's id is the one derived for the moment it was placed, or a follow window
 * either side, for one placed on a boundary: so a room of the type with an id of its own is not
 * one the game placed.
 */
export function placedInWindow(
  feeding: { id: string; state: Record<string, unknown> },
  derive: (atMs: number) => string,
): boolean {
  const placedAt = stateMs(feeding.state, "placedAt");
  if (placedAt === 0) return false;
  const unique = feeding.id.split("@")[0];
  return [-1, 0, 1].some((shift) => derive(placedAt + shift * DOG_FOLLOW_MS) === unique);
}

/** A feeding's clock: `fresh` for the follow window from placement, then `stale`. */
export const FEEDING_CLOCK = {
  lifecycle: { phases: ["fresh", "stale"], transitions: { stale: "staleAt" } },
  derived: { staleAt: { "+": [{ var: "placedAt" }, DOG_FOLLOW_MS / 1000] } },
} satisfies Pick<Policy, "lifecycle" | "derived">;

/** A character's feeding rooms' type: the dog's is `FEEDING_TYPE`, another's is named for it. */
export function feedingType(npc: NpcName): string {
  return `${FEEDING_TYPE}${feedingSuffix(npc)}`;
}

/** Food goes in while fresh; fresh ends on the server's clock; a stale feeding is closed by it. */
export function feedingPolicy(npc: NpcName): Policy {
  return {
    type: feedingType(npc),
    ops: {
      contribute: { role: "public", phase: "fresh" },
      list: { role: "public" },
    },
    accept: { class: [OBJECT_CLASS], tags: { kind: [...(dietOf(npc) ?? [])] }, capacity: 1 },
    ...FEEDING_CLOCK,
    onEmpty: "close",
  };
}

/** When a feeding went or goes stale, in milliseconds, from what the server derived. */
export function feedingStaleAt(feeding: { state: Record<string, unknown> }): number {
  return stateMs(feeding.state, "staleAt");
}

/** Whether a feeding is still fresh at a moment, by the server's own timeline. */
export function feedingFresh(feeding: { state: Record<string, unknown> }, nowMs: number): boolean {
  return feedingStaleAt(feeding) > nowMs;
}

/** How long a character spends on each cell of its loop. About a walk. */
export const NPC_STEP_MS = 3 * 60_000;
/** How many cells a loop has: with the pace, a two-hour round. */
export const NPC_ROUTE_LENGTH = 40;
const WEEK_MS = 7 * 86_400_000;

/** The week a moment is in, counted from the epoch, so every clock agrees. */
export function weekOf(ms: number): number {
  return Math.floor(ms / WEEK_MS);
}

/** The day a week began, by UTC: "2026-11-19", a Thursday. */
export function weekBegan(week: number): string {
  return new Date(week * WEEK_MS).toISOString().slice(0, 10);
}

/**
 * A character's loop for a week over the cells players have explored: it starts somewhere they
 * have been, prefers cells it has not just walked, and strays off the explored map only when
 * there is nowhere else to go, heading for the nearest explored cell until it is back on it.
 * With nothing explored there is no route.
 */
export function npcRoute(
  npc: NpcName,
  explored: readonly string[],
  week: number,
  length = NPC_ROUTE_LENGTH,
): string[] {
  const known = new Set(explored);
  if (known.size === 0) return [];
  const r = rng(seedOf(`npc:${npc}:${week}`));
  const sorted = [...known].sort();
  let cell = r.pick(sorted);
  const route = [cell];
  /** Where to head when off the map: the nearest explored cell, chosen on leaving. */
  let goal: string | undefined;
  while (route.length < length) {
    const around = Object.values(exits(cell));
    const recent = new Set(route.slice(-4));
    const onMap = around.filter((c) => known.has(c));
    const fresh = onMap.filter((c) => !recent.has(c));
    if (fresh.length) cell = r.pick(fresh);
    else if (onMap.length) cell = r.pick(onMap);
    else {
      goal ??= closest(sorted, cell);
      cell = closest(around, goal);
    }
    if (known.has(cell)) goal = undefined;
    route.push(cell);
  }
  return route;
}

export interface NpcLeg {
  from: string;
  to: string;
  /** When the character left `from`. */
  startedAt: number;
}

/** Where on its loop a character is at a moment: the cell it is leaving, and the next. */
export function npcLeg(route: readonly string[], now: number, stepMs = NPC_STEP_MS): NpcLeg {
  const first = route[0];
  if (first === undefined) throw new RangeError("a route needs at least one cell");
  const origin = weekOf(now) * WEEK_MS;
  const steps = Math.floor((now - origin) / stepMs);
  const i = steps % route.length;
  return {
    from: route[i] ?? first,
    to: route[(i + 1) % route.length] ?? first,
    startedAt: origin + steps * stepMs,
  };
}

/** The movement to report for a leg: it arrives when the next step begins. */
export function npcMovement(leg: NpcLeg, stepMs = NPC_STEP_MS) {
  const from = cellCenter(leg.from);
  const to = cellCenter(leg.to);
  const meters = distanceMeters(from, to);
  return {
    lastKnownLocation: from,
    locationTimestamp: new Date(leg.startedAt).toISOString(),
    destination: to,
    speedKmh: Math.max(0.1, (meters / 1000) * (3_600_000 / stepMs)),
  };
}
