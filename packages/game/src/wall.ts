/**
 * The postcard wall: some cells hold a wall where players pin postcards, a line in their own
 * words, for whoever comes by. The server holds the rule: the wall takes only postcards, and only
 * so many, and nobody but the DM the placer followed can take one down. One card per player per
 * wall is the game's own manners, kept by the session, not by the server.
 */
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { listIn } from "./objects.js";
import { count, plainText } from "./prose.js";
import { featureAt } from "./puzzles.js";

export const WALL_TYPE = `${GAME_SLUG}-wall`;
export const POSTCARD_CLASS = "postcard";
/** How many postcards a wall holds. */
export const WALL_CAPACITY = 40;
/** The most a postcard says, in characters. */
export const POSTCARD_MAX = 120;
/** The most of a writer's name a postcard keeps. */
const FROM_MAX = 32;

export function wallAt(cell: string): boolean {
  return featureAt(cell) === "wall";
}

/** A cell's wall. Never renewed: its postcards are memories of the place. */
export function wallUnique(cell: string): string {
  return deterministicUlid(`${GAME_SLUG}:wall:${cell}`);
}

/** A postcard's id: the writer, the wall and the moment, so each card is a new one. */
export function postcardUnique(did: string, cell: string, nowMs: number): string {
  return deterministicUlid(`${GAME_SLUG}:postcard:${did}:${cell}:${nowMs}`);
}

/**
 * Anyone may pin a postcard; anyone may read them. Only the DM, when the placer's host follows
 * one, may take a card down: the way to deal with one that should not be there.
 */
export function wallPolicy(dmDid?: string): Policy {
  return {
    type: WALL_TYPE,
    ops: {
      contribute: { role: "public" },
      list: { role: "public" },
      ...(dmDid ? { take: { role: [dmDid] } } : {}),
    },
    accept: { class: [POSTCARD_CLASS], capacity: WALL_CAPACITY },
  };
}

/** The signed body of a postcard: what it says, who wrote it as they went by then, and when. */
export interface PostcardBirth {
  kind: "postcard";
  text: string;
  /** The writer's name when they wrote it, if they had one. */
  from?: string;
  /** The wall's own day. */
  day: string;
}

/** A postcard as the wall shows it: its body, its id, and the account that pinned it. */
export interface Postcard extends PostcardBirth {
  unique: string;
  by: string | undefined;
}

/** What a player typed, as a postcard's words, made plain; or why it cannot be one. */
export function postcardText(typed: string): { text: string } | "empty" | "tooLong" {
  const text = plainText(typed);
  if (!text) return "empty";
  return text.length <= POSTCARD_MAX ? { text } : "tooLong";
}

/** A writer's name as a card keeps it: plain and short. */
function nameOnCard(from: unknown): string {
  return typeof from === "string" ? plainText(from).slice(0, FROM_MAX) : "";
}

export function postcardBirth(text: string, from: string | undefined, day: string): PostcardBirth {
  const name = nameOnCard(from);
  return { kind: "postcard", text, ...(name ? { from: name } : {}), day };
}

/** The postcard an item carries, made plain again, since a card is never trusted past its shape. */
export function postcardOf(item: OpaqueItem): Postcard | undefined {
  const b = item.birth;
  if (b.kind !== "postcard" || typeof b.text !== "string" || typeof b.day !== "string") {
    return undefined;
  }
  const text = plainText(b.text).slice(0, POSTCARD_MAX);
  if (!text) return undefined;
  const from = nameOnCard(b.from);
  return {
    kind: "postcard",
    text,
    ...(from ? { from } : {}),
    day: plainText(b.day).slice(0, 10),
    unique: item.unique,
    by: item.owner ?? undefined,
  };
}

/** The postcards on a wall, newest first: the wall keeps them in the order they were pinned. */
export function postcardsOn(wall: Pick<Room, "state">): Postcard[] {
  return listIn<OpaqueItem>(wall.state, "contents")
    .map(postcardOf)
    .filter((p): p is Postcard => p !== undefined)
    .reverse();
}

/** What the scene says about a wall. */
export function wallText(wall: Pick<Room, "state">): string {
  const n = postcardsOn(wall).length;
  return n === 0
    ? "A bare wall stands here, waiting for postcards."
    : `A wall stands here with ${count(n, "postcard", "postcards")} pinned to it.`;
}
