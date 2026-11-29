import { describe, expect, test } from "bun:test";
import { animalArea, ANIMAL_NAMES, ANIMALS, animalsOf } from "../src/animals.js";
import { cellCenter, cellOf } from "../src/cells.js";
import { doorRumor, weekOf } from "../src/npcs.js";
import { walkText } from "../src/orientation.js";
import { bankCell } from "../src/piggy.js";
import { cellWhere } from "./helpers.js";
import {
  animalAnswer,
  animalFed,
  animalFeedingPolicy,
  animalFeedingUnique,
  ANSWER_CLASS,
  answerBirth,
  answerText,
  answerUnique,
  bankClue,
  giftUnique,
  isAnswerOf,
  isGiftOf,
} from "../src/fed.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const NOW = Date.UTC(2026, 10, 21, 12);

describe("feeding an animal", () => {
  test("something raw earns thanks; a soup perhaps a word or a coin; one cooked together a key", () => {
    for (let i = 0; i < 40; i++) {
      const id = `feeding-${i}`;
      // always thankful: something raw earns thanks, and nothing more
      const raw = animalAnswer(id, "cat", undefined, HERE, 3000);
      expect(raw.gifts).toEqual([]);
      expect(ANIMALS.cat.thanks as readonly string[]).toContain(raw.text);
      for (const level of [1, 2]) {
        const soup = animalAnswer(id, "cat", level, HERE, 3000);
        expect(ANIMALS.cat.thanks.some((t) => soup.text.startsWith(t))).toBe(true);
        expect(soup.gifts.includes("key")).toBe(level >= 2);
      }
      expect(animalAnswer(id, "cat", 2, HERE, 3000)).toEqual(
        animalAnswer(id, "cat", 2, HERE, 3000),
      );
    }
    /** The share of 200 soups fed a crow in a cell whose answers pass a test. */
    const share = (cell: string, test: (a: { text: string; gifts: string[] }) => boolean) =>
      Array.from({ length: 200 }, (_, i) => animalAnswer(`f${i}`, "crow", 1, cell, 3000)).filter(
        test,
      ).length / 200;
    const coins = share(HERE, (a) => a.gifts.includes("coin"));
    expect(coins).toBeGreaterThan(0.1);
    expect(coins).toBeLessThan(0.4);
    // the piggy bank's clue four times in ten, and by a door, a word of it four times in ten
    const clue = bankClue("crow", HERE, 3000);
    // the walk there, in blocks, whatever units the player counts in
    expect(clue).toBe(
      `The crow looks off: something shiny lies ${walkText(HERE, bankCell(HERE, 3000))}.`,
    );
    const clues = share(HERE, (a) => a.text.includes(clue));
    expect(clues).toBeGreaterThan(0.3);
    expect(clues).toBeLessThan(0.5);
    const byDoor = cellWhere(HERE, (c) => doorRumor("crow", c) !== undefined);
    const door = doorRumor("crow", byDoor)!;
    const words = share(byDoor, (a) => a.text.includes(door));
    expect(words).toBeGreaterThan(0.3);
    expect(words).toBeLessThan(0.5);
  });

  test("every answer, of every animal, is short enough to read whole", () => {
    // the bank clue's length turns on how far the bank lies, which the cell and the week choose
    const far = [HERE, cellOf({ lat: 45.52, lng: -122.67 }), cellOf({ lat: 40.7, lng: -74 })];
    for (let week = 3000; week < 3012; week++) {
      for (const cell of far) {
        for (const animal of ANIMAL_NAMES) {
          for (let i = 0; i < 10; i++) {
            const { text } = animalAnswer(`f${i}`, animal, 2, cell, week);
            expect(answerText({ birth: answerBirth(text), match: { class: ANSWER_CLASS } })).toBe(
              text,
            );
          }
        }
      }
    }
  });

  test("the room: the player's food while fresh, the DM's answer, taken by those two alone", () => {
    const p = animalFeedingPolicy("dm", "me");
    expect(p.ops.contribute).toEqual({ role: ["me"], phase: "fresh" });
    expect(p.ops.add).toEqual({ role: ["dm"] });
    expect(p.ops.take).toEqual({ role: ["dm", "me"] });
    expect(p.onEmpty).toBe("close");
  });

  test("a feeding is one the game placed only for an animal the DM keeps there that week", () => {
    const [animal] = animalsOf("dm", animalArea(HERE), weekOf(NOW));
    if (!animal) throw new Error("no animal");
    const unique = animalFeedingUnique("dm", "me", animal.unique, NOW);
    const room = {
      id: `${unique}@h`,
      name: animal.unique,
      placedBy: "me",
      location: cellCenter(HERE),
      state: { placedAt: NOW / 1000 },
    };
    expect(animalFed("dm", room)).toEqual(animal);
    expect(animalFed("other-dm", room)).toBeUndefined();
    expect(animalFed("dm", { ...room, name: "0OTHER" })).toBeUndefined();
    expect(animalFed("dm", { ...room, placedBy: "you" })).toBeUndefined();
    // and only the feeder's own food goes in; the answer and gifts are known by id and minter
    expect(isGiftOf(room.id, giftUnique(room.id, 1))).toBe(true);
    expect(isGiftOf(room.id, "0SOMETHINGELSE")).toBe(false);
    const record = {
      unique: answerUnique(room.id),
      birth: { kind: "answer", text: "The cat purrs." },
      mintedBy: { id: "dm", sig: "" },
      match: { class: ANSWER_CLASS },
    };
    expect(isAnswerOf("dm", room.id, record)).toBe(true);
    expect(isAnswerOf("dm", room.id, { ...record, mintedBy: { id: "me", sig: "" } })).toBe(false);
    expect(isAnswerOf("dm", room.id, { ...record, unique: "0FORGED" })).toBe(false);
  });

  test("an answer is read only from a record of its class, made plain", () => {
    const record = {
      birth: { kind: "answer", text: "The cat\u001b[31m purrs." },
      match: { class: ANSWER_CLASS },
    };
    expect(answerText(record)).toBe("The cat purrs.");
    expect(answerText({ ...record, match: { class: "object" } })).toBeUndefined();
  });
});
