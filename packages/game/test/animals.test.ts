import { describe, expect, test } from "bun:test";
import {
  ANIMAL_NAMES,
  ANIMAL_ROAM_CELLS,
  ANIMAL_START_CELLS,
  ANIMALS_PER_AREA,
  ANIMALS,
  animalArea,
  animalStart,
  animalStep,
  animalsOf,
} from "../src/animals.js";
import { cellCenter, cellOf, DIRECTIONS, exits, step } from "../src/cells.js";
import { GAME_SLUG } from "../src/ids.js";
import { isAnimal, NPCS, npcOf, npcScoutConfig } from "../src/npcs.js";
import { cellsApart, gridOffset } from "../src/orientation.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

describe("animals", () => {
  test("an area has the same few all week, new ones the next", () => {
    const area = animalArea(HERE);
    expect(area).toHaveLength(5);
    const these = animalsOf("dm", area, 3000);
    expect(these).toHaveLength(ANIMALS_PER_AREA);
    expect(animalsOf("dm", area, 3000)).toEqual(these);
    expect(new Set(these.map((a) => a.unique)).size).toBe(ANIMALS_PER_AREA);
    for (const a of these) expect(ANIMAL_NAMES).toContain(a.kind);
    expect(animalsOf("dm", area, 3001).map((a) => a.unique)).not.toEqual(
      these.map((a) => a.unique),
    );
    // another DM's animals are its own, by id
    expect(animalsOf("dm2", area, 3000).map((a) => a.unique)).not.toEqual(
      these.map((a) => a.unique),
    );
  });

  test("an animal is an NPC: named, recognized by its scout, told from a character", () => {
    for (const a of ANIMAL_NAMES) {
      expect(NPCS[a].name).toBe(ANIMALS[a].name);
      expect(npcOf({ game: GAME_SLUG, config: npcScoutConfig(a) })).toBe(a);
      expect(isAnimal(a)).toBe(true);
    }
    expect(isAnimal("troll")).toBe(false);
  });

  test("it starts a short walk from the player", () => {
    for (let i = 0; i < 50; i++) {
      const start = animalStart(`0ANIMAL${String(i).padStart(19, "0")}`, HERE);
      const { rows, cols } = gridOffset(HERE, start);
      const cells = Math.hypot(rows, cols);
      expect(cells).toBeGreaterThan(ANIMAL_START_CELLS.min - 1.5);
      expect(cells).toBeLessThan(ANIMAL_START_CELLS.max + 1.5);
    }
  });

  test("it steps a cell at a time, mostly straight on, and turns back when it strays", () => {
    const [animal] = animalsOf("dm", animalArea(HERE), 3000);
    if (!animal) throw new Error("no animal");
    let cameFrom = HERE;
    let at = step(HERE, "north");
    let straight = 0;
    for (let turn = 0; turn < 200; turn++) {
      const next = animalStep(animal, at, cameFrom, turn);
      expect(Object.values(exits(at))).toContain(next);
      const was = DIRECTIONS.find((d) => exits(cameFrom)[d] === at);
      if (was && exits(at)[was] === next) straight++;
      cameFrom = at;
      at = next;
    }
    expect(straight / 200).toBeGreaterThan(0.45);
    expect(straight / 200).toBeLessThan(0.8);
    // far north of its area's center, it heads back south
    let far = cellOf(cellCenter(animal.area));
    for (let i = 0; i < 40; i++) far = step(far, "north");
    expect(animalStep(animal, far, step(far, "south"), 7)).toBe(step(far, "south"));
  });

  test("wandered off from the nearest player, it mostly heads back their way", () => {
    const [animal] = animalsOf("dm", animalArea(HERE), 3000);
    if (!animal) throw new Error("no animal");
    let at = HERE;
    for (let i = 0; i < 12; i++) at = step(at, "east");
    let cameFrom = step(at, "west");
    let nearest = Infinity;
    for (let turn = 0; turn < 60; turn++) {
      const next = animalStep(animal, at, cameFrom, turn, HERE);
      cameFrom = at;
      at = next;
      if (turn > 20) nearest = Math.min(nearest, cellsApart(at, HERE));
    }
    // it came back within its roam, and stays about it
    expect(cellsApart(at, HERE)).toBeLessThan(ANIMAL_ROAM_CELLS + 4);
    expect(nearest).toBeLessThanOrEqual(ANIMAL_ROAM_CELLS + 1);
  });
});
