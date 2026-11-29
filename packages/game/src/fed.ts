/**
 * Feeding an animal (`doc/lore.md`). The player puts something to eat in a small room of their
 * own where the animal stands, and the DM, on its next round, answers in that room: it takes the
 * food (the animal eats it), adds any gift, and adds a record of what the animal did. The player's
 * game reads the answer, takes the gift into the pack and the record out, and the room, empty,
 * closes. Only the DM answers: the room lets the DM's account alone add to it.
 */
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { animalArea, ANIMALS, animalsOf, type Animal, type AnimalName } from "./animals.js";
import { cellOf, isCell, neighborhood } from "./cells.js";
import { dishName } from "./dishes.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import {
  doorRumor,
  npcCalled,
  FEEDING_CLOCK,
  FEEDING_TYPE,
  feedingWindow,
  placedInWindow,
  weekOf,
} from "./npcs.js";
import { FOOD_KINDS, OBJECT_CLASS, type ObjectKindName } from "./objects.js";
import { walkText } from "./orientation.js";
import { bankCell } from "./piggy.js";
import { capital, plainText } from "./prose.js";
import { stateMs } from "./puzzles.js";
import { rng, seedOf } from "./seed.js";

export const ANIMAL_FEEDING_TYPE = `${FEEDING_TYPE}-animal`;
/** The class of the DM's answer in a feeding: a record, not a thing to carry. */
export const ANSWER_CLASS = `${GAME_SLUG}-answer`;
/** The longest answer a game shows. */
const ANSWER_MAX = 300;
/** The answer record's kind, which the room's accept rule reads. */
export const ANSWER_KIND = "answer";
/** What an animal may leave: a key and a coin. */
const GIFT_KINDS = ["key", "coin"] as const satisfies readonly ObjectKindName[];
/** How often a soup's answer brings a coin, as a thank-you. */
const COIN_CHANCE = 0.25;

/**
 * One feeding per DM, player, animal and window: the animal's scout id is the room's name, and in
 * its id, so a second feeding of the same animal in the window is the same room.
 */
export function animalFeedingUnique(
  dmDid: string,
  playerDid: string,
  animal: string,
  nowMs: number,
): string {
  return deterministicUlid(
    `${GAME_SLUG}:feeding-animal:${dmDid}:${playerDid}:${animal}:${feedingWindow(nowMs)}`,
  );
}

/**
 * Only the feeder puts food in, while fresh; the DM alone adds to it; the DM takes the food and
 * the feeder the rest; empty, the server closes it.
 */
export function animalFeedingPolicy(dmDid: string, playerDid: string): Policy {
  return {
    type: ANIMAL_FEEDING_TYPE,
    ops: {
      contribute: { role: [playerDid], phase: "fresh" },
      add: { role: [dmDid] },
      take: { role: [dmDid, playerDid] },
      list: { role: "public" },
    },
    // The food, a key and a coin at most, and the answer.
    accept: {
      class: [OBJECT_CLASS, ANSWER_CLASS],
      tags: { kind: [...FOOD_KINDS, ...GIFT_KINDS, ANSWER_KIND] },
      capacity: 4,
    },
    ...FEEDING_CLOCK,
    onEmpty: "close",
  };
}

/**
 * A feeding's name: the animal's scout id, and, for a soup good for a stand, the cell of a dish in
 * the feeder's cookbook, whose dish the stand's soup is named for. A cell, not text: the DM names
 * the dish from it, so no player's words reach the sign.
 */
export function feedingName(animal: string, dishCell?: string): string {
  return dishCell ? `${animal} ${dishCell}` : animal;
}

/** The dish a feeding names for a stand's soup, if it names a cell. */
export function feedingDish(room: Pick<Room, "name">): string | undefined {
  const cell = room.name?.split(" ")[1];
  return cell && isCell(cell) ? dishName(cell) : undefined;
}

/**
 * Which of this DM's animals a room is a feeding of, as the game places them: its id is the one
 * derived for its placer, the animal it names and when it was placed, and that animal is one the
 * DM keeps near where it was placed, that week. Undefined for anything else.
 */
export function animalFed(
  dmDid: string,
  room: Pick<Room, "id" | "name" | "placedBy" | "state" | "location">,
): Animal | undefined {
  const named = room.name?.split(" ")[0];
  if (!named) return undefined;
  const derive = (at: number) => animalFeedingUnique(dmDid, room.placedBy, named, at);
  if (!placedInWindow(room, derive)) return undefined;
  const week = weekOf(stateMs(room.state, "placedAt"));
  return neighborhood(animalArea(cellOf(room.location)))
    .flatMap((area) => animalsOf(dmDid, area, week))
    .find((a) => a.unique === named);
}

/** Whether an item in a feeding is the DM's answer to it: by its id, its minter and its class. */
export function isAnswerOf(dmDid: string, feedingId: string, item: OpaqueItem): boolean {
  return (
    item.unique === answerUnique(feedingId) &&
    item.mintedBy?.id === dmDid &&
    answerText(item) !== undefined
  );
}

/** Whether an item in a feeding is a gift the DM left in it, by its id. */
export function isGiftOf(feedingId: string, unique: string): boolean {
  return GIFT_KINDS.some((_, slot) => giftUnique(feedingId, slot) === unique);
}

/** The DM's answer to a feeding, as the record it adds: what the animal did. */
export function answerBirth(text: string): Record<string, unknown> {
  return { kind: ANSWER_KIND, text };
}

/** What an animal does when fed: what it says, and what it leaves. */
export interface Answer {
  text: string;
  gifts: ObjectKindName[];
}

/**
 * How an animal answers a feeding, from the seed of the feeding's id: always its thanks; for a
 * soup, sometimes a word of the nearest door or a clue to the week's piggy bank, and sometimes a
 * coin; for a soup cooked together (level 2 or better), a key. Something raw gets thanks alone.
 */
export function animalAnswer(
  feedingId: string,
  animal: AnimalName,
  level: number | undefined,
  cell: string,
  week: number,
): Answer {
  const r = rng(seedOf(`answer:${feedingId}`));
  const lines: string[] = [r.pick(ANIMALS[animal].thanks)];
  const gifts: ObjectKindName[] = [];
  if (level !== undefined) {
    // four times in ten a word of a door in view, four a clue to the piggy bank
    const word = r.next();
    if (word < 0.4) {
      const door = doorRumor(animal, cell);
      if (door) lines.push(door);
    } else if (word < 0.8) lines.push(bankClue(animal, cell, week));
    if (level >= 2) {
      gifts.push("key");
      lines.push("Then it noses an iron key out of somewhere and leaves it at your feet.");
    }
    if (r.chance(COIN_CHANCE)) {
      gifts.push("coin");
      lines.push("It brings you a shiny old coin it must have found.");
    }
  }
  return { text: lines.join(" "), gifts };
}

/**
 * An animal's clue to the piggy bank hidden in the area of a cell this week: the walk there, in
 * blocks, as the DM cannot know whether the player counts in miles or kilometers.
 */
export function bankClue(animal: AnimalName, cell: string, week: number): string {
  const walk = walkText(cell, bankCell(cell, week));
  const who = capital(npcCalled(animal));
  if (!walk) return `${who} paws at the ground right here, where something shiny is.`;
  return `${who} looks off: something shiny lies ${walk}.`;
}

/** The id of a feeding's answer record: one, however often the DM answers. */
export function answerUnique(feedingId: string): string {
  return deterministicUlid(`${GAME_SLUG}:answer:${feedingId}:answer`);
}

/** The id of a gift in a feeding, by its place in the answer's gifts. */
export function giftUnique(feedingId: string, slot: number): string {
  return deterministicUlid(`${GAME_SLUG}:answer:${feedingId}:gift:${slot}`);
}

/** The text of an answer record, made plain for the terminal; undefined for anything else. */
export function answerText(item: Pick<OpaqueItem, "birth" | "match">): string | undefined {
  if (item.match?.class !== ANSWER_CLASS || item.birth.kind !== ANSWER_KIND) return undefined;
  const text = item.birth.text;
  return typeof text === "string" ? plainText(text).slice(0, ANSWER_MAX) || undefined : undefined;
}
