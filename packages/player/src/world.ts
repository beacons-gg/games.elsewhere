/**
 * Reading the world: which cells have rooms, who is walking where, what real place a cell is, and
 * what city it is in. Reads are public on every Beacon server, so this needs no wallet. One reader
 * serves every player on a host, because a host reads from one address and the view of a busy
 * area is the same for everyone standing in it.
 */
import { coarsen } from "@beaconsgg/geo";
import {
  boardUnique,
  cellOf,
  isStaleFeature,
  neighborhood,
  STAND_TYPE,
  BANK_TYPE,
  isBankOf,
  isDmBank,
  leaderboardUnique,
  winnersUnique,
  WALL_TYPE,
  describeCell,
  DOOR_TYPE,
  GAME_SLUG,
  HEARTH_TYPE,
  ROOM_TYPES,
  WATCHFIRE_GAME,
  WATCHFIRE_TYPE,
  type CellDescription,
  type PlaceHint,
} from "@elsewhere/game";
import type {
  GeocodeResult,
  PlaceCategory,
  PlaceDetail,
  PlaceSummary,
  Room,
  RoomSummary,
  ScoutSummary,
} from "@beaconsgg/protocol-types";
import type { BeaconReads, ServerRef } from "./beacon.js";
import { RefusedError } from "./objects.js";
import { BEACON_SEARCH_PRECISION, isBeaconScout } from "./beacons.js";
import { roomId } from "./rooms.js";
import { serverOf } from "./servers.js";

/** The place categories the game reads. Never surveillance or transport. */
export const PLACE_CATEGORIES: PlaceCategory[] = [
  "park",
  "nature",
  "landmark",
  "history",
  "culture",
  "wildlife",
];

/** The room types the view shows: the cells themselves and their features. */
export const VIEW_ROOM_TYPES: readonly string[] = [
  ROOM_TYPES.cell,
  DOOR_TYPE,
  HEARTH_TYPE,
  WALL_TYPE,
  STAND_TYPE,
  BANK_TYPE,
];

/** Places are indexed on the server at precision 5 or so; asking at 6 keeps replies small. */
const PLACE_QUERY_PRECISION = 6;
/** A city and neighborhood do not change across a precision-6 cell. */
const GEOCODE_PRECISION = 6;
/** Places change by operator import, which is rare; a city's name does not change at all. */
const PLACE_TTL_MS = 5 * 60_000;
const GEOCODE_TTL_MS = 60 * 60_000;
/** The board changes once a day; a minute is soon enough, and every login on a host shares it. */
const BOARD_TTL_MS = 60_000;
/**
 * Beacons from afar are looked for every ninety seconds (`BEACON_LOOK_MS` in the session); a look
 * this old serves every session on the host in the same area, and is soon enough from far off.
 */
const BEACON_TTL_MS = 90_000;
const UNNAMED = "an unnamed place";

/** A real place on the map, enough to mark it and name it. */
export interface PlaceMark {
  name: string;
  category: PlaceCategory;
}

export interface WorldReaderOptions {
  /** Entries kept per cache before it is emptied. Walking is local, so this is rarely reached. */
  maxEntries?: number;
  now?: () => number;
}

export interface CellRooms {
  /** Every room of the game in the cells: cell rooms and puzzle rooms alike, one per id. */
  rooms: RoomSummary[];
  scouts: ScoutSummary[];
  /** The origins that reported each scout: a scout is gone only when every one says so. */
  scoutOrigins: Map<string, Set<string>>;
  /** Watchfire's fires in the cells: another game's rooms, shown and never written to. */
  fires: RoomSummary[];
}

/**
 * A small TTL cache that forgets everything when it grows past a bound, and lets concurrent
 * misses for one key share a single lookup, since many sessions walk the same streets.
 */
class Cache<T> {
  private readonly entries = new Map<string, { at: number; value: T }>();
  private readonly pending = new Map<string, Promise<T | undefined>>();
  constructor(
    private readonly ttl: number,
    private readonly max: number,
    private readonly now: () => number,
  ) {}
  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at >= this.ttl) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }
  set(key: string, value: T): void {
    if (this.entries.size >= this.max) this.entries.clear();
    this.entries.set(key, { at: this.now(), value });
  }
  /**
   * The cached value, or the result of `look`, which runs once per key at a time. `look` returns
   * `undefined` for an answer that must not be remembered (an outage).
   */
  async through(key: string, look: () => Promise<T | undefined>): Promise<T | undefined> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const inFlight = this.pending.get(key);
    if (inFlight) return inFlight;
    const work = look().then((value) => {
      if (value !== undefined) this.set(key, value);
      return value;
    });
    this.pending.set(key, work);
    try {
      return await work;
    } finally {
      this.pending.delete(key);
    }
  }
}

function markOf(place: PlaceSummary): PlaceMark {
  return { name: place.name ?? UNNAMED, category: place.category };
}

/** The most cells one discovery query takes. */
const DISCOVERY_CELLS = 256;

/** Some cells as the queries a server takes. */
function inQueries(cells: readonly string[]): string[][] {
  const queries: string[][] = [];
  for (let i = 0; i < cells.length; i += DISCOVERY_CELLS) {
    queries.push(cells.slice(i, i + DISCOVERY_CELLS));
  }
  return queries;
}

export class WorldReader {
  /** Places by query cell, bucketed by the game cell they fall in, best first. */
  private readonly places: Cache<Map<string, PlaceSummary[]>>;
  private readonly details: Cache<PlaceDetail | null>;
  private readonly hints: Cache<PlaceHint | null>;
  private readonly geocodes: Cache<GeocodeResult | null>;
  private readonly dmRooms: Cache<Room | null>;
  private readonly banks: Cache<RoomSummary[]>;
  /** Whether each bank seen is one the DM draws: a policy never changes, so read once. */
  private readonly dmBanks = new Map<string, boolean>();
  private readonly beacons: Cache<ScoutSummary[]>;
  private readonly now: () => number;

  /**
   * @param servers - In the player's order of trust: the first server that has a room for a
   * cell wins it on reads.
   */
  constructor(
    private readonly client: BeaconReads,
    readonly servers: readonly ServerRef[],
    options: WorldReaderOptions = {},
  ) {
    const max = options.maxEntries ?? 5000;
    const now = options.now ?? Date.now;
    this.now = now;
    this.places = new Cache(PLACE_TTL_MS, max, now);
    this.details = new Cache(PLACE_TTL_MS, max, now);
    this.hints = new Cache(PLACE_TTL_MS, max, now);
    this.geocodes = new Cache(GEOCODE_TTL_MS, max, now);
    this.dmRooms = new Cache(BOARD_TTL_MS, max, now);
    this.beacons = new Cache(BEACON_TTL_MS, max, now);
    this.banks = new Cache(BEACON_TTL_MS, max, now);
  }

  /**
   * The beacons burning for some tens of kilometers around a cell: in its coarse cell and the
   * eight around it, from every server, one per id; undefined when no server answered.
   */
  async beaconsNear(cell: string): Promise<ScoutSummary[] | undefined> {
    const area = neighborhood(coarsen(cell, BEACON_SEARCH_PRECISION));
    const found = await this.beacons.through(area[4] ?? cell, () =>
      this.scoutsIn(area).then(
        (scouts) => scouts.filter(isBeaconScout),
        () => undefined,
      ),
    );
    return found;
  }

  /**
   * Every scout of this game in some cells, on every server, each once: uncached, for the DM's
   * look for players, which asks a different part of the world each round. Asked in queries of
   * as many cells as a server takes; throws when no server answers one, since an empty answer
   * would read as nobody there.
   */
  async scoutsIn(cells: readonly string[]): Promise<ScoutSummary[]> {
    const replies = await Promise.all(
      inQueries(cells).map(async (query) => {
        const { answers } = await this.askEach((s) =>
          this.client.discoverCells(s.origin, query, { rooms: [], scouts: true }),
        );
        if (answers.length === 0) throw new RefusedError("unreachable", "no server answered");
        return answers;
      }),
    );
    const byId = new Map<string, ScoutSummary>();
    for (const reply of replies.flat()) for (const scout of reply.scouts) byId.set(scout.id, scout);
    return [...byId.values()];
  }

  /** The DM's bulletin board at a cell, on whichever server holds it; null until placed. */
  board(cell: string, dmDid: string): Promise<Room | null> {
    return this.dmRoom(boardUnique(cell, dmDid));
  }

  /**
   * The piggy banks with coins in them in the same wide area beacons are looked for in, this
   * week's, and only those the DM draws: anyone may place a room of the type. Looked for once a
   * while per area; whether a bank is the DM's is read once, since a policy never changes.
   */
  async banksNear(cell: string, week: number, dmDid: string): Promise<RoomSummary[]> {
    const area = neighborhood(coarsen(cell, BEACON_SEARCH_PRECISION));
    const found = await this.banks.through(`${area[4] ?? cell}:${week}`, () =>
      this.discover(area, [BANK_TYPE]).catch(() => undefined),
    );
    const withCoins = (found ?? []).filter(
      (b) => isBankOf(b, week) && Number(b.summary?.count ?? 0) > 0,
    );
    const real = await Promise.all(
      withCoins.map(async (b) => {
        let dm = this.dmBanks.get(b.id);
        if (dm === undefined) {
          const bank = await this.resolve(b.id).catch(() => null);
          if (!bank) return undefined;
          dm = isDmBank(bank, dmDid);
          this.dmBanks.set(b.id, dm);
        }
        return dm ? b : undefined;
      }),
    );
    return real.filter((b): b is RoomSummary => b !== undefined);
  }

  /** A DM's leaderboard for a month, on whichever server holds it; null until placed. */
  leaderboard(dmDid: string, month: string): Promise<Room | null> {
    return this.dmRoom(leaderboardUnique(dmDid, month));
  }

  /** A DM's winners of a week's draw, on whichever server holds them; null until one is won. */
  winners(dmDid: string, week: number): Promise<Room | null> {
    return this.dmRoom(winnersUnique(dmDid, week));
  }

  /** A room the DM keeps, read now and then: on whichever server holds it; null until placed. */
  private async dmRoom(unique: string): Promise<Room | null> {
    const found = await this.dmRooms.through(unique, () =>
      this.resolveAny(unique).catch(() => undefined),
    );
    return found ?? null;
  }

  /** The origin a room's reads and ops go to: the server that minted its id. */
  originOf(id: string): string {
    const server = serverOf(this.servers, id);
    if (!server) throw new RefusedError("unknownServer", `${id} is on no server of the player's`);
    return server.origin;
  }

  /** A room by its id, from its own server. */
  resolve(id: string, games?: readonly string[]): Promise<Room | null> {
    return this.client.resolveRoom(this.originOf(id), id, games);
  }

  /**
   * A room with a deterministic unique, on whichever server holds it: the first in the player's
   * order that does. A fixture the DM placed, a player's pack, a cell's room by name.
   */
  async resolveAny(unique: string): Promise<Room | null> {
    const { answers } = await this.askEach((s) =>
      this.client.resolveRoom(s.origin, roomId(s, unique)),
    );
    return answers.find((r) => r !== null) ?? null;
  }

  /**
   * The rooms of some types in a set of cells, from every server, one per id. `games` as
   * discovery takes it: this game alone unless told otherwise.
   */
  async discover(
    cells: readonly string[],
    types: readonly string[],
    games?: readonly string[],
  ): Promise<RoomSummary[]> {
    const replies = await Promise.all(
      inQueries(cells).map(async (query) => {
        const { answers } = await this.askEach((s) =>
          this.client.discoverCells(s.origin, query, {
            rooms: [...types],
            scouts: false,
            ...(games ? { games: [...games] } : {}),
          }),
        );
        return answers;
      }),
    );
    const byId = new Map<string, RoomSummary>();
    for (const reply of replies.flat()) for (const room of reply.rooms) byId.set(room.id, room);
    return [...byId.values()];
  }

  /** The rooms, scouts and watchfires in a set of cells, merged across every server. */
  async roomsIn(cells: readonly string[]): Promise<CellRooms> {
    // The first server in the player's list wins a cell for each room type.
    const seen = new Set<string>();
    const rooms: RoomSummary[] = [];
    const fires: RoomSummary[] = [];
    const scouts = new Map<string, ScoutSummary>();
    const scoutOrigins = new Map<string, Set<string>>();
    const { answers } = await this.askEach((s) =>
      this.client
        .discoverCells(s.origin, cells, {
          rooms: [...VIEW_ROOM_TYPES, WATCHFIRE_TYPE],
          scouts: true,
          games: [GAME_SLUG, WATCHFIRE_GAME],
        })
        .then((reply) => ({ origin: s.origin, reply })),
    );
    const now = this.now();
    for (const { origin, reply } of answers) {
      for (const room of reply.rooms) {
        // Last week's door or hearth is still on the server; this week's is the cell's.
        if (isStaleFeature(room, now)) continue;
        // A cell has one room of each kind, but stands may be several, or one somebody else
        // placed beside the DM's: each by its id.
        const key = room.type === STAND_TYPE ? room.id : `${room.type}@${cellOf(room.location)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        (room.type === WATCHFIRE_TYPE ? fires : rooms).push(room);
      }
      for (const scout of reply.scouts) {
        if (!scouts.has(scout.id)) scouts.set(scout.id, scout);
        scoutOrigins.set(scout.id, (scoutOrigins.get(scout.id) ?? new Set()).add(origin));
      }
    }
    return { rooms, scouts: [...scouts.values()], scoutOrigins, fires };
  }

  /**
   * The real place a cell is, if any server knows one: the place whose point lies in the cell,
   * preferring one with a description. Undefined where there is none, which is most of the world.
   */
  async placeIn(cell: string): Promise<PlaceHint | undefined> {
    // `null` is remembered as "no place here"; an outage is `undefined` and is asked again.
    const hint = await this.hints.through(cell, () => this.lookUpPlace(cell));
    return hint ?? undefined;
  }

  /** The name and prose of a cell, from its place when there is one, else generated. */
  async describe(cell: string): Promise<CellDescription> {
    return describeCell(cell, await this.placeIn(cell));
  }

  /** The best-known place in each of a set of cells (the view), for marks, exits and "nearby". */
  async placesIn(cells: readonly string[]): Promise<Map<string, PlaceMark>> {
    const precision = cells[0]?.length ?? 0;
    const queryCells = new Set(cells.map((c) => coarsen(c, PLACE_QUERY_PRECISION)));
    // Buckets of different query cells hold different game cells, so they merge flat.
    const byCell = new Map<string, PlaceSummary[]>();
    for (const bucket of await Promise.all(
      [...queryCells].map((q) => this.placesNear(q, precision)),
    )) {
      for (const [cell, list] of bucket ?? []) byCell.set(cell, list);
    }
    const marks = new Map<string, PlaceMark>();
    for (const cell of cells) {
      const best = byCell.get(cell)?.[0];
      if (best) marks.set(cell, markOf(best));
    }
    return marks;
  }

  /** The city and neighborhood a cell is in, when a server offers reverse geocoding. */
  async whereIs(cell: string): Promise<GeocodeResult | null> {
    const key = coarsen(cell, GEOCODE_PRECISION);
    const found = await this.geocodes.through(key, async () => {
      const { answers, total } = await this.askEach((s) => this.client.getGeocode(s.origin, key));
      const hit = answers.find((v) => v !== null) ?? null;
      // A label is kept. "Nobody knows" is kept only when every server answered: a server
      // without the capability says null for good, but a server that is down may know.
      return hit || answers.length === total ? hit : undefined;
    });
    return found ?? null;
  }

  /** A hint, `null` when no place lies in the cell, `undefined` when no server answered. */
  private async lookUpPlace(cell: string): Promise<PlaceHint | null | undefined> {
    const byCell = await this.placesNear(coarsen(cell, PLACE_QUERY_PRECISION), cell.length);
    if (!byCell) return undefined;
    const best = byCell.get(cell)?.[0];
    if (!best) return null;
    const hint: PlaceHint = markOf(best);
    if (!best.hasDescription) return hint;
    const detail = await this.placeDetail(best.unique);
    if (detail?.description) hint.description = detail.description;
    const credit = [detail?.descriptionCredit?.author, detail?.descriptionCredit?.license]
      .filter(Boolean)
      .join(", ");
    if (credit) hint.descriptionCredit = credit;
    return hint;
  }

  /** The places of a query cell, bucketed by game cell, best first. Undefined on an outage. */
  private placesNear(
    queryCell: string,
    precision: number,
  ): Promise<Map<string, PlaceSummary[]> | undefined> {
    return this.places.through(queryCell, async () => {
      const { answers } = await this.askEach((s) =>
        this.client.getPlaces(s.origin, [queryCell], PLACE_CATEGORIES),
      );
      // A reply from nobody is an outage, not an empty area. Don't remember it.
      if (answers.length === 0) return undefined;
      const byCell = new Map<string, PlaceSummary[]>();
      for (const reply of answers) {
        for (const place of reply?.places ?? []) {
          const cell = cellOf(place.point, precision);
          byCell.set(cell, [...(byCell.get(cell) ?? []), place]);
        }
      }
      for (const list of byCell.values()) {
        list.sort(
          (a, b) =>
            Number(b.hasDescription) - Number(a.hasDescription) || a.unique.localeCompare(b.unique),
        );
      }
      return byCell;
    });
  }

  private async placeDetail(unique: string): Promise<PlaceDetail | null> {
    const found = await this.details.through(unique, async () => {
      const { answers } = await this.askEach((s) => this.client.getPlaceDetail(s.origin, unique));
      // Every server answered "unknown": remember that. A failure is retried next time.
      return answers.length === 0 ? undefined : (answers.find((v) => v !== null) ?? null);
    });
    return found ?? null;
  }

  /** Ask every server at once. A server that fails is left out of `answers`. */
  private async askEach<T>(
    ask: (server: ServerRef) => Promise<T>,
  ): Promise<{ answers: T[]; total: number }> {
    const replies = await Promise.allSettled(this.servers.map(ask));
    const answers: T[] = [];
    for (const reply of replies) if (reply.status === "fulfilled") answers.push(reply.value);
    return { answers, total: replies.length };
  }
}
