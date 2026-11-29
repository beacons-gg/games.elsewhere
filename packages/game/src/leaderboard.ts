/**
 * The leaderboard (`doc/lore.md`): a monthly count of the soup each player gave away. It is a room
 * at the spawn, one a month, that only the DM writes to: for each soup given (one fed to an
 * animal, or a stand's bowls when it is set up) the DM adds a record of who gave it and how many
 * bowls it counts. The board is the sum per player; the server's total is the sum of all.
 */
import type { OpaqueItem, Policy } from "@beaconsgg/protocol-types";
import { cellCenter } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { listIn } from "./objects.js";
import { plainText } from "./prose.js";

const LEADERBOARD_TYPE = `${GAME_SLUG}-leaderboard`;
export const GIVEN_CLASS = `${GAME_SLUG}-given`;
/** The most records a month's board keeps: more than a small world gives, small enough to read. */
const LEADERBOARD_CAPACITY = 5_000;
/** What a giver never seen by name is called. */
const STRANGER = "a stranger";
/** The longest name a record keeps. */
const NAME_MAX = 32;

/** The month a moment is in, by UTC: "2026-11". */
export function monthOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

/** A DM's board for a month. */
export function leaderboardUnique(dmDid: string, month: string): string {
  return deterministicUlid(`${GAME_SLUG}:leaderboard:${dmDid}:${month}`);
}

/** The DM adds; anyone reads. */
function leaderboardPolicy(dmDid: string): Policy {
  return {
    type: LEADERBOARD_TYPE,
    ops: { add: { role: [dmDid] }, list: { role: "public" } },
    accept: { class: [GIVEN_CLASS], capacity: LEADERBOARD_CAPACITY },
  };
}

export function leaderboardSpec(cell: string, dmDid: string, month: string) {
  return {
    unique: leaderboardUnique(dmDid, month),
    type: LEADERBOARD_TYPE,
    policy: leaderboardPolicy(dmDid),
    location: cellCenter(cell),
    name: `the soup givers of ${month}`,
  };
}

/** One soup given, as the DM records it. */
export interface Given {
  /** The giver's account. */
  by: string;
  /** What they went by when they gave; empty when the DM did not see. */
  name: string;
  /** How many bowls it counts: one fed to an NPC, a stand's bowls when it is set up. */
  bowls: number;
}

/** The record of a gift: one per thing given, by an id from it, so it is counted once. */
export function givenUnique(source: string): string {
  return deterministicUlid(`${GAME_SLUG}:given:${source}`);
}

/** A record's body. The name is cut short here, so a long one is not kept in every record. */
export function givenBirth(given: Given): Record<string, unknown> {
  return { kind: "given", by: given.by, name: given.name.slice(0, NAME_MAX), bowls: given.bowls };
}

/** A record read back, made plain, or undefined for anything not one. */
export function givenOf(item: Pick<OpaqueItem, "birth" | "match">): Given | undefined {
  const { kind, by, name, bowls } = item.birth;
  if (item.match?.class !== GIVEN_CLASS || kind !== "given") return undefined;
  if (typeof by !== "string" || typeof bowls !== "number" || !Number.isInteger(bowls)) {
    return undefined;
  }
  const named = typeof name === "string" ? plainText(name).slice(0, NAME_MAX) : "";
  return { by, name: named, bowls: Math.max(0, bowls) };
}

/** A giver's name as shown: made plain, kept short, "a stranger" when there is none. */
export function giverName(name: unknown): string {
  return (typeof name === "string" && plainText(name).slice(0, NAME_MAX)) || STRANGER;
}

/**
 * The board, most bowls first: the sum per account, named by any record that has a name, "a
 * stranger" where none does. Only records the DM minted count.
 */
export function standingsOn(board: { state: Record<string, unknown> }, dmDid: string): Given[] {
  const by = new Map<string, Given>();
  for (const item of listIn<OpaqueItem>(board.state, "contents")) {
    const given = item.mintedBy?.id === dmDid ? givenOf(item) : undefined;
    if (!given) continue;
    const was = by.get(given.by);
    // A record with a name names the giver; "a stranger" only until one does.
    const known = was && was.name !== STRANGER ? was.name : "";
    const name = given.name || known || STRANGER;
    by.set(given.by, { by: given.by, name, bowls: (was?.bowls ?? 0) + given.bowls });
  }
  return [...by.values()].sort((a, b) => b.bowls - a.bowls || a.name.localeCompare(b.name));
}
