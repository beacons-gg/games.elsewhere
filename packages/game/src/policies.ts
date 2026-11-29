/**
 * The room policies Elsewhere places. A policy is signed at placement and frozen, and the server
 * enforces it for every client, so these are the game's rules in the only place that counts.
 */
import type { Policy } from "@beaconsgg/protocol-types";
import { GAME_SLUG } from "./ids.js";

/** Room types carry the slug as a prefix, so discovery can ask for just this game's rooms. */
export const ROOM_TYPES = {
  /** One per geohash cell: the place itself. Objects lie here. */
  cell: `${GAME_SLUG}-cell`,
  /** One per account: what the player carries. */
  pack: `${GAME_SLUG}-pack`,
  /** A pile anyone may add to and take from; closes when empty. */
  jar: `${GAME_SLUG}-jar`,
} as const;

export type RoomType = (typeof ROOM_TYPES)[keyof typeof ROOM_TYPES];

/** How many objects a cell holds before `add` is refused `full`. */
export const CELL_CAPACITY = 50;

/** The most the pack's room holds; how much of it a player may use is bought with stitches (`pack.ts`). */
export const PACK_CAPACITY = 30;

/** The cell room: anyone may leave or pick up objects, and look. */
export function cellPolicy(): Policy {
  return {
    type: ROOM_TYPES.cell,
    ops: {
      add: { role: "public" },
      take: { role: "public" },
      list: { role: "public" },
      react: { role: "public" },
    },
    accept: { capacity: CELL_CAPACITY },
  };
}

/** The pack room: only its owner may put objects in or take them out. Anyone may look. */
export function packPolicy(ownerDid: string): Policy {
  return {
    type: ROOM_TYPES.pack,
    ops: {
      contribute: { role: [ownerDid] },
      take: { role: [ownerDid] },
      list: { role: "public" },
    },
    accept: { capacity: PACK_CAPACITY },
  };
}

/** A jar of a given class of objects that disappears once emptied. */
export function jarPolicy(itemClass: string, capacity: number): Policy {
  return {
    type: ROOM_TYPES.jar,
    ops: {
      add: { role: "public" },
      take: { role: "public" },
      list: { role: "public" },
    },
    accept: { class: [itemClass], capacity },
    onEmpty: "close",
  };
}
