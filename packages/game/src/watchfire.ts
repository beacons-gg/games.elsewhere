/**
 * Watchfire (https://github.com/beacons-gg/games.watchfire) is another game on Beacon: players
 * light fires on the map and keep them fed with logs. Where both games share a server, Elsewhere reads
 * its fires and shows them, and a player may hang a pot over a burning one: an Elsewhere hearth
 * placed in the fire's cell. Nothing is ever written to a fire; its policy opens its ops to its
 * own game alone.
 */
import type { Room } from "@beaconsgg/protocol-types";
import { stateMs } from "./puzzles.js";

/** Watchfire's game slug and the room type of a real fire, as its core declares them. */
export const WATCHFIRE_GAME = "watchfire-door";
export const WATCHFIRE_TYPE = "watchfire";

export interface Fire {
  /** How many logs are on it, by the server's own count. */
  logs: number;
  /** Burning until `outAt`, by the clock; the stored phase lags until the fire's next op. */
  burning: boolean;
  /** How many have warmed their hands at it, from any game. */
  warmth: number;
}

/** A fire as of a moment, from its room's state. */
export function fireOf(room: Pick<Room, "state">, nowMs: number): Fire {
  const logs = typeof room.state.logs === "number" ? room.state.logs : 0;
  return { logs, burning: nowMs < stateMs(room.state, "outAt"), warmth: warmedBy(room).length };
}

/** The reaction a warmed pair of hands leaves: Watchfire's own vocabulary, open to every game. */
export const WARM_KIND = "warm";

/** The accounts that have warmed their hands at a fire, from the reactions its room records. */
export function warmedBy(room: Pick<Room, "state">): string[] {
  const reactions = Array.isArray(room.state.reactions) ? room.state.reactions : [];
  const by = new Set<string>();
  for (const r of reactions as { kind?: unknown; by?: unknown }[]) {
    if (r.kind === WARM_KIND && typeof r.by === "string") by.add(r.by);
  }
  return [...by];
}

/** The kindling log a fire was lit with, which is what hands are warmed at; none once it is gone. */
export function kindlingOf(room: Pick<Room, "state">): string | undefined {
  const contents = Array.isArray(room.state.contents) ? room.state.contents : [];
  for (const item of contents as { unique?: unknown; birth?: { kindling?: unknown } }[]) {
    if (item.birth?.kindling && typeof item.unique === "string") return item.unique;
  }
  return undefined;
}

/** What the scene says of a watchfire here. */
export function fireText(fire: Fire): string {
  if (!fire.burning) return "The ashes of a watchfire lie here, cold. Some keeper let it go out.";
  const logs = fire.logs === 1 ? "a log" : `${fire.logs} logs`;
  const warmth =
    fire.warmth === 0
      ? ""
      : fire.warmth === 1
        ? " One pair of hands has been warmed at it."
        : ` ${fire.warmth} pairs of hands have been warmed at it.`;
  return `A watchfire burns here with ${logs} on it, kept by someone from another game.${warmth}`;
}
