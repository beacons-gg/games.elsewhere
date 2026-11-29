import { describe, expect, test } from "bun:test";
import type { NpcName } from "@elsewhere/game";
import { giveCommand, takeCommand, takersOf } from "../src/route.js";

const stew = { birth: { kind: "stew", origin: "c23nb62" } };
const coin = { birth: { kind: "coin", origin: "c23nb62" } };
const mushroom = { birth: { kind: "mushroom", origin: "c23nb62" } };
const give = (named: NpcName | undefined, here: NpcName[], thing = stew, riddle?: "stew") =>
  giveCommand("x", { named, here, pot: false, thing, riddle });

describe("give", () => {
  test("to the one named: the peddler trades, the troll eats stew and is answered with anything else", () => {
    expect(give("peddler", ["peddler"])).toEqual({ kind: "trade", what: "x" });
    expect(give("troll", ["troll"])).toEqual({ kind: "feed", what: "x", to: "troll" });
    expect(give("troll", ["troll"], coin)).toEqual({ kind: "answer", what: "x" });
    expect(give("cat", ["cat", "peddler"])).toEqual({ kind: "feed", what: "x", to: "cat" });
  });

  test("the riddle's answer to the troll is an answer, even when the troll would eat it", () => {
    expect(give("troll", ["troll"], stew, "stew")).toEqual({ kind: "answer", what: "x" });
  });

  test("to nobody named: whoever here would eat it, named on, else the peddler, else the troll", () => {
    expect(give(undefined, ["troll", "cat"])).toEqual({ kind: "feed", what: "x", to: "cat" });
    expect(give(undefined, ["peddler", "troll"], coin)).toEqual({ kind: "trade", what: "x" });
    expect(give(undefined, ["troll"], coin)).toEqual({ kind: "answer", what: "x" });
    expect(give(undefined, [])).toEqual({ kind: "feed", what: "x" });
  });

  test("who would take a thing: eaters, then the peddler, then the troll, each once", () => {
    expect(takersOf(["troll", "peddler", "dog", "cat"], stew, false)).toEqual([
      "dog",
      "cat",
      "peddler",
      "troll",
    ]);
    expect(takersOf(["troll", "dog", "dog"], coin, false)).toEqual(["troll"]);
    expect(takersOf(["cat", "cat"], stew, false)).toEqual(["cat"]);
    expect(takersOf([], stew, false)).toEqual([]);
  });

  test("at a hearth, the pot takes something to cook, after anyone here who would eat it", () => {
    expect(takersOf([], mushroom, true)).toEqual(["pot"]);
    expect(takersOf(["dog"], mushroom, true)).toEqual(["dog", "pot"]);
    // before the troll, which would take it as an answer to its riddle
    expect(takersOf(["troll", "peddler"], mushroom, true)).toEqual(["pot", "peddler", "troll"]);
    // a bowl of soup or a coin does not go in a pot
    expect(takersOf([], stew, true)).toEqual([]);
    expect(takersOf([], coin, true)).toEqual([]);
    expect(
      giveCommand("x", {
        named: undefined,
        here: [],
        pot: true,
        thing: mushroom,
        riddle: undefined,
      }),
    ).toEqual({
      kind: "cook",
      what: "x",
    });
  });

  test("take a bowl at a soup stand, with none lying about, is a bowl from the stand", () => {
    expect(takeCommand("bowl", false, true)).toEqual({ kind: "eat" });
    expect(takeCommand("soup", false, true)).toEqual({ kind: "eat" });
    expect(takeCommand("bowl", true, true)).toEqual({ kind: "take", what: "bowl" });
    expect(takeCommand("bowl", false, false)).toEqual({ kind: "take", what: "bowl" });
    expect(takeCommand("lantern", false, true)).toEqual({ kind: "take", what: "lantern" });
  });
});
