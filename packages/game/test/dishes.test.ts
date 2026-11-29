import { describe, expect, test } from "bun:test";
import { cellOf } from "../src/cells.js";
import { biomeOf } from "../src/naming.js";
import { DISH_BY_BIOME, dishName } from "../src/dishes.js";
import { isRecipe, recipeIsFeast, recipeOf } from "../src/hearth.js";
import { describeObject, objectName, soupLevelOf } from "../src/objects.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

describe("dishes", () => {
  test("every hearth's dish is named for its place and its land, the same every time", () => {
    const dish = dishName(HERE);
    expect(dish).toBe(dishName(HERE));
    expect(dish.endsWith(` ${DISH_BY_BIOME[biomeOf(HERE)]}`)).toBe(true);
    expect(dish.startsWith("the ")).toBe(false);
    expect(dishName(cellOf({ lat: 55.9533, lng: -3.1883 }))).not.toBe(dish);
  });

  test("a bowl is named for where it was ladled; a recipe is the pot as it stood", () => {
    const bowl = { birth: { kind: "stew", origin: HERE } };
    // a bowl from before soups had levels is a level 1 soup
    expect(objectName(bowl)).toBe(`a bowl of ${dishName(HERE)} (level 1)`);
    expect(objectName({ birth: { ...bowl.birth, level: 2 } })).toContain("(level 2)");
    expect(soupLevelOf({ birth: { ...bowl.birth, level: 9 } })).toBe(5);
    expect(soupLevelOf({ birth: { kind: "stone", origin: HERE } })).toBeUndefined();
    expect(describeObject(bowl)).toContain(`It was made at ${HERE}.`);
    expect(objectName({ birth: { kind: "stew" } })).toBe("a bowl of soup (level 1)");
    const item = (kind: string, unique: string) => ({ unique, birth: { kind, origin: HERE } });
    const hearth = {
      state: {
        contents: [
          item("mushroom", "1"),
          item("fish", "2"),
          item("herb", "3"),
          item("lantern", "4"),
        ],
        contributors: { "did:key:a": ["1", "2"], "did:key:b": ["3"], "did:key:c": ["4"] },
      },
    };
    const names: Record<string, string> = { "did:key:b": "bo" };
    expect(recipeOf(hearth, HERE, "did:key:a", "2026-11-20", (d) => names[d])).toEqual({
      dish: dishName(HERE),
      cell: HERE,
      ingredients: ["fish", "herb", "lantern", "mushroom"],
      cooks: ["bo"],
      strangers: 1,
      day: "2026-11-20",
    });
    expect(isRecipe(recipeOf(hearth, HERE, "did:key:a", "2026-11-20", () => "x"))).toBe(true);
    expect(isRecipe({ dish: "x" })).toBe(false);
    expect(isRecipe(null)).toBe(false);
    // a page written at a feast: the pot full, from three cooks counting the writer
    const six = ["herb", "herb", "fish", "fish", "mushroom", "berries"];
    expect(recipeIsFeast({ ingredients: six, cooks: ["bo"], strangers: 1 })).toBe(true);
    expect(recipeIsFeast({ ingredients: six, cooks: ["bo"], strangers: 0 })).toBe(false);
    expect(recipeIsFeast({ ingredients: six.slice(1), cooks: ["bo", "cy"], strangers: 0 })).toBe(
      false,
    );
  });
});
