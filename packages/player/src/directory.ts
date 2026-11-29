/**
 * The beacons.gg directory: servers that say they host Elsewhere. A place to find servers, never
 * a reason to trust one: adding a server verifies its own signed descriptor, as any address does.
 * The list changes rarely, so one answer serves a while.
 */
import { GAME_SLUG } from "@elsewhere/game";
import { readAccessLevel } from "@beaconsgg/protocol-types";
import type { ServerRef } from "./beacon.js";

/** A server as the directory lists it: enough of a `ServerRef` to be named and labeled. */
export type DirectoryServer = ServerRef & { description?: string; online: boolean };

export const DIRECTORY_URL = "https://beacons.gg/api/v1/servers";
/** How long one answer from the directory is kept. */
export const DIRECTORY_TTL_MS = 5 * 60_000;

let cached: { at: number; list: Promise<DirectoryServer[]> } | undefined;

/**
 * The servers the directory lists for the game; throws when it does not answer. Answers from the
 * real directory are kept for a while; a fetch of the caller's own is asked every time.
 */
export function directoryServers(
  fetchImpl: typeof fetch = fetch,
  game = GAME_SLUG,
): Promise<DirectoryServer[]> {
  if (fetchImpl !== fetch) return ask(fetchImpl, game);
  const now = Date.now();
  if (!cached || now - cached.at > DIRECTORY_TTL_MS) {
    const list = ask(fetchImpl, game);
    cached = { at: now, list };
    list.catch(() => (cached = undefined)); // a failure is not kept
  }
  return cached.list;
}

async function ask(fetchImpl: typeof fetch, game: string): Promise<DirectoryServer[]> {
  const res = await fetchImpl(`${DIRECTORY_URL}?game=${encodeURIComponent(game)}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`the directory answered ${res.status}`);
  const body = (await res.json()) as { servers?: unknown };
  const servers = Array.isArray(body.servers) ? body.servers : [];
  return servers.flatMap((s: unknown) => {
    if (typeof s !== "object" || s === null) return [];
    const r = s as Record<string, unknown>;
    if (typeof r.origin !== "string" || typeof r.host !== "string") return [];
    return [
      {
        origin: r.origin,
        host: r.host,
        ...(typeof r.name === "string" && r.name ? { name: r.name } : {}),
        ...(typeof r.description === "string" ? { description: r.description } : {}),
        coverage: Array.isArray(r.coverage) ? r.coverage.map(String) : [],
        accessLevel: readAccessLevel(typeof r.accessLevel === "string" ? r.accessLevel : "open"),
        online: r.ready !== false,
      },
    ];
  });
}
