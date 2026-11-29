/**
 * Piggy banks and the weekly lottery (`doc/lore.md`). Each 4-character geohash area (about 40 by
 * 20 km) hides one piggy bank a week, in a cell the seed picks: hard to find on purpose, and
 * animals fed soup give clues. The first player into that cell sets it up. One coin enters a
 * player in the week's draw; more sweeten it, and the level of the prize goes by all the coins
 * in it. When the week turns the DM draws a winner from the entrants, leaves them a prize (a soup
 * of the bank's level) at the bank, and takes the coins out, so the empty bank closes. The winner
 * claims the prize from wherever they are.
 */
import { cellBounds, coarsen } from "@beaconsgg/geo";
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { parseGlobalId } from "@beaconsgg/protocol-types";
import { cellCenter, cellOf } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { listIn, OBJECT_CLASS, objectKindOf, SOUP_LEVEL_MAX } from "./objects.js";
import { count } from "./prose.js";
import { contributorsOf } from "./puzzles.js";
import { rng, seedOf } from "./seed.js";

export const BANK_TYPE = `${GAME_SLUG}-bank`;
export const PRIZE_TYPE = `${GAME_SLUG}-prize`;
/** The areas a bank is hidden in: 4-character geohash cells. */
const BANK_PRECISION = 4;
/** How many coins raise a bank a level. */
export const COINS_PER_LEVEL = 3;
/** How many coins a bank holds at most: as many as still raise it, so few to empty at the draw. */
const BANK_CAPACITY = COINS_PER_LEVEL * SOUP_LEVEL_MAX;
/** How many soups a winner's prize for a week holds: one for each bank won. */
const PRIZES_HELD = 20;

/** The area a cell's bank is hidden in. */
export function bankArea(cell: string): string {
  return coarsen(cell, BANK_PRECISION);
}

/** The cell the bank of a cell's area is hidden in, this week: anywhere in the area, by the seed. */
export function bankCell(cell: string, week: number): string {
  const area = bankArea(cell);
  const r = rng(seedOf(`bank:${area}:${week}`));
  const b = cellBounds(area);
  return cellOf({
    lat: b.minLat + r.next() * (b.maxLat - b.minLat),
    lng: b.minLng + r.next() * (b.maxLng - b.minLng),
  });
}

function bankUnique(area: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:bank:${area}:${week}`);
}

/** Anyone puts coins in; only the DM takes them out, at the draw. */
function bankPolicy(dmDid: string): Policy {
  return {
    type: BANK_TYPE,
    ops: { contribute: { role: "public" }, take: { role: [dmDid] }, list: { role: "public" } },
    accept: { class: [OBJECT_CLASS], tags: { kind: ["coin"] }, capacity: BANK_CAPACITY },
    onEmpty: "close",
  };
}

export function bankSpec(cell: string, week: number, dmDid: string) {
  return {
    unique: bankUnique(bankArea(cell), week),
    type: BANK_TYPE,
    policy: bankPolicy(dmDid),
    location: cellCenter(cell),
    name: "a piggy bank",
  };
}

/** Whether a room is the piggy bank of its area for a week, as the game places them. */
export function isBankOf(room: Pick<Room, "id" | "location">, week: number): boolean {
  return parseGlobalId(room.id)?.unique === bankUnique(bankArea(cellOf(room.location)), week);
}

/** The coins in a bank. */
export function coinsOf(bank: Pick<Room, "state">): OpaqueItem[] {
  return listIn<OpaqueItem>(bank.state, "contents").filter((i) => objectKindOf(i.birth) === "coin");
}

export function coinsIn(bank: Pick<Room, "state">): number {
  return coinsOf(bank).length;
}

/** A bank's level by its coins: 1 to 3 coins is level 1, 4 to 6 level 2, and so on to 5. */
export function bankLevel(coins: number): number {
  return Math.min(SOUP_LEVEL_MAX, Math.ceil(coins / COINS_PER_LEVEL));
}

/** Whether a bank is the DM's to draw: the DM, and nobody else, may take its coins out. */
export function isDmBank(bank: Pick<Room, "policy">, dmDid: string): boolean {
  const role = bank.policy.ops.take?.role;
  return Array.isArray(role) && role.length === 1 && role[0] === dmDid;
}

/** What the DM signs to draw a bank. */
export function drawText(bankId: string): string {
  return `${GAME_SLUG}:draw:${bankId}`;
}

/**
 * The winner of a bank's draw: one of its entrants, picked by the DM's signature of the bank
 * (`drawText`). A signature is the same however often the DM signs, so the pick is too, and nobody
 * without the DM's key can tell beforehand who it will be, or make an account that wins it.
 */
export function drawWinner(bank: Pick<Room, "state">, signature: string): string | undefined {
  const entrants = contributorsOf(bank).sort();
  return entrants.length ? rng(seedOf(signature)).pick(entrants) : undefined;
}

/**
 * A winner's prizes for a week: one room, holding a soup for each bank they won, so their game
 * finds it by its id rather than by looking at the whole world.
 */
export function prizeUnique(dmDid: string, winner: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:prize:${dmDid}:${winner}:${week}`);
}

/** A bank's prize soup: one, however often the DM draws. */
export function prizeSoupUnique(bankId: string): string {
  return deterministicUlid(`${GAME_SLUG}:prize:${bankId}:soup`);
}

/** The DM adds the soups; only the winner takes them; anyone may see it. */
export function prizeSpec(dmDid: string, winner: string, week: number, cell: string) {
  return {
    unique: prizeUnique(dmDid, winner, week),
    type: PRIZE_TYPE,
    policy: {
      type: PRIZE_TYPE,
      ops: { add: { role: [dmDid] }, take: { role: [winner] }, list: { role: "public" } },
      accept: { class: [OBJECT_CLASS], capacity: PRIZES_HELD },
      onEmpty: "close",
    } satisfies Policy,
    location: cellCenter(cell),
    name: "a lottery prize",
  };
}

/** What the scene says of a piggy bank. */
export function bankText(bank: Pick<Room, "state">): string {
  const coins = coinsIn(bank);
  return coins === 0
    ? "A piggy bank sits here, empty. One coin enters you in this week's draw. Try: bank"
    : `A piggy bank sits here with ${count(coins, "coin", "coins")} in it: a level ${bankLevel(coins)} prize. One coin enters you; more sweeten it.`;
}
