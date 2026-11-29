/**
 * The player's order of their servers. The host's come first, in the host's order, until the
 * player moves them; the player's own follow in the order they were added. Once something is
 * moved, the whole order is saved (`serverOrder`, origins), apart from the player's own list
 * (`servers`), so a server the host retires never becomes one the player added.
 */
import { normalizeServerUrl, type ServerRef } from "@elsewhere/player";

/** What a move came to: the order as it now stands, or why there was none. */
export type Moved = readonly string[] | "unknown" | "top" | "bottom";

/**
 * Every server's origin in the player's order: what they saved, with a host server they never
 * placed above it and one of their own they never placed below it, each in the order given.
 */
export function orderOf(
  host: readonly string[],
  own: readonly string[],
  saved: readonly string[],
): string[] {
  const mine = own.map((a) => normalizeServerUrl(a) ?? a).filter((o) => !host.includes(o));
  const placed = [...new Set(saved)].filter((o) => host.includes(o) || mine.includes(o));
  return [
    ...host.filter((o) => !placed.includes(o)),
    ...placed,
    ...mine.filter((o) => !placed.includes(o)),
  ];
}

/** Servers sorted by an order of origins; one that answers to a name not in it goes last. */
export function ordered(servers: readonly ServerRef[], order: readonly string[]): ServerRef[] {
  const rank = (s: ServerRef) => {
    const i = order.indexOf(s.origin);
    return i < 0 ? order.length : i;
  };
  return [...servers].sort((a, b) => rank(a) - rank(b));
}

/**
 * Move a server one place up or down an order, past the next server that answered (`live`), so
 * one that is down keeps its place for when it is back.
 */
export function moved(
  order: readonly string[],
  live: ReadonlySet<string>,
  origin: string,
  dir: "up" | "down",
): Moved {
  const i = order.indexOf(origin);
  if (i < 0 || !live.has(origin)) return "unknown";
  const step = dir === "up" ? -1 : 1;
  let j = i + step;
  while (j >= 0 && j < order.length && !live.has(order[j]!)) j += step;
  if (j < 0 || j >= order.length) return dir === "up" ? "top" : "bottom";
  const next = [...order];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** Said when one of the player's own is above one of the host's. */
export const ABOVE_HOST_TEXT =
  "One of yours is above the host's: where both have a room for a place, you see yours, not the one everyone else sees.";

/** Whether, in an order of origins, one of the player's own comes before one of the host's. */
export function aboveHost(order: readonly string[], host: readonly string[]): boolean {
  const firstOwn = order.findIndex((o) => !host.includes(o));
  return firstOwn >= 0 && order.slice(firstOwn).some((o) => host.includes(o));
}
