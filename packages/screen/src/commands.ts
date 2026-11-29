/**
 * The parser: what a player typed, as a command the screen can act on. Kept free of UI and of
 * Beacon so it is trivially testable and the help screen has one source for the commands.
 */
import {
  nameMatches,
  OBJECTS,
  parseDirection,
  type Direction,
  type NpcName,
} from "@elsewhere/game";

/** Who, or what, a thing can be given to: an NPC, or the pot of a hearth. */
export type Taker = NpcName | "pot";

export type Command =
  | { kind: "go"; direction: Direction }
  | { kind: "look"; what: string | null }
  | { kind: "take"; what: string }
  | { kind: "drop"; what: string }
  | { kind: "inventory" }
  | { kind: "unlock"; what: string }
  | { kind: "open" }
  | { kind: "who" }
  | { kind: "where" }
  | { kind: "talk"; who: string }
  | { kind: "trade"; what: string }
  /** Something to give, by its words ("" to choose it on the pack screen), to the one chosen there. */
  | { kind: "give"; what: string; to?: Taker | undefined }
  | { kind: "collect" }
  | { kind: "around" }
  | { kind: "cook"; what: string }
  | { kind: "eat" }
  /** What `give` becomes for whoever eats: never typed, but routed (`giveCommand`). */
  | { kind: "feed"; what: string; to?: NpcName | undefined }
  | { kind: "answer"; what: string }
  | { kind: "news" }
  | { kind: "givers" }
  | { kind: "winners" }
  | { kind: "cookbook" }
  | { kind: "picture" }
  | { kind: "through"; to: string }
  | { kind: "bank"; what: string }
  | { kind: "banks" }
  | { kind: "claim" }
  | { kind: "noWarp" }
  | { kind: "warm" }
  | { kind: "fish" }
  | { kind: "whisper"; who: string; text: string }
  | { kind: "write"; text: string }
  | { kind: "read" }
  | { kind: "beacon"; out: boolean }
  | { kind: "beacons" }
  /** Follow a beacon by whose it is; "" for the nearest, null to stop. */
  | { kind: "track"; who: string | null }
  | { kind: "servers" }
  | { kind: "serverMove"; address: string; dir: "up" | "down" }
  | { kind: "serverUse"; address: string; which: "rooms" | "seen"; on: boolean }
  | { kind: "serverAdd"; address: string }
  | { kind: "serverRemove"; address: string }
  | { kind: "serverJoin"; address: string; note: string }
  | { kind: "settings" }
  | { kind: "help" }
  | { kind: "history" }
  | { kind: "quit" }
  | { kind: "unknown"; text: string };

/** A command as help lists it: how to type it, what it does, and other words for it. */
interface CommandHelp {
  usage: string;
  what: string;
  /** Other words that do the same; the first is shown beside it in help. */
  aliases?: readonly string[];
  /** Words still taken for it, from before, that help does not offer. */
  quiet?: readonly string[];
}

/** Every command, for the help screen, under the headings it lists them by. */
export const COMMAND_GROUPS: readonly { name: string; commands: readonly CommandHelp[] }[] = [
  {
    name: "Moving about",
    commands: [
      {
        usage: "n  s  e  w",
        what: "walk one cell; the arrow keys do the same when the line is empty",
        quiet: ["go", "walk"],
      },
      {
        usage: "look [thing]",
        what: "look around again, or at a thing or a character here; at a door, where it leads this week",
        aliases: ["l", "x", "examine"],
      },
      { usage: "who", what: "who else is here" },
      {
        usage: "where",
        what: "where in the world you are, the hour there and the weather",
        aliases: ["whereami"],
      },
      {
        usage: "through [city]",
        what: "go through an open iron door: to where it leads this week, or, first through, to a city you choose",
        aliases: ["enter"],
      },
      {
        usage: "picture",
        what: "the picture of this place, as big as the terminal allows",
        aliases: ["view"],
      },
    ],
  },
  {
    name: "Finding each other",
    commands: [
      {
        usage: "beacon",
        what: "light a beacon where you stand, for an hour, so others can find the spot; again to move it",
        aliases: ["signal"],
      },
      { usage: "beacon out", what: "put your beacon out" },
      {
        usage: "around",
        what: "what is around you beyond the map: beacons, and piggy banks with coins",
      },
      { usage: "beacons", what: "the beacons burning around: whose, which way and how far" },
      {
        usage: "track [who]",
        what: "follow a beacon, the nearest or someone's: which way and how far, under the history; track off stops",
        aliases: ["follow"],
      },
    ],
  },
  {
    name: "Things",
    commands: [
      { usage: "take <thing>", what: "pick up something lying here", aliases: ["get", "pick"] },
      { usage: "drop <thing>", what: "leave something from your pack here", aliases: ["leave"] },
      {
        usage: "put <thing> in <place>",
        what: "into the pot, the piggy bank or the door here; with nowhere named, on the ground",
      },
      {
        usage: "use <thing>",
        what: "a key on the door here, a rod on the water, a coin in the piggy bank",
      },
      {
        usage: "inventory",
        what: "your pack, as its own screen: choose a thing, read it, drop it",
        aliases: ["i", "inv", "pack"],
      },
    ],
  },
  {
    name: "Soup",
    commands: [
      {
        usage: "cook [thing]",
        what: "put something to eat in the pot of a hearth here; three light it. Alone, your pack opens to choose",
        aliases: ["stir"],
      },
      {
        usage: "eat",
        what: "your bowl from a lit hearth you gave to, or one from a soup stand (take bowl does too)",
        quiet: ["ladle"],
      },
      {
        usage: "give [thing] [to who]",
        what: "soup or food to an animal, the dog or the troll; the riddle's answer to the troll; a thing to the peddler, to trade; food to a hearth's pot. Alone, your pack opens to choose",
        quiet: ["feed"],
      },
      {
        usage: "cookbook",
        what: "every bowl you have ladled, what went in, and with whom",
        aliases: ["recipes", "recipe"],
      },
      {
        usage: "givers",
        what: "this month's leaderboard: who has given away the most soup",
        aliases: ["leaderboard", "leaders", "top"],
      },
      {
        usage: "winners",
        what: "the lottery's winners of the last few weeks",
        aliases: ["won", "lottery"],
      },
    ],
  },
  {
    name: "Doors and characters",
    commands: [
      {
        usage: "unlock",
        what: "put a key from your pack in a locked door here: it swings open, and you take your share",
      },
      { usage: "open", what: "take your share from a door that stands open" },
      {
        usage: "talk <who>",
        what: "speak to a character here; some of them know things",
        aliases: ["ask"],
      },
      {
        usage: "answer <thing>",
        what: "hand the troll the thing its riddle means; the right one earns a key",
      },
      {
        usage: "trade <thing>",
        what: "give the peddler a thing from your pack for one of his wares",
        aliases: ["sell"],
      },
      { usage: "warm", what: "warm your hands at a watchfire burning here, once per fire" },
      {
        usage: "fish",
        what: "cast a line by the shore or in a marsh, with a rod, where nothing stands or lies; a while later, fish again to draw it in",
        aliases: ["cast"],
      },
    ],
  },
  {
    name: "Luck",
    commands: [
      {
        usage: "bank",
        what: "put a coin in the piggy bank here: the first enters you in the week's draw, more sweeten it",
        aliases: ["sweeten"],
      },
      { usage: "banks", what: "the piggy banks around with coins in them" },
      { usage: "claim", what: "take a lottery prize you won, from wherever you are" },
    ],
  },
  {
    name: "Word",
    commands: [
      {
        usage: "whisper <who> <words>",
        what: "a private message to a player you have seen; it waits for them if they are away",
        aliases: ["tell", "msg"],
      },
      {
        usage: "write <words>",
        what: "pin a postcard on a wall here, for whoever comes by; one per wall",
        aliases: ["pin"],
      },
      {
        usage: "read [board|cookbook]",
        what: "the postcards on a wall here; or the bulletin board, or your cookbook",
        aliases: ["cards", "postcards"],
      },
      {
        usage: "news",
        what: "the bulletin board: what happened in the world, day by day, and the top givers",
        aliases: ["board", "bulletin"],
      },
    ],
  },
  {
    name: "The game",
    commands: [
      {
        usage: "servers",
        what: "the servers the world comes from, and the ones beacons.gg knows; also in settings",
        aliases: ["server"],
      },
      {
        usage: "servers rooms|seen <server> on|off",
        what: "rooms: new places you open may be saved there; seen: players there see you and can whisper to you; up|down moves one in your order",
      },
      {
        usage: "settings",
        what: "your name, units, the map, the picture, and your account's recovery phrase",
        aliases: ["options"],
      },
      {
        usage: "history",
        what: "your commands, newest first: choose one to run again (Ctrl+R does too); !! runs the last",
        aliases: ["hist"],
      },
      { usage: "help", what: "this screen", aliases: ["?"] },
      { usage: "quit", what: "leave", aliases: ["q", "exit"] },
    ],
  },
];

/** The other word help shows beside a command, after two spaces: "  get" for take. */
export function helpAlias(c: CommandHelp): string {
  return c.aliases?.[0] ? `  ${c.aliases[0]}` : "";
}

/** Every command, flat. */
export const COMMANDS: readonly CommandHelp[] = COMMAND_GROUPS.flatMap((g) => g.commands);

/** A command's own word: the first of its usage. */
export function commandWord(c: CommandHelp): string {
  return firstWord(c.usage);
}

/** The first word of some words: of a usage, or of a name. */
export function firstWord(words: string): string {
  return words.split(/\s+/)[0] ?? "";
}

/** Each word a player may start with, as the command it is: a command's own word, or an alias. */
const WORDS: ReadonlyMap<string, string> = new Map(
  COMMANDS.flatMap((c) =>
    [commandWord(c), ...(c.aliases ?? []), ...(c.quiet ?? [])].map(
      (w) => [w, commandWord(c)] as const,
    ),
  ),
);

/** The command a line's first word is, by its own word: `get` is take's, `walk` is n's. */
export function commandOf(word: string): string | undefined {
  return WORDS.get(word.toLowerCase());
}

/** Every word a line may start with that help shows, longer than a letter: for Tab to finish. */
export const COMMAND_WORDS: readonly string[] = COMMANDS.flatMap((c) => [
  commandWord(c),
  ...(c.aliases ?? []),
]).filter((w) => w.length > 1);

/** Whether some words name a thing of a kind, as the pack and the ground are searched. */
function names(words: string, kind: keyof typeof OBJECTS): boolean {
  return nameMatches(words, kind, OBJECTS[kind].name);
}

/** The places `put` puts a thing in, each by the words it goes by, and what putting it there does. */
const PUT_INTO = [
  { place: "pot", words: /\b(pot|hearth|fire|soup|stew)\b/i, kind: "cook" },
  { place: "bank", words: /\b(piggy|bank)\b/i, kind: "bank" },
  { place: "door", words: /\b(door|lock)\b/i, kind: "unlock" },
] as const;

/** The places `put <thing> in` takes, by their own words. */
export const PUT_PLACES: readonly string[] = PUT_INTO.map((p) => p.place);

/**
 * `put <thing> in <place>`: the pot (cook), the piggy bank (bank) or the door (unlock), with the
 * thing named, which the session holds to; with nowhere named, or somewhere else, the ground.
 */
function putCommand(arg: string, text: string): Command {
  const [what = "", place = ""] = arg.split(/\s+(?:in|into|on)\s+/i);
  const thing = what.replace(/^down(\s+|$)/i, "").trim();
  const into = PUT_INTO.find((p) => p.words.test(place));
  if (into) return { kind: into.kind, what: thing };
  return thing ? { kind: "drop", what: thing } : { kind: "unknown", text };
}

/** `use <thing>`: a key on the door, a rod on the water, a coin in the bank. */
function useCommand(arg: string, text: string): Command {
  if (arg === "" || /\bdoor\b/i.test(arg) || names(arg, "key")) return { kind: "unlock", what: "" };
  if (names(arg, "rod")) return { kind: "fish" };
  if (names(arg, "coin")) return { kind: "bank", what: arg };
  return { kind: "unknown", text };
}

/** `read <thing>`: the board or the cookbook, by any of their words; with neither, the postcards. */
function readCommand(arg: string): Command {
  const word = arg.replace(/^(the|my)\s+/i, "").toLowerCase();
  const which = WORDS.get(word) ?? (word === "book" ? "cookbook" : undefined);
  return which === "news" || which === "cookbook" ? { kind: which } : { kind: "read" };
}

export function parseCommand(input: string): Command {
  const text = input.trim();
  if (text === "") return { kind: "unknown", text };
  const [head = "", ...rest] = text.split(/\s+/);
  const arg = rest.join(" ").trim();

  const dir = parseDirection(head.toLowerCase());
  if (dir) return { kind: "go", direction: dir };
  const word = commandOf(head) ?? head.toLowerCase();
  /** A command that needs something named after it. */
  const needs = (make: (what: string) => Command, what = arg): Command =>
    what ? make(what) : { kind: "unknown", text };
  switch (word) {
    case "n": {
      // `go` and `walk`: a direction, or through the door here.
      if (/^through(\s|$)/i.test(arg)) return parseCommand(arg);
      const d = parseDirection(arg);
      return d ? { kind: "go", direction: d } : { kind: "unknown", text };
    }
    case "through":
      return {
        kind: "through",
        to: arg.replace(/^(the\s+)?door(\s+|$)/i, "").replace(/^to(\s+|$)/i, ""),
      };
    case "look":
      return { kind: "look", what: arg || null };
    case "take":
      return needs((what) => ({ kind: "take", what }), arg.replace(/^up(\s+|$)/i, ""));
    case "drop":
      return needs((what) => ({ kind: "drop", what }), arg.replace(/^down(\s+|$)/i, ""));
    case "put":
      return putCommand(arg, text);
    case "use":
      return useCommand(arg, text);
    case "inventory":
      return { kind: "inventory" };
    case "unlock":
      return { kind: "unlock", what: "" };
    case "open":
      return { kind: "open" };
    case "collect":
      return { kind: "collect" };
    case "who":
      return { kind: "who" };
    case "where":
      return { kind: "where" };
    case "cook":
      return { kind: "cook", what: arg };
    case "eat":
      return { kind: "eat" };
    case "answer":
      return needs((what) => ({ kind: "answer", what }));
    // "feed the dog fish", "give stew to the troll": who and what are each found among the
    // words, by any word of their names. Alone, the pack opens to choose.
    case "give":
      return { kind: "give", what: arg };
    case "trade":
      return needs((what) => ({ kind: "trade", what }));
    case "talk":
      return needs((who) => ({ kind: "talk", who }), arg.replace(/^(to|with)(\s+|$)/i, ""));
    case "news":
      return { kind: "news" };
    case "around":
      return { kind: "around" };
    case "bank":
      return { kind: "bank", what: arg };
    case "banks":
      return { kind: "banks" };
    case "claim":
      return { kind: "claim" };
    case "givers":
      return { kind: "givers" };
    case "winners":
      return { kind: "winners" };
    case "cookbook":
      return { kind: "cookbook" };
    case "picture":
      return { kind: "picture" };
    case "warm":
      return { kind: "warm" };
    case "fish":
      return { kind: "fish" };
    case "whisper": {
      const [who = "", ...words] = arg.split(/\s+/);
      const said = words.join(" ");
      return who && said ? { kind: "whisper", who, text: said } : { kind: "unknown", text };
    }
    case "write":
      return needs((said) => ({ kind: "write", text: said }));
    case "read":
      return readCommand(arg);
    case "beacon": {
      const what = arg.toLowerCase();
      if (what === "") return { kind: "beacon", out: false };
      return what === "out" || what === "off"
        ? { kind: "beacon", out: true }
        : { kind: "unknown", text };
    }
    case "beacons":
      return { kind: "beacons" };
    case "track":
      return { kind: "track", who: /^(off|stop|none)$/i.test(arg) ? null : arg };
    case "servers":
      return serversCommand(arg, text);
    case "warp":
    case "travel": {
      // "travel north" is a walk, not a city whose name starts with "north".
      const d = parseDirection(arg.replace(/^to(\s+|$)/i, ""));
      return d ? { kind: "go", direction: d } : { kind: "noWarp" };
    }
    case "settings":
      return { kind: "settings" };
    case "help":
      return { kind: "help" };
    case "history":
      return { kind: "history" };
    case "quit":
      return { kind: "quit" };
    default:
      return { kind: "unknown", text };
  }
}

/** `servers` and what follows it: add, remove, join, up and down, rooms and seen. */
function serversCommand(arg: string, text: string): Command {
  const [typed = "", address = "", ...note] = arg.split(/\s+/);
  const verb = typed.toLowerCase();
  if (verb === "") return { kind: "servers" };
  if (!address) return { kind: "unknown", text };
  switch (verb) {
    case "add":
      return { kind: "serverAdd", address };
    case "remove":
    case "drop":
      return { kind: "serverRemove", address };
    case "join":
      return { kind: "serverJoin", address, note: note.join(" ") };
    case "up":
    case "down":
      return { kind: "serverMove", address, dir: verb };
    case "rooms":
    case "seen": {
      const on = note[0]?.toLowerCase();
      return on === "on" || on === "off"
        ? { kind: "serverUse", address, which: verb, on: on === "on" }
        : { kind: "unknown", text };
    }
    default:
      return { kind: "unknown", text };
  }
}
