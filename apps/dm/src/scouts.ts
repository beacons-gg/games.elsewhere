/**
 * Reporting and withdrawing the DM's NPCs, characters and animals alike: each a scout signed as
 * the same NPC on every report. The signature covers only the scout's id and config, so it is
 * signed again each time rather than kept.
 */
import type { Wallet } from "@beaconsgg/identity";
import { signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { NPCS, npcScoutConfig, type NpcName } from "@elsewhere/game";
import type { BeaconClient, ServerRef } from "@elsewhere/player";

/** One leg of an NPC's walk, reported. Throws when the server refuses it. */
export async function reportNpcScout(
  client: BeaconClient,
  write: ServerRef,
  wallet: Wallet,
  scout: { unique: string; npc: NpcName; movement: ScoutSummary["movement"]; ttlSec: number },
): Promise<void> {
  const config = npcScoutConfig(scout.npc);
  const result = await client.reportScout(write.origin, wallet, {
    unique: scout.unique,
    config,
    mintedBy: signScoutProvenance({ unique: scout.unique, config }, walletMinter(wallet)),
    name: NPCS[scout.npc].name,
    movement: scout.movement,
    ttlSec: scout.ttlSec,
  });
  if (!result.ok) throw new Error(`${scout.npc} ${scout.unique}: ${result.error ?? "refused"}`);
}

/** Withdraw NPCs' scouts, all at once; one that will not go is left to run out. */
export async function cancelNpcScouts(
  client: BeaconClient,
  write: ServerRef,
  wallet: Wallet,
  uniques: Iterable<string>,
): Promise<void> {
  await Promise.allSettled(
    [...uniques].map((unique) => client.cancelScout(write.origin, wallet, unique)),
  );
}
