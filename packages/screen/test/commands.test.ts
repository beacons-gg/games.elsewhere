import { describe, expect, test } from "bun:test";
import { COMMANDS, commandWord, parseCommand } from "../src/commands.js";

describe("parseCommand", () => {
  test("directions in every form", () => {
    expect(parseCommand("n")).toEqual({ kind: "go", direction: "north" });
    expect(parseCommand("go West")).toEqual({ kind: "go", direction: "west" });
    expect(parseCommand("walk s")).toEqual({ kind: "go", direction: "south" });
    expect(parseCommand("go up")).toEqual({ kind: "unknown", text: "go up" });
  });

  test("settings in both spellings", () => {
    expect(parseCommand("settings")).toEqual({ kind: "settings" });
    expect(parseCommand("Options")).toEqual({ kind: "settings" });
  });

  test("objects: take, drop, look at, inventory", () => {
    expect(parseCommand("take lantern")).toEqual({ kind: "take", what: "lantern" });
    expect(parseCommand("pick up stone")).toEqual({ kind: "take", what: "stone" });
    expect(parseCommand("pick UP stone")).toEqual({ kind: "take", what: "stone" });
    expect(parseCommand("pick up")).toEqual({ kind: "unknown", text: "pick up" });
    expect(parseCommand("get")).toEqual({ kind: "unknown", text: "get" });
    expect(parseCommand("drop coin")).toEqual({ kind: "drop", what: "coin" });
    expect(parseCommand("put down coin")).toEqual({ kind: "drop", what: "coin" });
    expect(parseCommand("look lantern")).toEqual({ kind: "look", what: "lantern" });
    expect(parseCommand("x key")).toEqual({ kind: "look", what: "key" });
    expect(parseCommand("i")).toEqual({ kind: "inventory" });
    expect(parseCommand("pack")).toEqual({ kind: "inventory" });
  });

  test("doors", () => {
    expect(parseCommand("unlock")).toEqual({ kind: "unlock", what: "" });
    expect(parseCommand("use key")).toEqual({ kind: "unlock", what: "" });
    expect(parseCommand("use the iron key")).toEqual({ kind: "unlock", what: "" });
    expect(parseCommand("open")).toEqual({ kind: "open" });
    // collect is a door's share owed, or else a prize waiting: the session decides, knowing which
    expect(parseCommand("collect")).toEqual({ kind: "collect" });
  });

  test("put, use and read go where the words point", () => {
    expect(parseCommand("put mushroom in the pot")).toEqual({ kind: "cook", what: "mushroom" });
    expect(parseCommand("put a coin into the piggy bank")).toEqual({
      kind: "bank",
      what: "a coin",
    });
    expect(parseCommand("put key in door")).toEqual({ kind: "unlock", what: "key" });
    // the thing goes with it: the bank refuses all but coins and the door all but keys, saying why
    expect(parseCommand("put mushroom in the bank")).toEqual({ kind: "bank", what: "mushroom" });
    expect(parseCommand("put down lantern")).toEqual({ kind: "drop", what: "lantern" });
    expect(parseCommand("put lantern on the floor")).toEqual({ kind: "drop", what: "lantern" });
    expect(parseCommand("use rod")).toEqual({ kind: "fish" });
    expect(parseCommand("use coin")).toEqual({ kind: "bank", what: "coin" });
    expect(parseCommand("eat")).toEqual({ kind: "eat" });
    expect(parseCommand("cook")).toEqual({ kind: "cook", what: "" });
    expect(parseCommand("go north")).toEqual({ kind: "go", direction: "north" });
    expect(parseCommand("use lantern")).toEqual({ kind: "unknown", text: "use lantern" });
    expect(parseCommand("read")).toEqual({ kind: "read" });
    expect(parseCommand("read the board")).toEqual({ kind: "news" });
    expect(parseCommand("read my cookbook")).toEqual({ kind: "cookbook" });
    expect(parseCommand("give stew to the cat")).toEqual({ kind: "give", what: "stew to the cat" });
    expect(parseCommand("around")).toEqual({ kind: "around" });
  });

  test("every alias help lists is a word the parser takes, as its command", () => {
    for (const c of COMMANDS) {
      const word = commandWord(c);
      // every command's own word is taken (directions are walked before any word is looked up)
      const takes = (words: string) => parseCommand(words).kind !== "unknown";
      if (word !== "n") expect(takes(word) || takes(`${word} x y`)).toBe(true);
      for (const alias of c.aliases ?? []) {
        expect(parseCommand(`${alias} x`).kind).toBe(parseCommand(`${word} x`).kind);
      }
    }
  });

  test("the rest", () => {
    expect(parseCommand("LOOK")).toEqual({ kind: "look", what: null });
    expect(parseCommand("?")).toEqual({ kind: "help" });
    expect(parseCommand("news")).toEqual({ kind: "news" });
    expect(parseCommand("talk to the troll")).toEqual({ kind: "talk", who: "the troll" });
    expect(parseCommand("ask dog")).toEqual({ kind: "talk", who: "dog" });
    expect(parseCommand("trade the stone")).toEqual({ kind: "trade", what: "the stone" });
    expect(parseCommand("cook mushroom")).toEqual({ kind: "cook", what: "mushroom" });
    expect(parseCommand("ladle")).toEqual({ kind: "eat" });
    // feed is give, as it always meant; alone, the pack screen chooses
    expect(parseCommand("feed the dog fish")).toEqual({ kind: "give", what: "the dog fish" });
    expect(parseCommand("feed")).toEqual({ kind: "give", what: "" });
    expect(parseCommand("answer a stone")).toEqual({ kind: "answer", what: "a stone" });
    expect(parseCommand("give")).toEqual({ kind: "give", what: "" });
    expect(parseCommand("talk")).toEqual({ kind: "unknown", text: "talk" });
    expect(parseCommand("bulletin")).toEqual({ kind: "news" });
    // no warp: doors are the only way across the world
    expect(parseCommand("warp to Portland, Maine")).toEqual({ kind: "noWarp" });
    expect(parseCommand("warp")).toEqual({ kind: "noWarp" });
    expect(parseCommand("through")).toEqual({ kind: "through", to: "" });
    expect(parseCommand("go through the door to Portland, Maine")).toEqual({
      kind: "through",
      to: "Portland, Maine",
    });
    expect(parseCommand("enter edinburgh")).toEqual({ kind: "through", to: "edinburgh" });
    expect(parseCommand("travel north")).toEqual({ kind: "go", direction: "north" });
    expect(parseCommand("warm")).toEqual({ kind: "warm" });
    expect(parseCommand("whisper bo meet me at the door")).toEqual({
      kind: "whisper",
      who: "bo",
      text: "meet me at the door",
    });
    expect(parseCommand("tell bo")).toEqual({ kind: "unknown", text: "tell bo" });
    expect(parseCommand("servers")).toEqual({ kind: "servers" });
    expect(parseCommand("servers add beacon.example")).toEqual({
      kind: "serverAdd",
      address: "beacon.example",
    });
    expect(parseCommand("server remove beacon.example")).toEqual({
      kind: "serverRemove",
      address: "beacon.example",
    });
    expect(parseCommand("servers join beacon.example it is alex")).toEqual({
      kind: "serverJoin",
      address: "beacon.example",
      note: "it is alex",
    });
    expect(parseCommand("servers add")).toEqual({ kind: "unknown", text: "servers add" });
    expect(parseCommand("servers dance")).toEqual({ kind: "unknown", text: "servers dance" });
    expect(parseCommand("write  a fine view ")).toEqual({ kind: "write", text: "a fine view" });
    expect(parseCommand("write")).toEqual({ kind: "unknown", text: "write" });
    expect(parseCommand("read")).toEqual({ kind: "read" });
    expect(parseCommand("postcards")).toEqual({ kind: "read" });
    expect(parseCommand("beacon")).toEqual({ kind: "beacon", out: false });
    expect(parseCommand("beacon out")).toEqual({ kind: "beacon", out: true });
    expect(parseCommand("beacon dance")).toEqual({ kind: "unknown", text: "beacon dance" });
    expect(parseCommand("beacons")).toEqual({ kind: "beacons" });
    expect(parseCommand("exit")).toEqual({ kind: "quit" });
    expect(parseCommand("")).toEqual({ kind: "unknown", text: "" });
    expect(parseCommand("dance")).toEqual({ kind: "unknown", text: "dance" });
  });
});
