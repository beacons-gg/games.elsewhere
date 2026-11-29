/**
 * Presence is a scout. A player's position is reported as a scout walking from where they were to
 * where they are going, so everyone reading the map sees them move, and `who` is a question about
 * which scouts are in a cell right now. The report goes to every server of the player's that
 * covers where they are going and takes their writes, so players on overlapping servers see each
 * other; a server the walk has left is told the scout is gone.
 */
import type { Wallet } from "@beaconsgg/identity";
import { signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { cellCenter, cellOf, deterministicUlid, GAME_SLUG } from "@elsewhere/game";
import type { BeaconWrites, ServerRef } from "./beacon.js";
import { covers } from "./servers.js";

/** The signed, unchanging part of a player's scout. */
export type PlayerScoutConfig = { kind: "player" };

export const PLAYER_SCOUT_CONFIG: PlayerScoutConfig = { kind: "player" };

/** How long a report stays visible without a refresh. Refresh well inside it. */
export const PRESENCE_TTL_SEC = 300;
export const PRESENCE_REFRESH_MS = 200_000;
/**
 * The least time between two reports. A held arrow key walks several cells a second, and every
 * report is a write the server budgets per address; only the latest cell matters to anyone.
 */
const PRESENCE_MIN_GAP_MS = 4_000;

/**
 * Walking pace between cells. A step is instant for the player who takes it; the scout shows the
 * walk to everyone else, and `scoutCell` counts the walker as already there.
 */
export const WALK_KMH = 5;

export function playerScoutUnique(did: string): string {
  return deterministicUlid(`${GAME_SLUG}:scout:${did}`);
}

interface Trip {
  from: string;
  to: string;
  /** When the trip was first reported. Refreshes keep it, so the walk is not restarted. */
  startedAt: string;
}

export interface PresenceOptions {
  now?: () => number;
  /** The least time between two reports. */
  minGapMs?: number;
  /** Told when a report fails. Reports are best effort; nothing waits for one. */
  onError?: (err: unknown) => void;
}

export class Presence {
  private readonly unique: string;
  private readonly mintedBy;
  private readonly now: () => number;
  private readonly minGapMs: number;
  private readonly onError: (err: unknown) => void;
  /** The next send: a held report, or the refresh that keeps the last one alive. */
  private timer: ReturnType<typeof setTimeout> | undefined;
  private trip: Trip | undefined;
  private sentAt = -Infinity;
  /** The origins holding the current report, to be told when the scout leaves them. */
  private readonly reported = new Set<string>();

  /**
   * @param servers - The servers the player may write to, asked for on every send, so a change
   * to the list takes effect at the next report.
   */
  constructor(
    private readonly client: BeaconWrites,
    private readonly servers: () => readonly ServerRef[],
    private readonly wallet: Wallet,
    private readonly displayName: () => string | undefined,
    options: PresenceOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.minGapMs = options.minGapMs ?? PRESENCE_MIN_GAP_MS;
    this.onError = options.onError ?? (() => undefined);
    this.unique = playerScoutUnique(wallet.account.did);
    this.mintedBy = signScoutProvenance(
      { unique: this.unique, config: PLAYER_SCOUT_CONFIG },
      walletMinter(wallet),
    );
  }

  /**
   * Report a move from one cell to another, and keep it fresh until the next report or stop. A
   * move soon after the last report is held until the gap has passed, and the held report sends
   * the latest trip, so a run of steps costs one write. Failures go to `onError`.
   */
  async report(fromCell: string, toCell: string): Promise<void> {
    this.trip = { from: fromCell, to: toCell, startedAt: new Date(this.now()).toISOString() };
    const wait = this.sentAt + this.minGapMs - this.now();
    if (wait <= 0) await this.refresh();
    else this.schedule(wait);
  }

  /** The next send in `ms`, in place of whatever was scheduled. Never keeps a process alive. */
  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), ms);
    this.timer.unref?.();
  }

  /**
   * Send the current trip again, exactly as first reported, so the walk never restarts, and
   * schedule the next refresh first, so a failed send is retried then.
   */
  async refresh(): Promise<void> {
    if (!this.trip) return;
    this.schedule(PRESENCE_REFRESH_MS);
    this.sentAt = this.now();
    const trip = this.trip;
    const name = this.displayName();
    const targets = this.servers().filter((s) => covers(s, trip.to));
    const wanted = new Set(targets.map((s) => s.origin));
    const left = [...this.reported].filter((o) => !wanted.has(o));
    for (const o of left) this.reported.delete(o);
    await Promise.all([
      ...targets.map((s) =>
        this.client
          .reportScout(s.origin, this.wallet, {
            unique: this.unique,
            config: PLAYER_SCOUT_CONFIG,
            mintedBy: this.mintedBy,
            ...(name ? { name } : {}),
            movement: {
              lastKnownLocation: cellCenter(trip.from),
              locationTimestamp: trip.startedAt,
              destination: cellCenter(trip.to),
              speedKmh: WALK_KMH,
            },
            ttlSec: PRESENCE_TTL_SEC,
          })
          .then(
            (result) => {
              // Only a server that took the report is told later that the scout has gone.
              if (result.ok) this.reported.add(s.origin);
              else this.onError(new Error(`${s.host}: ${result.error ?? "refused"}`));
            },
            (err: unknown) => this.onError(err),
          ),
      ),
      ...left.map((o) =>
        this.client.cancelScout(o, this.wallet, this.unique).catch(() => undefined),
      ),
    ]);
  }

  /** Withdraw the scout everywhere. Called when the session ends. */
  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.trip) return;
    this.trip = undefined;
    this.sentAt = -Infinity; // the next report is a fresh start, not a step in a run
    const origins = [...this.reported];
    this.reported.clear();
    await Promise.all(
      origins.map((o) =>
        this.client.cancelScout(o, this.wallet, this.unique).catch(() => undefined),
      ),
    );
  }
}

/**
 * The cell a scout belongs to: its destination when it has one, else where it was last seen. A
 * walker counts as arrived as soon as they set out, because a step is instant for the one who
 * takes it; the walk on the map is for show.
 */
export function scoutCell(scout: ScoutSummary): string {
  return cellOf(scout.movement.destination ?? scout.movement.lastKnownLocation);
}

/** Whether a scout is a player of this game (and not, say, an NPC or another game's scout). */
export function isPlayerScout(scout: ScoutSummary): boolean {
  return scout.game === GAME_SLUG && scout.config.kind === "player";
}
