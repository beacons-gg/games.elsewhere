/**
 * A player's session: where they are, what they see, and the moves they can make. The host renders
 * this; a different host (a native app, an NPC bot) could drive it the same way.
 */
import type { Wallet } from "@beaconsgg/identity";
import { DID_KEY_RE } from "@beaconsgg/protocol-types";
import type {
  AccessStatus,
  GeocodeResult,
  LiveEvent,
  MapDelta,
  OpaqueItem,
  Room,
  RoomSummary,
  ScoutSummary,
} from "@beaconsgg/protocol-types";
import {
  cellDay,
  listText,
  objectName,
  CASTS_PER_DAY,
  canFishAt,
  catchOf,
  holds,
  lineCast,
  lineWait,
  type Line,
  describeCell,
  cellOf,
  cellStartsWith,
  doorGrantedTo,
  doorIsOpen,
  exits,
  ledgerOf,
  findObject,
  grantedTo,
  hasContributed,
  DOOR_TYPE,
  featureAt,
  feedingWindow,
  fireOf,
  HEARTH_TYPE,
  WATCHFIRE_GAME,
  WATCHFIRE_TYPE,
  WARM_KIND,
  kindlingOf,
  packUnique,
  warmedBy,
  hearthIsFeast,
  hearthIsLit,
  recipeOf,
  type Recipe,
  isIngredient,
  noticesOn,
  npcMatch,
  isAnimal,
  answerText,
  isAnswerOf,
  doorwaySpec,
  doorwayUnique,
  heldLink,
  heldWeeks,
  leadsTo,
  type Link,
  linkUnique,
  signOf,
  standOpen,
  standText,
  STAND_TYPE,
  isDmStand,
  BANK_TYPE,
  bankCell,
  bankLevel,
  bankSpec,
  coinsIn,
  isBankOf,
  prizeUnique,
  isDmBank,
  feedingDish,
  trustedSoupLevel,
  monthOf,
  standingsOn,
  type Given,
  winGossip,
  winsOn,
  type Win,
  contentsCount,
  isGiftOf,
  animalArea,
  animalFed,
  ANIMAL_FEEDING_TYPE,
  neighborhood,
  namedOne,
  stateMs,
  eats,
  dietOf,
  npcOf,
  npcSays,
  objectKindOf,
  objectsIn,
  parseDirection,
  ROOM_TYPES,
  poolLeft,
  grantPools,
  markedByCook,
  riddleUnique,
  stallUnique,
  starterObject,
  step,
  viewAround,
  weekOf,
  type CellDescription,
  type Direction,
  type FeatureKind,
  type NoticeBirth,
  type NpcName,
  type ObjectKindName,
  type ObjectSpec,
  kindName,
  riddleOf,
  recipeIsFeast,
  type PackProgress,
  type TallyKind,
  emptyTally,
  tallied,
  type Tally,
  packProgress,
  doorUnique,
  featureKindOf,
  isStaleFeature,
  plainText,
  postcardBirth,
  postcardOf,
  postcardsOn,
  postcardText,
  postcardUnique,
  type Postcard,
  WALL_TYPE,
} from "@elsewhere/game";
import type { BeaconClient, LiveHandle, MapHandle, ServerRef } from "./beacon.js";
import { coarsen } from "@beaconsgg/geo";
import { BEACON_SEARCH_PRECISION, BeaconLight, beaconBurning, isBeaconScout } from "./beacons.js";
import { Mailbox } from "./mailbox.js";
import { searchCities, type City } from "./cities.js";
import { LiveSet } from "./live-set.js";
import { Presence, isPlayerScout, scoutCell } from "./presence.js";
import {
  mintObject,
  mintObjects,
  mintLink,
  mintPostcard,
  objectOps,
  RefusedError,
  StrandedError,
  type Moved,
  type ObjectOps,
} from "./objects.js";
import {
  cellRoomSpec,
  ensureRoom,
  featureRoomSpec,
  findRoom,
  feedingRoomSpec,
  animalFeedingRoomSpec,
  packRoomSpec,
  placeDeterministic,
  roomId,
  type EnsureResult,
  type RoomSpec,
} from "./rooms.js";
import {
  canWriteTo,
  coveringServer,
  serverOf,
  coversAny,
  keepsMembers,
  rankOf,
  useOf,
  type ServerUse,
} from "./servers.js";
import { VIEW_ROOM_TYPES, WorldReader, type PlaceMark } from "./world.js";

export interface Here {
  cell: string;
  room: Room;
  description: CellDescription;
  /** The account that placed the room: the cell's discoverer. */
  discoveredBy: string;
  /** True when this session placed it just now. */
  discovered: boolean;
  /** The city and neighborhood, when a server can say, with the credit the label must carry. */
  where: GeocodeResult | null;
  /** The puzzle room here, when the cell has one: a door or a hearth. */
  feature: Room | null;
  /** The feature, when it is a locked door. */
  door: Room | null;
  /** The feature, when it is a hearth. */
  hearth: Room | null;
  /** The feature, when it is a postcard wall. */
  wall: Room | null;
  /** A Watchfire fire in this cell, another game's, read on arrival and never written to. */
  fire: Room | null;
  /** A soup stand an animal runs in this cell, read on arrival. */
  stand: Room | null;
  /** This week's piggy bank, when this is the cell it is hidden in and it has been set up. */
  bank: Room | null;
}

/** What is in the way of a cast, and whether it is things lying about, which could be taken. */
export interface InTheWay {
  inTheWay: string;
  takeable: boolean;
}

/**
 * What stands or lies in a cell that a line cannot be cast past: its feature (a door, hearth or
 * wall), a soup stand, a piggy bank, a fire burning, or things left on the ground, all named.
 * Undefined for open water.
 */
function inTheWay(
  here: Pick<Here, "room" | "feature" | "stand" | "bank" | "fire">,
  nowMs: number,
): InTheWay | undefined {
  const kind = here.feature && featureKindOf(here.feature.type);
  const fixed = kind
    ? `the ${kind}`
    : here.stand
      ? "the soup stand"
      : here.bank
        ? "the piggy bank"
        : here.fire && fireOf(here.fire, nowMs).burning
          ? "the fire"
          : undefined;
  if (fixed) return { inTheWay: fixed, takeable: false };
  const things = objectsIn<OpaqueItem>(here.room).map(objectName);
  return things.length > 0 ? { inTheWay: listText(things), takeable: true } : undefined;
}

/** Whether a pot may be hung here: a fire burning now, and no puzzle room of the cell's own. */
export function canHangPot(here: Pick<Here, "feature" | "fire">, nowMs: number): boolean {
  return !here.feature && here.fire !== null && fireOf(here.fire, nowMs).burning;
}

/** Whether a hearth owes a player a bowl: they put something in, it is lit, and it is not had. */
export function bowlOwed(hearth: Room, did: string): boolean {
  return hasContributed(hearth, did) && hearthIsLit(hearth) && !grantedTo(hearth, did);
}

/** Where an open door leads: a city, "jammed", or "unchosen" while nobody has gone through. */
export type DoorLeads = Link | "jammed" | "unchosen";

/**
 * What going through a door did: where it led, and whether this player chose it; or why not: no
 * door here, a locked one, nobody has chosen where it leads yet, no such city.
 */
export type Through =
  "noDoor" | "locked" | "jammed" | "choose" | CityMiss | { label: string; chose: boolean };

/** A city named for a door that will not do: none by that name, or several to choose from. */
type CityMiss = "unknown" | { choices: string[] };

/** A location with its feature set, and `door`/`hearth`/`wall` pointing at it by type. */
export function withFeature(
  here: Omit<Here, "feature" | "door" | "hearth" | "wall">,
  feature: Room | null,
): Here {
  return {
    ...here,
    feature,
    door: feature?.type === DOOR_TYPE ? feature : null,
    hearth: feature?.type === HEARTH_TYPE ? feature : null,
    wall: feature?.type === WALL_TYPE ? feature : null,
  };
}

/** The rooms of `Here` that are watched live and applied to after our own ops. */
type Slot = "room" | "feature" | "stand";

/** How long a riddle the DM has not set yet is taken as not set, before it is looked for again. */
const RIDDLE_RETRY_MS = 60_000;
/** How often the beacons around are looked for while the player stands still. */
const BEACON_LOOK_MS = 90_000;

/** What tells one set of beacons from another: each by id, where it was lit, and until when. */
function beaconsKey(beacons: Iterable<ScoutSummary>): string {
  return [...beacons]
    .map((b) => `${b.id}:${b.movement.locationTimestamp}:${b.expiresAt}`)
    .sort()
    .join();
}

export interface View {
  /** 9 rows by 15 columns of cells, row-major from the north-west. */
  rows: string[][];
  /** The cell rooms that exist, by cell. A cell with no entry is unexplored. */
  rooms: Map<string, RoomSummary>;
  /** Puzzle rooms that have been placed (doors), by cell. */
  features: Map<string, RoomSummary>;
  /** Other players, by the cell they are in. */
  players: Map<string, ScoutSummary[]>;
  /** The world's own characters, by the cell they are in or walking to. */
  npcs: Map<string, ScoutSummary[]>;
  /** Real places, by cell. The same map until the next move, so a host can memoize on it. */
  places: ReadonlyMap<string, PlaceMark>;
  /** Watchfire's fires, by cell: another game's, shown and never written to. */
  fires: ReadonlyMap<string, RoomSummary>;
  /** Soup stands, by cell. */
  stands: ReadonlyMap<string, RoomSummary>;
  /** Piggy banks: those in view, and those around with coins in them, seen from far off. */
  banks: readonly RoomSummary[];
  /** The beacons burning for some tens of kilometers around, the player's own among them. */
  beacons: ScoutSummary[];
}

export type SessionEvent =
  | { type: "moved"; here: Here; direction: Direction | null }
  | { type: "view"; view: View }
  /** A scout walked into a cell in view, or, `found`, was already there when the view was read. */
  | { type: "arrived"; scout: ScoutSummary; cell: string; found?: boolean }
  /** A room appeared in view while the player watched: new ground found, a door or hearth placed. */
  | { type: "found"; room: RoomSummary; cell: string; name: string }
  /** A beacon is seen burning, or seen moved, that this session had not seen there before. */
  | { type: "beacon"; scout: ScoutSummary; cell: string }
  /** A beacon this session knew of was put out. */
  | { type: "beaconOut"; id: string }
  /** A watchfire was lit in a cell the player was watching. */
  | { type: "lit"; cell: string }
  /** A hearth in view became a feast: a full pot from three cooks or more. */
  | { type: "feast"; cell: string }
  /** The player did a thing the pack grows by: the tally as it now stands, the pack's size, and whether it just grew. */
  | { type: "counted"; kind: TallyKind; tally: Tally; pack: PackProgress; grew: boolean }
  | { type: "left"; scoutId: string }
  /** The room here changed. `own` when this player's op did it, which the command narrates. */
  | { type: "room"; room: Room; change: LiveEvent["change"] | null; own: boolean }
  /** The puzzle room here changed: a key went in, the pot filled, a bowl or reward came out. */
  | { type: "feature"; room: Room; own: boolean }
  | { type: "pack"; items: OpaqueItem[] }
  /** The pack was just placed, with what every account starts with. */
  | { type: "starter"; items: OpaqueItem[] }
  /** A whisper from another player: live, or `waiting` in the mailbox since the last session. */
  /** A whisper: live, or `waiting` in the mailbox since the last session; `fromDm` when the DM sent it. */
  | { type: "whisper"; from: string; name: string; text: string; waiting: boolean; fromDm: boolean }
  /** The soup stand here changed: set up, a bowl taken, or bare. */
  | { type: "stand"; room: Room }
  /** An animal the player fed has answered: what it did, and what it left, now in the pack. */
  | { type: "answer"; npc: NpcName; text: string; gifts: OpaqueItem[] }
  | { type: "log"; text: string };

export type Listener = (event: SessionEvent) => void;

/** What `unlock` did. */
/** What `unlock` did: the key that went in and the opener's share of what is inside, or why not. */
export type Unlocked =
  "noDoor" | "alreadyOpen" | "noKey" | "notKey" | { key: OpaqueItem; share: Opened };
/** What `open` did: the rewards collected, or why not. */
export type Opened = "noDoor" | "locked" | "taken" | "empty" | OpaqueItem[];
/** What `cook` did: what went in and what came out, with the cookbook's page on it, or why not. */
export type Cooked =
  | "noHearth"
  | "notFood"
  | "nothing"
  | "notGiver"
  | "taken"
  | "potFull"
  | { gave: OpaqueItem | null; meals: OpaqueItem[]; recipe: Recipe | null };

/**
 * What a give-and-collect against a puzzle room did: the things that came back, or why not:
 * `taken` when this account has had its share, `soldOut` when the room takes no more givers,
 * `nothing` when the pack has no such thing, `wrong` when the room would not take it.
 */
export type Puzzled = "taken" | "soldOut" | "nothing" | "wrong" | OpaqueItem[];
/** What `answer` did. */
export type Answered = "noTroll" | "noRiddle" | Puzzled;

/**
 * What `feed` did: given (`stand` when the soup is to make one), or why not: nobody here eats,
 * no such thing, not food to this NPC, fed already this window, the animal minds a stand already,
 * or a soup fit for a stand offered to an NPC that cannot run one.
 */
export type Fed =
  | "nobody"
  | "nothing"
  | "notFood"
  | "fed"
  | "busy"
  | "noStand"
  | { npc: NpcName; item: OpaqueItem; stand: boolean };

/** What putting a coin in a piggy bank did: the coins and level now, or why not. */
export type Banked =
  "noBank" | "noCoin" | "notCoin" | "full" | { coins: number; level: number; entered: boolean };

/** What taking a bowl from a stand did: the bowl, or why not. */
export type FromStand = OpaqueItem[] | "noStand" | "yours" | "taken" | "bare";

/** What `trade` did. */
export type Traded = "noPeddler" | "noStall" | Puzzled;

/**
 * What `fish` did: a line cast (`wound`: the cell of a line left elsewhere, wound in for it, with
 * what was on it if it had been out long enough), a line still out (`waiting` ms more), a line
 * drawn in with nothing on it or with a fish, or why not: no water, no rod, the day's casts
 * spent, or something here in the way of a cast.
 */
export type Fished =
  | "noWater"
  | "noRod"
  | "spent"
  | "nothing"
  | { cast: true; wound?: { cell: string; caught?: OpaqueItem } }
  | InTheWay
  | { waiting: number }
  | OpaqueItem;

/**
 * Fishing as the player stands: a line out here, one ready to draw in, still water worth a cast,
 * or a line left out elsewhere (`away`, its cell) and whether it is ready.
 */
export type Fishing = "out" | "ready" | "still" | { away: string; ready: boolean };

export interface PlayerSessionOptions {
  client: BeaconClient;
  /** Servers to read from, in the player's order of trust; see `servers.ts` for where writes go. */
  servers: readonly ServerRef[];
  wallet: Wallet;
  displayName: () => string | undefined;
  /** What the player has done so far, which the pack's size is counted from. */
  tally?: Tally;
  /** A reader shared with other sessions on the same host, so they share its caches. */
  world?: WorldReader;
  /** Makes the reader for a changed server list; without it the session makes its own. */
  readerFor?: (servers: readonly ServerRef[]) => WorldReader;
  /** What the player uses each server for; read live, so a change needs only `useServers`. */
  use?: (server: ServerRef) => ServerUse;
  /**
   * The dungeon master this host follows: whose characters are shown, and whose board at the
   * spawn `news` reads. Without one there are no characters and no news.
   */
  dm?: { did: string; boardCell: string };
  now?: () => number;
}

/** Where the player stands on one of their servers. */
export interface ServerStanding {
  server: ServerRef;
  /** On a server with a members list, where the player stands; elsewhere undefined. */
  access: AccessStatus | undefined;
  /** Whether the player's writes may go there, as far as is known. */
  playable: boolean;
  /** What the player uses it for. */
  use: ServerUse;
}

/** What `whisper` did: who it went to, or why not. */
export type Whispered = "nobody" | "tooLong" | "noMailbox" | "theirs" | { to: string };

/**
 * What `write` did: the postcard as the wall now shows it, or why not: `empty` and `tooLong` for
 * the words, `already` when this player has a card on the wall, `full` when the wall is.
 */
export type Wrote = "noWall" | "empty" | "tooLong" | "already" | "full" | Postcard;

/** What `beacon` did: where it burns, or `nowhere` when no server of the player's would take it. */
export type Lit = "nowhere" | { cell: string; expiresAt: string };

/** What `warm` did: the fire's warmth afterward, or why not. */
export type Warmed = "noFire" | "out" | "already" | { others: number };

/** How often a session looks for an animal's answer to a feeding. */
const ANSWER_POLL_MS = 30_000;
/** How long a session waits for an answer before giving up on it. */
const ANSWER_WAIT_MS = 15 * 60_000;

export class PlayerSession {
  private _world: WorldReader;
  private servers: readonly ServerRef[];
  private readonly presence: Presence;
  /** Where the player stands on each server with a members list, by origin. */
  private access = new Map<string, AccessStatus>();
  /** The standing being read, shared by whatever waits for it; undefined until the first read. */
  private accessLoad: Promise<void> | undefined;
  private readonly now: () => number;
  /** The week this account last traded with the peddler, as far as this session knows. */
  private tradedWeek: number | undefined;
  /** The follow window this account last fed the dog in, as far as this session knows. */
  /** When a character (by name) or an animal (by scout id) was last fed by this session. */
  private readonly fedAt = new Map<string, number>();
  /** The day this account last answered the troll, as far as this session knows. */
  private answeredDay: string | undefined;
  /** A fishing line out, if any. */
  private line: Line | undefined;
  /** What the player has done, which the pack grows by. */
  private tally: Tally;
  /** Casts made per cell and day, as far as this session knows. */
  private readonly casts = new Map<string, number>();
  /** The day's riddle room, read on entering a cell when the day has turned. */
  private riddleRoom: { day: string; room: Room | null; readAt: number } | undefined;
  /** Last week's wins, once read, for the characters to gossip of. */
  private lastWins: { week: number; wins: Win[] } | undefined;
  private readonly listeners = new Set<Listener>();
  private here: Here | undefined;
  private pack: Room | undefined;
  private readonly objects: ObjectOps;
  private rows: string[][] = [];
  private places = new Map<string, PlaceMark>();
  private fires = new Map<string, RoomSummary>();
  /** Hearths known to be feasts, by id: read when they came into view, or seen to become one; each is news once. */
  private feasts = new Set<string>();
  private readonly feastReads = new Map<string, Promise<boolean>>();
  /** Every room in view, cell rooms and features alike, by id. */
  private readonly rooms = new LiveSet<RoomSummary>();
  private readonly scouts = new LiveSet<ScoutSummary>();
  /** The origins reporting each scout in view: gone only when the last of them says so. */
  private scoutOrigins = new Map<string, Set<string>>();
  /** Rooms this session placed, by id: its own finds are not news when the map echoes them. */
  private readonly placedHere = new Set<string>();
  /** The cells of the last completed view read: what appears in them afterward is news. */
  private settled = new Set<string>();
  /** Players seen this session with a name, by account, so a whisper can name one who walked off. */
  private readonly known = new Map<string, string>();
  private readonly mailbox: Mailbox;
  /** One map socket per server whose coverage touches the view, re-pointed on every move. */
  private readonly mapLive = new Map<string, MapHandle>();
  /** The view's cells: the channel is coarser than the view, so deltas are filtered by these. */
  private inView = new Set<string>();
  /** The rooms here (the cell, and its door when it has one), watched by id. */
  private readonly live = new Map<string, LiveHandle>();
  private readonly beaconLight: BeaconLight;
  /** The player's own beacon as this session lit it: no read or delta stands in for it. */
  private ownLit: ScoutSummary | undefined;
  /**
   * Other players' beacons: kept by the map's deltas and two reads, each the judge of what it
   * covers. The view's read covers the view, as it does company; the wide look, which may be a
   * minute old, covers the rest. A beacon the player walks away from stays, until the wide look
   * says otherwise; after a door, that look drops the old place's.
   */
  private readonly beacons = new LiveSet<ScoutSummary>();
  /** The week the view's rooms were last sorted by: when it turns, last week's features drop out. */
  private roomsWeek: number | undefined;
  /** Where each beacon was when it was last told of, by id: a beacon is news where it is new. */
  private readonly toldBeacons = new Map<string, string>();
  /** When the beacons were last looked for, and around which cell. */
  private beaconsRead: { at: number; cell: string } | undefined;
  private beaconTimer: ReturnType<typeof setInterval> | undefined;
  private collecting = false;
  /** The piggy banks with coins around, from the wide look. */
  private farBanks: RoomSummary[] = [];
  private answerTimer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly options: PlayerSessionOptions) {
    this.tally = options.tally ?? emptyTally();
    if (!options.servers[0]) throw new Error("a session needs at least one server");
    this.servers = options.servers;
    this.now = options.now ?? Date.now;
    this._world = options.world ?? this.readerFor(options.servers);
    this.presence = new Presence(
      options.client,
      () => this.seenWritable(),
      options.wallet,
      options.displayName,
      {
        ...(options.now ? { now: options.now } : {}),
        onError: (err) => this.emit({ type: "log", text: `presence: ${String(err)}` }),
      },
    );
    this.objects = objectOps(options.client, options.wallet, (id) => this.originOf(id));
    this.beaconLight = new BeaconLight(
      options.client,
      () => this.seenWritable(),
      options.wallet,
      options.displayName,
    );
    this.mailbox = new Mailbox(options.client, options.wallet, {
      servers: () => this.servers,
      writable: () => this.seenWritable(),
      displayName: options.displayName,
      // The DM goes by its part in the game; a player met, by the name they went by.
      nameOf: (did) => (did === options.dm?.did ? "the DM" : this.known.get(did)),
      onWhisper: (w) =>
        this.emit({
          type: "whisper",
          ...w,
          name: w.name ?? "a stranger",
          fromDm: w.from === options.dm?.did,
        }),
      onError: (err) => this.emit({ type: "log", text: `mailbox: ${String(err)}` }),
    });
  }

  get did(): string {
    return this.options.wallet.account.did;
  }

  get world(): WorldReader {
    return this._world;
  }

  private readerFor(servers: readonly ServerRef[]): WorldReader {
    return (
      this.options.readerFor?.(servers) ??
      new WorldReader(this.options.client, servers, this.options.now ? { now: this.now } : {})
    );
  }

  /** The origin a room's reads, ops and subscription go to: the server that minted its id. */
  private originOf(id: string): string {
    return this.world.originOf(id);
  }

  /** What the player uses a server for, as the options say; both switches on by default. */
  private useOf(server: ServerRef): ServerUse {
    return this.options.use ? this.options.use(server) : useOf();
  }

  /** The servers the player writes to and is seen on: where presence, profile and beacon go. */
  private seenWritable(): ServerRef[] {
    return this.servers.filter((s) => this.canWrite(s) && this.useOf(s).seen);
  }

  /** Whether the player's writes may go to a server, as far as this session knows. */
  private canWrite(server: ServerRef): boolean {
    return canWriteTo(server, this.access.get(server.origin));
  }

  /**
   * The server a new room for a cell goes to: of the player's servers that take their rooms and
   * admit their writes, the covering one. Throws `uncovered` when none does.
   */
  private placementServer(cell: string): ServerRef {
    const server = coveringServer(
      this.servers.filter((s) => this.canWrite(s) && this.useOf(s).rooms),
      cell,
    );
    if (!server) throw new RefusedError("uncovered", "none of your servers covers this place");
    return server;
  }

  /**
   * Ask each server with a members list where the player stands. Failures leave it unknown. A
   * standing that changed, an operator's answer, moves the scout at once.
   */
  private async refreshAccess(): Promise<void> {
    const before = new Map(this.access);
    await Promise.all(
      this.servers.filter(keepsMembers).map(async (s) => {
        const reply = await this.options.client
          .fetchAccess(s.origin, this.options.wallet)
          .catch(() => null);
        if (reply?.ok && reply.status) this.access.set(s.origin, reply.status);
      }),
    );
    const changed = [...this.access].some(([origin, status]) => before.get(origin) !== status);
    if (changed) await this.presence.refresh();
  }

  /** The player's servers and where they stand on each, asked afresh, in their order of trust. */
  async standings(refresh = true): Promise<ServerStanding[]> {
    if (refresh || !this.accessLoad) this.accessLoad = this.refreshAccess();
    await this.accessLoad;
    return this.servers.map((server) => ({
      server,
      access: this.access.get(server.origin),
      playable: this.canWrite(server),
      use: this.useOf(server),
    }));
  }

  /** The player's servers, in their order of trust. */
  get serverList(): readonly ServerRef[] {
    return this.servers;
  }

  /** Ask a members-only server to let the player in. Returns where they stand afterward. */
  async requestAccess(origin: string, note?: string): Promise<AccessStatus | "refused"> {
    const server = this.servers.find((s) => s.origin === origin);
    if (!server) return "refused";
    const reply = await this.options.client.requestAccess(origin, this.options.wallet, note);
    if (!reply.ok || !reply.status) return "refused";
    this.access.set(origin, reply.status);
    return reply.status;
  }

  /**
   * Play on a different list of servers from now on: the sockets and the scout move, the pack
   * and the fixtures are looked for again, and the cell is entered afresh.
   */
  async useServers(servers: readonly ServerRef[]): Promise<void> {
    if (!servers[0]) throw new Error("a session needs at least one server");
    this.servers = servers;
    this._world = this.readerFor(servers);
    this.access.clear();
    this.accessLoad = undefined;
    this.pack = undefined;
    this.riddleRoom = undefined;
    this.inView = new Set(); // what the view knew came from the old list: read the cell afresh
    this.fires = new Map();
    this.feasts.clear();
    this.beacons.snapshot([], this.beacons.tick());
    this.beaconsRead = undefined; // the player's own goes on burning where it was lit
    this.watch([]);
    for (const handle of this.mapLive.values()) handle.disconnect();
    this.mapLive.clear();
    await this.presence.stop();
    this.mailbox.close();
    if (this.here) await this.enter(this.here.cell);
  }

  get location(): Here | undefined {
    return this.here;
  }

  get currentView(): View | undefined {
    return this.here ? this.view() : undefined;
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Go through the open iron door here (`doc/lore.md`: doors are the only way to travel). The
   * first through picks where it leads for a month or more, `to` a city by name or as picked;
   * everyone after goes there. "choose" when nobody has yet and no city is given. The doorway
   * takes one pick, so one made a moment before this player's holds, and this player goes there
   * instead. The week's first through, while an earlier week's pick still holds, places this
   * week's doorway with that pick in it and goes there.
   */
  async goThrough(to?: string | City): Promise<Through> {
    const at = this.openDoorway();
    if (typeof at === "string") return at;
    const { cell, server, spec, week } = at;
    const read = () => findRoom(this.options.client, server, spec.unique).catch(() => null);
    let doorway = await read();
    if (!doorway) {
      const held = await this.heldLinkAt(cell, week);
      if (held) {
        const link = mintLink(
          this.options.wallet,
          linkUnique(roomId(server, spec.unique), this.did),
          held,
        );
        // A race is settled by the placement, which hands back the doorway someone placed first.
        doorway = (await this.place(cell, { ...spec, initialContents: [link] }, false, server))
          .room;
      }
    }
    const led = leadsTo(doorway);
    if (led === "jammed") return led;
    if (led) return this.arrive(led, false);
    if (to === undefined) return "choose";
    const city = typeof to === "string" ? await this.cityNamed(to) : to;
    if (typeof city === "string" || "choices" in city) return city;
    const room = doorway ?? (await this.place(cell, spec, false, server)).room;
    try {
      await this.objects.put(
        room,
        mintLink(this.options.wallet, linkUnique(room.id, this.did), city),
      );
      return await this.arrive(city, true);
    } catch (err) {
      if (!(err instanceof RefusedError) || err.code !== "full") throw err;
      // Someone chose a moment before: go where they chose.
      const theirs = leadsTo(await read());
      return theirs && theirs !== "jammed" ? this.arrive(theirs, false) : "jammed";
    }
  }

  /**
   * The doorway of the door here, open this week, which holds where it leads: on the door's own
   * server, so every player finds the same one. Last week's door, open or not, is not this week's.
   */
  private openDoorway():
    | { cell: string; server: ServerRef; spec: ReturnType<typeof doorwaySpec>; week: number }
    | "noDoor"
    | "locked" {
    const here = this.here;
    const door = here?.door;
    if (!here || !door) return "noDoor";
    if (!doorIsOpen(door) || isStaleFeature(door, this.now())) return "locked";
    const server = serverOf(this.servers, door.id) ?? this.placementServer(here.cell);
    const week = weekOf(this.now());
    return { cell: here.cell, server, spec: doorwaySpec(here.cell, week), week };
  }

  /**
   * The city a door still leads to from an earlier week's pick, read from those weeks' doorways.
   * A read that fails throws, rather than let the next through choose over a pick that holds.
   */
  private async heldLinkAt(cell: string, week: number): Promise<Link | undefined> {
    const earlier = await this.heldRooms(week, (w) => doorwayUnique(cell, w));
    return heldLink(week, (w) => earlier.get(w));
  }

  /**
   * The rooms of a cell's last `DOOR_HOLD_WEEKS` weeks, by week, read at once. From every server,
   * since an earlier week's door may have been placed on another than this week's.
   */
  private async heldRooms(
    week: number,
    unique: (week: number) => string,
  ): Promise<Map<number, Room | null>> {
    const weeks = heldWeeks(week);
    const rooms = await Promise.all(weeks.map((w) => this.world.resolveAny(unique(w))));
    return new Map(weeks.map((w, i) => [w, rooms[i] ?? null]));
  }

  /**
   * Where the open door here leads this week: the city the first through chose, "jammed", or
   * "unchosen" while nobody has gone through; undefined with no door here open this week. A read
   * that fails throws, rather than say nobody has chosen.
   */
  async doorLeads(): Promise<DoorLeads | undefined> {
    const at = this.openDoorway();
    if (typeof at === "string") return undefined;
    const doorway = await findRoom(this.options.client, at.server, at.spec.unique);
    if (doorway) return leadsTo(doorway) ?? "unchosen";
    return (await this.heldLinkAt(at.cell, at.week)) ?? "unchosen";
  }

  /** Come out where a door leads. */
  private async arrive(link: Link, chose: boolean): Promise<Through> {
    await this.enter(cellOf(link));
    return { label: link.label, chose };
  }

  /**
   * The city a player names for a door, which holds for everyone a month or more, so it must be meant:
   * its name begins with what was typed, and a name several cities share must say which.
   */
  private async cityNamed(text: string): Promise<City | CityMiss> {
    const found = await searchCities(text, 6, true);
    const best = found[0];
    if (!best) return "unknown";
    const same = found.filter((c) => c.name === best.name);
    return same.length > 1 && !text.includes(",") ? { choices: same.map((c) => c.label) } : best;
  }

  /**
   * Arrive in a cell: make sure its rooms exist, read them, report presence, refresh the view.
   * A step in a direction is a walk from the last cell, which the scout shows; anything else, a
   * login or a door, is an appearance here.
   */
  async enter(cell: string, direction: Direction | null = null): Promise<Here> {
    const from = direction && this.here ? this.here.cell : cell;
    await (this.accessLoad ??= this.refreshAccess());
    this.mailbox.open();
    // Last week's wins, read once a week, for the characters to pass on.
    if (this.lastWins?.week !== weekOf(this.now()) - 1) {
      void this.lastWeekWins().catch(() => undefined);
    }
    const feature = featureAt(cell);
    const [description, known, where] = await Promise.all([
      this.world.describe(cell),
      this.roomsAt(cell),
      this.world.whereIs(cell),
      this.readRiddle(),
    ]);
    // What a server holds here is read from it; the first to arrive places what the seed says is
    // here: the cell with its objects, and the puzzle room with its pool.
    const found = <T>(
      summary: RoomSummary | undefined,
      orElse: () => Promise<T>,
    ): Promise<T | Room> =>
      summary ? this.world.resolve(summary.id).then<T | Room>((r) => r ?? orElse()) : orElse();
    // The week's piggy bank of the area, set up by the first to find its cell.
    const dm = this.options.dm;
    const week = weekOf(this.now());
    const bankHere = dm && cell === bankCell(cell, week);
    const [cellRoom, puzzle, fire, stand, bank] = await Promise.all([
      found(known.cell, () =>
        this.place(
          cell,
          cellRoomSpec(cell, description.name, this.mint(cell, cellStartsWith(cell))),
        ),
      ),
      feature
        ? found(known.feature, () => this.placeFeature(cell, feature))
        : // A pot someone hung over a watchfire here: the cell's hearth, placed by a cook.
          known.feature
          ? this.world.resolve(known.feature.id)
          : null,
      known.fire ? this.world.resolve(known.fire.id, [WATCHFIRE_GAME]).catch(() => null) : null,
      known.stand ? this.world.resolve(known.stand.id).catch(() => null) : null,
      bankHere
        ? found(known.bank, () =>
            this.place(cell, bankSpec(cell, week, dm.did), true).then((r) => r.room),
          ).catch(() => null)
        : null,
    ]);
    const { room, placed } = "room" in cellRoom ? cellRoom : { room: cellRoom, placed: false };
    if (placed) this.count("discovered");
    const here = withFeature(
      {
        cell,
        room,
        description,
        discoveredBy: room.placedBy,
        discovered: placed,
        where,
        fire,
        stand,
        // Only a bank the DM draws: one placed with another policy is not the area's.
        bank: bank && dm && isDmBank(bank, dm.did) ? bank : null,
      },
      puzzle,
    );
    this.here = here;
    this.watchHere();
    this.emit({ type: "moved", here, direction });
    await Promise.all([
      this.presence.report(from, cell),
      this.refreshView(),
      this.lookForBeacons().catch(() => undefined),
    ]);
    // The same slow look picks up answers to feedings left before this game last closed.
    this.beaconTimer ??= setInterval(() => {
      void this.lookForBeacons(true).catch(() => undefined);
      void this.collectAnswers().catch(() => undefined);
    }, BEACON_LOOK_MS);
    this.beaconTimer.unref?.();
    return here;
  }

  /**
   * The puzzle room of a cell this week, placed with its pool if no one has yet. A door that
   * stood open in any of the last `DOOR_HOLD_WEEKS` weeks is placed open, so an opened door stays
   * open while anyone comes by within a month of the last.
   */
  private async placeFeature(cell: string, kind: FeatureKind): Promise<Room> {
    const week = weekOf(this.now());
    // A failed read places the door locked, as a door nobody opened: it opens again with a key.
    const heldOpen =
      kind === "door" &&
      [
        ...(await this.heldRooms(week, (w) => doorUnique(cell, w)).catch(() => new Map())).values(),
      ].some((last) => last !== null && doorIsOpen(last));
    const dmDid = this.options.dm?.did;
    // Placed without a look first: the cell's read just found none, and a race is settled by
    // the placement, which hands back the room someone else placed.
    const { room } = await this.place(
      cell,
      featureRoomSpec(kind, cell, week, (specs) => this.mint(cell, specs), {
        heldOpen,
        ...(dmDid ? { dmDid } : {}),
      }),
    );
    return room;
  }

  /**
   * Place a room of the seed's in a cell, on the covering server; `find` first when someone may
   * have placed it already. Marked as the session's own before the request goes out, since the
   * map's echo of a placement can land before the reply does.
   */
  private place(
    cell: string,
    spec: RoomSpec,
    find = false,
    server = this.placementServer(cell),
  ): Promise<EnsureResult> {
    this.placedHere.add(roomId(server, spec.unique));
    const { client, wallet } = this.options;
    return find
      ? ensureRoom(client, server, wallet, spec)
      : placeDeterministic(client, server, wallet, spec);
  }

  /**
   * What the servers hold in a cell, as summaries: its room, its puzzle room (a door, a hearth,
   * or a pot hung over a fire) and a watchfire. From the view when the cell is in it, else from
   * a read of its own.
   */
  private async roomsAt(cell: string): Promise<{
    cell: RoomSummary | undefined;
    feature: RoomSummary | undefined;
    fire: RoomSummary | undefined;
    stand: RoomSummary | undefined;
    bank: RoomSummary | undefined;
  }> {
    let rooms: RoomSummary[];
    let fire: RoomSummary | undefined;
    if (this.inView.has(cell)) {
      this.dropStaleRooms();
      rooms = [...this.rooms.values()].filter((r) => cellOf(r.location) === cell);
      fire = this.fires.get(cell);
    } else {
      const found = await this.world.roomsIn([cell]);
      rooms = found.rooms;
      fire = found.fires[0];
    }
    return {
      cell: rooms.find((r) => r.type === ROOM_TYPES.cell),
      feature: rooms.find((r) => featureKindOf(r.type) !== undefined),
      fire,
      stand: rooms.find((r) => isDmStand(r, this.options.dm?.did)),
      bank: rooms.find((r) => r.type === BANK_TYPE && isBankOf(r, weekOf(this.now()))),
    };
  }

  /** Objects the seed says a room starts with, minted by this player. */
  private mint(cell: string, specs: readonly ObjectSpec[]) {
    return mintObjects(this.options.wallet, cell, specs);
  }

  /**
   * Move a thing out of the pack into a room, and keep the local pack in step. "full" when the
   * room would not take it (its capacity, or its cap on givers): the thing is back in the pack.
   */
  private async giveFromPack(
    pack: Room,
    to: Room,
    unique: string,
    reshape?: (item: OpaqueItem) => OpaqueItem,
  ): Promise<Moved | "full"> {
    let moved: Moved;
    try {
      moved = await this.objects.move(pack, to, unique, reshape);
    } catch (err) {
      if (err instanceof RefusedError && err.code === "full") return "full";
      throw err;
    }
    await this.applyPack(pack, moved.fromVersion, (c) => c.filter((i) => i.unique !== unique));
    return moved;
  }

  /** Mirror a contribution to the puzzle room here: the thing, ours, and us among the givers. */
  private contributed(moved: Moved): Promise<void> {
    return this.apply("feature", moved.toVersion, (s) => this.withGift(s, moved.item));
  }

  /** A puzzle room's state with a thing of ours given to it. */
  private withGift(s: Room["state"], item: OpaqueItem): Room["state"] {
    const givers = (s.contributors ?? {}) as Record<string, string[]>;
    return {
      ...s,
      contents: [...list(s.contents), { ...item, owner: this.did }],
      contributors: { ...givers, [this.did]: [...(givers[this.did] ?? []), item.unique] },
    };
  }

  /** Put a key from the pack into the door here, which opens it for everyone. */
  async unlock(what = ""): Promise<Unlocked> {
    const door = this.here?.door;
    if (!door) return "noDoor";
    if (doorIsOpen(door)) return "alreadyOpen";
    const pack = await this.packRoom();
    const key = this.packThing(pack, what, "key");
    if (key === "wrong") return "notKey";
    if (!key) return "noKey";
    const moved = await this.giveFromPack(pack, door, key.unique);
    if (moved === "full") return "alreadyOpen"; // someone's key went in first
    await this.contributed(moved);
    // The one who opened it takes their share at once.
    return { key: moved.item, share: await this.open() };
  }

  /**
   * The thing of a kind in the pack: the one named, or with nothing named, the first of the kind;
   * "wrong" when what is named is something else.
   */
  private packThing(
    pack: Room,
    what: string,
    kind: ObjectKindName,
  ): OpaqueItem | "wrong" | undefined {
    const things = objectsIn<OpaqueItem>(pack);
    if (!what) return things.find((o) => objectKindOf(o.birth) === kind);
    const named = findObject(things, what);
    if (!named) return undefined;
    return objectKindOf(named.birth) === kind ? named : "wrong";
  }

  /**
   * `collect`: a door's share here when it owes one, or else the lottery prizes waiting, or what
   * the door says.
   */
  async collect(): Promise<{ door: Opened } | { prizes: OpaqueItem[] }> {
    const door = this.here?.door;
    if (door && doorIsOpen(door) && !doorGrantedTo(door, this.did))
      return { door: await this.open() };
    const prizes = await this.prizes().catch(() => []);
    return prizes.length ? { prizes: await this.claim(prizes) } : { door: await this.open() };
  }

  /**
   * Collect what the door here pays: one reward per account, once, while it is open. The
   * rewards go into the pack, or onto the ground here when the pack is full.
   */
  async open(): Promise<Opened> {
    const door = this.here?.door;
    if (!door) return "noDoor";
    if (!doorIsOpen(door)) return "locked";
    // The server's verdict, always: our copy of the ledger is only for saying why it paid nothing.
    const granted = await this.collectFrom(door);
    if (granted.length === 0) return doorGrantedTo(door, this.did) ? "taken" : "empty";
    this.count("opened");
    return granted;
  }

  /**
   * A pot over a burning watchfire: the cell's own hearth, placed by the first to cook on the
   * fire, where the seed put no puzzle room of its own. The fire is another game's and is not
   * touched; the pot is ours, with the usual rule.
   */
  private async potOverFire(): Promise<Room | null> {
    const here = this.here;
    if (!here || !canHangPot(here, this.now())) return null;
    const room = await this.placeFeature(here.cell, "hearth");
    if (this.here?.cell !== here.cell) return null;
    this.set("feature", room, true, null);
    this.watchHere();
    return room;
  }

  /**
   * Warm the player's hands at the watchfire here: the one thing Elsewhere does to a fire, a
   * reaction on its kindling, which Watchfire's policy opens to every game. Once per account per
   * fire, by the server's rule and by the fire's own record. The fire is read again afterward,
   * so the scene shows the warmth.
   */
  async warm(): Promise<Warmed> {
    const here = this.here;
    const fire = here?.fire;
    if (!here || !fire) return "noFire";
    if (!fireOf(fire, this.now()).burning) return "out";
    if (warmedBy(fire).includes(this.did)) return "already";
    const kindling = kindlingOf(fire);
    if (!kindling) return "out";
    await this.objects.react(fire, kindling, WARM_KIND);
    const fresh = (await this.world.resolve(fire.id, [WATCHFIRE_GAME]).catch(() => null)) ?? fire;
    if (this.here?.cell === here.cell) this.here = { ...this.here, fire: fresh };
    this.count("warmed");
    return { others: warmedBy(fresh).filter((d) => d !== this.did).length };
  }

  /**
   * Draw from a puzzle room's pool, mirror the draw locally (the pool keeps its items, now ours;
   * the ledger records it) and pocket what came.
   */
  private async collectFrom(room: Room): Promise<OpaqueItem[]> {
    const { granted, version } = await this.objects.collect(room);
    if (granted.length === 0) return granted;
    const paid = new Set(granted.map((g) => g.unique));
    await this.apply("feature", version, (s) => {
      // Each of the room's pools that paid: a hearth has two, and pays from one.
      const next = { ...s };
      const ledger = ledgerOf({ state: s });
      const mine = { ...ledger[this.did] };
      for (const pool of grantPools(room.policy)) {
        const items = list(s[pool]);
        const drawn = items.filter((i) => paid.has(i.unique)).map((i) => i.unique);
        if (drawn.length === 0) continue;
        next[pool] = items.map((i) => (paid.has(i.unique) ? { ...i, owner: this.did } : i));
        mine[pool] = [...(mine[pool] ?? []), ...drawn];
      }
      return { ...next, granted: { ...ledger, [this.did]: mine } };
    });
    for (const item of granted) await this.receive(item);
    return granted;
  }

  /**
   * Put something to eat from the pack in the hearth's pot here, and ladle out a bowl once the
   * pot holds enough. With nothing named, only the ladling: for someone who gave earlier and has
   * come back now the pot is full.
   */
  async cook(what: string): Promise<Cooked> {
    const hearth = this.here?.hearth ?? (await this.potOverFire());
    if (!hearth) return "noHearth";
    if (grantedTo(hearth, this.did)) return "taken";
    let gave: OpaqueItem | null = null;
    if (what) {
      const pack = await this.packRoom();
      const found = findObject(objectsIn<OpaqueItem>(pack), what);
      if (!found) return "nothing";
      if (!isIngredient(found)) return "notFood";
      const moved = await this.giveFromPack(pack, hearth, found.unique, (i) =>
        markedByCook(i, this.did),
      );
      if (moved === "full") return "potFull";
      await this.contributed(moved);
      gave = moved.item;
    } else if (!hasContributed(hearth, this.did)) {
      return "notGiver";
    }
    // The same hearth, as the give left it; a player who has moved on meanwhile has the
    // snapshot they gave to, with their gift counted.
    const now =
      this.here?.hearth?.id === hearth.id
        ? this.here.hearth
        : gave
          ? { ...hearth, state: this.withGift(hearth.state, gave) }
          : hearth;
    const meals = hearthIsLit(now) ? await this.collectFrom(now) : [];
    const cell = cellOf(now.location);
    const recipe = meals.length
      ? recipeOf(now, cell, this.did, cellDay(cell, this.now()), (d) => this.known.get(d))
      : null;
    if (recipe) {
      this.count("ladled");
      if (recipeIsFeast(recipe)) this.count("feasted");
    }
    return { gave, meals, recipe };
  }

  /**
   * An object the server has just made ours goes into the pack. A full pack is the one refusal
   * that is expected; the ground here takes it then. Anything worse must not lose the thing.
   */
  private async receive(item: OpaqueItem): Promise<void> {
    const pack = await this.packRoom();
    try {
      if (!this.roomInPack(pack)) throw packFull();
      const { version } = await this.objects.put(pack, item);
      await this.applyPack(pack, version, (c) => [...c, { ...item, owner: this.did }]);
    } catch (err) {
      if (!(err instanceof RefusedError) || err.code !== "full" || !this.here) throw err;
      try {
        const { version } = await this.objects.put(this.here.room, item);
        await this.apply("room", version, (s) => ({
          ...s,
          contents: [...list(s.contents), { ...item, owner: null }],
        }));
      } catch (back) {
        throw new StrandedError(err, item, back);
      }
      this.emit({ type: "log", text: "Your pack is full; it falls at your feet." });
    }
  }

  /** Whether the pack takes one more, by the slots the player's stitches have bought. */
  private roomInPack(pack: Room): boolean {
    return objectsIn<OpaqueItem>(pack).length < this.packProgress.slots;
  }

  /** How many things the pack holds now and what the next slot wants, by the stitches the tally has earned. */
  get packProgress(): PackProgress {
    return packProgress(this.tally);
  }

  /** Something done that the pack grows by: counted, and told with the tally and the size it buys. */
  private count(kind: TallyKind): void {
    const before = this.packProgress.slots;
    this.tally = tallied(this.tally, kind);
    const pack = this.packProgress;
    this.emit({ type: "counted", kind, tally: this.tally, pack, grew: pack.slots > before });
  }

  /** The objects lying in the current cell. */
  objectsHere(): OpaqueItem[] {
    return this.here ? objectsIn(this.here.room) : [];
  }

  /**
   * What the player carries, read fresh: the pack can change from another session of the same
   * account, and a read is cheap.
   */
  async inventory(): Promise<OpaqueItem[]> {
    const pack = await this.packRoom();
    const fresh = await this.world.resolve(pack.id);
    if (fresh) this.pack = fresh;
    const items = objectsIn<OpaqueItem>(this.pack ?? pack);
    this.packChanged(items);
    return items;
  }

  /**
   * When each thing now in the pack came into it, as this session first saw it there: what was
   * in it at the session's first look counts as old. Things that leave are forgotten, so one that
   * comes back is new again.
   */
  private readonly packArrivals = new Map<string, number>();
  private packLooked = false;

  /** When a thing in the pack came into it, by the session's clock; undefined for an old one. */
  packArrivedAt(unique: string): number | undefined {
    const at = this.packArrivals.get(unique);
    return at === 0 ? undefined : at;
  }

  /** The pack's things changed: note what came in, forget what left, and say so. */
  private packChanged(items: OpaqueItem[]): void {
    const now = this.packLooked ? this.now() : 0;
    const held = new Set(items.map((i) => i.unique));
    for (const unique of this.packArrivals.keys()) {
      if (!held.has(unique)) this.packArrivals.delete(unique);
    }
    for (const unique of held) {
      if (!this.packArrivals.has(unique)) this.packArrivals.set(unique, now);
    }
    this.packLooked = true;
    this.emit({ type: "pack", items });
  }

  /**
   * The player's pack, on whichever of their servers holds it; placed on the covering server
   * here when none does, with what every account starts with.
   */
  private async packRoom(): Promise<Room> {
    if (this.pack) return this.pack;
    if (!this.here) throw new Error("not in the world yet");
    const found = await this.world.resolveAny(packUnique(this.did));
    if (found) {
      this.pack = found;
      return found;
    }
    const starter = starterObject(this.did, this.here.cell);
    const { room, placed } = await this.place(
      this.here.cell,
      packRoomSpec(this.did, this.here.cell, [
        mintObject(this.options.wallet, starter.unique, starter.kind, starter.origin),
      ]),
    );
    this.pack = room;
    if (placed) this.emit({ type: "starter", items: objectsIn(room) });
    return room;
  }

  /**
   * Pick up an object lying here and put it in the pack. Returns the object, or null when
   * nothing here answers to the name. Throws `RefusedError` when the server refuses: someone
   * else got there first, or the pack is full.
   */
  async take(what: string): Promise<OpaqueItem | null> {
    if (!this.here) return null;
    const found = findObject(this.objectsHere(), what);
    if (!found) return null;
    const pack = await this.packRoom();
    if (!this.roomInPack(pack)) throw packFull();
    const moved = await this.objects.move(this.here.room, pack, found.unique);
    await Promise.all([
      this.apply("room", moved.fromVersion, (s) => ({
        ...s,
        contents: list(s.contents).filter((i) => i.unique !== moved.item.unique),
      })),
      this.applyPack(pack, moved.toVersion, (c) => [...c, { ...moved.item, owner: this.did }]),
    ]);
    return moved.item;
  }

  /**
   * Feed a character here from the pack: a feeding room is placed where the player stands with
   * the food in it, fresh for a while by the server's clock. The dog follows whoever fed it last,
   * by the DM; the troll, fed a bowl of something cooked, gives the day's answer away; an animal
   * answers on the DM's next round, in the room (`collectAnswers`). One feeding per follow window
   * (per animal, for an animal): a second is "fed".
   */
  async feed(what: string, dishCell?: string, to?: NpcName): Promise<Fed> {
    const dm = this.options.dm;
    if (!dm || !this.here) return "nobody";
    const pack = await this.packRoom();
    const found = findObject(objectsIn<OpaqueItem>(pack), what);
    if (!found) return "nothing";
    // The NPC named among the words, or else whichever here would eat the thing. One named that
    // eats nothing declines, rather than another here eating it.
    const named = to ?? this.characterHere(what);
    if (named && !dietOf(named)) return "notFood";
    const eaters = this.whoIsHere().filter((s) => {
      const n = npcOf(s);
      return n !== undefined && dietOf(n) !== undefined;
    });
    const scout = named
      ? eaters.find((s) => npcOf(s) === named)
      : eaters.find((s) => eats(npcOf(s)!, found));
    const npc = scout && npcOf(scout);
    if (!npc) return eaters.length ? "notFood" : "nobody";
    if (!eats(npc, found)) return "notFood";
    // A character is fed once a window; an animal, each one once a window.
    const animal = isAnimal(npc);
    const fedKey = animal ? scout.id : npc;
    if (animal && this.fedInWindow(fedKey)) return "fed";
    // A soup good for a stand (level 3 or more, the DM's own) makes one, run by an animal; one
    // already minding a stand here says no, and so does anyone who cannot run one.
    const level = trustedSoupLevel(found, dm.did);
    const forStand = level !== undefined && level >= 3;
    if (forStand && !animal) return "noStand";
    const minding = this.here.stand && signOf(this.here.stand, dm.did);
    if (forStand && minding?.keeper === scout.id && standOpen(this.here.stand!)) return "busy";
    const cell = this.here.cell;
    const spec = animal
      ? animalFeedingRoomSpec(cell, dm.did, this.did, scout.id, this.now(), dishCell)
      : feedingRoomSpec(cell, dm.did, this.did, this.now(), npc);
    const { room: feeding } = await this.place(cell, spec, true);
    // An animal's feeding takes one thing, from its feeder: a second in the window is "fed".
    if (animal && contentsCount(feeding) > 0) return "fed";
    const moved = await this.giveFromPack(pack, feeding, found.unique);
    // The room is this player's own for the window: full means this player fed it, whichever
    // session did, so that counts as fed too.
    this.markFed(fedKey);
    if (moved === "full") return "fed";
    if (animal) {
      this.answerTimer ??= setInterval(() => void this.awaitAnswers(), ANSWER_POLL_MS);
      this.answerTimer.unref?.();
    }
    return { npc, item: moved.item, stand: forStand };
  }

  /**
   * Take a bowl from the soup stand here: one per player, and none for the one who gave it. The
   * server pays each account once; the giver's game holds to the rest.
   */
  async fromStand(): Promise<FromStand> {
    const dm = this.options.dm;
    // Read afresh: others take bowls too.
    const stand = await this.refreshStand();
    const sign = stand && dm ? signOf(stand, dm.did) : undefined;
    if (!stand || !sign) return "noStand";
    if (sign.by === this.did) return "yours";
    if (grantedTo(stand, this.did)) return "taken";
    if (!standOpen(stand)) return "bare";
    const { granted } = await this.objects.collect(stand);
    for (const item of granted) await this.receive(item);
    await this.refreshStand();
    return granted.length ? granted : "taken";
  }

  /**
   * Read the DM's soup stand in this cell again, as the server holds it now: the one known by its
   * id, or else looked for. A stand new here is followed live from then on.
   */
  private async refreshStand(): Promise<Room | null> {
    const dm = this.options.dm;
    const here = this.here;
    if (!dm || !here) return null;
    let id = here.stand?.id;
    if (!id) {
      const found = await this.world.discover([here.cell], [STAND_TYPE]).catch(() => []);
      id = found.find((r) => isDmStand(r, dm.did))?.id;
    }
    const stand = id ? await this.world.resolve(id).catch(() => null) : null;
    if (this.here?.cell !== here.cell) return stand;
    this.here = { ...this.here, stand };
    this.watchHere();
    if (stand) this.emit({ type: "stand", room: stand });
    return stand;
  }

  /** What the scene says of the soup stand here, if there is one the DM set up. */
  get standHere(): string | undefined {
    const dm = this.options.dm;
    const stand = this.here?.stand;
    const sign = stand && dm ? signOf(stand, dm.did) : undefined;
    return stand && sign ? standText(stand, sign) : undefined;
  }

  /**
   * Whether a pot here would take something to cook: a hearth's whose bowl this player has not
   * had yet, or one that could hang over the fire here.
   */
  get potHere(): boolean {
    const here = this.here;
    if (!here) return false;
    return here.hearth ? !grantedTo(here.hearth, this.did) : canHangPot(here, this.now());
  }

  /** Whether the hearth here owes this player a bowl: they put something in, and it is lit. */
  get bowlOwed(): boolean {
    const hearth = this.here?.hearth;
    return hearth != null && bowlOwed(hearth, this.did);
  }

  /** `eat`: the bowl a hearth here owes the player, or else one from the soup stand here. */
  async eat(): Promise<{ hearth: Cooked } | { stand: FromStand }> {
    const cooked = await this.cook("");
    const owed = typeof cooked !== "string" || cooked === "potFull";
    return owed || !this.here?.stand ? { hearth: cooked } : { stand: await this.fromStand() };
  }

  /** Whether this player has fed an animal, by its scout id, in the current window. */
  hasFed(animal: string): boolean {
    return this.fedInWindow(animal);
  }

  /** Whether a character (by name) or an animal (by scout id) was fed in the current window. */
  private fedInWindow(key: string): boolean {
    const at = this.fedAt.get(key);
    return at !== undefined && feedingWindow(at) === feedingWindow(this.now());
  }

  /** Note a feeding now, forgetting animals fed in windows gone by. */
  private markFed(key: string): void {
    const now = this.now();
    for (const [k, at] of this.fedAt) {
      if (k !== "troll" && feedingWindow(at) !== feedingWindow(now)) this.fedAt.delete(k);
    }
    this.fedAt.set(key, now);
  }

  /** Look for answers until none of this player's feedings near here is waiting for one. */
  private async awaitAnswers(): Promise<void> {
    if (await this.collectAnswers().catch(() => true)) return;
    if (this.answerTimer) clearInterval(this.answerTimer);
    this.answerTimer = undefined;
  }

  /**
   * Collect the answers to this player's feedings around here, as the server holds them: where
   * the DM has answered, take what the animal left into the pack and the answer out, so the room,
   * empty, closes; and say what the animal did. A game closed before an answer came finds it
   * here when it is next nearby. True while a feeding is still waiting for its answer.
   */
  async collectAnswers(): Promise<boolean> {
    const dm = this.options.dm;
    const here = this.here;
    if (!dm || !here) return false;
    if (this.collecting) return true;
    this.collecting = true;
    let waiting = false;
    try {
      const cells = neighborhood(animalArea(here.cell));
      for (const { id } of await this.world.discover(cells, [ANIMAL_FEEDING_TYPE])) {
        try {
          const room = await this.world.resolve(id);
          const fed = room?.placedBy === this.did ? animalFed(dm.did, room) : undefined;
          if (!room || !fed) continue;
          const answer = list(room.state.contents).find((i) => isAnswerOf(dm.did, id, i));
          if (!answer) {
            const placedAt = stateMs(room.state, "placedAt");
            if (contentsCount(room) > 0 && this.now() - placedAt < ANSWER_WAIT_MS) waiting = true;
            continue;
          }
          // The gifts the DM left, by their ids; then the answer, which empties the room.
          const gifts: OpaqueItem[] = [];
          for (const gift of objectsIn<OpaqueItem>(room).filter((i) => isGiftOf(id, i.unique))) {
            const { item } = await this.objects.take(room, gift.unique);
            gifts.push(item);
            await this.receive(item);
          }
          await this.objects.take(room, answer.unique).catch(() => undefined);
          // An answer that set up a stand right here: read it before saying so.
          if (feedingDish(room) && cellOf(room.location) === this.here?.cell) {
            await this.refreshStand();
          }
          this.emit({ type: "answer", npc: fed.kind, text: answerText(answer) ?? "", gifts });
        } catch {
          waiting = true; // unreachable, or a take refused part way: what is left, next time
        }
      }
    } finally {
      this.collecting = false;
    }
    return waiting;
  }

  /** The answer to the day's riddle, which a fed troll gives away; null while no riddle stands. */
  private trollAnswer(): ObjectKindName | null {
    const dm = this.options.dm;
    return dm && this.riddleRoom?.room ? riddleOf(dm.did, this.spawnDay()).answer : null;
  }

  /** Whether this account has fed the troll today, as far as this session knows. */
  get trollFedToday(): boolean {
    const at = this.fedAt.get("troll");
    return at !== undefined && cellDay(this.options.dm?.boardCell ?? "", at) === this.spawnDay();
  }

  /** Whether this account has fed the dog in the current follow window, as far as this session knows. */
  get fedThisWindow(): boolean {
    return this.fedInWindow("dog");
  }

  /** The fishing line out, if any. */
  get lineOut(): Line | undefined {
    return this.line;
  }

  /**
   * Fish where the player stands: cast a line with a rod from the pack, by open water, and once
   * it has been out long enough, draw it in. What comes up is the seed's to say; a fish is
   * minted here and pocketed. Walking away leaves the line behind, cast and all; casting
   * somewhere else winds it in.
   */
  async fish(): Promise<Fished> {
    const here = this.here;
    if (!here || !canFishAt(here.cell)) return "noWater";
    const now = this.now();
    const line = this.lineHere();
    if (!line) {
      // Casting wants the rod and open water; drawing in, below, wants only the line.
      const pack = await this.packRoom();
      if (!holds(objectsIn<OpaqueItem>(pack), "rod")) return "noRod";
      const blocked = inTheWay(here, now);
      // things lying here can be taken, while the pack has room for them
      if (blocked) return { ...blocked, takeable: blocked.takeable && this.roomInPack(pack) };
      if (!this.castsLeft(here.cell)) return "spent";
      // A line left elsewhere is wound in first, with what is on it if it has been out its while.
      const left = this.line;
      const caught = left && lineWait(left, now) === 0 ? await this.drawIn(left) : undefined;
      this.line = lineCast(here.cell, now);
      this.casts.set(`${here.cell}:${this.line.day}`, this.castsAt(here.cell) + 1);
      if (!left) return { cast: true };
      return { cast: true, wound: caught ? { cell: left.cell, caught } : { cell: left.cell } };
    }
    const waiting = lineWait(line, now);
    if (waiting > 0) return { waiting };
    const fish = await this.drawIn(line);
    this.line = undefined;
    return fish ?? "nothing";
  }

  /**
   * What a line brings up, pocketed: a fish, minted where the line went out, or nothing. The
   * catch is the cast's own day's, so a line out over midnight is not the new day's first.
   */
  private async drawIn(line: Line): Promise<OpaqueItem | undefined> {
    const found = catchOf(line, this.did);
    if (!found) return undefined;
    const fish = mintObject(this.options.wallet, found.unique, found.kind, line.cell);
    await this.receive(fish); // the line stays out until the fish is pocketed
    this.count("caught");
    return fish;
  }

  /** Remember a hearth as a feast if it is one and was not known to be: true the once it is new. */
  private markFeast(room: Pick<Room, "id" | "state">): boolean {
    if (this.feasts.has(room.id) || !hearthIsFeast(room)) return false;
    this.feasts.add(room.id);
    return true;
  }

  /**
   * Read a hearth whose summary says its pot is full, and remember whether it is a feast: true
   * the once it is newly one. A read already under way for the cell is shared.
   */
  private readFeast(id: string): Promise<boolean> {
    if (this.feasts.has(id)) return Promise.resolve(false);
    const pending = this.feastReads.get(id);
    if (pending) return pending;
    const read = this.world
      .resolve(id)
      .then((room) => room !== null && this.markFeast(room))
      .catch(() => false)
      .finally(() => this.feastReads.delete(id));
    this.feastReads.set(id, read);
    return read;
  }

  /** The line out where the player stands, if any; a line left elsewhere is not it. */
  private lineHere(): Line | undefined {
    return this.line?.cell === this.here?.cell ? this.line : undefined;
  }

  /** The line out somewhere the player has walked away from, if any: the map marks it. */
  get lineAway(): Line | undefined {
    return this.line && !this.lineHere() ? this.line : undefined;
  }

  /** How many casts this account has made at a cell today, as far as this session knows. */
  castsAt(cell: string): number {
    return this.casts.get(`${cell}:${cellDay(cell, this.now())}`) ?? 0;
  }

  private castsLeft(cell: string): boolean {
    return this.castsAt(cell) < CASTS_PER_DAY;
  }

  /**
   * Fishing as the player stands, for the hint: the line, here or left elsewhere, or still water
   * here worth a cast; undefined where there is none to be had.
   */
  get fishingHere(): Fishing | undefined {
    const here = this.here;
    const line = this.line;
    const ready = line !== undefined && lineWait(line, this.now()) === 0;
    if (line && line.cell !== here?.cell) return { away: line.cell, ready };
    if (!here || !canFishAt(here.cell)) return undefined;
    if (line) return ready ? "ready" : "out";
    const rod = this.pack ? holds(objectsIn<OpaqueItem>(this.pack), "rod") : false;
    return rod && this.castsLeft(here.cell) && !inTheWay(here, this.now()) ? "still" : undefined;
  }

  /** Whether this account has traded with the peddler this week, as far as this session knows. */
  get tradedThisWeek(): boolean {
    return this.tradedWeek === weekOf(this.now());
  }

  /**
   * Give the peddler a thing from the pack and take a ware in return, once a week. The peddler
   * must be here, and this week's stall must stand; the server holds the rest of the rule. A
   * give that went through before a collect failed is not asked for again: the retry collects.
   */
  async trade(what: string): Promise<Traded> {
    const dm = this.options.dm;
    if (!dm || this.characterHere("peddler") === undefined) return "noPeddler";
    if (this.tradedThisWeek) return "taken";
    const week = weekOf(this.now());
    const stall = await this.world.resolveAny(stallUnique(dm.did, week));
    if (!stall) return "noStall";
    const result = await this.exchange(stall, what, "traded");
    if (result === "taken" || Array.isArray(result)) this.tradedWeek = week;
    return result;
  }

  /**
   * Give a puzzle room a thing from the pack and collect what it pays, once per account: the
   * server's rule, mirrored here only to say why. A give that went through before a failed
   * collect is not asked for again. The room's own `accept` says what it takes, so a wrong thing
   * is refused here before it is refused there.
   */
  private async exchange(room: Room, what: string, kind: TallyKind): Promise<Puzzled> {
    if (grantedTo(room, this.did)) return "taken";
    if (poolLeft(room) === 0) return "soldOut";
    if (!hasContributed(room, this.did)) {
      const pack = await this.packRoom();
      const found = findObject(objectsIn<OpaqueItem>(pack), what);
      if (!found) return "nothing";
      const takes = room.policy.accept?.tags?.kind;
      if (takes && !takes.includes(objectKindOf(found.birth) ?? "")) return "wrong";
      if ((await this.giveFromPack(pack, room, found.unique)) === "full") return "soldOut";
    }
    const { granted } = await this.objects.collect(room);
    for (const item of granted) await this.receive(item);
    if (granted.length > 0) this.count(kind);
    return granted;
  }

  /**
   * Leave an object from the pack here. Returns it, null when the pack no longer has it, or
   * "full" when the ground here takes no more.
   */
  async drop(unique: string): Promise<OpaqueItem | null | "full"> {
    if (!this.here) return null;
    const pack = await this.packRoom();
    const found = objectsIn<OpaqueItem>(pack).find((i) => i.unique === unique);
    if (!found) return null;
    const moved = await this.giveFromPack(pack, this.here.room, found.unique);
    if (moved === "full") return "full";
    await this.apply("room", moved.toVersion, (s) => ({
      ...s,
      contents: [...list(s.contents), { ...moved.item, owner: null }],
    }));
    return moved.item;
  }

  /** The object the player means, here or in the pack. */
  async examine(what: string): Promise<OpaqueItem | null> {
    return findObject(this.objectsHere(), what) ?? findObject(await this.inventory(), what) ?? null;
  }

  /**
   * An op of ours succeeded on a room here at `version`: apply what it did to the copy we hold
   * when nothing was missed in between, else read the room again.
   */
  private async apply(
    slot: Slot,
    version: number,
    change: (state: Room["state"]) => Room["state"],
  ): Promise<void> {
    const current = this.here?.[slot];
    if (!current || version <= current.version) return; // the echo was read already
    if (version !== current.version + 1) return this.reread(slot, true);
    this.set(slot, { ...current, version, state: change(current.state) }, true, null);
  }

  private async applyPack(
    pack: Room,
    version: number,
    change: (contents: OpaqueItem[]) => OpaqueItem[],
  ): Promise<void> {
    if (version <= pack.version) return;
    if (version !== pack.version + 1) {
      await this.inventory();
      return;
    }
    this.pack = {
      ...pack,
      version,
      state: { ...pack.state, contents: change(list(pack.state.contents)) },
    };
    this.packChanged(objectsIn(this.pack));
  }

  /** Read a room here again, never going back in version, and say it changed. */
  private async reread(
    slot: Slot,
    own: boolean,
    change: LiveEvent["change"] | null = null,
  ): Promise<void> {
    const current = this.here?.[slot];
    if (!current) return;
    const fresh = await this.world.resolve(current.id);
    const still = this.here?.[slot];
    if (fresh && still?.id === fresh.id && fresh.version > still.version) {
      this.set(slot, fresh, own, change);
    }
  }

  private set(slot: Slot, room: Room, own: boolean, change: LiveEvent["change"] | null): void {
    if (!this.here) return;
    if (slot === "room") {
      this.here = { ...this.here, room };
      this.emit({ type: "room", room, change, own });
    } else if (slot === "stand") {
      this.here = { ...this.here, stand: room };
      this.emit({ type: "stand", room });
    } else {
      this.here = withFeature(this.here, room);
      this.emit({ type: "feature", room, own });
      // The hearth here becoming a feast is news too, unless this player's own gift did it,
      // which the cook's own words tell.
      if (room.type === HEARTH_TYPE && this.markFeast(room) && !own) {
        this.emit({ type: "feast", cell: cellOf(room.location) });
      }
    }
  }

  /** Walk one cell. Returns the new location, or null when the word is not a direction. */
  async move(word: string): Promise<Here | null> {
    const dir = parseDirection(word);
    if (!dir || !this.here) return null;
    return this.enter(step(this.here.cell, dir), dir);
  }

  /** The exits of the current cell. */
  exits(): Record<Direction, string> | undefined {
    return this.here ? exits(this.here.cell) : undefined;
  }

  /** The notices on the board at the spawn, newest first; none where there is no board. */
  async news(): Promise<NoticeBirth[]> {
    const board = await this.board();
    return board ? noticesOn(board) : [];
  }

  /** This month's leaderboard: the soup each player gave away, most first. */
  async givers(): Promise<Given[]> {
    const dm = this.options.dm;
    if (!dm) return [];
    const board = await this.world.leaderboard(dm.did, monthOf(this.now()));
    return board ? standingsOn(board, dm.did) : [];
  }

  private board(): Promise<Room | null> {
    const dm = this.options.dm;
    return dm ? this.world.board(dm.boardCell, dm.did) : Promise.resolve(null);
  }

  /** Other players and the characters in the current cell. */
  whoIsHere(): ScoutSummary[] {
    if (!this.here) return [];
    const cell = this.here.cell;
    return [...this.scouts.values()].filter((s) => scoutCell(s) === cell);
  }

  /** The character here the player names ("troll", "the stray dog"), if any. */
  characterHere(name: string): NpcName | undefined {
    return npcMatch(this.whoIsHere(), name);
  }

  /** What a character here says when spoken to, or undefined when there is no such character. */
  talk(name: string): string | undefined {
    const npc = this.characterHere(name);
    if (!npc || !this.here) return undefined;
    // The troll asks its riddle until it has had this player's answer; fed, it gives the answer
    // away instead; then its usual lines.
    const riddle = npc === "troll" && !this.answeredToday ? this.riddleRoom?.room : undefined;
    if (riddle) {
      const answer = this.trollFedToday ? this.trollAnswer() : null;
      return answer
        ? `The troll, fed, lowers its voice. "${kindName(answer)}," it says. "That is what I want."`
        : `The troll looks up. "Answer me this," it says. "${riddle.name ?? ""}"`;
    }
    // Last week's best win is news a character who talks may pass on.
    const now = this.now();
    const best = this.lastWins?.week === weekOf(now) - 1 ? this.lastWins.wins[0] : undefined;
    return npcSays(npc, this.here.cell, now, best && winGossip(npc, best));
  }

  /** The names of the players this session has met, to whisper to. */
  get knownNames(): string[] {
    return [...this.known.values()];
  }

  /** What the troll's riddle wants today, while this account has not answered it. */
  get riddleWants(): ObjectKindName | undefined {
    return this.answeredToday ? undefined : (this.trollAnswer() ?? undefined);
  }

  /** Whether this account has answered the troll today, as far as this session knows. */
  get answeredToday(): boolean {
    return this.answeredDay === this.spawnDay();
  }

  /** The day as the DM counts it: the spawn's own solar day. */
  private spawnDay(): string {
    return this.options.dm ? cellDay(this.options.dm.boardCell, this.now()) : "";
  }

  /** The day's riddle room, read once a day; null until the DM has set it. */
  private async readRiddle(): Promise<void> {
    const dm = this.options.dm;
    if (!dm) return;
    const day = this.spawnDay();
    const last = this.riddleRoom;
    // A riddle not yet set is asked for again now and then, not on every step.
    if (last?.day === day && (last.room || this.now() - last.readAt < RIDDLE_RETRY_MS)) return;
    const room = await this.world.resolveAny(riddleUnique(dm.did, day));
    this.riddleRoom = { day, room, readAt: this.now() };
  }

  /**
   * Hand the troll a thing from the pack as the answer to the day's riddle, and take what it
   * gives for the right one. The troll must be here; the server lets in only the answer's kind,
   * and pays each account once.
   */
  async answer(what: string): Promise<Answered> {
    const dm = this.options.dm;
    if (!dm || this.characterHere("troll") === undefined) return "noTroll";
    if (this.answeredToday) return "taken";
    const day = this.spawnDay();
    const room = await this.world.resolveAny(riddleUnique(dm.did, day));
    if (!room) return "noRiddle";
    const result = await this.exchange(room, what, "answered");
    if (result === "taken" || Array.isArray(result)) this.answeredDay = day;
    return result;
  }

  /**
   * Pin a postcard on the wall here, in the player's own words, signed with the name they go by.
   * One card per player per wall.
   */
  async write(typed: string): Promise<Wrote> {
    const here = this.here;
    const wall = here?.wall;
    if (!here || !wall) return "noWall";
    const words = postcardText(typed);
    if (typeof words === "string") return words;
    const { text } = words;
    if (hasContributed(wall, this.did)) return "already";
    const now = this.now();
    const item = mintPostcard(
      this.options.wallet,
      postcardUnique(this.did, here.cell, now),
      postcardBirth(text, this.options.displayName(), cellDay(here.cell, now)),
    );
    let version: number;
    try {
      ({ version } = await this.objects.put(wall, item));
    } catch (err) {
      if (err instanceof RefusedError && err.code === "full") return "full";
      throw err;
    }
    // The player may have walked on while the card went up: the wall is then not ours to mirror.
    if (this.here?.wall?.id === wall.id) {
      await this.apply("feature", version, (s) => this.withGift(s, item));
    }
    return postcardOf({ ...item, owner: this.did }) ?? "empty";
  }

  /** The postcards on the wall here, newest first; none where there is no wall. */
  postcards(): Postcard[] {
    return this.here?.wall ? postcardsOn(this.here.wall) : [];
  }

  /** Light the player's beacon where they stand, or move it here. */
  async lightBeacon(): Promise<Lit> {
    const here = this.here;
    if (!here) return "nowhere";
    const lit = await this.beaconLight.light(here.cell, this.now());
    if (!lit) return "nowhere";
    this.ownLit = lit;
    this.emitView();
    return { cell: here.cell, expiresAt: lit.expiresAt };
  }

  /** Put the player's beacon out. False when it was not known to burn. */
  async putOutBeacon(): Promise<boolean> {
    const burning = this.ownBeacon !== undefined;
    this.ownLit = undefined;
    await this.beaconLight.putOut();
    this.emitView();
    return burning;
  }

  /** The player's own beacon, while it burns. */
  get ownBeacon(): ScoutSummary | undefined {
    const own = this.ownLit;
    return own && beaconBurning(own, this.now()) ? own : undefined;
  }

  /** The beacons burning around, the player's own among them, in no order. */
  private beaconsBurning(): ScoutSummary[] {
    const now = this.now();
    return [...this.beacons.values(), ...(this.ownLit ? [this.ownLit] : [])].filter((b) =>
      beaconBurning(b, now),
    );
  }

  /**
   * Look for the beacons beyond the view: on arriving in another search area, or when the last
   * look is a while old; `always`, whatever.
   */
  private async lookForBeacons(always = false): Promise<void> {
    const here = this.here;
    if (!here) return;
    const last = this.beaconsRead;
    const now = this.now();
    const area = coarsen(here.cell, BEACON_SEARCH_PRECISION);
    if (!always && last && now - last.at < BEACON_LOOK_MS && last.cell === area) return;
    this.beaconsRead = { at: now, cell: area };
    const lookStart = this.beacons.tick();
    const [beacons, banks] = await Promise.all([
      this.world.beaconsNear(here.cell),
      this.options.dm
        ? this.world.banksNear(here.cell, weekOf(now), this.options.dm.did)
        : Promise.resolve([]),
    ]);
    // No server answering is no news: the beacons known stay until a look that is answered.
    if (beacons) this.replaceBeacons(beacons, lookStart);
    const key = (bs: readonly RoomSummary[]) =>
      bs.map((b) => `${b.id}:${String(b.summary?.count)}`).join();
    const changed = key(banks) !== key(this.farBanks);
    this.farBanks = banks;
    if (changed) this.emitView();
  }

  /**
   * Put a coin from the pack in the piggy bank here: the first enters this player in the week's
   * draw, each after sweetens it. Returns the coins in it now and its level.
   */
  async bankCoin(what = ""): Promise<Banked> {
    const bank = this.here?.bank;
    // The bank found here may be last week's by now: the draw has emptied it.
    if (!bank || !isBankOf(bank, weekOf(this.now()))) return "noBank";
    const pack = await this.packRoom();
    const coin = this.packThing(pack, what, "coin");
    if (coin === "wrong") return "notCoin";
    if (!coin) return "noCoin";
    const entered = !hasContributed(bank, this.did);
    const moved = await this.giveFromPack(pack, bank, coin.unique);
    if (moved === "full") return "full";
    const now = { ...bank, version: moved.toVersion, state: this.withGift(bank.state, moved.item) };
    if (this.here?.bank?.id === bank.id) this.here = { ...this.here, bank: now };
    const coins = coinsIn(now);
    return { coins, level: bankLevel(coins), entered };
  }

  /**
   * The lottery prizes that are this player's, wherever they are: the prize rooms of the weeks
   * whose draws may still be due, found by their ids.
   */
  async prizes(): Promise<Room[]> {
    const dm = this.options.dm;
    if (!dm) return [];
    const week = weekOf(this.now());
    const rooms = await Promise.all(
      [1, 2, 3].map((back) =>
        this.world.resolveAny(prizeUnique(dm.did, this.did, week - back)).catch(() => null),
      ),
    );
    return rooms.filter((r): r is Room => r !== null && objectsIn(r).length > 0);
  }

  /** Take the lottery prizes that are this player's into the pack, from wherever they are. */
  async claim(prizes?: readonly Room[]): Promise<OpaqueItem[]> {
    const got: OpaqueItem[] = [];
    for (const prize of prizes ?? (await this.prizes())) {
      for (const thing of objectsIn<OpaqueItem>(prize)) {
        const { item } = await this.objects.take(prize, thing.unique);
        await this.receive(item);
        got.push(item);
      }
    }
    return got;
  }

  /** The wins of a week's draw, best first; none before the DM has told of any. */
  async wins(week: number): Promise<Win[]> {
    const dm = this.options.dm;
    if (!dm) return [];
    const room = await this.world.winners(dm.did, week);
    const wins = room ? winsOn(room, dm.did) : [];
    if (week === weekOf(this.now()) - 1) this.lastWins = { week, wins };
    return wins;
  }

  /** Last week's wins, best first: the ones made much of this week. */
  lastWeekWins(): Promise<Win[]> {
    return this.wins(weekOf(this.now()) - 1);
  }

  /** The wins of the last few weeks, newest week first, each with its week. */
  async recentWins(weeks: number): Promise<{ week: number; wins: Win[] }[]> {
    const week = weekOf(this.now());
    const back = Array.from({ length: weeks }, (_, i) => week - 1 - i);
    const wins = await Promise.all(back.map((w) => this.wins(w).catch(() => [])));
    return back.map((w, i) => ({ week: w, wins: wins[i] ?? [] }));
  }

  /** Others' beacons from the wide look, begun at `start`: beyond the view, what it found. */
  private replaceBeacons(found: readonly ScoutSummary[], start: number): void {
    const before = beaconsKey(this.beacons.values());
    this.beacons.snapshot(
      found.filter((b) => b.owner.id !== this.did).map((b) => [b.id, b]),
      start,
      (b) => !this.inView.has(scoutCell(b)),
    );
    const changed = beaconsKey(this.beacons.values()) !== before;
    if (this.tellBeacons(found) || changed) this.emitView();
  }

  /** Tell of others' beacons burning where they had not been told of: true when any was. */
  private tellBeacons(scouts: readonly ScoutSummary[]): boolean {
    const now = this.now();
    let told = false;
    for (const scout of scouts) {
      if (scout.owner.id === this.did || !beaconBurning(scout, now)) continue;
      const cell = scoutCell(scout);
      if (this.toldBeacons.get(scout.id) === cell) continue;
      this.toldBeacons.set(scout.id, cell);
      this.emit({ type: "beacon", scout, cell });
      told = true;
    }
    return told;
  }

  /** Last week's doors and hearths out of the view's rooms, once the week turns while it stands. */
  private dropStaleRooms(): void {
    const now = this.now();
    const week = weekOf(now);
    if (week === this.roomsWeek) return;
    this.roomsWeek = week;
    const tick = this.rooms.tick();
    for (const room of [...this.rooms.values()]) {
      if (isStaleFeature(room, now)) this.rooms.remove(room.id, tick);
    }
  }

  /**
   * Re-read the rooms and scouts of the view around the player. The map socket is pointed at
   * the new cells first, so a change during the read arrives as a delta, and the live sets keep
   * whichever of the delta and the read is newer.
   */
  async refreshView(): Promise<View> {
    if (!this.here) throw new Error("not in the world yet");
    const at = this.here;
    this.rows = viewAround(at.cell);
    const cells = this.rows.flat();
    this.inView = new Set(cells);
    this.watchMap(cells);
    const readStart = this.scouts.tick();
    const beaconsStart = this.beacons.tick();
    this.rooms.tick();
    const [{ rooms, scouts, scoutOrigins, fires }, places] = await Promise.all([
      this.world.roomsIn(cells),
      this.world.placesIn(cells),
    ]);
    this.places = places;
    this.fires = new Map(fires.map((f) => [cellOf(f.location), f]));
    this.scoutOrigins = scoutOrigins;
    // A full pot new to the view is read once for whether it is a feast already, so a later
    // delta tells a feast laid from one found; the read is behind the view, best effort.
    const potsNew = rooms.filter((r) => isFullPot(r) && !this.rooms.get(r.id));
    this.rooms.snapshot(
      rooms.map((r) => [r.id, r]),
      readStart,
    );
    for (const h of potsNew) void this.readFeast(h.id);
    this.settled = this.inView;
    const here = at.cell;
    const known = new Set(this.whoIsHere().map((s) => s.id));
    const beacons = scouts.filter((s) => isBeaconScout(s) && s.owner.id !== this.did);
    this.beacons.snapshot(
      beacons.map((b) => [b.id, b]),
      beaconsStart,
      (b) => this.inView.has(scoutCell(b)),
    );
    this.tellBeacons(beacons);
    const company = scouts.filter((s) => this.isCompany(s));
    for (const scout of company) this.remember(scout);
    this.scouts.snapshot(
      company.map((s) => [s.id, s]),
      readStart,
    );
    const view = this.view();
    this.emit({ type: "view", view });
    // Company the read found here, which no delta announced: the player walked in on them.
    for (const scout of this.whoIsHere()) {
      if (!known.has(scout.id)) this.emit({ type: "arrived", scout, cell: here, found: true });
    }
    return view;
  }

  /** Leave the world: withdraw presence and close live channels. */
  async close(): Promise<void> {
    if (this.beaconTimer) clearInterval(this.beaconTimer);
    this.beaconTimer = undefined;
    if (this.answerTimer) clearInterval(this.answerTimer);
    this.answerTimer = undefined;
    for (const handle of this.mapLive.values()) handle.disconnect();
    this.mapLive.clear();
    this.watch([]);
    this.mailbox.close();
    await this.presence.stop();
  }

  /** Something about the player changed (their name): tell every server that shows it. */
  async renamed(): Promise<void> {
    await Promise.all([this.presence.refresh(), this.mailbox.publishProfile()]);
  }

  /**
   * Whisper to another player: by the name they go by, if this session has seen them, or by
   * their account. The whisper goes to the mailbox their profile names, on whichever server that
   * is, and waits there if they are away.
   */
  async whisper(who: string, text: string): Promise<Whispered> {
    const did = this.playerNamed(who);
    if (did === this.did) return "theirs";
    if (!did) return "nobody";
    const sent = await this.mailbox.send(did, text);
    return typeof sent === "string" ? sent : { to: this.known.get(did) ?? sent.name ?? did };
  }

  /** The account of a player this session has seen who goes by a name, the player's own, or a typed account. */
  private playerNamed(who: string): string | undefined {
    const typed = who.trim();
    if (DID_KEY_RE.test(typed)) return typed;
    const own = this.options.displayName()?.trim();
    const seen: [string, string][] = [
      ...this.known,
      ...(own ? [[this.did, own] as [string, string]] : []),
    ];
    return namedOne(seen, typed);
  }

  /** Keep a player's account and name, so they can be whispered to after they walk off. */
  private remember(scout: ScoutSummary): void {
    const name = plainText(scout.name ?? "");
    if (name && npcOf(scout) === undefined) this.known.set(scout.owner.id, name);
  }

  /** A scout worth showing: another player, or a character the DM reported. */
  private isCompany(scout: ScoutSummary): boolean {
    if (npcOf(scout) !== undefined) return scout.owner.id === this.options.dm?.did;
    return isPlayerScout(scout) && scout.owner.id !== this.did;
  }

  private view(): View {
    const rooms = new Map<string, RoomSummary>();
    const features = new Map<string, RoomSummary>();
    this.dropStaleRooms();
    const stands = new Map<string, RoomSummary>();
    const week = weekOf(this.now());
    const banks = new Map(this.farBanks.map((b) => [b.id, b]));
    for (const room of this.rooms.values()) {
      // A stand only of the DM's: anyone may place a room of the type.
      if (room.type === STAND_TYPE && !isDmStand(room, this.options.dm?.did)) continue;
      if (room.type === BANK_TYPE) {
        if (isBankOf(room, week)) banks.set(room.id, room);
        continue;
      }
      const into =
        room.type === ROOM_TYPES.cell ? rooms : room.type === STAND_TYPE ? stands : features;
      into.set(cellOf(room.location), room);
    }
    const players = new Map<string, ScoutSummary[]>();
    const npcs = new Map<string, ScoutSummary[]>();
    for (const scout of this.scouts.values()) {
      const cell = scoutCell(scout);
      const into = npcOf(scout) === undefined ? players : npcs;
      into.set(cell, [...(into.get(cell) ?? []), scout]);
    }
    return {
      rows: this.rows,
      rooms,
      features,
      players,
      npcs,
      places: this.places,
      fires: this.fires,
      stands,
      banks: [...banks.values()],
      beacons: this.beaconsBurning(),
    };
  }

  private emitView(): void {
    if (this.here) this.emit({ type: "view", view: this.view() });
  }

  /**
   * A map socket on every server whose coverage touches the view, and none elsewhere. The
   * channel is keyed on coarse cells (precision 5, about 5 km), so the client coarsens the view's
   * cells, and a delta from beyond the view is harmless, since the view is drawn by its own cells.
   */
  private watchMap(cells: string[]): void {
    const wanted = this.servers.filter((s) => coversAny(s, cells));
    for (const [origin, handle] of this.mapLive) {
      if (wanted.some((s) => s.origin === origin)) continue;
      handle.disconnect();
      this.mapLive.delete(origin);
    }
    for (const server of wanted) {
      const open = this.mapLive.get(server.origin);
      if (open) {
        open.setCells(cells);
        continue;
      }
      this.mapLive.set(
        server.origin,
        this.options.client.subscribeMap(
          server.origin,
          cells,
          (delta) => this.onMapDelta(delta, server.origin),
          // Changes made while the socket was down are not replayed: read again.
          () => void this.refreshView().catch(() => undefined),
        ),
      );
    }
  }

  private onMapDelta(delta: MapDelta, origin: string): void {
    switch (delta.kind) {
      case "scout": {
        const beacon = isBeaconScout(delta.scout) && delta.scout.owner.id !== this.did;
        if (!beacon && !this.isCompany(delta.scout)) return;
        const cell = scoutCell(delta.scout);
        if (beacon) {
          this.scoutOrigins.set(
            delta.scout.id,
            (this.scoutOrigins.get(delta.scout.id) ?? new Set()).add(origin),
          );
          this.beacons.upsert(delta.scout.id, delta.scout, this.beacons.tick());
          this.tellBeacons([delta.scout]);
          this.emitView();
          return;
        }
        const was = this.scouts.get(delta.scout.id);
        if (!this.inView.has(cell)) {
          // Walked out of view, or never in it.
          this.scoutOrigins.delete(delta.scout.id);
          if (was && this.scouts.remove(delta.scout.id, this.scouts.tick())) {
            this.emit({ type: "left", scoutId: delta.scout.id });
          }
          return;
        }
        this.scoutOrigins.set(
          delta.scout.id,
          (this.scoutOrigins.get(delta.scout.id) ?? new Set()).add(origin),
        );
        this.remember(delta.scout);
        // A refreshed report of a scout that has not moved is not an arrival.
        this.scouts.upsert(delta.scout.id, delta.scout, this.scouts.tick());
        if (!was || scoutCell(was) !== cell)
          this.emit({ type: "arrived", scout: delta.scout, cell });
        break;
      }
      case "scoutGone": {
        // A scout on two servers leaves one of them when its walk leaves that server's ground.
        const origins = this.scoutOrigins.get(delta.id);
        origins?.delete(origin);
        if (origins?.size) return;
        this.scoutOrigins.delete(delta.id);
        if (this.beacons.remove(delta.id, this.beacons.tick())) {
          this.emit({ type: "beaconOut", id: delta.id });
          this.emitView();
          return;
        }
        if (this.scouts.get(delta.id) && this.scouts.remove(delta.id, this.scouts.tick())) {
          this.emit({ type: "left", scoutId: delta.id });
        }
        break;
      }
      case "room": {
        const cell = cellOf(delta.room.location);
        if (!this.inView.has(cell)) return;
        if (delta.room.type === WATCHFIRE_TYPE) {
          // A fire's room is placed when it is lit; later deltas are logs going on it.
          if (this.fires.has(cell) || !this.settled.has(cell)) return;
          this.fires.set(cell, delta.room);
          this.emitView();
          this.emit({ type: "lit", cell });
          return;
        }
        // The view shows cells and doors; a stall or a board placed nearby is not a feature of it,
        // and nor is last week's door or hearth.
        if (!VIEW_ROOM_TYPES.includes(delta.room.type)) return;
        if (isStaleFeature(delta.room, this.now())) return;
        if (delta.room.type === STAND_TYPE) {
          // Only the DM's stands; one new where the player stands is read, and followed.
          if (!isDmStand(delta.room, this.options.dm?.did)) return;
          if (cell === this.here?.cell && this.here.stand?.id !== delta.room.id) {
            void this.refreshStand().catch(() => undefined);
          }
        }
        this.dropStaleRooms(); // so last week's room is no rival to this week's
        // Where two servers hold a room of one type for a cell, the more trusted server's shows.
        const rival = [...this.rooms.values()].find(
          (r) =>
            r.id !== delta.room.id && r.type === delta.room.type && cellOf(r.location) === cell,
        );
        if (rival) {
          if (rankOf(this.servers, rival.id) <= rankOf(this.servers, delta.room.id)) return;
          this.rooms.remove(rival.id, this.rooms.tick());
        }
        // News: a room new to a cell the last read already showed, and not this session's own.
        const known = this.rooms.get(delta.room.id) !== undefined;
        const news =
          !rival && !known && this.settled.has(cell) && !this.placedHere.has(delta.room.id);
        this.rooms.upsert(delta.room.id, delta.room, this.rooms.tick());
        this.emitView();
        if (news) {
          const name = describeCell(cell, this.places.get(cell)).name;
          this.emit({ type: "found", room: delta.room, cell, name });
        } else if (isFullPot(delta.room) && cell !== this.here?.cell) {
          // A full pot's delta may be the gift that made it a feast; the one here is seen in set().
          void this.readFeast(delta.room.id).then(
            (fresh) => fresh && this.inView.has(cell) && this.emit({ type: "feast", cell }),
          );
        }
        break;
      }
      case "roomGone": {
        if (this.rooms.get(delta.id) && this.rooms.remove(delta.id, this.rooms.tick())) {
          this.emitView();
        }
        break;
      }
    }
  }

  /** Watch exactly these rooms live, keeping any subscription that is already open. */
  /** Follow the rooms of the cell here live: its room, its feature, its stand. */
  private watchHere(): void {
    const here = this.here;
    if (here) this.watch([here.room, here.feature, here.stand].flatMap((r) => (r ? [r.id] : [])));
  }

  private watch(ids: readonly string[]): void {
    for (const [id, handle] of this.live) {
      if (!ids.includes(id)) {
        handle.disconnect();
        this.live.delete(id);
      }
    }
    for (const id of ids) {
      if (this.live.has(id)) continue;
      this.live.set(
        id,
        this.options.client.subscribeRoom(this.originOf(id), id, (event) => {
          void this.onRoomEvent(event);
        }),
      );
    }
  }

  /** Something changed in a room here: read it again and tell the host. */
  private async onRoomEvent(event: LiveEvent): Promise<void> {
    const slot: Slot | undefined =
      event.room === this.here?.room.id
        ? "room"
        : event.room === this.here?.feature?.id
          ? "feature"
          : event.room === this.here?.stand?.id
            ? "stand"
            : undefined;
    const current = slot && this.here?.[slot];
    if (!slot || !current || event.version <= current.version) return;
    // Our own ops apply their results themselves, and the echo usually arrives first; reading
    // here would race that. A gap left by another session of this account shows up as a skipped
    // version on the next change, which reads the room again.
    if ("by" in event.change && event.change.by === this.did) return;
    await this.reread(slot, false, event.change);
  }

  private emit(event: SessionEvent): void {
    for (const l of this.listeners) l(event);
  }
}

/** A list in a room's state, or nothing. */
function list(value: unknown): OpaqueItem[] {
  return Array.isArray(value) ? (value as OpaqueItem[]) : [];
}

/**
 * Whether a room summary is a hearth whose pot is full, as far as the summary says: a server
 * puts the count and capacity on it, and a summary without them is taken as possibly full.
 */
function isFullPot(room: RoomSummary): boolean {
  if (room.type !== HEARTH_TYPE) return false;
  const { count, capacity } = room.summary ?? {};
  return typeof count === "number" && typeof capacity === "number" ? count >= capacity : true;
}

/** The refusal a pack gives past the size its owner's stitches have bought. */
function packFull(): RefusedError {
  return new RefusedError("full", "the pack holds no more");
}
