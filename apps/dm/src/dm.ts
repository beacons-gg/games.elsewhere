/**
 * The dungeon master: what makes the world move when nobody is in it. On every tick it surveys
 * the cells players have explored around the spawn, walks the characters along their loops, and
 * once a day leaves supplies in a few explored cells and pins the day's notice on the board.
 *
 * Everything it does is derived from the seed, the clock and what the server shows, and every
 * write has a stable id, so a DM that restarts, or two that run at once, do nothing twice.
 */
import { coarsen } from "@beaconsgg/geo";
import type { Wallet } from "@beaconsgg/identity";
import type { OpaqueItem, Room, RoomSummary, ScoutSummary } from "@beaconsgg/protocol-types";
import {
  BOARD_CAPACITY,
  boardSpec,
  cellOf,
  cellUnique,
  DOOR_TYPE,
  feedingFresh,
  feedingType,
  feedingStaleAt,
  doorIsOpen,
  HEARTH_TYPE,
  hearthIsLit,
  hearthIsFeast,
  contributorsOf,
  companyOf,
  listIn,
  objectsIn,
  soupLevelOf,
  stateMs,
  CHARACTER_NAMES,
  type CharacterName,
  noticeUnique,
  noticesOn,
  npcLeg,
  npcMovement,
  npcRoute,
  npcUnique,
  ROOM_TYPES,
  stallWares,
  supplyDrops,
  cellDay,
  contentsCount,
  fireOf,
  WATCHFIRE_GAME,
  isFeedingOf,
  riddleOf,
  riddleRewards,
  type ObjectKindName,
  type Riddle,
  viewCells,
  weekOf,
  writeNotice,
  plainText,
  type NpcLeg,
} from "@elsewhere/game";
import {
  ensureRoom,
  isPlayerScout,
  mintNotice,
  riddleRoomSpec,
  scoutCell,
  type RoomSpec,
  mintObject,
  mintObjects,
  roomId,
  stallRoomSpec,
  WorldReader,
  Mailbox,
  type BeaconClient,
  type ServerRef,
} from "@elsewhere/player";
import { AnimalKeeper, type AnimalRound } from "./animals.js";
import { Leaderboard, type RecordGiven } from "./leaderboard.js";
import { Lottery } from "./lottery.js";
import { cancelNpcScouts, reportNpcScout } from "./scouts.js";

/** The survey asks in cells of this precision: about 5 km across, matched by prefix. */
const SURVEY_PRECISION = 5;
/** A character's report outlives a few missed ticks. */
const NPC_TTL_SEC = 15 * 60;

export interface DmOptions {
  client: BeaconClient;
  /** Servers to read from, the world server first. Writes go to the first. */
  servers: readonly ServerRef[];
  wallet: Wallet;
  /** The players' spawn: where the board stands and the survey is centered. */
  spawn: { lat: number; lng: number };
  /** How many coarse cells around the spawn the survey reaches. */
  reach?: number;
  world?: WorldReader;
  now?: () => number;
  log?: (line: string) => void;
}

/** What one tick did. */
export interface TickReport {
  explored: number;
  walked: CharacterName[];
  /** The areas with players in them, and the animals sent there. */
  animals: AnimalRound;
  /** The piggy banks drawn. */
  drawn: number;
  supplied: number;
  pinned: boolean;
  /** The fixtures this tick placed: "stall", "riddle". */
  fixtures: string[];
}

/** What the survey found. */
interface Survey {
  explored: string[];
  doors: RoomSummary[];
  hearths: RoomSummary[];
  /** The players abroad, by account. */
  players: Map<string, ScoutSummary>;
  /** Every scout in the survey, the DM's own characters among them. */
  scouts: ScoutSummary[];
  /** Watchfires within reach: another game's rooms, read only. */
  watchfires: RoomSummary[];
}

/** Where every character is right now. Empty until something has been explored. */
type Legs = Map<CharacterName, NpcLeg>;

/** The characters a player may feed, each with a feeding room of its own. */
const EATERS = ["dog", "troll"] as const satisfies readonly CharacterName[];

/** A feeding of one of this DM's characters, still fresh. */
interface Feeding {
  npc: (typeof EATERS)[number];
  room: Room;
}

export class DungeonMaster {
  private readonly write: ServerRef;
  private readonly world: WorldReader;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly reach: number;
  private readonly board: ReturnType<typeof boardSpec>;
  private readonly animals: AnimalKeeper;
  /** Counts a soup given on the month's leaderboard. */
  private readonly record: RecordGiven;
  /** Feedings nothing more comes of (gone stale, or not this DM's), so not read again. */
  private readonly feedingsDone = new Set<string>();
  private readonly lottery: Lottery;
  private suppliedDay: string | undefined;
  private pinnedDay: string | undefined;
  /** The fixtures this process has seen standing, by name and period. */
  private readonly standing = new Set<string>();

  constructor(private readonly options: DmOptions) {
    const write = options.servers[0];
    if (!write) throw new Error("the DM needs at least one server");
    this.write = write;
    this.now = options.now ?? Date.now;
    this.world =
      options.world ?? new WorldReader(options.client, options.servers, { now: this.now });
    this.log = options.log ?? (() => undefined);
    this.reach = options.reach ?? 1;
    this.board = boardSpec(cellOf(options.spawn), this.did);
    this.lottery = new Lottery({
      client: options.client,
      wallet: options.wallet,
      write,
      world: this.world,
      cell: cellOf(options.spawn),
      // The DM sends, and never opens a box of its own: nobody whispers to it.
      mailbox: new Mailbox(options.client, options.wallet, {
        servers: () => options.servers,
        writable: () => [write],
        displayName: () => undefined,
        onWhisper: () => undefined,
        onError: (err) => this.log(`mailbox: ${String(err)}`),
      }),
      log: this.log,
    });
    this.record = new Leaderboard({
      client: options.client,
      wallet: options.wallet,
      write,
      world: this.world,
      cell: cellOf(options.spawn),
    }).record;
    this.animals = new AnimalKeeper({
      client: options.client,
      wallet: options.wallet,
      write,
      world: this.world,
      record: this.record,
      log: this.log,
    });
  }

  get did(): string {
    return this.options.wallet.account.did;
  }

  /** The id of the board at the spawn, for anyone who wants to read it. */
  get boardId(): string {
    return roomId(this.write, this.board.unique);
  }

  /** One pass over the world. A failure in one duty is logged and does not stop the others. */
  async tick(): Promise<TickReport> {
    const now = this.now();
    // The spawn cell's own day, as every session following this DM counts it.
    const day = cellDay(cellOf(this.options.spawn), now);
    const survey = await this.survey();
    const week = weekOf(now);
    const legs: Legs = new Map();
    for (const npc of CHARACTER_NAMES) {
      const route = npcRoute(npc, survey.explored, week);
      if (route.length) legs.set(npc, npcLeg(route, now));
    }
    const report: TickReport = {
      explored: survey.explored.length,
      walked: [],
      animals: { areas: 0, reported: 0, answered: 0 },
      drawn: 0,
      supplied: 0,
      pinned: false,
      fixtures: [],
    };
    const cell = cellOf(this.options.spawn);
    const riddle = riddleOf(this.did, day);
    const fixtures: [string, string | number, () => RoomSpec][] = [
      [
        "stall",
        week,
        () => stallRoomSpec(cell, this.did, week, this.mint(cell, stallWares(this.did, week))),
      ],
      [
        "riddle",
        day,
        () =>
          riddleRoomSpec(
            cell,
            this.did,
            day,
            riddle,
            this.mint(cell, riddleRewards(this.did, day)),
          ),
      ],
    ];
    for (const [name, period, spec] of fixtures) {
      try {
        if (await this.fixture(name, period, spec)) report.fixtures.push(name);
      } catch (err) {
        this.log(`the ${name} failed: ${String(err)}`);
      }
    }
    let following: string | undefined;
    try {
      const feedings = await this.feedings(now);
      following = this.tendDog(feedings, survey, legs, now);
      await this.countSoups(feedings, survey);
    } catch (err) {
      this.log(`the dog and the troll could not be tended: ${String(err)}`);
    }
    for (const [npc, leg] of legs) {
      try {
        await this.walk(npc, leg);
        report.walked.push(npc);
      } catch (err) {
        this.log(`${npc} could not be walked: ${String(err)}`);
      }
    }
    try {
      report.animals = await this.animals.tick(now);
    } catch (err) {
      this.log(`the animals failed: ${String(err)}`);
    }
    try {
      report.drawn = await this.lottery.tick(now);
    } catch (err) {
      this.log(`the lottery failed: ${String(err)}`);
    }
    try {
      report.supplied = await this.supply(survey.explored, day);
    } catch (err) {
      this.log(`supplies failed: ${String(err)}`);
    }
    try {
      report.pinned = await this.pin(survey, legs, report.supplied, day, riddle, following);
    } catch (err) {
      this.log(`the notice failed: ${String(err)}`);
    }
    return report;
  }

  /** Withdraw the characters. Called when the DM shuts down. */
  async stop(): Promise<void> {
    await this.animals.stop();
    await cancelNpcScouts(
      this.options.client,
      this.write,
      this.options.wallet,
      CHARACTER_NAMES.map(npcUnique),
    );
  }

  /** The explored cells, the doors, the hearths and the players around the spawn. */
  private async survey(): Promise<Survey> {
    const { rooms, scouts, fires } = await this.world.roomsIn(this.area());
    return {
      watchfires: fires,
      explored: rooms.filter((r) => r.type === ROOM_TYPES.cell).map((r) => cellOf(r.location)),
      doors: rooms.filter((r) => r.type === DOOR_TYPE),
      hearths: rooms.filter((r) => r.type === HEARTH_TYPE),
      players: new Map(scouts.filter(isPlayerScout).map((s) => [s.owner.id, s])),
      scouts,
    };
  }

  /** The coarse cells the survey covers. */
  private area(): string[] {
    return viewCells(coarsen(cellOf(this.options.spawn), SURVEY_PRECISION), this.reach).flat();
  }

  /**
   * The fresh feedings of this DM's dog and troll in the survey that hold something. One gone
   * stale is done with: the dog no longer follows its feeder, and its soups were counted while
   * it was fresh, as the DM reads each round.
   */
  private async feedings(now: number): Promise<Feeding[]> {
    const rooms = await this.world.discover(this.area(), EATERS.map(feedingType));
    const standing = new Set(rooms.map((r) => r.id));
    for (const id of this.feedingsDone) if (!standing.has(id)) this.feedingsDone.delete(id);
    const unread = rooms.filter((r) => !this.feedingsDone.has(r.id));
    const read = await Promise.all(unread.map((r) => this.world.resolve(r.id)));
    return read.flatMap((room) => {
      if (!room) return [];
      // the room's type names whose feeding it is; its id, whether the game placed it
      const npc = EATERS.find((n) => feedingType(n) === room.type);
      if (!npc || !isFeedingOf(this.did, room, npc) || !feedingFresh(room, now)) {
        this.feedingsDone.add(room.id);
        return [];
      }
      return contentsCount(room) > 0 ? [{ npc, room }] : [];
    });
  }

  /**
   * The dog follows whoever fed it last: the placer of the newest feeding of this DM's dog that
   * holds food and is still fresh (its `staleAt`, derived by the server, against the clock
   * here, which is what the server gates by), and it stays beside them while they are abroad
   * and in the survey. Nothing is remembered here: a restart or a second DM reads the same
   * feedings on the world server. Returns the name of the player followed, if any.
   */
  private tendDog(
    feedings: readonly Feeding[],
    survey: Survey,
    legs: Legs,
    now: number,
  ): string | undefined {
    if (!legs.has("dog")) return undefined;
    const dogs = feedings.filter((f) => f.npc === "dog").map((f) => f.room);
    const newest = dogs.sort((a, b) => feedingStaleAt(b) - feedingStaleAt(a))[0];
    const friend = newest && survey.players.get(newest.placedBy);
    if (!friend) return undefined;
    const beside = scoutCell(friend);
    legs.set("dog", { from: beside, to: beside, startedAt: now });
    return friend.name ?? "a stranger";
  }

  /**
   * Each soup fed to the dog or the troll counts one on the month's leaderboard, as one fed to an
   * animal does: once, by the feeding and the bowl, in the month it was given.
   */
  private async countSoups(feedings: readonly Feeding[], survey: Survey): Promise<void> {
    for (const { room } of feedings) {
      const soups = objectsIn<OpaqueItem>(room).filter(
        (i) => i.owner === room.placedBy && soupLevelOf(i) !== undefined,
      );
      const name = survey.players.get(room.placedBy)?.name ?? "";
      for (const soup of soups) {
        await this.record(
          `${room.id}:${soup.unique}`,
          { by: room.placedBy, name, bowls: 1 },
          stateMs(room.state, "placedAt"),
        );
      }
    }
  }

  /** Report where a character is on its loop right now. */
  private walk(npc: CharacterName, leg: NpcLeg): Promise<void> {
    return reportNpcScout(this.options.client, this.write, this.options.wallet, {
      unique: npcUnique(npc),
      npc,
      movement: npcMovement(leg),
      ttlSec: NPC_TTL_SEC,
    });
  }

  /**
   * Leave the night's things, once per day. A cell that already holds the day's drop, because
   * another DM or an earlier run left it, is skipped; a refused drop is tried again next tick,
   * since the ids are stable. Returns how many were left this time.
   */
  private async supply(explored: readonly string[], day: string): Promise<number> {
    if (this.suppliedDay === day) return 0;
    let left = 0;
    let refused = false;
    for (const drop of supplyDrops(explored, day)) {
      const room = await this.world.resolveAny(cellUnique(drop.cell));
      if (!room) continue;
      if (listIn<OpaqueItem>(room.state, "contents").some((i) => i.unique === drop.unique))
        continue;
      const item = mintObject(this.options.wallet, drop.unique, drop.kind, drop.cell);
      const result = await this.options.client.sendOp(
        this.world.originOf(room.id),
        this.options.wallet,
        room.id,
        "add",
        { item },
      );
      if (result.ok) left++;
      else {
        refused = true;
        this.log(`${drop.kind} at ${drop.cell} was refused: ${result.error ?? "?"}`);
      }
    }
    if (!refused) this.suppliedDay = day;
    return left;
  }

  /**
   * A fixture of the DM's beside the board for a period (the week's stall, the day's riddle),
   * placed once per period with its pool minted by the DM. True when this run placed it.
   */
  private async fixture(
    name: string,
    period: string | number,
    spec: () => RoomSpec,
  ): Promise<boolean> {
    const key = `${name}:${period}`;
    if (this.standing.has(key)) return false;
    const { placed } = await ensureRoom(
      this.options.client,
      this.write,
      this.options.wallet,
      spec(),
    );
    this.standing.add(key);
    if (placed) this.log(`the ${name} is up for ${period}`);
    return placed;
  }

  /** Things of the DM's, made at a cell. */
  private mint(cell: string, specs: { unique: string; kind: ObjectKindName }[]): OpaqueItem[] {
    return mintObjects(this.options.wallet, cell, specs);
  }

  /** Pin the day's notice on the board at the spawn, once per day. True when this run pinned it. */
  private async pin(
    survey: Survey,
    legs: Legs,
    supplied: number,
    day: string,
    riddle: Riddle,
    following: string | undefined,
  ): Promise<boolean> {
    if (this.pinnedDay === day) return false;
    const { room: board } = await ensureRoom(
      this.options.client,
      this.write,
      this.options.wallet,
      this.board,
    );
    const notices = noticesOn(board);
    if (notices.some((n) => n.day === day)) {
      this.pinnedDay = day;
      return false;
    }
    if (board.placedBy !== this.did) {
      // Someone placed a room under this DM's board id first. Said once a day, not every tick.
      this.pinnedDay = day;
      throw new Error(`the board at the spawn was placed by ${board.placedBy}, not this DM`);
    }
    const resolve = (rooms: RoomSummary[], games?: string[]) =>
      Promise.all(rooms.map((r) => this.world.resolve(r.id, games)));
    const now = this.now();
    const [doors, hearths, fires, sightings] = await Promise.all([
      resolve(survey.doors),
      resolve(survey.hearths),
      resolve(survey.watchfires, [WATCHFIRE_GAME]),
      Promise.all(
        [...legs].map(async ([npc, leg]) => ({
          npc,
          place:
            npc === "dog" && following
              ? `${following}, whom it follows`
              : (await this.world.describe(leg.to)).name,
        })),
      ),
    ]);
    // The feasts not told of yet, with the cooks as the survey saw them.
    const told = notices[0]?.feasts ?? [];
    const feasts = await Promise.all(
      hearths
        .filter((h): h is Room => h !== null && hearthIsFeast(h))
        .filter((h) => !told.includes(h.id))
        .map(async (room) => ({
          id: room.id,
          place: (await this.world.describe(cellOf(room.location))).name,
          ...companyOf(
            contributorsOf(room),
            (did) => plainText(survey.players.get(did)?.name ?? "") || undefined,
          ),
        })),
    );
    const notice = writeNotice({
      day,
      feasts,
      explored: survey.explored.length,
      before: notices[0],
      doors: survey.doors.length,
      doorsOpen: doors.filter((d): d is Room => d !== null && doorIsOpen(d)).length,
      hearths: survey.hearths.length,
      hearthsLit: hearths.filter((h): h is Room => h !== null && hearthIsLit(h)).length,
      riddle: riddle.question,
      watchfires: fires.filter((f): f is Room => f !== null && fireOf(f, now).burning).length,
      supplied,
      sightings,
    });
    // A full board loses its oldest notice first.
    const contents = listIn<OpaqueItem>(board.state, "contents");
    if (contents.length >= BOARD_CAPACITY) {
      const oldest = [...contents].sort((a, b) =>
        String(a.birth.day).localeCompare(String(b.birth.day)),
      )[0];
      if (oldest) {
        await this.options.client.sendOp(this.write.origin, this.options.wallet, board.id, "take", {
          item: oldest.unique,
        });
      }
    }
    const result = await this.options.client.sendOp(
      this.write.origin,
      this.options.wallet,
      board.id,
      "add",
      { item: mintNotice(this.options.wallet, noticeUnique(day), notice) },
    );
    if (!result.ok) throw new Error(result.error ?? "refused");
    this.pinnedDay = day;
    this.log(`pinned: ${notice.lines.join(" ")}`);
    return true;
  }
}
