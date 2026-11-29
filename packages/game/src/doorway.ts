/**
 * Doors are the only way to travel (`doc/lore.md`). Through an open door lies a city: the first
 * player through picks it, and everyone after goes there until the week turns. The pick is a
 * record in a small room of the door's own for the week, the doorway, which takes one record: the
 * server refuses a second, so the first through holds, whatever any game says.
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
}

/** The id of a player's link for a doorway: one each, however often they ask. */
export function linkUnique(doorwayId: string, did: string): string {
  return deterministicUlid(`${GAME_SLUG}:link:${doorwayId}:${did}`);
}

/** A link's body; the label is cut short here so a record stays small, and again when read. */
export function linkBirth(link: Link): Record<string, unknown> {
  return { kind: "link", label: link.label.slice(0, LABEL_MAX), lat: link.lat, lng: link.lng };
}

/** Where a doorway leads: its one link, made plain; undefined until someone has gone through. */
export function linkOf(doorway: Pick<Room, "state">): Link | undefined {
  const item = listIn<OpaqueItem>(doorway.state, "contents").find(
    (i) => i.match?.class === LINK_CLASS && i.birth.kind === "link",
  );
  const { label, lat, lng } = item?.birth ?? {};
  if (typeof label !== "string" || typeof lat !== "number" || typeof lng !== "number") {
    return undefined;
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { label: plainText(label).slice(0, LABEL_MAX) || "somewhere", lat, lng };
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
