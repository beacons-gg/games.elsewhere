/**
 * What the DM's duties share: a look at the world a quarter at a time, and an op on a room that
 * takes a thing already gone as no failure.
 */
import type { Wallet } from "@beaconsgg/identity";
import { GEOHASH_ALPHABET } from "@elsewhere/game";
import type { BeaconClient, WorldReader } from "@elsewhere/player";

/** How many rounds a look at the whole world takes. */
export const SWEEP_ROUNDS = 4;

/** A round's share of the world: a quarter of the one-letter geohash cells, in turn. */
export function sweepCells(round: number): string[] {
  const share = GEOHASH_ALPHABET.length / SWEEP_ROUNDS;
  const start = (round % SWEEP_ROUNDS) * share;
  return [...GEOHASH_ALPHABET.slice(start, start + share)];
}

/** An op of the DM's on a room; a thing already gone is no failure. */
export async function sendDmOp(
  options: { client: BeaconClient; wallet: Wallet; world: WorldReader },
  id: string,
  op: string,
  params: Record<string, unknown>,
): Promise<void> {
  const { client, wallet, world } = options;
  const sent = await client.sendOp(world.originOf(id), wallet, id, op, params);
  if (!sent.ok && sent.error !== "gone") throw new Error(`${op} in ${id}: ${sent.error}`);
}
