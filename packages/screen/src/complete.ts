/**
 * Tab on the command line: on an empty line, the hint's suggestion; on the first word, a command
 * or another word for one; after it, a name the command can use in that place, from what is here,
 * what the player carries, who is about, or the players they have met. Several that fit are
 * completed as far as they agree, and listed when that is no further.
 */
import { commandOf, COMMAND_WORDS, firstWord, PUT_PLACES } from "./commands.js";

/** What Tab may complete from. */
export interface Completions {
  /** The command the hint suggests, as "cook mushroom". */
  suggested: string | undefined;
  /** The kinds of things lying here. */
  here: readonly string[];
  /** The kinds of things in the pack. */
  pack: readonly string[];
  /** The kinds of NPCs here. */
  npcs: readonly string[];
  /** The names of players met. */
  players: readonly string[];
  /** The names of those whose beacons burn around. */
  beacons: readonly string[];
}

/** What Tab did: the line now, and the choices to show when it could go no further. */
export interface Completed {
  line: string;
  options: readonly string[];
}

/**
 * The names a command can use in the next place, given the words already after it: `give stew to`
 * wants a character, `whisper ada` wants the player's own words.
 */
function namesFor(command: string | undefined, after: readonly string[], c: Completions) {
  const first = after.length === 0;
  const last = after.at(-1)?.toLowerCase();
  switch (command) {
    case "take":
      return first ? c.here : [];
    case "drop":
    case "cook":
    case "trade":
    case "answer":
    case "bank":
    case "use":
      return first ? c.pack : [];
    case "look":
      return first ? [...c.npcs, ...c.pack, ...c.here] : [];
    case "talk":
      return first || (after.length === 1 && (last === "to" || last === "with")) ? c.npcs : [];
    // give the cat soup, give soup cat, give soup to the cat
    case "give":
      return last === "to" ? c.npcs : [...c.npcs, ...c.pack];
    case "put":
      return first ? c.pack : last === "in" || last === "into" || last === "on" ? PUT_PLACES : [];
    // whisper and track take one word for who, and find the player whose name begins with it
    case "whisper":
      return first ? c.players.map(firstWord) : [];
    case "track":
      return first ? c.beacons.map(firstWord) : [];
    default:
      return [];
  }
}

/** The longest start every word shares. */
function sharedStart(words: readonly string[]): string {
  return words.reduce((a, b) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i]?.toLowerCase() === b[i]?.toLowerCase()) i++;
    return a.slice(0, i);
  });
}

/** The words that fit what is typed, each once whatever its case. */
function fitting(pool: readonly string[], typed: string): string[] {
  const seen = new Map<string, string>();
  for (const word of pool) {
    const key = word.toLowerCase();
    if (word && key.startsWith(typed.toLowerCase()) && !seen.has(key)) seen.set(key, word);
  }
  return [...seen.values()].sort();
}

export function complete(line: string, c: Completions): Completed {
  if (line.trim() === "") return { line: c.suggested ?? line, options: [] };
  const words = line.trimStart().split(/\s+/);
  const [head = "", ...rest] = words;
  const last = words.at(-1) ?? "";
  const pool = rest.length === 0 ? COMMAND_WORDS : namesFor(commandOf(head), rest.slice(0, -1), c);
  const fits = fitting(pool, last);
  if (fits.length === 0) return { line, options: [] };
  const done = fits.length === 1;
  const start = done ? `${fits[0]} ` : sharedStart(fits);
  const grown = done || start.length > last.length;
  const next = [...words.slice(0, -1), grown ? start : last].join(" ");
  return { line: next, options: grown ? [] : fits };
}
