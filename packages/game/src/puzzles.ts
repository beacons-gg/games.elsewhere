/**
 * Puzzles are rooms whose policy the server enforces. The first one: a locked door. It takes an
 * iron key, which someone has to carry here from wherever it lay, and once it holds a key every
 * player who comes by may collect one reward from its pool, once. Which cells have a door, and
 * what a door pays, come from the seed, so every client agrees before the door exists.
 */
import type { GrantRule, Policy, Room } from "@beaconsgg/protocol-types";
import { evaluate } from "@beaconsgg/jsonlogic-profile";
import { viewCells } from "./cells.js";
import { GAME_SLUG, objectUnique } from "./ids.js";
import { listIn, OBJECT_CLASS, type ObjectKindName, type ObjectSpec } from "./objects.js";
import { rng, seedOf } from "./seed.js";

export const DOOR_TYPE = `${GAME_SLUG}-door`;
/** The one grant pool every puzzle room draws from, in the policy and in the server's ledger. */
export const GRANT_POOL = "rewards";
/** @deprecated The door's pool is the common one. */
export const DOOR_POOL = GRANT_POOL;

/** The puzzle rooms a cell may hold: at most one, so they never crowd each other. */
export type FeatureKind = "door" | "hearth" | "wall";

/**
 * How often each kind turns up: bands of one roll of the seed, taken in order. New bands go at
 * the end, so a cell that had a feature keeps it. Together it is about one cell in 32: a door in
 * 100, a hearth in 60, a wall in 200. Shrinking a band moves the cells after it, so a change of
 * rate is best made at the end.
 */
const FEATURE_BANDS: readonly (readonly [FeatureKind, number])[] = [
  ["door", 1 / 100],
  ["hearth", 1 / 60],
  ["wall", 1 / 200],
];

/** Which puzzle room a cell holds, if any: one roll of the seed decides. */
export function featureAt(cell: string): FeatureKind | undefined {
  let x = rng(seedOf(`feature:${cell}`)).next();
  for (const [kind, share] of FEATURE_BANDS) {
    if (x < share) return kind;
    x -= share;
  }
  return undefined;
}
/** How far from a door its keys may lie, in cells. */
const KEY_REACH = 3;
/** The chance a cell within reach of a door starts with a key: a handful per door, not a carpet. */
const KEY_NEAR_DOOR_CHANCE = 0.12;
/** How many rewards a door starts with. */
const DOOR_REWARDS = 6;
/** What a puzzle pays out with: the things worth carrying home. */
export const REWARD_KINDS: ObjectKindName[] = ["medal", "marble", "coin"];

/** Whether a cell has a locked door. */
export function doorAt(cell: string): boolean {
  return featureAt(cell) === "door";
}

/** A moment in a room's state, kept by the server in seconds, as milliseconds; 0 when absent. */
export function stateMs(state: Record<string, unknown>, key: string): number {
  const at = state[key];
  return typeof at === "number" ? at * 1000 : 0;
}

/** How many things a room holds. */
export function contentsCount(room: Pick<Room, "state">): number {
  return listIn(room.state, "contents").length;
}

/** Whether a door lies within `KEY_REACH` cells, this cell included. */
export function doorNear(cell: string): boolean {
  return viewCells(cell, KEY_REACH).some((row) => row.some(doorAt));
}

/** The one cell near a door that always holds a key, so no door is without one. */
function guaranteedKeyCell(door: string): string {
  const r = rng(seedOf(`doorkey:${door}`));
  const rows = r.int(KEY_REACH * 2 + 1) - KEY_REACH;
  const cols = r.int(KEY_REACH * 2 + 1) - KEY_REACH;
  const [dr, dc] = rows === 0 && cols === 0 ? [1, 0] : [rows, cols];
  const row = viewCells(door, KEY_REACH)[KEY_REACH - dr];
  return row?.[KEY_REACH + dc] ?? door;
}

/**
 * The key a cell starts with: one cell near each door always holds one, and about one cell in
 * eight around a door holds another, so a search finds a key, but not at once.
 */
export function keyScattered(cell: string): { unique: string; kind: ObjectKindName } | undefined {
  const key = { unique: objectUnique(cell, "key"), kind: "key" as const };
  // The roll first: it is one hash, the scan for doors is forty-nine.
  const rolled = rng(seedOf(`key:${cell}`)).chance(KEY_NEAR_DOOR_CHANCE);
  const doors = viewCells(cell, KEY_REACH).flat().filter(doorAt);
  if (doors.length === 0) return undefined;
  if (rolled || doors.some((d) => guaranteedKeyCell(d) === cell)) return key;
  return undefined;
}

/**
 * The door's policy: anyone may put a key in (one fits, nothing else does) and anyone may
 * collect; the grant pays one reward per account while a key is in the lock.
 */
export function doorPolicy(): Policy {
  return {
    type: DOOR_TYPE,
    ops: {
      contribute: { role: "public" },
      collect: { role: "public" },
      list: { role: "public" },
    },
    accept: { class: [OBJECT_CLASS], tags: { kind: ["key"] }, capacity: 1 },
    grant: { op: "collect", from: GRANT_POOL, count: 1, when: { count: [{ var: "contents" }] } },
  };
}

/** What a week's door pays out, with stable ids so a retried placement mints the same rewards. */
export function doorRewards(
  cell: string,
  week: number,
): { unique: string; kind: ObjectKindName }[] {
  return drawPool(`rewards:${cell}:${week}`, cell, `reward:${week}`, DOOR_REWARDS, REWARD_KINDS);
}

/**
 * The key a week's door is placed with when last week's door stood open: a door kept open stays
 * open. It is locked inside, where nothing can take it out.
 */
export function heldOpenKey(cell: string, week: number): { unique: string; kind: "key" } {
  return { unique: objectUnique(cell, `held-open:${week}`), kind: "key" };
}

/**
 * A pool of `count` things drawn from `kinds` by a seed, with ids stable under `scope` so a
 * retried placement mints the same things.
 */
export function drawPool(
  seed: string,
  scope: string,
  slot: string,
  count: number,
  kinds: readonly ObjectKindName[],
): ObjectSpec[] {
  const r = rng(seedOf(seed));
  const out: ObjectSpec[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ unique: objectUnique(scope, `${slot}:${i}`), kind: r.pick(kinds) });
  }
  return out;
}

/** A door is open once a key is in it. */
export function doorIsOpen(door: Pick<Room, "state">): boolean {
  return contentsCount(door) > 0;
}

/**
 * The server's ledger of who drew from which pool: `{ [did]: { [pool]: [uniques] } }`, or on a
 * room from before pools were named, `{ [did]: [uniques] }` for the one pool. The pool itself
 * keeps every item; the ledger says which are spoken for.
 */
export type GrantLedger = Record<string, Record<string, string[]>>;

export function ledgerOf(room: Pick<Room, "state">): GrantLedger {
  const granted = room.state.granted;
  if (typeof granted !== "object" || granted === null) return {};
  const ledger: GrantLedger = {};
  for (const [did, pools] of Object.entries(granted as Record<string, unknown>)) {
    if (Array.isArray(pools)) ledger[did] = { [GRANT_POOL]: pools as string[] };
    else if (typeof pools === "object" && pools !== null) {
      ledger[did] = pools as Record<string, string[]>;
    }
  }
  return ledger;
}

/** How many things the pool still has for accounts that have not drawn from it. */
export function poolLeft(room: Pick<Room, "state">, pool = GRANT_POOL): number {
  const drawn = Object.values(ledgerOf(room)).reduce(
    (n, pools) => n + (pools[pool]?.length ?? 0),
    0,
  );
  return Math.max(0, listIn(room.state, pool).length - drawn);
}

/** Whether an account has drawn from any of a room's pools. */
export function grantedTo(room: Pick<Room, "state">, did: string): boolean {
  return Object.values(ledgerOf(room)[did] ?? {}).some((drawn) => drawn.length > 0);
}

/** A room's grant rules, however its policy writes them: none, one, or a list. */
export function grantRules(policy: Pick<Policy, "grant">): GrantRule[] {
  const { grant } = policy;
  return grant === undefined ? [] : Array.isArray(grant) ? grant : [grant];
}

/** The pools a room's grant rules draw from, as its policy names them. */
export function grantPools(policy: Pick<Policy, "grant">): string[] {
  return grantRules(policy).map((g) => g.from);
}

/**
 * Whether a grant rule's `when` holds for a room's state, as the server reads it with Beacon's
 * own evaluator: a comparison that holds, or an integer of one or more; nothing that throws.
 */
export function rulePays(when: GrantRule["when"], state: Record<string, unknown>): boolean {
  if (when === undefined) return true;
  let result: unknown;
  try {
    result = evaluate(when, state);
  } catch {
    return false;
  }
  if (typeof result === "boolean") return result;
  return typeof result === "number" && Number.isSafeInteger(result) && result >= 1;
}

/** The pools a room's rules would pay from now. */
export function payingPools(room: Pick<Room, "state" | "policy">): string[] {
  return grantRules(room.policy)
    .filter((rule) => rulePays(rule.when, room.state))
    .map((rule) => rule.from);
}

/** Whether an account has contributed to a room: the server keeps `{ [did]: [uniques] }`. */
/** The accounts that have given a puzzle room something, from the server's record. */
export function contributorsOf(room: Pick<Room, "state">): string[] {
  const givers = room.state.contributors;
  return typeof givers === "object" && givers !== null ? Object.keys(givers) : [];
}

export function hasContributed(room: Pick<Room, "state">, did: string): boolean {
  return contributorsOf(room).includes(did);
}

/** How many rewards a door still has for accounts that have not drawn. */
export function doorRewardsLeft(door: Pick<Room, "state">): number {
  return poolLeft(door);
}

/** Whether an account has had its reward from a door. */
export function doorGrantedTo(door: Pick<Room, "state">, did: string): boolean {
  return grantedTo(door, did);
}

/** What the scene says about a door. */
export function doorText(door: Pick<Room, "state">): string {
  if (!doorIsOpen(door)) return "An iron door stands here, locked. It wants a key.";
  return doorRewardsLeft(door) > 0
    ? "The iron door stands open; something waits inside for whoever comes."
    : "The iron door stands open. Whatever was inside has been taken.";
}
