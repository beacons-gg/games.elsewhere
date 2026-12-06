/**
 * Placing and finding the rooms the game owns: a cell's room (placed by the first player to enter
 * it) and a player's pack. Both have deterministic ids, so "find or place" is one resolve and at
 * most one placement, and a race between two players ends with one room.
 */
import type { Wallet } from "@beaconsgg/identity";
import { signRoomProvenance, walletMinter } from "@beaconsgg/identity";
import { formatGlobalId, type OpaqueItem, type Policy, type Room } from "@beaconsgg/protocol-types";
import {
  cellCenter,
  cellPolicy,
  cellUnique,
  DOOR_TYPE,
  feedingPolicy,
  feedingUnique,
  ANIMAL_FEEDING_TYPE,
  animalFeedingPolicy,
  animalFeedingUnique,
  feedingName,
  doorPolicy,
  doorRewards,
  doorUnique,
  heldOpenKey,
  hearthMeals,
  type FeatureKind,
  type ObjectSpec,
  HEARTH_TYPE,
  SOLO_POOL,
  hearthPolicy,
  hearthUnique,
  packPolicy,
  packUnique,
  RIDDLE_TYPE,
  riddlePolicy,
  riddleUnique,
  type Riddle,
  ROOM_TYPES,
  STALL_TYPE,
  stallPolicy,
  stallUnique,
  type NpcName,
  feedingType,
  WALL_TYPE,
  wallPolicy,
  wallUnique,
} from "@elsewhere/game";
import type { BeaconClient, ServerRef } from "./beacon.js";
import { RefusedError } from "./objects.js";

export interface EnsureResult {
  room: Room;
  /** True when this call placed the room. */
  placed: boolean;
}

export interface RoomSpec {
  unique: string;
  type: string;
  policy: Policy;
  location: { lat: number; lng: number };
  name: string;
  /** What the room starts with. */
  initialContents?: OpaqueItem[];
  /** What the room's grant pool starts with. */
  initialRewards?: OpaqueItem[];
  /** Further named pools, for a room whose grant rules draw from more than one. */
  initialPools?: Record<string, OpaqueItem[]>;
}

export function roomId(server: ServerRef, unique: string): string {
  return formatGlobalId({ unique, host: server.host });
}

/** The room with a known id, or null when the server has none. */
export function findRoom(
  client: BeaconClient,
  server: ServerRef,
  unique: string,
): Promise<Room | null> {
  return client.resolveRoom(server.origin, roomId(server, unique));
}

/**
 * Place a room with a deterministic id. When someone else placed it first, theirs is returned.
 */
export async function placeDeterministic(
  client: BeaconClient,
  server: ServerRef,
  wallet: Wallet,
  spec: RoomSpec,
): Promise<EnsureResult> {
  const mintedBy = signRoomProvenance(
    { unique: spec.unique, kind: spec.type, policy: spec.policy },
    walletMinter(wallet),
  );
  const pools = Object.entries(spec.initialPools ?? {}).filter(([, items]) => items.length > 0);
  const result = await client.placeRoom(server.origin, wallet, {
    type: spec.type,
    unique: spec.unique,
    mintedBy,
    location: spec.location,
    policy: spec.policy,
    name: spec.name,
    ...(spec.initialContents?.length ? { initialContents: spec.initialContents } : {}),
    ...(spec.initialRewards?.length ? { initialRewards: spec.initialRewards } : {}),
    ...(pools.length ? { initialPools: Object.fromEntries(pools) } : {}),
  });
  if (result.ok && result.room) return { room: result.room, placed: true };
  if (result.error === "conflict") {
    const theirs = await findRoom(client, server, spec.unique);
    if (theirs) return { room: theirs, placed: false };
  }
  throw new RefusedError(
    result.error ?? "unknown",
    `could not place ${spec.type} ${spec.unique}: ${result.message ?? result.error ?? "unknown"}`,
  );
}

/** The room with a deterministic id, placed by this account if nobody has placed it yet. */
export async function ensureRoom(
  client: BeaconClient,
  server: ServerRef,
  wallet: Wallet,
  spec: RoomSpec,
): Promise<EnsureResult> {
  const existing = await findRoom(client, server, spec.unique);
  if (existing) return { room: existing, placed: false };
  return placeDeterministic(client, server, wallet, spec);
}

export function cellRoomSpec(
  cell: string,
  name: string,
  initialContents: OpaqueItem[] = [],
): RoomSpec {
  return {
    unique: cellUnique(cell),
    type: ROOM_TYPES.cell,
    policy: cellPolicy(),
    location: cellCenter(cell),
    name,
    initialContents,
  };
}

/** The room of a cell, placing it if this player is the first to arrive. */
export function ensureCellRoom(
  client: BeaconClient,
  server: ServerRef,
  wallet: Wallet,
  cell: string,
  name: string,
): Promise<EnsureResult> {
  return ensureRoom(client, server, wallet, cellRoomSpec(cell, name));
}

/**
 * A cell's locked door for a week, placed by the first player to arrive that week, with its
 * rewards inside, and with a key already in the lock when last week's door stood open.
 */
export function doorRoomSpec(
  cell: string,
  week: number,
  rewards: OpaqueItem[] = [],
  inTheLock: OpaqueItem[] = [],
): RoomSpec {
  return {
    unique: doorUnique(cell, week),
    type: DOOR_TYPE,
    policy: doorPolicy(),
    location: cellCenter(cell),
    name: "an iron door",
    initialRewards: rewards,
    initialContents: inTheLock,
  };
}

/** How a feature is placed beyond its cell and week. */
export interface FeatureOptions {
  /**
   * Whether a door here stood open in one of the last `DOOR_HOLD_WEEKS` weeks, so this week's is
   * placed open too.
   */
  heldOpen?: boolean;
  /** The DM the placer's host follows, who may take a postcard down from a wall. */
  dmDid?: string;
}

/** The puzzle room a cell holds this week, placed by the first to arrive, with its pool minted by them. */
export function featureRoomSpec(
  kind: FeatureKind,
  cell: string,
  week: number,
  mint: (specs: ObjectSpec[]) => OpaqueItem[],
  options: FeatureOptions = {},
): RoomSpec {
  switch (kind) {
    case "door":
      return doorRoomSpec(
        cell,
        week,
        mint(doorRewards(cell, week)),
        options.heldOpen ? mint([heldOpenKey(cell, week)]) : [],
      );
    case "hearth": {
      const meals = hearthMeals(cell, week);
      return hearthRoomSpec(cell, week, mint(meals.together), mint(meals.solo));
    }
    case "wall":
      return wallRoomSpec(cell, options.dmDid);
  }
}

/** A cell's hearth for a week, placed by the first player to arrive that week, with its bowls in the pool. */
export function hearthRoomSpec(
  cell: string,
  week: number,
  together: OpaqueItem[],
  solo: OpaqueItem[],
): RoomSpec {
  return {
    unique: hearthUnique(cell, week),
    type: HEARTH_TYPE,
    policy: hearthPolicy(),
    location: cellCenter(cell),
    name: "a stone hearth",
    initialRewards: together,
    initialPools: { [SOLO_POOL]: solo },
  };
}

/** A cell's postcard wall, bare until someone writes. */
export function wallRoomSpec(cell: string, dmDid?: string): RoomSpec {
  return {
    unique: wallUnique(cell),
    type: WALL_TYPE,
    policy: wallPolicy(dmDid),
    location: cellCenter(cell),
    name: "a postcard wall",
  };
}

/**
 * The DM's riddle room for a day, beside the board, with the hoard in its pool. The question is
 * the room's name: what a session asks is what the room answers to.
 */
export function riddleRoomSpec(
  cell: string,
  dmDid: string,
  day: string,
  riddle: Riddle,
  hoard: OpaqueItem[] = [],
): RoomSpec {
  return {
    unique: riddleUnique(dmDid, day),
    type: RIDDLE_TYPE,
    policy: riddlePolicy(riddle.answer),
    location: cellCenter(cell),
    name: riddle.question,
    initialRewards: hoard,
  };
}

/** A player's feeding of the DM's dog, where they stand, for this follow window. */
export function feedingRoomSpec(
  cell: string,
  dmDid: string,
  playerDid: string,
  nowMs: number,
  npc: NpcName,
): RoomSpec {
  return {
    unique: feedingUnique(dmDid, playerDid, nowMs, npc),
    type: feedingType(npc),
    policy: feedingPolicy(npc),
    location: cellCenter(cell),
    name: npc === "dog" ? "a feeding" : `a bowl for the ${npc}`,
  };
}

/** A player's feeding of one of the DM's animals, where it stands; named for the animal's scout. */
export function animalFeedingRoomSpec(
  cell: string,
  dmDid: string,
  playerDid: string,
  animal: string,
  nowMs: number,
  /** For a soup fit for a stand: the cell of a dish in the feeder's cookbook, to name it for. */
  dishCell = "",
): RoomSpec {
  return {
    unique: animalFeedingUnique(dmDid, playerDid, animal, nowMs),
    type: ANIMAL_FEEDING_TYPE,
    policy: animalFeedingPolicy(dmDid, playerDid),
    location: cellCenter(cell),
    name: feedingName(animal, dishCell),
  };
}

/** A DM's stall for a week, beside the board, with the week's wares in its pool. */
export function stallRoomSpec(
  cell: string,
  dmDid: string,
  week: number,
  wares: OpaqueItem[] = [],
): RoomSpec {
  return {
    unique: stallUnique(dmDid, week),
    type: STALL_TYPE,
    policy: stallPolicy(),
    location: cellCenter(cell),
    name: "the peddler's stall",
    initialRewards: wares,
  };
}

/** The player's pack, where everything they carry is kept. */
export function packRoomSpec(did: string, homeCell: string, startsWith: OpaqueItem[]): RoomSpec {
  return {
    unique: packUnique(did),
    type: ROOM_TYPES.pack,
    policy: packPolicy(did),
    location: cellCenter(homeCell),
    name: "pack",
    initialContents: startsWith,
  };
}
