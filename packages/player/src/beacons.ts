/**
 * Beacons: a light a player sets where they stand, so others can find the spot. A beacon is a
 * scout that does not move. It burns for about an hour, the longest a server keeps a report, and
 * goes out by itself; lighting another moves it. It goes to the same servers as the player's
 * presence, and sessions look for beacons tens of kilometers around, so it is seen from well
 * beyond the map.
 */
import type { Wallet } from "@beaconsgg/identity";
import { signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { cellCenter, deterministicUlid, GAME_SLUG } from "@elsewhere/game";
import type { BeaconWrites, ServerRef } from "./beacon.js";
import { covers } from "./servers.js";

/** The signed, unchanging part of a beacon's scout. */
export const BEACON_SCOUT_CONFIG = { kind: "beacon" } as const;

/** A server keeps a report an hour at most; a little less, so a clock that runs fast is not refused. */
export const BEACON_TTL_SEC = 58 * 60;

/** Beacons are looked for in cells of this precision (about 40 km by 20 km) and those around it. */
export const BEACON_SEARCH_PRECISION = 4;

export function beaconUnique(did: string): string {
  return deterministicUlid(`${GAME_SLUG}:beacon:${did}`);
}

export function isBeaconScout(scout: Pick<ScoutSummary, "game" | "config">): boolean {
  return scout.game === GAME_SLUG && scout.config.kind === BEACON_SCOUT_CONFIG.kind;
}

/** Whether a beacon still burns at a moment. */
export function beaconBurning(scout: Pick<ScoutSummary, "expiresAt">, nowMs: number): boolean {
  return Date.parse(scout.expiresAt) > nowMs;
}

/** One player's beacon: lit, moved and put out on the servers that show the player. */
export class BeaconLight {
  readonly unique: string;
  private readonly mintedBy;
  /** The servers holding the beacon as this session last lit it; undefined before any light. */
  private held: Set<string> | undefined;

  /**
   * @param servers - The servers the player may write to and is seen on, asked for on every
   * light, as presence asks.
   */
  constructor(
    private readonly client: BeaconWrites,
    private readonly servers: () => readonly ServerRef[],
    private readonly wallet: Wallet,
    private readonly displayName: () => string | undefined,
  ) {
    this.unique = beaconUnique(wallet.account.did);
    this.mintedBy = signScoutProvenance(
      { unique: this.unique, config: BEACON_SCOUT_CONFIG },
      walletMinter(wallet),
    );
  }

  /**
   * Light the beacon in a cell, moving it there if it burns elsewhere. Returns the beacon as the
   * servers that took it hold it, or null when none would; servers that do not cover the cell
   * are told to put out what they hold.
   */
  async light(cell: string, nowMs: number): Promise<ScoutSummary | null> {
    const name = this.displayName();
    const targets = this.servers().filter((s) => covers(s, cell));
    const movement = {
      lastKnownLocation: cellCenter(cell),
      locationTimestamp: new Date(nowMs).toISOString(),
      speedKmh: 0,
    };
    const took = await Promise.all(
      targets.map((s) =>
        this.client
          .reportScout(s.origin, this.wallet, {
            unique: this.unique,
            config: BEACON_SCOUT_CONFIG,
            mintedBy: this.mintedBy,
            ...(name ? { name } : {}),
            movement,
            ttlSec: BEACON_TTL_SEC,
          })
          .then(
            (r) => r.ok,
            () => false,
          ),
      ),
    );
    const held = new Set(targets.filter((_, i) => took[i]).map((s) => s.origin));
    // Where the last light burns and this one does not, it goes out.
    await this.cancel([...(this.held ?? [])].filter((o) => !held.has(o)));
    this.held = held;
    if (held.size === 0) return null;
    return {
      id: this.unique,
      owner: { id: this.wallet.account.did },
      config: BEACON_SCOUT_CONFIG,
      mintedBy: this.mintedBy,
      ...(name ? { name } : {}),
      game: GAME_SLUG,
      movement,
      expiresAt: new Date(nowMs + BEACON_TTL_SEC * 1000).toISOString(),
    };
  }

  /**
   * Put the beacon out where it burns: where this session lit it, or, when it has lit none, on
   * every server, for one lit by an earlier session.
   */
  async putOut(): Promise<void> {
    await this.cancel(this.held ? [...this.held] : this.servers().map((s) => s.origin));
    this.held = new Set();
  }

  private async cancel(origins: readonly string[]): Promise<void> {
    await Promise.all(
      origins.map((o) =>
        this.client.cancelScout(o, this.wallet, this.unique).catch(() => undefined),
      ),
    );
  }
}
