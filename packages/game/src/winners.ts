/**
 * The lottery's winners, made much of (`doc/lore.md`): each week the DM keeps a room at the spawn
 * with a record of every piggy bank won that week, who won it and what. The winner is
 * congratulated by whisper and on a screen of their own; everyone else hears of it when they
 * arrive, on the board, from the characters who gossip, and with `winners`.
 */
import type { OpaqueItem, Policy } from "@beaconsgg/protocol-types";
import { cellCenter } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { npcCalled, weekBegan, type NpcName } from "./npcs.js";
import { listIn } from "./objects.js";
import { capital, count, listText, plainText } from "./prose.js";

const WINNERS_TYPE = `${GAME_SLUG}-winners`;
export const WIN_CLASS = `${GAME_SLUG}-win`;
/** The most banks a week's room tells of: one an area, more areas than a small world plays in. */
const WINNERS_CAPACITY = 500;
/** The longest name or place a record keeps. */
const NAME_MAX = 32;
const PLACE_MAX = 60;
/** How many winners a line names before it counts the rest. */
const NAMED_IN_A_LINE = 3;

/** A DM's winners of a week's draw. */
export function winnersUnique(dmDid: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:winners:${dmDid}:${week}`);
}

/** The DM adds; anyone reads. */
function winnersPolicy(dmDid: string): Policy {
  return {
    type: WINNERS_TYPE,
    ops: { add: { role: [dmDid] }, list: { role: "public" } },
    accept: { class: [WIN_CLASS], capacity: WINNERS_CAPACITY },
  };
}

export function winnersSpec(cell: string, dmDid: string, week: number) {
  return {
    unique: winnersUnique(dmDid, week),
    type: WINNERS_TYPE,
    policy: winnersPolicy(dmDid),
    location: cellCenter(cell),
    name: "the lottery winners",
  };
}

/** A piggy bank won, as the DM records it. */
export interface Win {
  /** The winner's account. */
  by: string;
  /** What they went by when they won; empty when their profile named nobody. */
  name: string;
  /** The prize soup's level. */
  level: number;
  /** The name of the place the bank stood; empty when no server could name it. */
  place: string;
  /** The coins in the bank and the players who put them in; 0 when the DM did not see. */
  coins: number;
  entrants: number;
}

/** The record of a win: one per prize soup, by an id from it, so a win is told once. */
export function winUnique(soupUnique: string): string {
  return deterministicUlid(`${GAME_SLUG}:win:${soupUnique}`);
}

/** A record's body, with the name and place cut short. */
export function winBirth(win: Win): Record<string, unknown> {
  return {
    kind: "win",
    by: win.by,
    name: win.name.slice(0, NAME_MAX),
    level: win.level,
    place: win.place.slice(0, PLACE_MAX),
    coins: win.coins,
    entrants: win.entrants,
  };
}

function wholeOf(n: unknown): number {
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

/** A record read back, made plain, or undefined for anything not one. */
export function winOf(item: Pick<OpaqueItem, "birth" | "match">): Win | undefined {
  const { kind, by, name, level, place, coins, entrants } = item.birth;
  if (item.match?.class !== WIN_CLASS || kind !== "win" || typeof by !== "string") return undefined;
  const plain = (s: unknown, max: number) =>
    typeof s === "string" ? plainText(s).slice(0, max) : "";
  return {
    by,
    name: plain(name, NAME_MAX),
    level: wholeOf(level),
    place: plain(place, PLACE_MAX),
    coins: wholeOf(coins),
    entrants: wholeOf(entrants),
  };
}

/** The wins on a week's room, best prize first. Only records the DM minted count. */
export function winsOn(room: { state: Record<string, unknown> }, dmDid: string): Win[] {
  return listIn<OpaqueItem>(room.state, "contents")
    .map((item) => (item.mintedBy?.id === dmDid ? winOf(item) : undefined))
    .filter((w): w is Win => w !== undefined)
    .sort((a, b) => b.level - a.level || winnerName(a).localeCompare(winnerName(b)));
}

/** A winner as named: what they went by, or "a lucky stranger". */
export function winnerName(win: Pick<Win, "name">): string {
  return win.name || "a lucky stranger";
}

function near(win: Pick<Win, "place">): string {
  return win.place ? ` near ${win.place}` : "";
}

/** "a level 5 soup, from 14 coins put in by 4 players" */
function prizeText(win: Win): string {
  const from =
    win.coins > 0 && win.entrants > 0
      ? `, from ${count(win.coins, "coin", "coins")} put in by ${count(win.entrants, "player", "players")}`
      : "";
  return `a level ${win.level} soup${from}`;
}

/** One win, told: "ThatGuy! won the piggy bank near Lake Stevens: a level 5 soup, from ...". */
export function winText(win: Win): string {
  return `${capital(winnerName(win))} won the piggy bank${near(win)}: ${prizeText(win)}.`;
}

/** The whisper the DM sends a winner, and a shorter one for when a long place will not fit. */
export function cheerWhispers(win: Win): string[] {
  // "ThatGuy!" is congratulated once over, not "ThatGuy!!"
  const hello = win.name
    ? `Congratulations, ${win.name.replace(/[!.]*$/, "!")}`
    : "Congratulations!";
  const tail = `a level ${win.level} soup waits for you. Try: claim`;
  return [
    `${hello} You won the piggy bank${near(win)}: ${tail}`,
    `${hello} You won a piggy bank: ${tail}`,
  ];
}

/** What every word of last week's winners ends with. */
export const WINNERS_AGAIN = "A new piggy bank hides in every area this week. Try: winners";

/** "ada, bo and 2 others": the first few winners named, the rest counted. */
function winnersNamed(wins: readonly Win[], shown: (w: Win) => string): string {
  const more = wins.length - NAMED_IN_A_LINE;
  return listText([
    ...wins.slice(0, NAMED_IN_A_LINE).map(shown),
    ...(more > 0 ? [count(more, "other", "others")] : []),
  ]);
}

/** The news of last week's winners for a player arriving: one line, the best named first. */
export function winnersNews(wins: readonly Win[]): string {
  const [first] = wins;
  if (!first) return "";
  if (wins.length === 1) {
    return `Hooray! Last week's piggy bank${near(first)} went to ${winnerName(first)}: a level ${first.level} soup! ${WINNERS_AGAIN}`;
  }
  const list = winnersNamed(wins, (w) => `${winnerName(w)} (level ${w.level}${near(w)})`);
  return `Hooray! Last week's piggy banks went to ${list}! ${WINNERS_AGAIN}`;
}

/**
 * What a player arriving hears of last week's draw: their own win, if they won (with the claim
 * if the prize waits), then everyone else's.
 */
export function arrivalNews(wins: readonly Win[], did: string, prizeWaits: boolean): string[] {
  const mine = wins.find((w) => w.by === did);
  const claim = prizeWaits ? " Try: claim" : "";
  const others = wins.filter((w) => w.by !== did);
  return [
    ...(mine ? [`★ ${winText(mine)} That's you!${claim}`] : []),
    ...(!mine && prizeWaits ? [`★ You won the lottery!${claim}`] : []),
    ...(others.length > 0 ? [`★ ${winnersNews(others)}`] : []),
  ];
}

/** The lottery's winners of the last few weeks, newest week first, as `winners` lists them. */
export function winnersList(
  weeks: readonly { week: number; wins: readonly Win[] }[],
  did: string,
): string[] {
  if (weeks.every((w) => w.wins.length === 0)) {
    return ["Nobody has won a piggy bank lately. Find one, put a coin in, and it could be you."];
  }
  return [
    "The lottery's winners:",
    ...weeks
      .filter((w) => w.wins.length > 0)
      .flatMap(({ week, wins }) => [
        `  The week of ${weekBegan(week)}:`,
        ...wins.map((w) => `    ${winText(w)}${w.by === did ? " (you!)" : ""}`),
      ]),
  ];
}

/** The characters who pass the news on: the ones who talk. */
const GOSSIPS: readonly NpcName[] = ["peddler", "lamplighter"];

/** A character's word of a win, if they are one who passes the news on. */
export function winGossip(npc: NpcName, win: Win): string | undefined {
  if (!GOSSIPS.includes(npc)) return undefined;
  return `"Did you hear? ${capital(winnerName(win))} won the piggy bank${near(win)}. A level ${win.level} soup!" says ${npcCalled(npc)}. "Put a coin in one this week. It could be you."`;
}
