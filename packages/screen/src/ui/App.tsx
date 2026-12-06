/**
 * One player's screen. The session (from @elsewhere/player) is the source of truth; this component
 * folds its events into state and turns typed commands into session calls. Three screens: play,
 * help, settings.
 */
import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import type { RoomSummary, ScoutSummary } from "@beaconsgg/protocol-types";
import {
  cellOf,
  companyText,
  count,
  COOKBOOK_PAGES,
  recipeIsFeast,
  describeObject,
  doorText,
  lineWait,
  DOOR_TYPE,
  findObject,
  HEARTH_TYPE,
  NPCS,
  isAnimal,
  isIngredient,
  ANIMALS_TEXT,
  npcCalled,
  npcOf,
  type NpcName,
  POSTCARD_MAX,
  WALL_TYPE,
  objectName,
  objectsIn,
  wordsOf,
  statedSoupLevel,
  stepMeters,
  whereabouts,
  whereaboutsText,
  type NoticeBirth,
  type Given,
  type Win,
  arrivalNews,
  winnersList,
  type Recipe,
  type Tally,
  type PackProgress,
  isNewInPack,
  PACK_NEW_MS,
  sortPack,
} from "@elsewhere/game";
import { arrivalOf, nameOf, presenceOf } from "../people.js";
import { Arriving } from "./Arriving.js";
import { Bulletin } from "./Bulletin.js";
import { Won } from "./Won.js";
import { Cookbook } from "./Cookbook.js";
import { PictureScreen } from "./PictureScreen.js";
import { offEverywhere, Servers, type KnownServers } from "./Servers.js";
import { nextPictureStyle, type PictureStyle } from "../picture.js";
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import { hintFor } from "../hints.js";
import {
  RefusedError,
  normalizeServerUrl,
  WHISPER_MAX,
  type City,
  type PlayerSession,
  type ServerStanding,
  type Unreachable,
  type Fishing,
  type Here,
  type Through,
  type FromStand,
  type Opened,
  type Answered,
  type Traded,
  type Cooked,
  type View,
  type SessionEvent,
  withFeature,
  directoryServers,
  type DirectoryServer,
  type UseChoice,
  type DoorLeads,
  scoutCell,
} from "@elsewhere/player";
import { beaconLine, beaconNews, beaconOf, farText, nearestFirst, trackLine } from "../beacons.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseCommand, type Command, type Taker } from "../commands.js";
import { ABOVE_HOST_TEXT, aboveHost, type Moved } from "../order.js";
import { crossingText, elsewhereText, startText, whereText } from "../place.js";
import { formatDistance, type Units } from "../units.js";
import { giveCommand, takeCommand, takersOf } from "../route.js";
import { browse, recalled, remembered, type Browsing } from "../history.js";
import { complete } from "../complete.js";
import { Help, World } from "./Help.js";
import { Inventory } from "./Inventory.js";
import { type HistoryLine, type LineKind, lineFg } from "./History.js";
import { clampRow, isEnter, isEscape, Keys } from "./Keys.js";
import { MapPane } from "./MapPane.js";
import { pictureSize, Scene } from "./Scene.js";
import { Settings } from "./Settings.js";
import { DoorPicker } from "./DoorPicker.js";
import { HistoryPicker } from "./HistoryPicker.js";

export interface AppProps {
  session: PlayerSession;
  startCell: string;
  displayName: string | null;
  units: Units;
  hints: boolean;
  picture: PictureStyle;
  /** The cookbook, newest page first. */
  recipes: readonly Recipe[];
  size: { cols: number; rows: number };
  onRename: (name: string | null) => Promise<void>;
  onUnits: (units: Units) => Promise<void>;
  onHints: (hints: boolean) => Promise<void>;
  onPicture: (style: PictureStyle) => Promise<void>;
  /** The cookbook as it now stands: keep it. */
  onRecipes: (recipes: readonly Recipe[]) => Promise<void>;
  /** The commands the player has typed, newest first. */
  history: readonly string[];
  /** The history as it is now, after a command: the play saves it now and then. */
  onHistory: (history: readonly string[]) => void;
  /** The tally as it now stands: keep it. */
  onTally: (tally: Tally) => Promise<void>;
  onRevealPhrase: () => Promise<string>;
  /** Origins of the host's own Beacon servers, which every player plays on. */
  hostServers: readonly string[];
  /** Addresses this player added, as typed. */
  ownServers: readonly string[];
  /** Addresses of the player's that did not answer at login, with why. */
  unreachable: readonly Unreachable[];
  /** Save the player's own list and play on it from now on; returns what did not answer. */
  onServers: (own: readonly string[]) => Promise<readonly Unreachable[]>;
  /** Move a server one place up or down the player's order, past the next that answered. */
  onServerMove: (origin: string, dir: "up" | "down") => Promise<Moved>;
  /** A switch the player set on a server: saved, and the world re-entered with it; "locked" when the host keeps it. */
  onServerUse: (origin: string, choice: UseChoice) => Promise<"locked" | void>;
  /** The beacons.gg directory's servers for the game; the real directory unless a test says. */
  directory?: () => Promise<DirectoryServer[]>;
  /** How long the arrival screen stays at least, in ms, so it is seen when the world answers at once. */
  arrivalMs?: number;
  onQuit: () => void;
}

/** Whether an address, however it was typed, names a server on a list. */
const listed = (list: readonly string[], address: string) =>
  list.some((a) => normalizeServerUrl(a) === address);

/** The NPCs among some scouts: who here could be given something. */
function npcsIn(scouts: readonly ScoutSummary[]): NpcName[] {
  return scouts.map(npcOf).filter((n): n is NpcName => n !== undefined);
}

/** A taker as the "Give it to" line calls it. */
const calledTaker = (taker: Taker) => (taker === "pot" ? "the pot" : npcCalled(taker));

/** Fishing for the hint, with a line left out elsewhere said as the way back to it. */
function fishingHint(session: PlayerSession, units: Units): Fishing | undefined {
  const fishing = session.fishingHere;
  const here = session.location?.cell;
  if (typeof fishing !== "object" || !here) return fishing;
  return { ...fishing, away: farText(here, fishing.away, units, true) };
}

/** The troll's standing for the hint: its riddle unanswered, and whether it has been fed today. */
function trollHint(session: PlayerSession): false | "riddle" | "fed" {
  if (session.answeredToday || session.characterHere("troll") === undefined) return false;
  return session.trollFedToday ? "fed" : "riddle";
}

type Screen =
  | "play"
  | "help"
  | "world"
  | "settings"
  | "inventory"
  | "news"
  | "servers"
  | "picture"
  | "door"
  | "cookbook"
  | "history"
  | "won";

const LOG_LIMIT = 200;
/** How many history lines are drawn; the box shows as many of the last ones as fit. */
const LOG_SHOWN = 40;
/** How often the scene's clock ticks, so the sky turns and a fire goes out while the player stands still. */
const CLOCK_MS = 5 * 60_000;
/** The least time between two ticker lines about the same scout: a walker is not a line per step. */
const TICKER_GAP_MS = 30_000;
/** How long the arrival screen stays at least. */
const ARRIVAL_MS = 3000;
/** Arrow keys walk when the command line is empty. */
const ARROWS: Record<string, string> = { up: "n", down: "s", right: "e", left: "w" };
/**
 * The least time between two steps from a held arrow key. Every step into fog is a write the
 * server budgets per address, and a key repeats far faster than anyone reads a room.
 */
const STEP_MS = 400;
const NAME_MAX = 32;
const UNLOCK_TEXT = {
  noDoor: "There is nothing to unlock here.",
  alreadyOpen: "The door is already open.",
  noKey: "You have no key.",
  notKey: "That is no key. A door wants an iron key.",
} as const;
const TRADE_TEXT = {
  noPeddler: "The peddler is not here. He is somewhere on the streets; the board may say where.",
  noStall: "The peddler has nothing set out this week.",
  taken: "The peddler has traded with you this week already.",
  soldOut: "The peddler's wares are all gone. Next week.",
  nothing: "You have no such thing to give.",
  wrong: "The peddler will not take that.",
} as const;
const ANSWER_TEXT = {
  noTroll: "The troll is not here to hear it.",
  noRiddle: "The troll has not set its riddle today. Come back.",
  taken: "The troll has had its answer from you today.",
  nothing: "You have no such thing to hand over.",
  wrong: "The troll looks at it, snorts, and hands it back.",
  soldOut: "The troll has given away all it had today. Tomorrow.",
} as const;

/** What a puzzle's answer reads as: its own words for a refusal, else what was handed over. */
function granted<K extends string>(
  result: K | OpaqueItem[],
  texts: Record<K, string>,
  none: string,
  some: (names: string) => string,
): string {
  if (typeof result === "string") return texts[result];
  return result.length ? some(result.map(objectName).join(", ")) : none;
}
const FEED_TEXT = {
  nobody:
    "Nobody here would eat that. Animals and the dog eat anything; the troll, a bowl of something cooked.",
  nothing: "You have no such thing to give.",
  notFood: "It looks at that, and at you, and declines.",
  fed: "It has had enough from you for now.",
  busy: "It is minding a soup stand already. Another animal would take it.",
  noStand: `A soup that fine wants a stand, and only an animal will run one: ${ANIMALS_TEXT}.`,
} as const;
const THROUGH_TEXT = {
  noDoor: "There is no door here to go through. Doors are the only way across the world.",
  locked: "The iron door is locked. It wants a key.",
  jammed: "The door opens onto nothing you can name. It will lead somewhere again next week.",
  unknown: "No city by that name is known. Try: through Portland, Oregon",
} as const;
/** Where an open door leads, said. */
function leadsText(leads: DoorLeads): string {
  if (leads === "jammed") return THROUGH_TEXT.jammed;
  if (leads === "unchosen") {
    return "Nobody has gone through it yet. The first through chooses where it leads, for everyone, for a month or more.";
  }
  return `It leads to ${leads.label}.`;
}

/** What taking a bowl from a stand did, said. */
function standTaken(got: FromStand): string {
  return typeof got === "string"
    ? STAND_TEXT[got]
    : `You take ${got.map(objectName).join(", ")} from the stand. It is still warm.`;
}

/** What taking a door's share did, said. */
function openedText(opened: Opened): string {
  return granted(
    opened,
    OPEN_TEXT,
    "The door gives you nothing this time.",
    (names) => `Inside you find ${names}. You take it.`,
  );
}

/** What answering the troll did, said. */
function answeredText(answered: Answered): string {
  return granted(
    answered,
    ANSWER_TEXT,
    "The troll nods, and gives nothing.",
    (names) => `The troll nods slowly and hands you ${names}.`,
  );
}

/** What trading with the peddler did, said. */
function tradedText(traded: Traded): string {
  return granted(
    traded,
    TRADE_TEXT,
    "The peddler takes it and gives nothing back.",
    (names) => `The peddler takes it and hands you ${names}.`,
  );
}

/** What claiming lottery prizes did, said. */
function claimedText(got: readonly OpaqueItem[]): string {
  return got.length
    ? `You claim your prize: ${got.map(objectName).join(", ")}. It is in your pack. Well done, winner!`
    : "No lottery prize waits for you.";
}

/** How many weeks back `winners` tells of. */
const WINNERS_WEEKS = 4;

/** A piggy bank with coins in it, from where the player stands. */
function bankLine(bank: RoomSummary, from: string, units: Units): string {
  const coins = Number(bank.summary?.count ?? 0);
  return `A piggy bank ${farText(from, cellOf(bank.location), units)}, with ${count(coins, "coin", "coins")} in it.`;
}

const BANK_TEXT = {
  noBank: "There is no piggy bank here. Animals fed soup sometimes tell you which way one lies.",
  noCoin: "You have no coin to put in.",
  notCoin: "A piggy bank takes only coins.",
  full: "The piggy bank is full.",
} as const;
const STAND_TEXT = {
  noStand: "There is no soup stand here.",
  yours: "It is your stand. Its bowls are for others.",
  taken: "You have had your bowl from this stand.",
  bare: "Every bowl is gone from this stand.",
} as const;
const WHISPER_TEXT = {
  nobody: "You have seen nobody by that name. Whisper to a player you have met, or to an account.",
  tooLong: `A whisper is at most ${WHISPER_MAX} characters, fewer when they are not plain letters.`,
  noMailbox: "They take no whispers: their profile names no mailbox.",
  theirs: "You whisper to yourself. Nobody answers.",
} as const;
const FISH_TEXT = {
  noWater: "There is no water to fish here. Try the shore, or a marsh.",
  noRod: "You have no rod. The peddler has been known to carry one.",
  spent: "The fish here have had enough of you for today.",
  nothing: "You draw in the line. Nothing on it but weed.",
  /** Said after a cast, not on its own. */
  wait: "Come back to it in a minute or two: fish. The map marks it ~ while you are away.",
} as const;
/** What changing a server's use says. */
const USE_TEXT = {
  rooms: {
    on: (origin: string) => `New places you open may be saved on ${origin}.`,
    off: (origin: string) =>
      `New places you open are no longer saved on ${origin}. What is there stays, and you can still use it.`,
  },
  seen: {
    on: (origin: string) => `Players on ${origin} see you and can whisper to you.`,
    off: (origin: string) => `Players on ${origin} no longer see you.`,
  },
} as const;
const WARM_TEXT = {
  noFire: "There is no watchfire here to warm your hands at.",
  out: "The fire is out. There is no warmth left in it.",
  already: "You have warmed your hands here already.",
} as const;
const JOIN_TEXT = {
  member: "You are in. You may play there now.",
  pending:
    "You have asked. Its operator will answer in their own time; servers shows where you stand.",
  declined: "Its operator has declined you.",
  none: "The server took no request.",
  refused: "The server refused the request. A private server takes none; ask its operator.",
} as const;
/** How many givers `givers` lists. */
const GIVERS_SHOWN = 10;
const bowls = (n: number) => count(n, "bowl", "bowls");

/** What a ladled bowl's level means, said as it comes out of the pot. */
const LADLED_TEXT: Record<number, string> = {
  1: "Cooked alone, it is a level 1 soup. Cook with someone for a level 2.",
  2: "Cooked together, it is a level 2 soup.",
};

const COOK_TEXT = {
  noHearth: "There is no hearth here. Some cells have one; ▲ on the map.",
  notFood: "That would not go in a pot.",
  nothing: "You have no such thing to put in the pot.",
  notGiver: "You have put nothing in this pot. Try: cook <something to eat>",
  taken: "You have had your bowl from this hearth.",
  potFull: "The pot takes no more; there are only so many bowls.",
} as const;
const WRITE_TEXT = {
  noWall: "There is no wall here to pin a postcard on. Some cells have one; ▤ on the map.",
  empty: "Write what? Try: write <a few words for whoever comes next>",
  tooLong: `A postcard holds at most ${POSTCARD_MAX} characters.`,
  already: "You have a postcard on this wall already.",
  full: "The wall is full. There is no room for another card.",
} as const;
/** How many postcards `read` says, newest first. */
const CARDS_SHOWN = 10;
const OPEN_TEXT = {
  noDoor: "There is no door here.",
  locked: "The door is locked. It wants a key.",
  taken: "You already took your share from this door.",
  empty: "The door is open, but whatever was inside has been taken.",
} as const;

/** What a failure means to a player: a refusal in its own words, anything else as it came. */
function failureText(err: unknown, otherwise: string): string {
  return err instanceof RefusedError ? refusalText(err) : `${otherwise}: ${String(err)}`;
}

/** What a refusal from the server means to a player. */
function refusalText(err: RefusedError): string {
  switch (err.code) {
    case "gone":
      return "Someone got there first.";
    case "full":
      return "Your pack is full.";
    case "denied":
      return "That is not yours to take.";
    case "rateLimited":
      return "Too fast. The world has not caught up with you; give it a moment.";
    case "notMember":
      return "You are not a member of the server that holds that. Try: servers";
    case "uncovered":
      return "None of the servers you play on covers this place. Try: servers";
    case "unknownServer":
      return "The server that holds that is no longer on your list. Try: servers";
    case "tooLarge":
      return "Too long for a whisper.";
    default:
      return `The server said no: ${err.code}.`;
  }
}

/** How far one step is from here: "a step is 150 m north and 100 m east". */
export function stepText(cell: string, units: Units): string {
  const m = stepMeters(cell);
  return `a step is ${formatDistance(m.northSouth, units)} north and ${formatDistance(m.eastWest, units)} east`;
}

export function App({
  session,
  startCell,
  displayName,
  units: initialUnits,
  hints: initialHints,
  picture: initialPicture,
  recipes: initialRecipes,
  history: initialHistory,
  onHistory,
  size,
  onRename,
  onUnits,
  onHints,
  onPicture,
  onRecipes,
  onTally,
  onRevealPhrase,
  hostServers,
  onServerMove,
  ownServers,
  unreachable,
  onServers,
  onServerUse,
  directory = directoryServers,
  arrivalMs = ARRIVAL_MS,
  onQuit,
}: AppProps) {
  const [screen, setScreen] = useState<Screen>("play");
  /** The arrival screen is up until the world has been entered and its time has passed. */
  const [arriving, setArriving] = useState(arrivalMs > 0);
  useEffect(() => {
    const shown = setTimeout(() => setArriving(false), arrivalMs);
    return () => clearTimeout(shown);
  }, [arrivalMs]);
  /** The scrolling screen's box: help or the cookbook, whichever is up. */
  const scroll = useRef<ScrollBoxRenderable>(null);
  const [recipes, setRecipes] = useState<readonly Recipe[]>(initialRecipes);
  /** The commands typed, newest first; the play keeps them, and saves them now and then. */
  const history = useRef<readonly string[]>(initialHistory);
  const remember = useCallback(
    (line: string) => {
      history.current = remembered(history.current, line);
      onHistory(history.current);
    },
    [onHistory],
  );
  /** Stepping through earlier lines with the arrows, while a line is typed. */
  const browsing = useRef<Browsing | undefined>(undefined);
  /** A line half typed when the history picker opened, given back if nothing is chosen. */
  const draft = useRef("");
  /**
   * The beacon followed (`track`), as last seen: which way and how far it is shows under the
   * history until it is put out or burns down. Beacons do not move, so the last sight will do.
   */
  const [followed, setFollowed] = useState<ScoutSummary | undefined>(undefined);
  const followedRef = useRef<ScoutSummary | undefined>(undefined);
  followedRef.current = followed;
  /** The line and choices Tab last listed, so pressing it again does not list them twice. */
  const tabbed = useRef("");
  useEffect(() => {
    if (screen !== "play" || !draft.current || !input.current) return;
    input.current.value = draft.current;
    draft.current = "";
  }, [screen]);
  /** The pack's size and what the next slot wants, as the session last told it. */
  const [packSize, setPackSize] = useState<PackProgress>(() => session.packProgress);
  /** Read through a ref by the session's listener, so a fresh callback does not re-enter the world. */
  const onTallyRef = useRef(onTally);
  onTallyRef.current = onTally;
  const [naming, setNaming] = useState(false);
  const [here, setHere] = useState<Here | undefined>();
  const [view, setView] = useState<View | undefined>();
  const [company, setCompany] = useState<ScoutSummary[]>([]);
  const [log, setLog] = useState<HistoryLine[]>([]);
  const [showMap, setShowMap] = useState(true);
  const [name, setName] = useState(displayName);
  const [units, setUnits] = useState<Units>(initialUnits);
  /** The units as of now, for the session's events, which outlive a render. */
  const unitsRef = useRef(units);
  unitsRef.current = units;
  const [hints, setHints] = useState(initialHints);
  const [pictureStyle, setPictureStyle] = useState<PictureStyle>(initialPicture);
  const [now, setNow] = useState(() => Date.now());
  const [pack, setPack] = useState<OpaqueItem[]>([]);
  const [chosen, setChosen] = useState(0);
  /** The thing chosen on the pack screen to give, when more than one here would take it: who to. */
  const [toWhom, setToWhom] = useState<{ item: OpaqueItem; takers: Taker[]; chosen: number }>();
  /** Who the pack screen gives to, when it was opened for one: the pot, by `cook`. */
  const [packTo, setPackTo] = useState<Taker>();
  // asked only while the pack is open: leaving it, however, forgets the question
  useEffect(() => {
    if (screen !== "inventory") setToWhom(undefined);
  }, [screen]);
  const [notices, setNotices] = useState<NoticeBirth[]>([]);
  const [givers, setGivers] = useState<Given[]>([]);
  /** Last week's lottery wins: the board's headline, and the winner's own screen. */
  const [winners, setWinners] = useState<Win[]>([]);
  /** A prize waits: the winner's own screen opens once the arrival screen is done. */
  const [prizeWaits, setPrizeWaits] = useState(false);
  useEffect(() => {
    if (arriving || !prizeWaits) return;
    setPrizeWaits(false);
    setScreen((s) => (s === "play" ? "won" : s));
  }, [arriving, prizeWaits]);
  const [standings, setStandings] = useState<ServerStanding[]>([]);
  /** The directory's answer, asked for when the servers screen opens; the latest ask wins. */
  const [known, setKnown] = useState<KnownServers>({});
  const asking = useRef<Promise<KnownServers> | undefined>(undefined);
  /** The history as it stood when the servers screen opened: its note is what came since. */
  const logRef = useRef(log);
  logRef.current = log;
  const logAtOpen = useRef(log);
  /** How many servers of their own the player has, for the settings line. */
  const [ownCount, setOwnCount] = useState(ownServers.length);
  /** Where the servers screen goes back to: settings, or play when typed. */
  const [serversFrom, setServersFrom] = useState<Screen>("play");
  /** The player's own servers, as last saved. A ref: commands read it, nothing draws it. */
  const own = useRef<readonly string[]>(ownServers);
  const [failed, setFailed] = useState<readonly Unreachable[]>(unreachable);
  const busy = useRef(false);
  const steppedAt = useRef(0);
  /** When each scout was last said to be seen in view, for the ticker's pace. */
  const seenAt = useRef(new Map<string, number>());
  /** When each of the company arrived in the player's cell, for the picture to walk them in. */
  const metAt = useRef(new Map<string, number>());
  const cellRef = useRef<string | undefined>(undefined);
  /** The servers' name for the last place they could name, for the crossing lines. */
  const whereRef = useRef<Here["where"]>(null);
  const input = useRef<InputRenderable>(null);

  const say = useCallback((text: string, kind?: LineKind) => {
    const line: HistoryLine = { text, kind };
    setLog((l) => (l.length < LOG_LIMIT ? [...l, line] : [...l.slice(1), line]));
  }, []);

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(clock);
  }, []);

  // The clock ticks slowly; a line out is ready sooner than that, and the hint should say so.
  useEffect(() => {
    const line = session.lineOut;
    const wait = line ? lineWait(line, Date.now()) : 0;
    if (wait === 0) return;
    const ready = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(ready);
  }, [session, now]);

  // The things marked new in the pack: the clock ticks slowly, so it ticks again as the first
  // of them stops being new, while the pack is open.
  const fresh = useMemo(
    () =>
      new Set(
        pack
          .filter((item) => isNewInPack(session.packArrivedAt(item.unique), now))
          .map((item) => item.unique),
      ),
    [session, pack, now],
  );
  useEffect(() => {
    if (screen !== "inventory" || fresh.size === 0) return;
    const ends = Math.min(
      ...[...fresh].map((unique) => (session.packArrivedAt(unique) ?? 0) + PACK_NEW_MS),
    );
    const done = setTimeout(() => setNow(Date.now()), Math.max(0, ends - Date.now()) + 50);
    return () => clearTimeout(done);
  }, [session, screen, fresh]);

  useEffect(() => {
    /** "a block north", from where the player stands as of the last move. */
    const fromHere = (cell: string) => whereaboutsText(whereabouts(cellRef.current ?? cell, cell));
    /**
     * Last week's winners, heard on arriving. A winner whose prize waits gets their own screen;
     * everyone hears of the rest, in gold.
     */
    const hearWinners = async () => {
      const [waiting, won] = await Promise.all([session.prizes(), session.lastWeekWins()]);
      setWinners(won);
      for (const line of arrivalNews(won, session.did, waiting.length > 0)) say(line, "cheer");
      setPrizeWaits(waiting.length > 0);
    };
    const off = session.on((event: SessionEvent) => {
      switch (event.type) {
        case "moved":
          // The first arrival, at the start, says where in the world it is; a door says its own;
          // a walk into another city or neighborhood says so.
          if (cellRef.current === undefined) {
            void startText(event.here, unitsRef.current)
              .then(say)
              .catch(() => undefined);
            void hearWinners().catch(() => undefined);
          } else if (event.direction) {
            const crossing = crossingText(whereRef.current, event.here.where);
            if (crossing) say(crossing);
          }
          // A place no server could name keeps the last one, so coming back is not news.
          if (event.here.where) whereRef.current = event.here.where;
          cellRef.current = event.here.cell;
          metAt.current.clear();
          setHere(event.here);
          if (event.direction) say(`You go ${event.direction}.`);
          break;
        case "view":
          setView(event.view);
          setCompany(session.whoIsHere());
          break;
        case "arrived": {
          if (event.cell === cellRef.current) {
            metAt.current.set(event.scout.id, Date.now());
            const line = event.found ? presenceOf(event.scout) : arrivalOf(event.scout);
            if (line) say(line);
          } else if (!event.found) {
            // The ticker: someone seen moving in view, said once in a while per scout.
            const at = Date.now();
            if (at - (seenAt.current.get(event.scout.id) ?? -Infinity) >= TICKER_GAP_MS) {
              seenAt.current.set(event.scout.id, at);
              say(`${nameOf(event.scout)} is seen ${fromHere(event.cell)}.`);
            }
          }
          setView(session.currentView);
          setCompany(session.whoIsHere());
          break;
        }
        case "found": {
          const where = fromHere(event.cell);
          if (event.room.type === DOOR_TYPE) say(`An iron door has been come upon, ${where}.`);
          else if (event.room.type === HEARTH_TYPE) say(`A hearth has been found, ${where}.`);
          else if (event.room.type === WALL_TYPE) say(`A postcard wall has been found, ${where}.`);
          else say(`Someone has found new ground, ${where}: ${event.name}.`);
          break;
        }
        case "lit":
          say(`A watchfire has been lit, ${fromHere(event.cell)}.`);
          break;
        case "beacon":
          say(beaconNews(event.scout, cellRef.current ?? event.cell, unitsRef.current));
          // lit again: it has moved, and burns another hour
          if (followedRef.current?.id === event.scout.id) setFollowed(event.scout);
          break;
        case "beaconOut":
          if (followedRef.current?.id === event.id) {
            setFollowed(undefined);
            say("The beacon you were following has gone out.");
          }
          break;
        case "feast":
          say(`A feast is laid at a hearth, ${fromHere(event.cell)}.`);
          break;
        case "left":
          seenAt.current.delete(event.scoutId);
          metAt.current.delete(event.scoutId);
          setView(session.currentView);
          setCompany(session.whoIsHere());
          break;
        case "stand":
          setHere(session.location);
          break;
        case "answer": {
          // the answer and what it left, as one line, so a screen showing the last shows both
          const left = event.gifts.length
            ? `You put ${event.gifts.map(objectName).join(", ")} in your pack.`
            : "";
          const line = [event.text, left].filter(Boolean).join(" ");
          if (line) say(line, "answer");
          break;
        }
        case "whisper":
          // The DM's whispers, its news for this player alone, stand out in gold.
          say(
            event.waiting
              ? `While you were away, ${event.name} whispered: ${event.text}`
              : `${event.name} whispers: ${event.text}`,
            event.fromDm ? "cheer" : undefined,
          );
          break;
        case "room": {
          setHere((h) => (h && h.room.id === event.room.id ? { ...h, room: event.room } : h));
          // Our own ops are narrated by the command that made them.
          const change = event.own ? null : event.change;
          if (change?.type === "itemAdded") say(`${objectName(change.item)} is left here.`);
          else if (change?.type === "itemRemoved") say("Someone picks something up.");
          break;
        }
        case "feature":
          // The feature here changed, or a pot was just hung over the fire here.
          setHere((h) =>
            h && cellOf(event.room.location) === h.cell ? withFeature(h, event.room) : h,
          );
          if (!event.own) {
            say(
              event.room.type === DOOR_TYPE
                ? "The iron door here changes."
                : event.room.type === WALL_TYPE
                  ? "Someone pins a postcard on the wall here."
                  : "Someone has been at the pot here.",
            );
          }
          break;
        case "counted":
          setPackSize(event.pack);
          void onTallyRef.current(event.tally).catch((err: unknown) => {
            say(failureText(err, "The tally could not be kept"));
          });
          if (event.grew) say(`Your pack has grown. It holds ${event.pack.slots} things now.`);
          break;
        case "starter":
          for (const item of event.items) {
            say(`You find ${objectName(item)} in your pack. Someone meant you to have it.`);
          }
          break;
        case "pack":
          setPack(sortPack(event.items));
          break;
        case "log":
          say(event.text);
          break;
      }
    });
    say("Elsewhere. Walk with n s e w or the arrow keys. ? for help.");
    void (async () => {
      await session.enter(startCell);
      await session.inventory(); // places the pack on a first visit, which hands over the starter
    })().catch((err: unknown) => say(failureText(err, "could not enter")));
    // The board is read alongside: its news is worth a line, its absence is not an error.
    void session
      .news()
      .then((pinned) => {
        setNotices(pinned);
        if (pinned.length) say("A notice is pinned on the board at the start. Try: news");
      })
      .catch(() => undefined);
    return off;
  }, [session, startCell, say]);

  /**
   * One action at a time, against the world or the player's record, with a refusal or a failure
   * told in the history the way the player would read it.
   */
  const act = useCallback(
    async (work: () => Promise<void>) => {
      if (busy.current) {
        say("One thing at a time.");
        return;
      }
      busy.current = true;
      try {
        await work();
      } catch (err) {
        say(failureText(err, "That didn't work"));
      } finally {
        busy.current = false;
      }
    },
    [say],
  );

  const rename = useCallback(
    (raw: string) => {
      const next = raw.trim().slice(0, NAME_MAX) || null;
      setNaming(false);
      void act(async () => {
        await onRename(next);
        setName(next);
        say(next ? `You are now known as ${next}.` : "You are nameless again.");
      });
    },
    [act, onRename, say],
  );

  /** The player's own servers from now on: saved by the host first, whatever follows. */
  const saveOwn = useCallback(
    async (next: readonly string[]) => {
      own.current = next;
      setOwnCount(next.length);
      const gone = await onServers(next);
      setFailed(gone);
      // The new list's standing, as the re-entry just read it.
      setStandings(await session.standings(false));
      return gone;
    },
    [onServers, session],
  );

  /** The origin a typed address or host name means: one of the player's servers by its host, else the address as an origin. */
  const originOf = useCallback(
    (typed: string) =>
      session.serverList.find((s) => s.host === typed)?.origin ??
      normalizeServerUrl(typed) ??
      typed,
    [session],
  );

  /** Leave a thing from the pack here, by the typed `drop` or the pack screen's `d`. */
  const leave = useCallback(
    async (item: OpaqueItem) => {
      const dropped = await session.drop(item.unique);
      if (dropped === "full") say("There is no room for it here.");
      else say(dropped ? `You leave ${objectName(dropped)} here.` : "It is already gone.");
    },
    [session, say],
  );

  /** Open the servers screen from somewhere, with the standings fresh and the directory asked. */
  const openServers = useCallback(
    async (from: Screen) => {
      setServersFrom(from);
      logAtOpen.current = logRef.current;
      setScreen("servers");
      // The directory is asked at once and the standings refreshed meanwhile; an answer to an
      // earlier open that arrives late is not this one's.
      setKnown({});
      const ask = directory()
        .then((list): KnownServers => ({ list }))
        .catch((err: unknown): KnownServers => ({
          error: err instanceof Error ? err.message : String(err),
        }));
      asking.current = ask;
      void ask.then((result) => asking.current === ask && setKnown(result));
      setStandings(await session.standings());
    },
    [session, directory],
  );

  /** Say what cooking or ladling did, and keep the cookbook's new page. */
  const sayCooked = async (result: Cooked) => {
    if (typeof result === "string") {
      say(COOK_TEXT[result]);
      return;
    }
    const put = result.gave ? `You put ${objectName(result.gave)} in the pot.` : "";
    const then = result.meals.length
      ? `The pot is ready; you ladle out ${result.meals.map(objectName).join(", ")}.`
      : "";
    say([put, then].filter(Boolean).join(" ") || "The pot waits.");
    // A bowl from a hearth placed before levels has none to tell of.
    const level = result.meals.map(statedSoupLevel).find((l) => l !== undefined);
    if (level) say(LADLED_TEXT[level] ?? `It is a level ${level} soup.`);
    const { recipe } = result;
    if (recipe) {
      const book = [recipe, ...recipes].slice(0, COOKBOOK_PAGES);
      await onRecipes(book); // kept before it is said to be
      setRecipes(book);
      const company =
        recipe.cooks.length + recipe.strangers > 0 ? `, cooked with ${companyText(recipe)}` : "";
      say(`It goes in your cookbook${company}.`);
      if (recipeIsFeast(recipe)) say("The pot is full and the hearth roars. It is a feast.");
    }
  };

  /** Say some lines, or with none, what is said instead. */
  const sayLines = (lines: readonly string[], none: string) => {
    if (lines.length === 0) say(none);
    for (const line of lines) say(line);
  };

  /** The beacons burning around, the player's own among them, nearest first. */
  const burningAround = useCallback(
    () => nearestFirst(session.currentView?.beacons ?? [], session.location?.cell ?? startCell),
    [session, startCell],
  );

  /** Other players' beacons burning around, nearest first: the ones to follow. */
  const othersBurning = useCallback(
    () => burningAround().filter((b) => b.owner.id !== session.did),
    [burningAround, session],
  );

  /** The beacons burning around, nearest first, each with the place it burns at. */
  const beaconLines = useCallback(async (): Promise<string[]> => {
    const h = session.location;
    if (!h) return [];
    const burning = burningAround();
    const places = await Promise.all(burning.map((b) => session.world.describe(scoutCell(b))));
    return burning.map((b, i) =>
      beaconLine(b, h.cell, places[i]?.name ?? "", session.did, unitsRef.current, Date.now()),
    );
  }, [session, burningAround]);

  /** The piggy banks around with coins in them, from where the player stands. */
  const bankLines = useCallback((): string[] => {
    const at = session.location?.cell ?? startCell;
    return (session.currentView?.banks ?? []).map((b) => bankLine(b, at, unitsRef.current));
  }, [session, startCell]);

  /**
   * A command whose meaning depends on what is here, made the command it means: `give` to whoever
   * would take the thing, `collect` a prize waiting or else a door's share.
   */
  const routed = useCallback(
    (cmd: Command): Command => {
      if (cmd.kind === "take") {
        const lying = findObject(
          objectsIn<OpaqueItem>(session.location?.room ?? { state: {} }),
          cmd.what,
        );
        return takeCommand(cmd.what, lying !== undefined, session.location?.stand != null);
      }
      // `give` alone is the pack screen, to choose
      if (cmd.kind !== "give" || !cmd.what) return cmd;
      return giveCommand(cmd.what, {
        named: cmd.to ?? session.characterHere(cmd.what),
        here: npcsIn(session.whoIsHere()),
        pot: session.potHere,
        thing: findObject(pack, cmd.what),
        riddle: session.riddleWants,
      });
    },
    [session, pack],
  );

  /** Open the pack screen, fresh from the server, its first thing chosen, to give to whoever. */
  const openPack = useCallback(
    async (to?: Taker) => {
      const items = sortPack(await session.inventory());
      // for the pot, the first thing that would go in it
      setChosen(to === "pot" ? Math.max(0, items.findIndex(isIngredient)) : 0);
      setPackTo(to);
      setScreen("inventory");
    },
    [session],
  );

  const perform = useCallback(
    /** Act on a command, typed or chosen on a screen, as what is here makes it mean. */
    (command: Command) =>
      act(async () => {
        const cmd = routed(command);
        switch (cmd.kind) {
          case "go":
            await session.move(cmd.direction);
            break;
          case "look": {
            const h = session.location;
            if (!h) break;
            if (h.door && /\bdoor(s|way)?\b/i.test(cmd.what ?? "")) {
              // the door here: what the scene says, and where it leads; a stale door is
              // locked, as `through` finds it
              const leads = await session.doorLeads();
              if (!leads) say(THROUGH_TEXT.locked);
              else {
                say(doorText(h.door));
                say(leadsText(leads));
              }
              break;
            }
            if (cmd.what) {
              // What lies here, then who is here, then the pack, which is a read.
              const npc = findObject(session.objectsHere(), cmd.what)
                ? undefined
                : session.characterHere(cmd.what);
              const thing = npc ? null : await session.examine(cmd.what);
              if (npc) say(NPCS[npc].description);
              else say(thing ? describeObject(thing) : `You see no ${cmd.what} here.`);
              break;
            }
            setHere({ ...h }); // the fire here, as it burns now
            say(h.description.description);
            for (const scout of session.whoIsHere()) {
              const line = presenceOf(scout);
              if (line) say(line);
            }
            break;
          }
          case "talk":
            say(session.talk(cmd.who) ?? `Nobody answers to "${cmd.who}" here.`);
            break;
          case "take": {
            const item = await session.take(cmd.what);
            say(item ? `You take ${objectName(item)}.` : `There is no ${cmd.what} here.`);
            break;
          }
          case "drop": {
            const item = findObject(pack, cmd.what);
            if (item) await leave(item);
            else say(`You have no ${cmd.what}.`);
            break;
          }
          case "inventory":
            await openPack();
            break;
          case "give":
            // alone, as routing leaves it: chosen on the pack screen, if anyone here could take it
            if (npcsIn(session.whoIsHere()).length === 0 && !session.potHere) {
              say("There is nobody here to give anything to.");
            } else await openPack();
            break;
          case "where": {
            const h = session.location;
            if (h) for (const line of await whereText(h, unitsRef.current, Date.now())) say(line);
            break;
          }
          case "who": {
            const names = session.whoIsHere().map(nameOf);
            say(names.length ? `Here with you: ${names.join(", ")}.` : "Nobody else is here.");
            break;
          }
          case "unlock": {
            const result = await session.unlock(cmd.what);
            if (typeof result === "string") say(UNLOCK_TEXT[result]);
            else {
              say("The key turns. The iron door swings open.");
              say(openedText(result.share));
            }
            break;
          }
          case "eat": {
            // A hearth's bowl owed here, or else one from the soup stand here.
            const ate = await session.eat();
            if ("stand" in ate) say(standTaken(ate.stand));
            else await sayCooked(ate.hearth);
            break;
          }
          case "cook":
            // alone: what goes in the pot, chosen on the pack screen; else, as it always was, the
            // bowl owed here, or why not
            if (!cmd.what && !session.bowlOwed && session.potHere) await openPack("pot");
            else await sayCooked(await session.cook(cmd.what));
            break;
          case "answer":
            say(answeredText(await session.answer(cmd.what)));
            break;
          case "feed": {
            const result = await session.feed(cmd.what, recipes[0]?.cell, cmd.to);
            if (typeof result === "string") say(FEED_TEXT[result]);
            else if (result.stand) {
              say(
                `You give ${npcCalled(result.npc)} ${objectName(result.item)}. It looks about for a good spot: it will set up a soup stand here shortly.`,
              );
            } else if (isAnimal(result.npc)) {
              say(
                `You give ${npcCalled(result.npc)} ${objectName(result.item)}. It sniffs it over, and its thanks will follow shortly.`,
              );
            } else if (result.npc === "troll") {
              say(`The troll takes ${objectName(result.item)} in both hands and empties it.`);
              const words = session.talk("troll");
              if (words) say(words);
            } else
              say(`The dog eats ${objectName(result.item)} in one bite and falls in beside you.`);
            break;
          }
          case "trade":
            say(tradedText(await session.trade(cmd.what)));
            break;
          case "collect": {
            const got = await session.collect();
            say("door" in got ? openedText(got.door) : claimedText(got.prizes));
            break;
          }
          case "open":
            say(openedText(await session.open()));
            break;
          case "around": {
            sayLines(
              [...(await beaconLines()), ...bankLines()],
              "Nothing burns or shines anywhere near beyond what you can see.",
            );
            break;
          }
          case "settings":
            setScreen("settings");
            break;
          case "news": {
            const [pinned, top, won] = await Promise.all([
              session.news(),
              session.givers().catch(() => []),
              session.lastWeekWins().catch(() => []),
            ]);
            setNotices(pinned);
            setGivers(top);
            setWinners(won);
            setScreen("news");
            break;
          }
          case "bank": {
            const banked = await session.bankCoin(cmd.what);
            setHere(session.location);
            if (typeof banked === "string") say(BANK_TEXT[banked]);
            else {
              say(
                banked.entered
                  ? "You drop a coin in the piggy bank. You are in this week's draw."
                  : "You drop another coin in. The prize is sweeter for it.",
              );
              say(
                `It holds ${count(banked.coins, "coin", "coins")}: a level ${banked.level} soup for whoever wins.`,
              );
            }
            break;
          }
          case "banks": {
            sayLines(bankLines(), "You know of no piggy bank around with coins in it.");
            break;
          }
          case "claim":
            say(claimedText(await session.claim()));
            break;
          case "winners": {
            const weeks = await session.recentWins(WINNERS_WEEKS);
            for (const line of winnersList(weeks, session.did)) say(line, "cheer");
            break;
          }
          case "givers": {
            const standings = await session.givers();
            if (standings.length === 0) {
              say("Nobody has given away any soup this month yet. Feed an animal a bowl to start.");
              break;
            }
            const total = standings.reduce((n, s) => n + s.bowls, 0);
            say("This month's soup givers:");
            for (const [i, s] of standings.slice(0, GIVERS_SHOWN).entries()) {
              const you = s.by === session.did ? " (you)" : "";
              say(`  ${i + 1}. ${s.name}${you}: ${bowls(s.bowls)}`);
            }
            const mine = standings.findIndex((s) => s.by === session.did);
            if (mine >= GIVERS_SHOWN) {
              say(`  You are number ${mine + 1}, with ${bowls(standings[mine]!.bowls)}.`);
            }
            say(`In all, ${bowls(total)} given away this month.`);
            break;
          }
          case "cookbook":
            setScreen("cookbook");
            break;
          case "picture":
            if (session.location) setScreen("picture");
            break;
          case "whisper": {
            const result = await session.whisper(cmd.who, cmd.text);
            if (typeof result === "string") say(WHISPER_TEXT[result]);
            else say(`You whisper to ${result.to}: ${cmd.text}`);
            break;
          }
          case "write": {
            const result = await session.write(cmd.text);
            say(
              typeof result === "string"
                ? WRITE_TEXT[result]
                : `You pin a postcard on the wall: "${result.text}"`,
            );
            break;
          }
          case "read": {
            const h = session.location;
            if (!h?.wall) {
              say(WRITE_TEXT.noWall);
              break;
            }
            const cards = session.postcards();
            if (cards.length === 0) {
              say("The wall is bare. Be the first: write <words>");
              break;
            }
            say(`The wall holds ${count(cards.length, "postcard", "postcards")}:`);
            for (const card of cards.slice(0, CARDS_SHOWN)) {
              say(`  "${card.text}" (${card.from ?? "unsigned"}, ${card.day})`);
            }
            if (cards.length > CARDS_SHOWN) say(`  and ${cards.length - CARDS_SHOWN} older ones.`);
            break;
          }
          case "beacon": {
            if (cmd.out) {
              say(
                (await session.putOutBeacon())
                  ? "You put your beacon out."
                  : "Your beacon is not lit.",
              );
              break;
            }
            const moved = session.ownBeacon !== undefined;
            const lit = await session.lightBeacon();
            say(
              lit === "nowhere"
                ? "None of your servers would take the beacon. Try: servers"
                : `${moved ? "You move your beacon here" : "You light a beacon here"}. It burns for an hour; players near can find it with: beacons`,
            );
            break;
          }
          case "beacons": {
            sayLines(await beaconLines(), "No beacons burn anywhere near. Light one with: beacon");
            break;
          }
          case "track": {
            if (cmd.who === null) {
              setFollowed(undefined);
              say("You stop following beacons.");
              break;
            }
            const at = session.location?.cell ?? startCell;
            const others = othersBurning();
            const next = cmd.who ? beaconOf(others, cmd.who) : others[0];
            if (!next) {
              say(
                cmd.who
                  ? `No beacon of anyone called ${cmd.who} burns anywhere near. Try: beacons`
                  : "No beacons burn anywhere near.",
              );
              break;
            }
            setFollowed(next);
            say(`You follow ${trackLine(next, at, unitsRef.current)}. track off stops.`);
            break;
          }
          case "warm": {
            const result = await session.warm();
            if (typeof result === "string") say(WARM_TEXT[result]);
            else if (result.others === 0)
              say("You warm your hands at the fire. Nobody else has yet.");
            else say(`You warm your hands at the fire, as ${result.others} before you have.`);
            if (session.location) setHere(session.location); // the fire, with its warmth
            break;
          }
          case "fish": {
            const result = await session.fish();
            setNow(Date.now()); // the hint follows the line
            if (typeof result === "string") say(FISH_TEXT[result]);
            else if ("inTheWay" in result) {
              say(
                `You cannot cast a line past ${result.inTheWay}. ${result.takeable ? "Take it first, or find" : "Find"} open water: shore or marsh with nothing on it.`,
              );
            } else if ("cast" in result) {
              const here = session.location?.cell;
              say(
                result.wound && here
                  ? `You wind in the line you left ${farText(here, result.wound.cell, units, true)}${result.wound.caught ? `, with ${objectName(result.wound.caught)} on it,` : ""} and cast it here instead. ${FISH_TEXT.wait}`
                  : `You cast your line and wait. ${FISH_TEXT.wait}`,
              );
            } else if ("waiting" in result) {
              say(`The line is out. Give it another ${Math.ceil(result.waiting / 1000)} seconds.`);
            } else
              say(`Something pulls. You draw in the line, and on it is ${objectName(result)}.`);
            break;
          }
          case "servers":
            await openServers("play");
            break;
          case "serverAdd": {
            const address = normalizeServerUrl(cmd.address);
            if (!address) {
              say(`"${cmd.address}" is not a server address.`);
              break;
            }
            if (listed(hostServers, address) || listed(own.current, address)) {
              say("That server is on your list already.");
              break;
            }
            const gone = await saveOwn([...own.current, address]);
            const why = gone.find((f) => f.address === address);
            say(
              why
                ? `${address} did not answer: ${why.reason}. It stays on your list until you remove it.`
                : `You now play on ${address} as well.`,
            );
            break;
          }
          case "serverRemove": {
            const origin = originOf(cmd.address);
            if (listed(hostServers, origin)) {
              say("That is one of the host's own servers; it stays.");
              break;
            }
            if (!listed(own.current, origin)) {
              say("That server is not on your list.");
              break;
            }
            await saveOwn(own.current.filter((a) => normalizeServerUrl(a) !== origin));
            say(`You no longer play on ${origin}.`);
            break;
          }
          case "serverMove": {
            const origin = originOf(cmd.address);
            const moved = await onServerMove(origin, cmd.dir);
            if (moved === "unknown") say("That server is not on your list, or did not answer.");
            else if (moved === "top" || moved === "bottom") say(`It is at the ${moved} already.`);
            else {
              setStandings(await session.standings(false));
              const warning = aboveHost(moved, hostServers) ? ` ${ABOVE_HOST_TEXT}` : "";
              say(`${origin} moves ${cmd.dir}.${warning}`);
            }
            break;
          }
          case "serverUse": {
            const origin = originOf(cmd.address);
            if (!session.serverList.some((s) => s.origin === origin)) {
              say(`No server of yours answers to ${cmd.address}.`);
              break;
            }
            if ((await onServerUse(origin, { [cmd.which]: cmd.on })) === "locked") {
              say(`The host keeps ${cmd.which} as it is on ${origin}.`);
              break;
            }
            const now = await session.standings(false);
            setStandings(now);
            const warning = offEverywhere(now.map((s) => s.use));
            say(
              `${USE_TEXT[cmd.which][cmd.on ? "on" : "off"](origin)}${warning ? ` ${warning}` : ""}`,
            );
            break;
          }
          case "serverJoin": {
            const origin = originOf(cmd.address);
            const server = session.serverList.find((s) => s.origin === origin);
            if (!server) {
              say(`No server of yours answers to ${cmd.address}. Try: servers add ${cmd.address}`);
              break;
            }
            say(JOIN_TEXT[await session.requestAccess(server.origin, cmd.note || undefined)]);
            setStandings(await session.standings());
            break;
          }
          case "noWarp":
            say(
              "There is no warp. Doors are the only way across the world: find a key, open an iron door, and go through.",
            );
            break;
          case "through":
            sayThrough(await session.goThrough(cmd.to || undefined));
            break;
          case "help":
            setScreen("help");
            break;
          case "history":
            setScreen("history");
            break;
          case "quit":
            onQuit();
            break;
          case "unknown":
            if (cmd.text) say(`You can't "${cmd.text}". ? for help.`);
            break;
        }
      }),
    [
      act,
      openPack,
      onQuit,
      routed,
      beaconLines,
      bankLines,
      leave,
      pack,
      session,
      say,
      onRecipes,
      recipes,
      openServers,
      onServerUse,
      onServerMove,
      originOf,
    ],
  );

  /** Run a line; one the player typed (not a step of the arrow keys) goes in the history. */
  const run = useCallback(
    (text: string, typed = true) => {
      // `!!` and `!<start>` run a line from the history, said back so the player sees which.
      const line = recalled(text, history.current);
      if (line === undefined) return say("There is nothing like that to run again.");
      if (line !== text.trim()) say(`> ${line}`);
      if (typed) remember(line);
      return perform(parseCommand(line));
    },
    [perform, remember, say],
  );

  /** A row of the pack, however the pack has changed under the cursor. */
  const row = (i: number) => clampRow(i, pack.length);
  const selected = row(chosen);

  /** Tell what going through a door did; with nowhere chosen yet, open the door's picker. */
  const sayThrough = (went: Through) => {
    if (went === "choose") return setScreen("door");
    if (typeof went === "string") return say(THROUGH_TEXT[went]);
    if ("choices" in went) {
      return say(
        `There are several of that name: ${went.choices.join("; ")}. Say which, as in: through ${went.choices[0]}`,
      );
    }
    say(
      went.chose
        ? `You choose ${went.label} and step through. The door leads there for everyone for a month or more.`
        : "You step through the door, and come out somewhere else.",
    );
    say(elsewhereText(went.label));
  };

  /** Give a thing from the pack screen, by its id, to the one chosen; said on the play screen. */
  const giveTo = (item: OpaqueItem, to: Taker) => {
    setScreen("play");
    void perform({ kind: "give", what: item.unique, to });
  };

  /** Go through the door here to a city chosen on its picker. */
  const throughTo = (city: City) => {
    setScreen("play");
    void act(async () => sayThrough(await session.goThrough(city)));
  };

  useKeyboard((key) => {
    const escape = isEscape(key);
    if (key.ctrl && key.name === "c") return onQuit();
    if (screen === "help" || screen === "world" || screen === "cookbook") {
      // The scrollbox knows its keys: arrows, j/k, page up and down, home and end.
      if (scroll.current?.handleKeyPress(key)) return;
      // help and the world are a key from each other
      if (screen === "help" && key.sequence === "w") return setScreen("world");
      if (screen === "world" && key.sequence === "?") return setScreen("help");
      return setScreen("play");
    }
    if (screen === "news" || screen === "picture") return setScreen("play");
    if (screen === "won") {
      setScreen("play");
      if (isEnter(key)) void run("claim", false);
      return;
    }
    if (screen === "inventory" && toWhom) {
      // who to give the thing to: the arrows choose, Enter gives, Escape goes back to the pack
      const { item, takers } = toWhom;
      const step = (by: number) =>
        setToWhom({ ...toWhom, chosen: clampRow(toWhom.chosen + by, takers.length) });
      if (key.name === "left") return step(-1);
      if (key.name === "right") return step(1);
      const to = takers[toWhom.chosen];
      if (to && (isEnter(key) || key.sequence === "g")) return giveTo(item, to);
      if (key.sequence === "q" || escape) setToWhom(undefined);
      return;
    }
    if (screen === "inventory") {
      if (key.name === "up" || key.sequence === "k") return setChosen(row(selected - 1));
      if (key.name === "down" || key.sequence === "j") return setChosen(row(selected + 1));
      if (key.sequence === "d") {
        const item = pack[selected];
        return item ? void act(() => leave(item)) : say("There is nothing to drop.");
      }
      if (key.sequence === "g" || isEnter(key)) {
        // this one, and no other like it; with more than one here who would take it, ask who
        const item = pack[selected];
        if (!item) return say("There is nothing to give.");
        if (packTo) return giveTo(item, packTo);
        const takers = takersOf(npcsIn(session.whoIsHere()), item, session.potHere);
        if (takers.length > 1) return setToWhom({ item, takers, chosen: 0 });
        return takers[0] ? giveTo(item, takers[0]) : say("Nobody here would take that.");
      }
      if (key.sequence === "q" || escape) setScreen("play");
      return;
    }
    if (screen === "settings") {
      if (naming) {
        if (escape) setNaming(false);
        return; // the rest is typing; Enter submits through the input
      }
      switch (key.sequence) {
        case "n":
          // The key is handed to the focused input after this handler runs, so switch inputs
          // only once it has landed in the old one (the two inputs are keyed apart).
          return queueMicrotask(() => setNaming(true));
        case "u": {
          const next: Units = units === "km" ? "mi" : "km";
          return void act(async () => {
            await onUnits(next);
            setUnits(next);
          });
        }
        case "m":
          return setShowMap((m) => !m);
        case "c": {
          const next = nextPictureStyle(pictureStyle);
          return void act(async () => {
            await onPicture(next);
            setPictureStyle(next);
          });
        }
        case "h": {
          const next = !hints;
          return void act(async () => {
            await onHints(next);
            setHints(next);
          });
        }
        case "s":
          return void act(() => openServers("settings"));
        case "p":
          setScreen("play");
          return void act(async () => {
            say("Your recovery phrase (it is your account; keep it private):");
            say(await onRevealPhrase());
          });
        case "q":
          return setScreen("play");
        default:
          if (escape) setScreen("play");
          return;
      }
    }
    if (screen !== "play") return; // a screen with its own keys, like the door picker
    if (key.ctrl && key.name === "r") {
      draft.current = input.current?.value ?? "";
      return setScreen("history");
    }
    const typed = input.current?.value;
    if (key.name === "tab" && input.current) {
      // Tab: the hint's suggestion on an empty line, else the word being typed completed
      const done = complete(typed ?? "", {
        suggested: hint?.command,
        here: here ? wordsOf(objectsIn(here.room)) : [],
        pack: wordsOf(pack),
        npcs: npcsIn(company),
        players: session.knownNames,
        beacons: othersBurning().map(nameOf),
      });
      input.current.value = done.line;
      // the choices are said once, not again for each Tab on the same line
      const choices = done.options.join(", ");
      if (choices && `${done.line}: ${choices}` !== tabbed.current) say(`One of: ${choices}.`);
      tabbed.current = choices && `${done.line}: ${choices}`;
      return;
    }
    if (typed && (key.name === "up" || key.name === "down")) {
      // editing a command: up and down step through earlier lines that begin as it does
      browsing.current = browse(history.current, browsing.current, typed, key.name === "up");
      if (input.current) input.current.value = browsing.current.shown;
      return;
    }
    if (typed) return; // editing a command: left and right move the cursor
    if (key.sequence === "?") return setScreen("help");
    const dir = ARROWS[key.name];
    if (!dir) return;
    const at = Date.now();
    if (at - steppedAt.current < STEP_MS) return; // a held key: let the world catch up
    steppedAt.current = at;
    void run(dir, false);
  });

  const hint = useMemo(
    () =>
      hints && here
        ? hintFor(
            here,
            pack,
            view,
            session.did,
            !session.tradedThisWeek && session.characterHere("peddler") !== undefined,
            !session.fedThisWindow && session.characterHere("dog") !== undefined,
            trollHint(session),
            fishingHint(session, units),
            // An animal here, not fed by this player lately.
            company
              .filter((s) => !session.hasFed(s.id))
              .map(npcOf)
              .find((n) => n !== undefined && isAnimal(n)),
          )
        : null,
    // `now` is bumped by a cast, a draw and the ready timer, which is when the line changes.
    [hints, here, pack, view, session, company, now, units],
  );
  // The stand here, said once per change of it rather than on every frame.
  const standLine = useMemo(() => session.standHere, [here?.stand, session]);
  const cell = here?.cell ?? startCell;
  const steps = stepText(cell, units);
  const beaconsHere = useMemo(
    () =>
      (view?.beacons ?? [])
        .filter((b) => scoutCell(b) === cell)
        .map((b) => (b.owner.id === session.did ? "you" : nameOf(b))),
    [view, cell, session],
  );
  const picture = useMemo(() => pictureSize(size, showMap), [size, showMap]);
  // The beacon followed burns down in its hour: said then, and followed no longer.
  useEffect(() => {
    if (!followed) return;
    const timer = setTimeout(
      () => {
        setFollowed(undefined);
        say("The beacon you were following has burned down.");
      },
      Math.max(0, Date.parse(followed.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [followed, say]);
  if (screen === "help") return <Help scroll={scroll} />;
  if (screen === "world") return <World scroll={scroll} />;
  if (screen === "news") return <Bulletin notices={notices} givers={givers} winners={winners} />;
  if (screen === "won") {
    return <Won wins={winners.filter((w) => w.by === session.did)} name={name ?? undefined} />;
  }
  if (screen === "cookbook") return <Cookbook recipes={recipes} scroll={scroll} />;
  if (screen === "servers") {
    return (
      <Servers
        standings={standings}
        host={hostServers}
        failed={failed}
        known={known}
        note={log !== logAtOpen.current ? log.at(-1) : undefined}
        onAdd={(address) => void run(`servers add ${address}`)}
        onRemove={(address) => void run(`servers remove ${address}`)}
        onJoin={(address, note) => void run(`servers join ${address} ${note}`)}
        onMove={(address, dir) => void run(`servers ${dir} ${address}`)}
        onUse={(address, which, on) => void run(`servers ${which} ${address} ${on ? "on" : "off"}`)}
        onBack={() => setScreen(serversFrom)}
      />
    );
  }
  if (screen === "picture" && here) {
    return (
      <PictureScreen
        here={here}
        company={company}
        metAt={metAt.current}
        style={pictureStyle}
        size={size}
        now={now}
      />
    );
  }
  if (screen === "inventory") {
    return (
      <Inventory
        items={pack}
        fresh={fresh}
        selected={selected}
        progress={packSize}
        note={log.at(-1)}
        cols={size.cols}
        toWhom={toWhom && { takers: toWhom.takers.map(calledTaker), chosen: toWhom.chosen }}
        verb={packTo === "pot" ? "cook" : "give"}
      />
    );
  }
  if (screen === "history") {
    return (
      <HistoryPicker
        history={history.current}
        typed={draft.current}
        onRun={(line) => {
          draft.current = "";
          setScreen("play");
          void run(line);
        }}
        onBack={() => setScreen("play")}
      />
    );
  }
  if (screen === "door") {
    const back = () => setScreen("play");
    return (
      <DoorPicker
        onPick={throughTo}
        onSearch={(text) => {
          back();
          void run(`through ${text}`);
        }}
        onBack={back}
      />
    );
  }
  if (screen === "settings") {
    return (
      <Settings
        did={session.did}
        name={name}
        units={units}
        showMap={showMap}
        hints={hints}
        picture={pictureStyle}
        servers={{ all: hostServers.length + ownCount, own: ownCount, down: failed.length }}
        naming={naming}
        input={input}
        onName={rename}
      />
    );
  }

  return (
    <box flexDirection="column" width="100%" height="100%">
      {/* The scene is as tall as it needs to be; the history scrolls in what is left, newest
          lines at the bottom next to the prompt. */}
      <box flexDirection="row" flexShrink={0}>
        {here && !arriving ? (
          <Scene
            here={here}
            company={company}
            metAt={metAt.current}
            picture={picture}
            style={pictureStyle}
            now={now}
            places={view?.places}
            hint={hint?.text ?? null}
            beacons={beaconsHere}
            stand={standLine}
          />
        ) : (
          <Arriving cell={startCell} style={pictureStyle} picture={picture} now={now} />
        )}
        {showMap ? (
          <MapPane view={view} here={cell} tracked={followed?.id} line={session.lineAway?.cell} />
        ) : null}
      </box>
      <scrollbox
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        minHeight={3}
        stickyScroll
        stickyStart="bottom"
        borderStyle="single"
        borderColor="#333"
        paddingLeft={1}
      >
        {log.slice(-LOG_SHOWN).map((line, i) => (
          <text key={i} wrapMode="word" fg={lineFg(line, "#ddd")}>
            {line.text}
          </text>
        ))}
      </scrollbox>
      <text wrapMode="none" flexShrink={0}>
        <span fg="#7a7a7a">{name ?? "a stranger"} · </span>
        <span fg="#9ad">{here?.description.name ?? ""}</span>
        {followed ? (
          <span fg="#ff6"> · {trackLine(followed, cell, units)}</span>
        ) : (
          <span fg="#7a7a7a"> · {steps}</span>
        )}
      </text>
      <Keys
        keys={[
          ["n s e w", "walk"],
          ["look", ""],
          ["take", ""],
          ["drop", ""],
          ["i", "inv"],
          ["settings", ""],
          ["?", "help"],
          ["quit", ""],
        ]}
      />
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1}>
        <text fg="#f5c542">{"> "}</text>
        <input
          ref={input}
          focused
          onSubmit={(value) => {
            if (input.current) input.current.value = "";
            browsing.current = undefined;
            void run(value);
          }}
          flexGrow={1}
        />
      </box>
    </box>
  );
}
