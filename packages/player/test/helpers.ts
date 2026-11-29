/** Walks and objects the tests need, shared by the player and host suites. */
import { createWallet, type Wallet } from "@beaconsgg/identity";
import {
  doorAt,
  featureAt,
  hearthAt,
  riddleOf,
  riddleRewards,
  scatteredObjects,
  stallWares,
  type ObjectKindName,
  biomeOf,
  wallAt,
} from "@elsewhere/game";
import type { BeaconClient } from "../src/beacon.js";
import { mintObject, mintObjects } from "../src/objects.js";
import { placeDeterministic, riddleRoomSpec, stallRoomSpec } from "../src/rooms.js";
import type { PlayerSession } from "../src/session.js";
import { cellWhere } from "../../game/test/helpers.js";

export { cellWhere };
import { SERVER, type FakeBeacon } from "./fake-beacon.js";

/** A DM's riddle for a day, with its hoard, at a cell. */
export async function riddleAt(client: BeaconClient, dm: Wallet, cell: string, day: string) {
  const did = dm.account.did;
  const hoard = mintObjects(dm, cell, riddleRewards(did, day));
  const spec = riddleRoomSpec(cell, did, day, riddleOf(did, day), hoard);
  return (await placeDeterministic(client, SERVER, dm, spec)).room;
}

/** A thing of a kind lands at the player's feet, and they take it. */
export async function pocket(client: BeaconClient, session: PlayerSession, kind: ObjectKindName) {
  const here = session.location;
  if (!here) throw new Error("not in the world");
  const thing = aThingAt(here.cell, kind, Math.floor(Math.random() * 1000));
  await client.sendOp("", createWallet(), here.room.id, "add", { item: thing });
  await session.enter(here.cell);
  await session.take(kind);
  return thing;
}

/** A DM's stall for a week, stocked, at a cell. */
export async function stallAt(client: BeaconClient, dm: Wallet, cell: string, week: number) {
  const did = dm.account.did;
  const wares = mintObjects(dm, cell, stallWares(did, week));
  return (await placeDeterministic(client, SERVER, dm, stallRoomSpec(cell, did, week, wares))).room;
}

export const doorCellFrom = (from: string) => cellWhere(from, doorAt);
/** A cell with a postcard wall. */
export const wallCellFrom = (from: string) => cellWhere(from, wallAt);
/** Whether a cell has no puzzle room of its own and nothing lying in it. */
const isBare = (c: string) => featureAt(c) === undefined && scatteredObjects(c).length === 0;
/** A cell with no puzzle room of its own and nothing lying in it. */
export const bareCellFrom = (from: string) => cellWhere(from, isBare);
/** A Watchfire fire of another game, lit now, burning for an hour. */
export const fireAt = (beacon: FakeBeacon, cell: string, logs: number, nowMs = Date.now()) =>
  beacon.foreignRoom("watchfire-door", "watchfire", cell, {
    // The kindling: the log the fire was lit with, which hands are warmed at.
    contents: [{ unique: "0KINDLING00000000000000000", birth: { kindling: true }, owner: null }],
    logs,
    placedAt: nowMs / 1000,
    outAt: nowMs / 1000 + 3600,
    phase: "burning",
    reactions: [],
  });
/** A hearth cell with nothing lying in it, so what a test takes is what it put there. */
export const hearthCellFrom = (from: string) =>
  cellWhere(from, (c) => hearthAt(c) && scatteredObjects(c).length === 0);
/** A cell by the water, where a line can be cast: open water, nothing standing or lying in it. */
export const shoreCellFrom = (from: string) =>
  cellWhere(from, (c) => biomeOf(c) === "shore" && isBare(c));
export const litteredCellFrom = (from: string) =>
  cellWhere(from, (c) => scatteredObjects(c).length > 0);

/** A thing made by nobody in particular, to lie in a cell. */
export const aThingAt = (cell: string, kind: ObjectKindName, n = 0) =>
  mintObject(
    createWallet(),
    `0${kind.toUpperCase()}${String(n)}`.padEnd(26, "0").slice(0, 26),
    kind,
    cell,
  );

/** An iron key made by nobody in particular, to lie in a cell. */
export const aKeyAt = (cell: string) =>
  mintObject(createWallet(), "0KEY0000000000000000000000", "key", cell);

/** Fill a hearth's pot: six things to eat, from the cooks in turn, as the server takes them. */
export async function fillPot(
  client: BeaconClient,
  hearth: { id: string },
  cell: string,
  cooks: readonly Wallet[],
  things = 6,
): Promise<void> {
  for (let i = 0; i < things; i++) {
    const cook = cooks[i % cooks.length];
    if (!cook) throw new Error("no cooks");
    await client.sendOp("", cook, hearth.id, "contribute", { item: aThingAt(cell, "herb", i) });
  }
}
