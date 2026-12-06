/**
 * Doors are the only way to travel (`doc/lore.md`). Through an open door lies a city: the first
 * player through picks it, and everyone after goes there for a month or more (`DOOR_HOLD_WEEKS`).
 * The pick is a record in a small room of the door's own for the week, the doorway, which takes
 * one record: the server refuses a second, so the first through holds, whatever any game says.
 * The week's first through carries the pick over from an earlier week's doorway while it holds,
 * as an open door is placed open again (`heldLink`).
 */
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { cellCenter } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { listIn } from "./objects.js";
import { plainText } from "./prose.js";

export const DOORWAY_TYPE = `${GAME_SLUG}-doorway`;
export const LINK_CLASS = `${GAME_SLUG}-link`;
/** The longest city label a link keeps. */
const LABEL_MAX = 80;

/**
 * How many full weeks after the week it was opened, or its city chosen, a door holds: it stays
 * open with nobody by that long, and leads to the same city that long whoever comes by. With the
 * rest of the week it was chosen in, a pick holds four to five weeks: a month or more.
 */
export const DOOR_HOLD_WEEKS = 4;

/** The weeks before this one whose door or doorway may hold over into it, newest first. */
export function heldWeeks(week: number): number[] {
  return Array.from({ length: DOOR_HOLD_WEEKS }, (_, i) => week - 1 - i);
}

/** A door's doorway for a week: new each week, as the door is. */
export function doorwayUnique(cell: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:doorway:${cell}:${week}`);
}

/** Anyone may set where it leads, once; anyone reads it. */
function doorwayPolicy(): Policy {
  return {
    type: DOORWAY_TYPE,
    ops: { add: { role: "public" }, list: { role: "public" } },
    accept: { class: [LINK_CLASS], capacity: 1 },
  };
}

export function doorwaySpec(cell: string, week: number) {
  return {
    unique: doorwayUnique(cell, week),
    type: DOORWAY_TYPE,
    policy: doorwayPolicy(),
    location: cellCenter(cell),
    name: "a doorway",
  };
}

/** Where a door leads: a city, as the picker names one. */
export interface Link {
  /** "Edinburgh, Scotland, United Kingdom". */
  label: string;
  lat: number;
  lng: number;
  /**
   * The week it was chosen in, on a link carried over from an earlier week; a link without one
   * was chosen in its doorway's own week.
   */
  since?: number;
}

/** The id of a player's link for a doorway: one each, however often they ask. */
export function linkUnique(doorwayId: string, did: string): string {
  return deterministicUlid(`${GAME_SLUG}:link:${doorwayId}:${did}`);
}

/** A link's body; the label is cut short here so a record stays small, and again when read. */
export function linkBirth(link: Link): Record<string, unknown> {
  const { label, lat, lng, since } = link;
  return {
    kind: "link",
    label: label.slice(0, LABEL_MAX),
    lat,
    lng,
    ...(since === undefined ? {} : { since }),
  };
}

/** Where a doorway leads: its one link, made plain; undefined until someone has gone through. */
export function linkOf(doorway: Pick<Room, "state">): Link | undefined {
  const item = listIn<OpaqueItem>(doorway.state, "contents").find(
    (i) => i.match?.class === LINK_CLASS && i.birth.kind === "link",
  );
  const { label, lat, lng, since } = item?.birth ?? {};
  if (typeof label !== "string" || typeof lat !== "number" || typeof lng !== "number") {
    return undefined;
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return {
    label: plainText(label).slice(0, LABEL_MAX) || "somewhere",
    lat,
    lng,
    ...(Number.isSafeInteger(since) ? { since: since as number } : {}),
  };
}

/**
 * The city a door still leads to from an earlier week: the newest earlier doorway's link, while
 * no more than `DOOR_HOLD_WEEKS` full weeks have passed since the week it was chosen in. A week
 * nobody went through, or one jammed, is passed over; a newer pick that has run out ends it, so
 * the next through chooses again. `earlier` gives the doorway of each of `heldWeeks(week)`.
 */
export function heldLink(
  week: number,
  earlier: (week: number) => Pick<Room, "state"> | null | undefined,
): Link | undefined {
  for (const at of heldWeeks(week)) {
    const doorway = earlier(at);
    const link = doorway ? linkOf(doorway) : undefined;
    if (!link) continue;
    // a link claims no later week than its doorway's
    const since = Math.min(link.since ?? at, at);
    return week - since <= DOOR_HOLD_WEEKS ? { ...link, since } : undefined;
  }
  return undefined;
}

/**
 * Where a doorway leads: its link; "jammed" when it holds something that is no link, which takes
 * its one place for the week; undefined while nobody has chosen, or with no doorway yet.
 */
export function leadsTo(
  doorway: Pick<Room, "state"> | null | undefined,
): Link | "jammed" | undefined {
  if (!doorway) return undefined;
  const link = linkOf(doorway);
  if (link) return link;
  return listIn(doorway.state, "contents").length > 0 ? "jammed" : undefined;
}
