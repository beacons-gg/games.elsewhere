import { describe, expect, test } from "bun:test";
import { complete, type Completions } from "../src/complete.js";

const here: Completions = {
  suggested: "cook mushroom",
  here: ["key", "herb"],
  pack: ["mushroom", "stew", "lantern", "coin"],
  npcs: ["cat", "troll"],
  players: ["ada", "adam", "Bob Smith", "bob"],
  beacons: ["Cy Twombly"],
};

describe("Tab", () => {
  test("on an empty line, the hint's suggestion", () => {
    expect(complete("", here).line).toBe("cook mushroom");
    expect(complete("", { ...here, suggested: undefined }).line).toBe("");
  });

  test("the first word: a command, or as far as those that fit agree", () => {
    expect(complete("unl", here)).toEqual({ line: "unlock ", options: [] });
    expect(complete("  unl", here).line).toBe("unlock ");
    expect(complete("be", here).line).toBe("beacon");
    expect(complete("beacon", here).options).toEqual(["beacon", "beacons"]);
  });

  test("after the command, a name it can use in that place", () => {
    expect(complete("take k", here).line).toBe("take key ");
    expect(complete("get h", here).line).toBe("get herb ");
    expect(complete("cook mu", here).line).toBe("cook mushroom ");
    expect(complete("use co", here).line).toBe("use coin ");
    expect(complete("give h", here).line).toBe("give h"); // a herb lying here is not yours to give
    expect(complete("give stew to c", here).line).toBe("give stew to cat ");
    expect(complete("put stew in p", here).line).toBe("put stew in pot ");
    expect(complete("give tr", here).line).toBe("give troll ");
    expect(complete("give troll s", here).line).toBe("give troll stew ");
    expect(complete("give stew ca", here).line).toBe("give stew cat ");
    expect(complete("talk to tr", here).line).toBe("talk to troll ");
    expect(complete("take zz", here)).toEqual({ line: "take zz", options: [] });
  });

  test("whisper: one word for who, each player once, and never the words said", () => {
    expect(complete("whisper ad", here)).toEqual({ line: "whisper ada", options: [] });
    expect(complete("whisper ada", here).options).toEqual(["ada", "adam"]);
    expect(complete("whisper b", here).line).toBe("whisper Bob ");
    expect(complete("whisper bob a", here).line).toBe("whisper bob a");
    expect(complete("follow c", here).line).toBe("follow Cy ");
  });
});
