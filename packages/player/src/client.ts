/**
 * The Beacon client Elsewhere plays with. The game slug is signed into every write and is the
 * default read filter, and the server stamps it on scouts, so a client made any other way would
 * make every other player invisible. Hosts build their client here and nowhere else.
 */
import {
  createClient,
  normalizeServerUrl,
  pushCells,
  type ClientConfig,
} from "@beaconsgg/client-sdk";
import { coarsen, LIVE_CELL_PRECISION } from "@beaconsgg/geo";
import {
  admittedGames,
  enforcesAccess,
  readAccessLevel,
  serviceCapabilities,
} from "@beaconsgg/protocol-types";
import { GAME_SLUG } from "@elsewhere/game";
import { io } from "socket.io-client";
import type { BeaconClient, ServerRef } from "./beacon.js";

/**
 * The cells the live map channel takes for a view: the channel is keyed on precision-5 cells
 * (about 5 km) and refuses any other size, so a view's cells are coarsened, each once, sorted.
 * A delta from beyond the view is for the subscriber to ignore.
 */
export function liveCellsFor(cells: readonly string[]): string[] {
  return [...new Set(cells.map((c) => coarsen(c, LIVE_CELL_PRECISION)))].sort();
}

export function createElsewhereClient(
  config: Omit<ClientConfig, "game" | "connect"> = {},
): BeaconClient & { addServer: ReturnType<typeof createClient>["addServer"] } {
  // `notMember` is said as itself, not as `denied`, so a player can be told which server to join.
  const sdk = createClient({
    ...config,
    game: GAME_SLUG,
    connect: io,
    understands: ["code:notMember"],
  });
  return {
    ...sdk,
    // Any cells go in; the channel's own granularity is this wrapper's business, and a view that
    // stays within its coarse cells sends nothing.
    subscribeMap(origin, cells, onMap, onReconnect) {
      let watched = liveCellsFor(cells);
      const socket = sdk.subscribeMap(origin, () => watched, onMap, onReconnect);
      return {
        disconnect: () => void socket.disconnect(),
        setCells: (next) => {
          const coarse = liveCellsFor(next);
          if (coarse.join(" ") === watched.join(" ")) return;
          watched = coarse;
          pushCells(socket, coarse);
        },
      };
    },
  };
}

/** Every server, in the order given, which is the order of trust. Throws on the first that fails. */
export async function connectServers(
  client: { addServer: ReturnType<typeof createClient>["addServer"] },
  addresses: readonly string[],
): Promise<ServerRef[]> {
  const { servers, failed } = await connectEach(client, addresses);
  if (failed[0]) throw new Error(failed[0].reason);
  return servers;
}

/**
 * Verify a server and describe it as the player package refers to it. Throws when the server
 * cannot be reached or its descriptor does not verify.
 */
export async function connectServer(
  client: { addServer: ReturnType<typeof createClient>["addServer"] },
  address: string,
): Promise<ServerRef> {
  const entry = await client.addServer(address);
  if (!entry.verified || !entry.descriptor)
    throw new Error(`${address}: descriptor did not verify`);
  const d = entry.descriptor;
  const games = admittedGames(d.capabilities);
  return {
    origin: entry.origin,
    host: d.host,
    ...(d.name?.trim() ? { name: d.name.trim() } : {}),
    coverage: d.coverage,
    accessLevel: readAccessLevel(d.accessLevel),
    enforcesAccess: enforcesAccess(d.capabilities),
    admits: games.length === 0 || games.includes(GAME_SLUG),
    mailbox: serviceCapabilities(d.capabilities).includes("mailbox"),
  };
}

/** An address that did not answer or verify, and why. */
export interface Unreachable {
  address: string;
  reason: string;
}

/** What became of each address a player added: a verified server, or why not. */
export interface Connected {
  servers: ServerRef[];
  failed: Unreachable[];
}

/**
 * Connect the servers that answer and verify, and say which did not, in the order given. A
 * server comes once: an address already had (`have`, by origin), written twice, or another
 * spelling of one before it is passed over, so the first place it is named is the one kept.
 */
export async function connectEach(
  client: { addServer: ReturnType<typeof createClient>["addServer"] },
  addresses: readonly string[],
  have: readonly string[] = [],
): Promise<Connected> {
  const out: Connected = { servers: [], failed: [] };
  const seen = new Set(have);
  for (const address of addresses) {
    const named = normalizeServerUrl(address) ?? address;
    if (seen.has(named)) continue;
    seen.add(named);
    try {
      const server = await connectServer(client, address);
      if (seen.has(server.origin) && server.origin !== named) continue;
      seen.add(server.origin);
      out.servers.push(server);
    } catch (err) {
      out.failed.push({ address, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}
