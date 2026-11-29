/**
 * Several Beacon servers at once. A player reads from every server in their list, and the list
 * is their order of trust. A room lives on the server that minted its id (the `@host` part), so
 * an op on a room goes there and nowhere else. A new room goes to the covering server: the
 * writable one whose coverage fits the cell most closely, the earlier one on a tie, as Beacon's
 * own `selectCoveringServer` chooses. Where two servers cover the same ground, both may hold a
 * room for a cell; reads take the first server's (see `WorldReader.roomsIn`).
 */
import { coverageContains, coverageIntersects, coverageSpecificity } from "@beaconsgg/geo";
import { parseGlobalId, type AccessStatus } from "@beaconsgg/protocol-types";
import type { ServerAccessLevel } from "@beaconsgg/protocol-types";
import type { ServerRef } from "./beacon.js";
import type { Switch, UseChoice } from "./config.js";

/**
 * What a player uses a server for, beyond reading it, which every server is for. `rooms`: it
 * may take the rooms the player creates. `seen`: the player's presence and profile go there, so
 * others on it see them, and it may keep their mailbox.
 */
export interface ServerUse {
  rooms: boolean;
  seen: boolean;
  /** The switches the host keeps on this server, one of its own: the player's choice of them is not read. */
  locked?: readonly Switch[];
}

/**
 * A server's use: the host's default for it under the player's own choice, unless the host
 * keeps that switch, and both switches on where neither says.
 */
export function useOf(base?: UseChoice & Pick<ServerUse, "locked">, choice?: UseChoice): ServerUse {
  const locked = base?.locked ?? [];
  const pick = (w: Switch) => (locked.includes(w) ? undefined : choice?.[w]) ?? base?.[w] ?? true;
  return { rooms: pick("rooms"), seen: pick("seen"), ...(locked.length ? { locked } : {}) };
}

/**
 * A host's defaults for its own servers, by origin, from two lists of addresses: the servers that
 * take rooms and the servers the player is seen on. A list left unset means every server. A
 * listed address that names none of the servers is a mistake worth stopping on, since it would
 * quietly turn the switch off everywhere.
 */
export function useFromLists(
  servers: readonly ServerRef[],
  roomsOn: readonly string[] | undefined,
  seenOn: readonly string[] | undefined,
  locked: readonly Switch[] = [],
): Record<string, ServerUse> {
  for (const address of [...(roomsOn ?? []), ...(seenOn ?? [])]) {
    if (!servers.some((s) => s.origin === address))
      throw new Error(
        `${address} is not one of the servers; the rooms and seen lists name servers from the server list`,
      );
  }
  const named = (list: readonly string[] | undefined, origin: string) =>
    !list || list.includes(origin);
  return Object.fromEntries(
    servers.map((s) => [
      s.origin,
      {
        rooms: named(roomsOn, s.origin),
        seen: named(seenOn, s.origin),
        ...(locked.length ? { locked } : {}),
      },
    ]),
  );
}

/** Whether a server covers the whole world: no coverage, or a `""` prefix. */
const everywhere = (server: ServerRef) => !server.coverage?.length || server.coverage.includes("");

/** Whether a server keeps a members list that decides who may write. */
export const keepsMembers = (server: ServerRef) =>
  server.enforcesAccess === true && (server.accessLevel ?? "open") !== "open";

/** Whether a server's coverage reaches a cell. */
export function covers(server: ServerRef, cell: string): boolean {
  return everywhere(server) || coverageContains(server.coverage ?? [], cell);
}

/** Whether a server's coverage touches any of some cells. */
export function coversAny(server: ServerRef, cells: readonly string[]): boolean {
  return everywhere(server) || coverageIntersects(server.coverage ?? [], cells);
}

/** The `host` part of a room id. */
export function hostOf(id: string): string {
  return parseGlobalId(id).host;
}

/** The server in a list that minted a room id, if the list has it. */
export function serverOf(servers: readonly ServerRef[], id: string): ServerRef | undefined {
  const host = hostOf(id);
  return servers.find((s) => s.host === host);
}

/** Where a room's server stands in the player's order of trust; unlisted last. */
export function rankOf(servers: readonly ServerRef[], id: string): number {
  const server = serverOf(servers, id);
  return server ? servers.indexOf(server) : Infinity;
}

/**
 * Where a new room for a cell goes: of the servers given (the writable ones), the one whose
 * coverage fits the cell most closely; the earlier one on a tie. Undefined when none covers it.
 */
export function coveringServer(servers: readonly ServerRef[], cell: string): ServerRef | undefined {
  let best: ServerRef | undefined;
  let bestFit = -1;
  for (const s of servers) {
    if (!covers(s, cell)) continue;
    const fit = coverageSpecificity(s.coverage ?? [], cell);
    if (fit > bestFit) {
      best = s;
      bestFit = fit;
    }
  }
  return best;
}

/**
 * Whether a player may write to a server: it admits the game, and where it enforces a members
 * list, the player is on it. Unknown standing is left for the server to judge.
 */
export function canWriteTo(server: ServerRef, access: AccessStatus | undefined): boolean {
  if (server.admits === false) return false;
  if (!keepsMembers(server)) return true;
  return access === undefined || access === "member";
}

/** What to call a server: its operator's name, else its host. */
export function serverLabel(server: ServerRef): string {
  return server.name ?? server.host;
}

/** "everywhere", "1 area", "4 areas". */
export function coverageLabel(server: ServerRef): string {
  if (everywhere(server)) return "everywhere";
  const n = server.coverage?.length ?? 0;
  return n === 1 ? "1 area" : `${n} areas`;
}

/** Where a player stands on a server, in a few words. */
export function accessLabel(server: ServerRef, access: AccessStatus | undefined): string {
  if (server.admits === false) return "does not host Elsewhere";
  if (!keepsMembers(server)) return "open";
  switch (access) {
    case "member":
      return "member";
    case "pending":
      return "asked to join";
    case "declined":
      return "declined";
    default:
      return levelLabel(server.accessLevel);
  }
}

/** What a server's access level means for a player not on its list. */
export function levelLabel(level: ServerAccessLevel | undefined): string {
  return level === "private" ? "private" : level === "request" ? "members only" : "open";
}
