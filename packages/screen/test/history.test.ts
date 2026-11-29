import { describe, expect, test } from "bun:test";
import {
  HISTORY_KEPT,
  historyKeeper,
  loaded,
  matching,
  recalled,
  remembered,
  stepped,
} from "../src/history.js";

describe("command history", () => {
  test("newest first, each once, a whisper never, at most so many", () => {
    let h: readonly string[] = [];
    for (const line of ["look", "cook mushroom", "look", "whisper ada hi", " ", "quit", "n"]) {
      h = remembered(h, line);
    }
    expect(h).toEqual(["n", "look", "cook mushroom"]);
    // the history itself is never kept, and an unchanged history is the same list
    expect(remembered(h, "history")).toBe(h);
    expect(remembered(h, "n")).toBe(h);
    expect(loaded(["look", "look", "n"])).toEqual(["look", "n"]);
    for (let i = 0; i < HISTORY_KEPT + 5; i++) h = remembered(h, `say ${i}`);
    expect(h).toHaveLength(HISTORY_KEPT);
  });

  test("!! repeats the last line; !start the last that began so; nothing, undefined", () => {
    const h = ["fish", "cook herb", "cook mushroom"];
    expect(recalled("!!", h)).toBe("fish");
    expect(recalled("!cook", h)).toBe("cook herb");
    expect(recalled("!zzz", h)).toBeUndefined();
    expect(recalled("!!", [])).toBeUndefined();
    expect(recalled("look", h)).toBe("look");
  });

  test("stepping goes back through lines that begin as typed, and forward to what was typed", () => {
    const h = ["fish", "cook herb", "look", "cook mushroom"];
    expect(stepped(h, "co", -1, 1)).toBe(1);
    expect(stepped(h, "co", 1, 1)).toBe(3);
    expect(stepped(h, "co", 3, 1)).toBe(3); // the oldest: it stays
    expect(stepped(h, "co", 3, -1)).toBe(1);
    expect(stepped(h, "co", 1, -1)).toBe(-1); // back at what was typed
    expect(stepped(h, "", -1, 1)).toBe(0);
  });

  test("the picker shows the lines that hold what is typed", () => {
    expect(matching(["fish", "cook herb", "look"], "oo")).toEqual(["cook herb", "look"]);
    expect(matching(["fish"], "")).toEqual(["fish"]);
  });

  test("the keeper saves at most once in a while, and on flushing; a failed save is tried again", async () => {
    const saves: (readonly string[])[] = [];
    let fail = false;
    const keeper = historyKeeper(
      ["look", "look"],
      async (h) => {
        if (fail) throw new Error("busy");
        saves.push(h);
      },
      20,
    );
    expect(keeper.history).toEqual(["look"]);
    keeper.set(remembered(keeper.history, "n"));
    keeper.set(remembered(keeper.history, "e"));
    expect(saves).toEqual([]);
    await new Promise((r) => setTimeout(r, 40));
    expect(saves).toEqual([["e", "n", "look"]]);
    await keeper.flush(); // nothing new: nothing written
    expect(saves).toHaveLength(1);
    fail = true;
    keeper.set(remembered(keeper.history, "w"));
    await keeper.flush();
    fail = false;
    await keeper.flush();
    expect(saves.at(-1)).toEqual(["w", "e", "n", "look"]);
  });
});
