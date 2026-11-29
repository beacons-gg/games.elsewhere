/**
 * The peddler's stall: the second puzzle, a trade. Once a week the DM sets up a stall beside the
 * board at the spawn, stocked with wares. A player standing with the peddler, wherever he is,
 * gives him a thing, any thing at all, and takes one ware in return, once a week per account. The
 * server holds the rule: only a contributor may collect, the grant pays each account once from
 * the pool, and no more accounts may give than there are wares.
 */
import type { Policy } from "@beaconsgg/protocol-types";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { OBJECT_CLASS, type ObjectKindName } from "./objects.js";
import { drawPool, GRANT_POOL } from "./puzzles.js";

export const STALL_TYPE = `${GAME_SLUG}-stall`;
/** How many wares a stall opens with, and so how many accounts may give. */
const STALL_WARES = 12;
const WARE_KINDS: ObjectKindName[] = ["medal", "marble", "coin", "bottle", "feather", "rod"];

/** One stall per DM per week. */
export function stallUnique(dmDid: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:stall:${dmDid}:${week}`);
}

/**
 * Anyone may give the peddler a thing, as many accounts as there are wares; only someone who has
 * may collect, and the grant pays one ware per account.
 */
export function stallPolicy(): Policy {
  return {
    type: STALL_TYPE,
    ops: {
      contribute: { role: "public" },
      collect: { role: "contributor" },
      list: { role: "public" },
    },
    accept: { class: [OBJECT_CLASS], capacity: STALL_WARES },
    maxContributors: STALL_WARES,
    grant: { op: "collect", from: GRANT_POOL, count: 1 },
  };
}

/**
 * A stall's wares, with ids of its own DM's and week's so a retried placement mints the same
 * things and two DMs on one server never mint two things with one id.
 */
export function stallWares(
  dmDid: string,
  week: number,
): { unique: string; kind: ObjectKindName }[] {
  return drawPool(`wares:${week}`, `stall:${dmDid}:${week}`, "ware", STALL_WARES, WARE_KINDS);
}
