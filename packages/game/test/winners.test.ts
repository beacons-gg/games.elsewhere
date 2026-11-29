import { describe, expect, test } from "bun:test";
import { weekBegan, weekOf } from "../src/npcs.js";
import { npcSays } from "../src/npcs.js";
import {
  arrivalNews,
  cheerWhispers,
  WIN_CLASS,
  winBirth,
  winGossip,
  winnersList,
  winnersNews,
  winnersUnique,
  winOf,
  winsOn,
  winText,
  winUnique,
  type Win,
} from "../src/winners.js";

const win = (over: Partial<Win> = {}): Win => ({
  by: "a",
  name: "ThatGuy!",
  level: 5,
  place: "Lake Stevens",
  coins: 14,
  entrants: 4,
  ...over,
});

const record = (w: Win, minter = "dm") => ({
  unique: winUnique(`${w.by}:${w.level}`),
  birth: winBirth(w),
  mintedBy: { id: minter, sig: "" },
  match: { class: WIN_CLASS },
});

describe("the lottery's winners", () => {
  test("one room a week per DM; a win is told once, by its soup", () => {
    expect(winnersUnique("dm", 2918)).not.toBe(winnersUnique("dm", 2919));
    expect(winnersUnique("dm", 2918)).not.toBe(winnersUnique("dm2", 2918));
    expect(winUnique("soup-1")).toBe(winUnique("soup-1"));
    expect(weekBegan(weekOf(Date.UTC(2026, 10, 27)))).toBe("2026-11-26");
  });

  test("best prize first; only the DM's records count; names made plain", () => {
    const room = {
      state: {
        contents: [
          record(win({ by: "b", name: "bo", level: 2 })),
          record(win()),
          record(win({ by: "c", name: "cheat", level: 5 }), "cheat"),
          record(win({ by: "d", name: "dee\u001b[2J", level: 2, place: "", coins: 0 })),
        ],
      },
    };
    expect(winsOn(room, "dm").map((w) => [w.name, w.level])).toEqual([
      ["ThatGuy!", 5],
      ["bo", 2],
      ["dee", 2],
    ]);
    expect(winOf({ birth: { kind: "win", by: 1 }, match: { class: WIN_CLASS } })).toBeUndefined();
  });

  test("told with what is known of it", () => {
    expect(winText(win())).toBe(
      "ThatGuy! won the piggy bank near Lake Stevens: a level 5 soup, from 14 coins put in by 4 players.",
    );
    expect(winText(win({ name: "", place: "", coins: 0, entrants: 0, level: 1 }))).toBe(
      "A lucky stranger won the piggy bank: a level 1 soup.",
    );
  });

  test("the whisper to the winner, and a shorter one", () => {
    const [long, short] = cheerWhispers(win());
    expect(long).toBe(
      "Congratulations, ThatGuy! You won the piggy bank near Lake Stevens: a level 5 soup waits for you. Try: claim",
    );
    expect(short).toBe(
      "Congratulations, ThatGuy! You won a piggy bank: a level 5 soup waits for you. Try: claim",
    );
    // the longest name and place a record keeps: the short one always fits a whisper
    const longest = winOf(record(win({ name: "n".repeat(99), place: "p".repeat(99) })))!;
    expect(cheerWhispers(longest)[1]!.length).toBeLessThanOrEqual(200);
  });

  test("the news of last week, for one winner or many", () => {
    expect(winnersNews([])).toBe("");
    expect(winnersNews([win()])).toBe(
      "Hooray! Last week's piggy bank near Lake Stevens went to ThatGuy!: a level 5 soup! A new piggy bank hides in every area this week. Try: winners",
    );
    const many = [win(), win({ by: "b", name: "bo", level: 2, place: "" })];
    expect(winnersNews(many)).toStartWith(
      "Hooray! Last week's piggy banks went to ThatGuy! (level 5 near Lake Stevens) and bo (level 2)!",
    );
    const five = ["a", "b", "c", "d", "e"].map((by) => win({ by, name: by, place: "" }));
    expect(winnersNews(five)).toContain("a (level 5), b (level 5), c (level 5) and 2 others!");
  });

  test("on arriving: the player's own win first, then everyone else's", () => {
    const ada = win({ by: "b", name: "Ada", level: 2, place: "" });
    expect(arrivalNews([win(), ada], "a", true)).toEqual([
      "★ ThatGuy! won the piggy bank near Lake Stevens: a level 5 soup, from 14 coins put in by 4 players. That's you! Try: claim",
      expect.stringContaining("★ Hooray! Last week's piggy bank went to Ada: a level 2 soup!"),
    ]);
    // claimed already: still theirs, no claim; a prize of an older week, no record of it
    expect(arrivalNews([win()], "a", false)[0]).toEndWith("That's you!");
    expect(arrivalNews([], "a", true)).toEqual(["★ You won the lottery! Try: claim"]);
    expect(arrivalNews([ada], "a", false)).toHaveLength(1);
  });

  test("winners lists the weeks with wins, newest first, and the player's own", () => {
    expect(winnersList([{ week: 2918, wins: [] }], "a")).toEqual([
      "Nobody has won a piggy bank lately. Find one, put a coin in, and it could be you.",
    ]);
    expect(
      winnersList(
        [
          { week: 2918, wins: [win()] },
          { week: 2917, wins: [] },
          { week: 2916, wins: [win({ by: "b", name: "bo" })] },
        ],
        "a",
      ),
    ).toEqual([
      "The lottery's winners:",
      `  The week of ${weekBegan(2918)}:`,
      `    ${winText(win())} (you!)`,
      `  The week of ${weekBegan(2916)}:`,
      `    ${winText(win({ by: "b", name: "bo" }))}`,
    ]);
  });

  test("the gossip, from the characters who talk, now and then", () => {
    expect(winGossip("troll", win())).toBeUndefined();
    const gossip = winGossip("peddler", win())!;
    const said = Array.from({ length: 40 }, (_, i) =>
      npcSays("peddler", "c290gnr", Date.UTC(2026, 10, 1 + i, 20), gossip),
    );
    const told = said.filter((l) => l === gossip).length;
    expect(told).toBeGreaterThan(5);
    expect(told).toBeLessThan(30);
  });

  test("the gossip", () => {
    expect(winGossip("peddler", win())).toStartWith(
      '"Did you hear? ThatGuy! won the piggy bank near Lake Stevens. A level 5 soup!" says the peddler.',
    );
  });
});
