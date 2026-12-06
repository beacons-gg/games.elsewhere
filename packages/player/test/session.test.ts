import { describe, expect, test } from "bun:test";
import { createWallet, signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import type { OpaqueItem, PlaceDetail } from "@beaconsgg/protocol-types";
import {
  cellCenter,
  cellOf,
  cellStartsWith,
  cellUnique,
  doorIsOpen,
  CAST_MS,
  CASTS_PER_DAY,
  catchOf,
  cellDay,
  contentsCount,
  cookMark,
  soupLevelOf,
  DOG_FOLLOW_MS,
  fireOf,
  feedingFresh,
  feedingUnique,
  hearthIsLit,
  objectsIn,
  poolLeft,
  REWARD_KINDS,
  riddleOf,
  step,
  weekOf,
  isFeedingOf,
  kindName,
  emptyTally,
  stageOf,
  WALL_TYPE,
  doorwaySpec,
  DOOR_HOLD_WEEKS,
  LINK_CLASS,
  PACK_START,
} from "@elsewhere/game";
import { canHangPot, PlayerSession } from "../src/session.js";
import {
  doorRoomSpec,
  ensureCellRoom,
  placeDeterministic,
  roomId as roomIdOf,
} from "../src/rooms.js";
import { WorldReader } from "../src/world.js";
import { RefusedError, mintObject } from "../src/objects.js";
import { nearbyPlaces } from "../src/nearby.js";
import { Presence, playerScoutUnique, scoutCell } from "../src/presence.js";
import { beaconUnique, BEACON_TTL_SEC } from "../src/beacons.js";
import { FakeBeacon, SERVER } from "./fake-beacon.js";
import {
  aKeyAt,
  aThingAt,
  bareCellFrom,
  doorCellFrom,
  fillPot,
  fireAt,
  pocket,
  riddleAt,
  hearthCellFrom,
  litteredCellFrom,
  stallAt,
  shoreCellFrom,
  wallCellFrom,
} from "./helpers.js";

const EVERETT = { lat: 47.979, lng: -122.2021 };
const HERE = cellOf(EVERETT);
const NORTH = step(HERE, "north");

function session(beacon: FakeBeacon, name = "alex", now?: () => number, wallet = createWallet()) {
  return new PlayerSession({
    client: beacon,
    servers: [SERVER],
    wallet,
    displayName: () => name,
    ...(now ? { now } : {}),
  });
}

describe("ensureCellRoom", () => {
  test("the first player places the room, the second finds it", async () => {
    const beacon = new FakeBeacon();
    const a = createWallet();
    const b = createWallet();
    const first = await ensureCellRoom(beacon, SERVER, a, HERE, "x");
    expect(first.placed).toBe(true);
    expect(first.room.id).toBe(`${cellUnique(HERE)}@fake`);
    const second = await ensureCellRoom(beacon, SERVER, b, HERE, "x");
    expect(second.placed).toBe(false);
    expect(second.room.id).toBe(first.room.id);
    expect(beacon.rooms.size).toBe(1);
  });

  test("losing the race to place still yields the other player's room", async () => {
    const beacon = new FakeBeacon();
    const a = createWallet();
    const b = createWallet();
    // b places between a's resolve and a's place
    const original = beacon.resolveRoom.bind(beacon);
    let raced = false;
    beacon.resolveRoom = async (server, id) => {
      const r = await original(server, id);
      if (!raced) {
        raced = true;
        await ensureCellRoom(beacon, SERVER, b, HERE, "x");
      }
      return r;
    };
    const result = await ensureCellRoom(beacon, SERVER, a, HERE, "x");
    expect(result.placed).toBe(false);
    expect(result.room.placedBy).toBe(b.account.did);
  });
});

describe("WorldReader", () => {
  const detail: PlaceDetail = {
    unique: "01P",
    category: "park",
    name: "Clark Park",
    point: EVERETT,
    hasGeometry: false,
    hasDescription: true,
    updatedAt: new Date().toISOString(),
    description: "A park with old trees.",
    descriptionCredit: { author: "Someone", license: "CC BY-SA 4.0" },
    sources: [],
  };

  test("a place in the cell names it, and a description is fetched once", async () => {
    const beacon = new FakeBeacon();
    beacon.addPlace(HERE.slice(0, 6), {
      unique: "01P",
      name: "Clark Park",
      point: EVERETT,
      hasDescription: true,
    });
    beacon.addPlace(HERE.slice(0, 6), {
      unique: "01Q",
      name: "Elsewhere",
      point: { lat: 47.9, lng: -122.3 },
    });
    beacon.details.set("01P", detail);
    const world = new WorldReader(beacon, [SERVER]);
    const d1 = await world.describe(HERE);
    const d2 = await world.describe(HERE);
    expect(d1.name).toBe("Clark Park");
    expect(d1.description).toBe("A park with old trees.");
    expect(d1.credit).toBe("Someone, CC BY-SA 4.0");
    expect(d1.source).toBe("place");
    expect(d2).toEqual(d1);
    expect(beacon.calls.filter((c) => c.startsWith("places:"))).toHaveLength(1);
    expect(beacon.calls.filter((c) => c.startsWith("detail:"))).toHaveLength(1);
  });

  test("no place means a generated name", async () => {
    const world = new WorldReader(new FakeBeacon(), [SERVER]);
    const d = await world.describe(HERE);
    expect(d.source).toBe("generated");
  });

  test("concurrent misses for one area share a single lookup", async () => {
    const beacon = new FakeBeacon();
    beacon.addPlace(HERE.slice(0, 6), { unique: "01P", name: "Clark Park", point: EVERETT });
    const world = new WorldReader(beacon, [SERVER]);
    const [a, b] = await Promise.all([world.describe(HERE), world.describe(HERE)]);
    expect(a).toEqual(b);
    expect(beacon.calls.filter((c) => c.startsWith("places:"))).toHaveLength(1);
  });

  test("an outage is not remembered as an empty area", async () => {
    const beacon = new FakeBeacon();
    const original = beacon.getPlaces.bind(beacon);
    let failing = true;
    beacon.getPlaces = async (server, cells) => {
      if (failing) throw new Error("down");
      return original(server, cells);
    };
    beacon.addPlace(HERE.slice(0, 6), { unique: "01P", name: "Clark Park", point: EVERETT });
    const world = new WorldReader(beacon, [SERVER]);
    expect((await world.describe(HERE)).source).toBe("generated");
    failing = false;
    expect((await world.describe(HERE)).name).toBe("Clark Park");
  });
});

describe("orientation", () => {
  test("where a cell is comes from the geocode, cached per area", async () => {
    const beacon = new FakeBeacon();
    beacon.geocodes.set(HERE.slice(0, 4), { city: "Everett", neighborhood: "Port Gardner" });
    const world = new WorldReader(beacon, [SERVER]);
    const everett = { city: "Everett", neighborhood: "Port Gardner", attribution: "fake" };
    expect(await world.whereIs(HERE)).toMatchObject(everett);
    expect(await world.whereIs(NORTH)).toMatchObject(everett);
    expect(beacon.calls.filter((c) => c.startsWith("geocode:"))).toHaveLength(1);
    expect(await world.whereIs("u4pruyd")).toBeNull();
  });

  test("the view carries the places around, from which exits and nearby follow", async () => {
    const beacon = new FakeBeacon();
    const north = NORTH;
    const far = step(step(step(HERE, "south"), "south"), "east");
    beacon.addPlace(HERE.slice(0, 6), {
      unique: "01N",
      name: "Jetty Island Landing",
      point: cellCenter(north),
    });
    beacon.addPlace(far.slice(0, 6), { unique: "01F", name: "Clark Park", point: cellCenter(far) });
    const s = session(beacon);
    await s.enter(HERE);
    const view = s.currentView;
    if (!view) throw new Error("no view");
    expect(view.places.get(north)?.name).toBe("Jetty Island Landing");
    expect(view.places.has(step(HERE, "south"))).toBe(false);
    expect(view.places.has(far)).toBe(true);
    const nearby = nearbyPlaces(HERE, view.places);
    expect(nearby.map((n) => n.name)).toEqual(["Jetty Island Landing", "Clark Park"]);
    expect(nearby[1]?.offset.blocks).toBe(2);
    // the same map until the next move, so a host can memoize on it
    expect(s.currentView?.places).toBe(view.places);
    await s.close();
  });
});

describe("PlayerSession", () => {
  test("entering places the room, reports presence and builds a view", async () => {
    const beacon = new FakeBeacon();
    const s = session(beacon);
    const events: string[] = [];
    s.on((e) => events.push(e.type));
    const here = await s.enter(HERE);
    expect(here.cell).toBe(HERE);
    expect(here.discovered).toBe(true);
    expect(here.discoveredBy).toBe(s.did);
    expect(beacon.scouts.has(playerScoutUnique(s.did))).toBe(true);
    expect(s.currentView?.rows).toHaveLength(9);
    expect(s.currentView?.rooms.has(HERE)).toBe(true);
    expect(events).toEqual(["counted", "moved", "view"]); // the discovery is counted, and the pack grows by the count
    await s.close();
    expect(beacon.scouts.size).toBe(0);
  });

  test("moving walks one cell and a non-direction is refused", async () => {
    const beacon = new FakeBeacon();
    const s = session(beacon);
    await s.enter(HERE);
    expect(await s.move("sideways")).toBeNull();
    const there = await s.move("n");
    expect(there?.cell).toBe(NORTH);
    expect(s.exits()?.south).toBe(HERE);
    await s.close();
  });

  test("another player in the same cell shows up in who, and leaves via the map", async () => {
    const beacon = new FakeBeacon();
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await b.enter(HERE);
    await a.enter(HERE);
    expect(a.whoIsHere().map((sc) => sc.name)).toEqual(["bo"]);
    const gone: string[] = [];
    a.on((e) => e.type === "left" && gone.push(e.scoutId));
    beacon.map({ kind: "scoutGone", cell: HERE, id: playerScoutUnique(b.did) });
    expect(gone).toEqual([playerScoutUnique(b.did)]);
    expect(a.whoIsHere()).toHaveLength(0);
    await a.close();
    await b.close();
  });

  test("a room placed elsewhere arrives on the map and can go again", async () => {
    const beacon = new FakeBeacon();
    const a = session(beacon);
    await a.enter(HERE);
    const b = session(beacon, "bo");
    await b.enter(NORTH);
    const room = beacon.rooms.get(`${cellUnique(NORTH)}@fake`);
    if (!room) throw new Error("bo's room missing");
    expect(a.currentView?.rooms.has(NORTH)).toBe(true); // the placement's own echo

    beacon.map({ kind: "roomGone", cell: NORTH, id: room.id });
    expect(a.currentView?.rooms.has(NORTH)).toBe(false);
    await a.close();
    await b.close();
  });
});

describe("map socket", () => {
  test("one socket per session, re-pointed on every move", async () => {
    const beacon = new FakeBeacon();
    const s = session(beacon);
    await s.enter(HERE);
    await s.move("n");
    await s.move("e");
    expect(beacon.calls.filter((c) => c === "subscribeMap")).toHaveLength(1);
    // the channel takes coarse cells only, the view's few, each once, and only when they change
    expect(beacon.pushed).toHaveLength(3);
    for (const pushed of beacon.pushed) {
      expect(pushed.every((c) => c.length === 5)).toBe(true);
      expect(new Set(pushed).size).toBe(pushed.length);
      expect(pushed.length).toBeLessThanOrEqual(4);
    }
    expect(beacon.pushed[2]).toContain(step(NORTH, "east").slice(0, 5));
    expect(beacon.mapListeners).toHaveLength(1);
    await s.close();
    expect(beacon.mapListeners).toHaveLength(0);
  });

  test("a scout that leaves during the discovery read stays gone", async () => {
    const beacon = new FakeBeacon();
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await b.enter(HERE);
    await a.enter(HERE);
    expect(a.whoIsHere()).toHaveLength(1);
    // The next read will still list bo's scout, but a delta says bo left mid-read.
    const original = beacon.discoverCells.bind(beacon);
    beacon.discoverCells = async (server, cells, options) => {
      const reply = await original(server, cells, options);
      beacon.map({ kind: "scoutGone", cell: HERE, id: playerScoutUnique(b.did) });
      return reply;
    };
    await a.refreshView();
    expect(a.whoIsHere()).toHaveLength(0);
    await a.close();
    await b.close();
  });

  test("a scout that arrives during the discovery read is kept", async () => {
    const beacon = new FakeBeacon();
    const a = session(beacon, "alex");
    await a.enter(HERE);
    const b = session(beacon, "bo");
    const original = beacon.discoverCells.bind(beacon);
    let interrupted = false;
    beacon.discoverCells = async (server, cells, options) => {
      const reply = await original(server, cells, options); // taken before bo arrives
      if (!interrupted) {
        // Only the first read is interrupted: bo's own enter() reads too.
        interrupted = true;
        await b.enter(HERE);
        const scout = beacon.scouts.get(playerScoutUnique(b.did));
        if (!scout) throw new Error("bo's scout missing");
        beacon.map({ kind: "scout", cell: HERE, scout });
      }
      return reply;
    };
    await a.refreshView();
    expect(a.whoIsHere().map((s) => s.name)).toEqual(["bo"]);
    await a.close();
    await b.close();
  });
});

describe("the ticker", () => {
  test("new ground and a lit fire in view are told; what the view already showed is not", async () => {
    const beacon = new FakeBeacon();
    const a = session(beacon, "alex");
    const told: string[] = [];
    a.on((e) => {
      if (e.type === "found") told.push(`found:${e.room.type}:${e.cell}`);
      if (e.type === "feast") told.push(`feast:${e.cell}`);
      if (e.type === "lit") told.push(`lit:${e.cell}`);
    });
    const north = step(HERE, "north");
    fireAt(beacon, step(HERE, "east"), 1); // burning before alex arrives: part of the scene, not news
    await a.enter(HERE);
    expect(told).toEqual([]);
    // alex's own finds are not news; bo finding the cell to the north, while alex watches, is
    await a.move("south");
    await a.move("north");
    expect(told).toEqual([]);
    const b = session(beacon, "bo");
    await b.enter(north); // the fake echoes the placement as a room delta, as Beacon does
    const room = beacon.rooms.get(b.location!.room.id)!;
    const summary = { id: room.id, type: room.type, location: room.location };
    beacon.map({ kind: "room", cell: north, room: summary }); // a change, not a find
    expect(told).toEqual([`found:elsewhere-mud-cell:${north}`]);
    // a fire lit to the west, in view, is news as it happens; its logs later are not
    const west = step(HERE, "west");
    const fire = fireAt(beacon, west, 2);
    const lit = { id: fire.id, type: fire.type, location: fire.location, game: "watchfire-door" };
    beacon.map({ kind: "room", cell: west, room: lit });
    beacon.map({ kind: "room", cell: west, room: lit });
    expect(told).toEqual([`found:elsewhere-mud-cell:${north}`, `lit:${west}`]);
    expect(a.currentView?.fires.has(west)).toBe(true);
    // a room in a cell that has only just come into view is not news until the read has settled
    // eight cells east: the last column of the view after a step east, outside the view before it
    const far = [1, 2, 3, 4, 5, 6, 7, 8].reduce((c) => step(c, "east"), HERE);
    const c = session(beacon, "cy");
    const original = beacon.discoverCells.bind(beacon);
    let interrupted = false;
    beacon.discoverCells = async (server, cells, options) => {
      const reply = await original(server, cells, options);
      if (!interrupted) {
        interrupted = true; // once: cy's own arrival reads too
        await c.enter(far); // placed while alex's read of the new view is in flight
      }
      return reply;
    };
    await a.move("east");
    beacon.discoverCells = original;
    expect(told).toHaveLength(2);
    await c.close();
    // a hearth in view filled by three cooks is a feast laid, said once; its later deltas are not
    const hearthCell = hearthCellFrom(step(HERE, "east"));
    const cook = session(beacon, "cy");
    await cook.enter(hearthCell); // places the hearth; a sees it come into view on the next read
    await a.enter(step(hearthCell, "west"));
    await new Promise((r) => setTimeout(r, 50)); // the read of the hearth new to the view
    const hearth = cook.location!.hearth!;
    await fillPot(beacon, hearth, hearthCell, [createWallet(), createWallet(), createWallet()]);
    const potDelta = { id: hearth.id, type: hearth.type, location: hearth.location };
    const feasts = () => told.filter((t) => t.startsWith("feast:"));
    beacon.map({ kind: "room", cell: hearthCell, room: potDelta });
    for (let i = 0; i < 50 && feasts().length === 0; i++)
      await new Promise((r) => setTimeout(r, 10));
    beacon.map({ kind: "room", cell: hearthCell, room: potDelta });
    await new Promise((r) => setTimeout(r, 50));
    expect(feasts()).toEqual([`feast:${hearthCell}`]);
    await cook.close();
    await a.close();
    await b.close();
  });
});

describe("Presence", () => {
  test("a refresh re-sends the original trip, so the walk never restarts", async () => {
    const beacon = new FakeBeacon();
    let now = 1_700_000_000_000;
    const wallet = createWallet();
    const p = new Presence(
      beacon,
      () => [SERVER],
      wallet,
      () => "alex",
      { now: () => now },
    );
    await p.report(HERE, NORTH);
    const first = beacon.scouts.get(playerScoutUnique(wallet.account.did));
    now += 200_000;
    await p.refresh();
    const again = beacon.scouts.get(playerScoutUnique(wallet.account.did));
    expect(again?.movement).toEqual(first?.movement);
    if (!again) throw new Error("scout missing");
    expect(scoutCell(again)).toBe(NORTH);
    await p.stop();
    expect(beacon.scouts.size).toBe(0);
  });

  test("a run of quick steps is one report, of the latest cell", async () => {
    const beacon = new FakeBeacon();
    let now = 1_700_000_000_000;
    const wallet = createWallet();
    const p = new Presence(
      beacon,
      () => [SERVER],
      wallet,
      () => undefined,
      {
        now: () => now,
        minGapMs: 100,
      },
    );
    const reports = () => beacon.calls.filter((c) => c.startsWith("scout:")).length;
    await p.report(HERE, NORTH);
    expect(reports()).toBe(1);
    now += 20;
    await p.report(NORTH, HERE);
    now += 20;
    await p.report(HERE, NORTH);
    expect(reports()).toBe(1); // held back
    await new Promise((r) => setTimeout(r, 120));
    expect(reports()).toBe(2);
    const sent = beacon.scouts.get(playerScoutUnique(wallet.account.did));
    if (!sent) throw new Error("scout missing");
    expect(scoutCell(sent)).toBe(NORTH);
    await p.stop();
  });
});

describe("objects", () => {
  const litteredCell = () => litteredCellFrom(HERE);

  test("the discoverer seeds the cell with what the seed says", async () => {
    const beacon = new FakeBeacon();
    const cell = litteredCell();
    const s = session(beacon);
    await s.enter(cell);
    const kinds = s.objectsHere().map((o) => o.birth.kind);
    expect(kinds).toEqual(cellStartsWith(cell).map((o) => o.kind));
    for (const o of s.objectsHere()) expect(o.mintedBy?.id).toBe(s.did);
    await s.close();
  });

  test("the pack is placed with the starter lantern, once", async () => {
    const beacon = new FakeBeacon();
    const s = session(beacon);
    const starters: number[] = [];
    s.on((e) => e.type === "starter" && starters.push(e.items.length));
    await s.enter(HERE);
    expect((await s.inventory()).map((o) => o.birth.kind)).toEqual(["lantern"]);
    expect((await s.inventory()).map((o) => o.birth.kind)).toEqual(["lantern"]);
    expect(starters).toEqual([1]);
    // the same account again: the pack exists, nothing is handed over twice
    const again = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
    });
    void again;
    await s.close();
  });

  test("take moves an object into the pack, drop puts it back, and events follow", async () => {
    const beacon = new FakeBeacon();
    const cell = litteredCell();
    const s = session(beacon);
    const packs: number[] = [];
    s.on((e) => e.type === "pack" && packs.push(e.items.length));
    await s.enter(cell);
    const first = s.objectsHere()[0];
    if (!first) throw new Error("nothing here");
    const word = String(first.birth.kind);
    expect((await s.inventory()).map((o) => o.birth.kind)).toEqual(["lantern"]);
    const reads = beacon.calls.filter((c) => c.startsWith("resolve:")).length;
    const taken = await s.take(word);
    expect(taken?.unique).toBe(first.unique);
    expect(s.objectsHere().map((o) => o.unique)).not.toContain(first.unique);
    expect((await s.inventory()).map((o) => o.unique)).toContain(first.unique);
    // what came in this session is new; the starter, there at the first look, is not
    expect(s.packArrivedAt(first.unique)).toBeNumber();
    const [lantern] = (await s.inventory()).filter((o) => o.birth.kind === "lantern");
    expect(s.packArrivedAt(lantern!.unique)).toBeUndefined();
    const dropped = await s.drop(first.unique);
    expect(dropped !== "full" && dropped?.unique).toBe(first.unique);
    expect((await s.inventory()).map((o) => o.unique)).not.toContain(first.unique);
    expect(s.objectsHere().map((o) => o.unique)).toContain(first.unique);
    expect(s.packArrivedAt(first.unique)).toBeUndefined(); // gone, and forgotten
    // the ops' results were applied locally: only the inventory() calls read anything
    expect(beacon.calls.filter((c) => c.startsWith("resolve:")).length - reads).toBe(3);
    expect(packs).toContain(2);
    expect(packs.at(-1)).toBe(1);
    await s.close();
  });

  test("two players cannot both take one object", async () => {
    const beacon = new FakeBeacon();
    const cell = litteredCell();
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await a.enter(cell);
    await b.enter(cell);
    const word = String(a.objectsHere()[0]?.birth.kind);
    const [ra, rb] = await Promise.allSettled([a.take(word), b.take(word)]);
    const wins = [ra, rb].filter((r) => r.status === "fulfilled" && r.value !== null);
    const refused = [ra, rb].filter(
      (r) => r.status === "rejected" && r.reason instanceof RefusedError,
    );
    expect(wins).toHaveLength(1);
    expect(refused).toHaveLength(1);
    await a.close();
    await b.close();
  });

  test("a full pack refuses, and the object goes back where it was", async () => {
    const beacon = new FakeBeacon();
    const s = session(beacon);
    await s.enter(HERE);
    const roomId = s.location?.room.id;
    if (!roomId) throw new Error("not arrived");
    // as many stones lying here as the pack holds, which already has the lantern
    for (let i = 0; i < PACK_START; i++) {
      const unique = `0000000000000000000000000${i.toString(36)}`;
      const stone = mintObject(createWallet(), unique, "stone", HERE);
      await beacon.sendOp("", createWallet(), roomId, "add", { item: stone });
    }
    await s.enter(HERE); // re-read the room
    for (let i = 0; i < PACK_START - 1; i++) expect(await s.take("stone")).not.toBeNull();
    expect(await s.inventory()).toHaveLength(PACK_START);
    await expect(s.take("stone")).rejects.toMatchObject({ code: "full" });
    const room = beacon.rooms.get(roomId);
    if (!room) throw new Error("room missing");
    expect(objectsIn(room)).toHaveLength(1); // the last stone went back
    await s.close();
  });
});

/** A session that follows a DM whose board is here, on a clock of the test's. */
function follower(beacon: FakeBeacon, dm: ReturnType<typeof createWallet>, now: () => number) {
  return new PlayerSession({
    client: beacon,
    servers: [SERVER],
    wallet: createWallet(),
    displayName: () => undefined,
    dm: { did: dm.account.did, boardCell: HERE },
    now,
  });
}

describe("the peddler's stall", () => {
  const NOW = 1_800_000_000_000;
  const WEEK = weekOf(NOW);
  const player = (beacon: FakeBeacon, dm: ReturnType<typeof createWallet>) =>
    follower(beacon, dm, () => NOW);

  test("give the peddler a thing, get a ware, once a week; the server keeps the rule", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    const stall = await stallAt(beacon, dm, HERE, WEEK);
    const a = player(beacon, dm);
    await a.enter(HERE);
    expect(await a.trade("lantern")).toBe("noPeddler");
    await beacon.reportNpc(dm, "peddler", HERE);
    await a.enter(HERE);
    expect(a.characterHere("peddler")).toBe("peddler");
    expect(await a.trade("sword")).toBe("nothing");
    expect(a.tradedThisWeek).toBe(false);
    const got = await a.trade("lantern");
    if (typeof got === "string") throw new Error(got);
    expect(got).toHaveLength(1);
    expect(a.tradedThisWeek).toBe(true);
    expect((await a.inventory()).map((o) => o.unique)).toEqual(got.map((g) => g.unique));
    expect(await a.trade("stone")).toBe("taken");
    const b = player(beacon, dm);
    await b.enter(HERE);
    expect(await b.trade("lantern")).toHaveLength(1);
    expect(poolLeft((await beacon.resolveRoom("", stall.id))!)).toBe(10);
    await a.close();
    await b.close();
  });

  test("a give that went through before a failed collect is not asked for again", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    await stallAt(beacon, dm, HERE, WEEK);
    const a = player(beacon, dm);
    await beacon.reportNpc(dm, "peddler", HERE);
    await a.enter(HERE);
    // the collect fails once, after the lantern has gone in
    const sendOp = beacon.sendOp.bind(beacon);
    let failOnce = true;
    beacon.sendOp = async (server, wallet, roomId, op, params) => {
      if (op === "collect" && failOnce) {
        failOnce = false;
        throw new Error("socket dropped");
      }
      return sendOp(server, wallet, roomId, op, params);
    };
    await expect(a.trade("lantern")).rejects.toThrow("socket dropped");
    expect(await a.inventory()).toHaveLength(0);
    expect(await a.trade("anything at all")).toHaveLength(1);
    await a.close();
  });

  test("the server refuses a stranger's collect and the thirteenth giver", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    const stall = await stallAt(beacon, dm, HERE, WEEK);
    const stranger = createWallet();
    expect(await beacon.sendOp("", stranger, stall.id, "collect", {})).toMatchObject({
      ok: false,
      error: "denied",
    });
    for (let i = 0; i < 12; i++) {
      const giver = createWallet();
      const thing = mintObject(giver, `0GIVER${String(i).padStart(20, "0")}`, "stone", HERE);
      expect((await beacon.sendOp("", giver, stall.id, "contribute", { item: thing })).ok).toBe(
        true,
      );
    }
    const late = createWallet();
    const thing = mintObject(late, "0LATE000000000000000000000", "stone", HERE);
    expect(await beacon.sendOp("", late, stall.id, "contribute", { item: thing })).toMatchObject({
      ok: false,
      error: "full",
    });
    // and a player sees that as sold out, with the thing back in the pack
    await beacon.reportNpc(dm, "peddler", HERE);
    const p = player(beacon, dm);
    await p.enter(HERE);
    expect(await p.trade("lantern")).toBe("soldOut");
    expect((await p.inventory()).map((o) => o.birth.kind)).toEqual(["lantern"]);
    await p.close();
  });
});

describe("the dog", () => {
  test("fed where it stands: a feeding room with the food, fresh for a while; one per window", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    beacon.now = () => clock.now;
    const dm = createWallet();
    const a = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      dm: { did: dm.account.did, boardCell: HERE },
      now: () => clock.now,
    });
    await a.enter(HERE);
    expect(await a.feed("lantern")).toBe("nobody");
    await beacon.reportNpc(dm, "dog", HERE);
    await a.enter(HERE);
    expect(await a.feed("lantern")).toBe("notFood");
    expect(await a.feed("fish")).toBe("nothing");
    const fish = aThingAt(HERE, "fish");
    const berries = aThingAt(HERE, "berries");
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: fish });
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: berries });
    await a.enter(HERE);
    await a.take("fish");
    await a.take("berries");
    expect(a.fedThisWindow).toBe(false);
    expect(await a.feed("fish")).toMatchObject({ npc: "dog", item: { unique: fish.unique } });
    expect(a.fedThisWindow).toBe(true);
    expect((await a.inventory()).map((o) => o.birth.kind)).toEqual(["lantern", "berries"]);
    const id = roomIdOf(SERVER, feedingUnique(dm.account.did, a.did, clock.now, "dog"));
    const feeding = await beacon.resolveRoom("", id);
    expect(feeding?.placedBy).toBe(a.did);
    expect(feedingFresh(feeding!, clock.now)).toBe(true);
    expect(objectsIn<OpaqueItem>(feeding!).map((o) => o.unique)).toEqual([fish.unique]);
    // the same window again: the dog has had its fill from this player
    expect(await a.feed("berries")).toBe("fed");
    // the window turns: a new feeding, and the old one is stale and takes nothing
    clock.now += DOG_FOLLOW_MS;
    expect(a.fedThisWindow).toBe(false);
    expect(feedingFresh(feeding!, clock.now)).toBe(false);
    expect(
      await beacon.sendOp("", createWallet(), id, "contribute", {
        item: aThingAt(HERE, "fish", 2),
      }),
    ).toMatchObject({ ok: false, error: "phase" });
    expect(await a.feed("berries")).toMatchObject({ item: { unique: berries.unique } });
    await a.close();
  });

  test("the troll eats only a bowl of something cooked, and then gives the answer away", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    const clock = { now: 1_800_000_000_000 };
    const a = follower(beacon, dm, () => clock.now);
    const day = cellDay(HERE, clock.now);
    await riddleAt(beacon, dm, HERE, day);
    await beacon.reportNpc(dm, "troll", HERE);
    await a.enter(HERE);
    expect(a.talk("troll")).toContain("Answer me this");
    await pocket(beacon, a, "fish");
    expect(await a.feed("troll fish")).toBe("notFood");
    expect(await a.feed("fish")).toBe("notFood"); // the only eater here will not have it
    const bowl = await pocket(beacon, a, "stew");
    expect(a.trollFedToday).toBe(false);
    const fed = await a.feed("stew"); // nobody named: the troll is the one here that eats a bowl
    expect(fed).toMatchObject({ npc: "troll", item: { unique: bowl.unique } });
    expect((await a.inventory()).map((o) => o.birth.kind)).toEqual(["lantern", "fish"]);
    const { answer } = riddleOf(dm.account.did, day);
    expect(a.talk("troll")).toContain(`"${kindName(answer)},"`);
    expect(a.trollFedToday).toBe(true);
    // fed again in the window: the bowl stays, and a session that did not feed it learns it did
    const again = await pocket(beacon, a, "stew");
    expect(await a.feed("stew to the troll")).toBe("fed");
    expect((await a.inventory()).some((o) => o.unique === again.unique)).toBe(true);
    // the troll's bowl is a feeding of its own, not the dog's: the DM's dog does not follow it
    const feeding = await beacon.resolveRoom(
      "",
      roomIdOf(SERVER, feedingUnique(dm.account.did, a.did, clock.now, "troll")),
    );
    expect(isFeedingOf(dm.account.did, feeding!, "dog")).toBe(false);
    expect(a.fedThisWindow).toBe(false);
    await a.close();
  });
});

describe("the troll's riddle", () => {
  test("the troll asks; the right thing is paid from the hoard, once; the wrong one is refused", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    beacon.now = () => clock.now;
    const dm = createWallet();
    const day = cellDay(HERE, clock.now);
    const { answer, question } = riddleOf(dm.account.did, day);
    const room = await riddleAt(beacon, dm, HERE, day);
    const a = follower(beacon, dm, () => clock.now);
    await a.enter(HERE);
    expect(await a.answer("lantern")).toBe("noTroll");
    await beacon.reportNpc(dm, "troll", HERE);
    await a.enter(HERE);
    expect(a.answeredToday).toBe(false);
    expect(a.talk("troll")).toContain(question);
    expect(await a.answer("lantern")).toBe("wrong");
    expect(await a.answer("sword")).toBe("nothing");
    await pocket(beacon, a, answer);
    const paid = await a.answer(answer);
    if (typeof paid === "string") throw new Error(paid);
    expect(paid).toHaveLength(1);
    expect(REWARD_KINDS as string[]).toContain(String(paid[0]?.birth.kind));
    expect((await a.inventory()).map((o) => o.unique)).toContain(paid[0]?.unique ?? "");
    expect(await a.answer(answer)).toBe("taken");
    // answered, the troll goes back to its own lines
    expect(a.answeredToday).toBe(true);
    expect(a.talk("troll")).not.toContain(question);
    // the server itself refuses a thing of the wrong kind
    const wrong = aThingAt(HERE, answer === "stone" ? "coin" : "stone", 7);
    expect(
      await beacon.sendOp("", createWallet(), room.id, "contribute", { item: wrong }),
    ).toMatchObject({ ok: false, error: "denied" });
    await a.close();
  });
});

describe("whispers", () => {
  test("a whisper reaches a player seen by name, live or waiting; the profile names the mailbox", async () => {
    const beacon = new FakeBeacon();
    const alexWallet = createWallet();
    const alex = session(beacon, "alex", undefined, alexWallet);
    const bo = session(beacon, "bo");
    await alex.enter(HERE);
    await bo.enter(HERE); // alex's view hears bo arrive, and alex is in bo's read
    await new Promise((r) => setTimeout(r, 0)); // the mailboxes open beside the arrival
    // profiles name the mailbox host and the name
    const profile = beacon.profiles.get(bo.did);
    expect(profile?.displayName).toBe("bo");
    expect(profile?.services).toEqual([{ type: "mailbox", endpoint: "fake" }]);
    const heard: string[] = [];
    alex.on((e) => e.type === "whisper" && heard.push(`${e.name}:${e.text}:${e.waiting}`));
    expect(await bo.whisper("Alex", "meet me at the door")).toEqual({ to: "alex" });
    await new Promise((r) => setTimeout(r, 0)); // said once the sender's name is known
    expect(heard).toEqual(["bo:meet me at the door:false"]);
    expect(beacon.mail.get(alex.did)).toEqual([]); // taken off the server once said
    expect(await bo.whisper("nobody", "hello")).toBe("nobody");
    expect(await bo.whisper("bo", "hello")).toBe("theirs");
    expect(await bo.whisper("alex", "x".repeat(201))).toBe("tooLong");
    // alex has gone; the whisper waits and is said on the next login
    await alex.close();
    expect(await bo.whisper("al", "are you there?")).toEqual({ to: "alex" });
    expect(beacon.mail.get(alex.did)).toHaveLength(1);
    const again = session(beacon, "alex", undefined, alexWallet);
    const later: string[] = [];
    again.on((e) => e.type === "whisper" && later.push(`${e.name}:${e.text}:${e.waiting}`));
    await again.enter(HERE);
    await new Promise((r) => setTimeout(r, 0));
    expect(later).toEqual(["bo:are you there?:true"]);
    expect(beacon.mail.get(alex.did)).toEqual([]);
    // a stranger who published no profile takes no whispers
    const mute = createWallet();
    await beacon.reportScout("", mute, {
      unique: playerScoutUnique(mute.account.did),
      config: { kind: "player" },
      mintedBy: signScoutProvenance(
        { unique: playerScoutUnique(mute.account.did), config: { kind: "player" } },
        walletMinter(mute),
      ),
      name: "mute",
      movement: {
        lastKnownLocation: cellCenter(HERE),
        locationTimestamp: new Date().toISOString(),
        speedKmh: 0,
      },
    });
    await bo.refreshView();
    expect(await bo.whisper("mute", "hello?")).toBe("noMailbox");
    await again.close();
    await bo.close();
  });
});

describe("going through a door", () => {
  test("a doorway holding something that is no link leads nowhere this week", async () => {
    const beacon = new FakeBeacon();
    const door = doorCellFrom(HERE);
    await placeDeterministic(
      beacon,
      SERVER,
      createWallet(),
      doorRoomSpec(door, weekOf(Date.now()), [], [aKeyAt(door)]),
    );
    const { room } = await placeDeterministic(
      beacon,
      SERVER,
      createWallet(),
      doorwaySpec(door, weekOf(Date.now())),
    );
    const junk = {
      unique: "0JUNK",
      birth: { kind: "link", label: 7 },
      match: { class: LINK_CLASS },
    };
    await beacon.sendOp("", createWallet(), room.id, "add", { item: junk });
    const a = session(beacon, "alex");
    await a.enter(door);
    expect(await a.goThrough()).toBe("jammed");
    expect(await a.goThrough("Portland, Oregon")).toBe("jammed");
    await a.close();
  });

  test("the first through an open door picks the city; everyone after goes there", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.now() };
    const door = doorCellFrom(HERE);
    const a = session(beacon, "alex", () => clock.now);
    const b = session(beacon, "bo", () => clock.now);
    await a.enter(HERE);
    expect(await a.goThrough("portland")).toBe("noDoor");
    await a.enter(door);
    expect(await a.goThrough("portland")).toBe("locked");
    // a key, the door opened
    const key = aKeyAt(door);
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: key });
    await a.enter(door);
    await a.take("key");
    expect(await a.unlock()).toMatchObject({});
    expect(await a.goThrough()).toBe("choose");
    expect(await a.goThrough("zzzzqqq")).toBe("unknown");
    expect(await a.goThrough("ortland")).toBe("unknown"); // a name must begin as typed
    // a name several cities share says which, since the pick holds all week
    expect(await a.goThrough("portland")).toEqual({
      choices: expect.arrayContaining([
        "Portland, Oregon, United States",
        "Portland, Maine, United States",
      ]),
    });
    clock.now += 5_000; // past the presence throttle, so the arrival's report goes out at once
    const went = await a.goThrough("Portland, Oregon");
    expect(went).toEqual({ label: "Portland, Oregon, United States", chose: true });
    const there = cellOf({
      lat: a.location!.room.location.lat,
      lng: a.location!.room.location.lng,
    });
    expect(a.location?.cell).toBe(there);
    // the scout appears there rather than setting out on foot
    const scout = beacon.scouts.get(playerScoutUnique(a.did));
    expect(cellOf(scout!.movement!.lastKnownLocation)).toBe(there);
    // bo, through the same door, goes to Portland too, even naming somewhere else
    await b.enter(door);
    expect(await b.goThrough("edinburgh")).toEqual({
      label: "Portland, Oregon, United States",
      chose: false,
    });
    expect(b.location?.cell).toBe(there);
    await a.close();
    await b.close();
  });
});

describe("watchfires", () => {
  test("another game's fire is seen, read, and cooked over with a pot of our own", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    beacon.now = () => clock.now;
    // a cell with no puzzle room of its own, and a watchfire burning in it for an hour
    const cell = bareCellFrom(HERE);
    const fire = fireAt(beacon, cell, 2, clock.now);
    const a = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      now: () => clock.now,
    });
    await a.enter(cell);
    expect(a.currentView?.fires.get(cell)?.id).toBe(fire.id);
    expect(a.location?.fire?.id).toBe(fire.id);
    expect(fireOf(a.location!.fire!, clock.now)).toEqual({ logs: 2, burning: true, warmth: 0 });
    // our own game's view of rooms does not mistake it for a feature
    expect(a.currentView?.features.has(cell)).toBe(false);
    expect(a.location?.hearth).toBeNull();
    // a pot over the fire: our hearth placed in the cell, with the usual rule
    await pocket(beacon, a, "fish");
    const cooked = await a.cook("fish");
    expect(cooked).toMatchObject({ meals: [] });
    expect(a.location?.hearth?.type).toBe("elsewhere-mud-hearth");
    expect(contentsCount(a.location!.hearth!)).toBe(1);
    // the fire itself was never written to
    expect(beacon.calls.filter((c) => c.startsWith("op:")).some((c) => c.includes(fire.id))).toBe(
      false,
    );
    // another player arriving finds the pot, and the fire, as they are
    const b = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      now: () => clock.now,
    });
    await b.enter(cell);
    expect(b.location?.hearth?.id).toBe(a.location?.hearth?.id);
    expect(b.location?.fire?.id).toBe(fire.id);
    // the fire burns by the clock, not by the stored phase; out, nothing new can be hung
    clock.now += 2 * 3_600_000;
    expect(fireOf(b.location!.fire!, clock.now).burning).toBe(false);
    expect(canHangPot(b.location!, clock.now)).toBe(false);
    await a.close();
    await b.close();
  });
});

describe("the hearth", () => {
  const food = (wallet: ReturnType<typeof createWallet>, kind: "mushroom" | "fish", n: number) =>
    mintObject(wallet, `0FOOD${kind.toUpperCase().padEnd(16, "0")}${n}`.slice(0, 26), kind, HERE);

  test("three things from anyone light it; everyone who gave ladles out one bowl", async () => {
    const beacon = new FakeBeacon();
    const cell = hearthCellFrom(HERE);
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    const events: string[] = [];
    b.on((e) => e.type === "feature" && events.push(`${e.own}:${contentsCount(e.room)}`));
    await a.enter(cell);
    await b.enter(cell);
    expect(a.location?.hearth?.type).toBe("elsewhere-mud-hearth");
    expect(hearthIsLit(a.location!.hearth!)).toBe(false);
    expect(a.currentView?.features.get(cell)?.type).toBe("elsewhere-mud-hearth");
    // nothing to give, a thing that is not food, then food
    expect(await a.cook("")).toBe("notGiver");
    expect(await a.cook("lantern")).toBe("notFood");
    expect(await a.cook("mushroom")).toBe("nothing");
    for (const [who, kind, n] of [
      [a, "mushroom", 1],
      [a, "mushroom", 2],
      [b, "fish", 3],
    ] as const) {
      const item = food(createWallet(), kind, n);
      await beacon.sendOp("", createWallet(), who.location!.room.id, "add", { item });
      await who.enter(cell);
      expect((await who.take(kind))?.unique).toBe(item.unique);
    }
    expect(await a.cook("mushroom")).toMatchObject({ meals: [], recipe: null });
    expect(await a.cook("mushroom")).toMatchObject({ meals: [] });
    expect(contentsCount(a.location!.hearth!)).toBe(2);
    // bo's fish lights it, and bo ladles out a bowl at once
    const lit = await b.cook("fish");
    if (typeof lit === "string") throw new Error(lit);
    expect(lit.meals.map((m) => m.birth.kind)).toEqual(["stew"]);
    expect(lit.meals.map(soupLevelOf)).toEqual([2]); // two cooks: cooked together
    expect(lit.recipe).toMatchObject({ cell, ingredients: ["fish", "mushroom", "mushroom"] });
    expect(lit.recipe!.cooks.length + lit.recipe!.strangers).toBe(1); // alex, known or not
    expect(lit.recipe?.dish).toMatch(/ (soup|stew|chowder|broth|pottage|hotpot)$/);
    expect(hearthIsLit(b.location!.hearth!)).toBe(true);
    expect((await b.inventory()).map((o) => o.birth.kind)).toEqual(["lantern", "stew"]);
    // alex, who gave before it was lit, comes back for a bowl with nothing more to give
    await a.enter(cell);
    const later = await a.cook("");
    if (typeof later === "string") throw new Error(later);
    expect(later.meals).toHaveLength(1);
    expect(await a.cook("")).toBe("taken");
    expect(await b.cook("")).toBe("taken");
    // a stranger who gave nothing gets nothing: the server's rule
    const c = session(beacon, "cy");
    await c.enter(cell);
    expect(await c.cook("")).toBe("notGiver");
    expect(
      await beacon.sendOp("", createWallet(), a.location!.hearth!.id, "collect", {}),
    ).toMatchObject({ ok: false, error: "denied" });
    expect(events.some((e) => e.startsWith("false:"))).toBe(true);
    await a.close();
    await b.close();
    await c.close();
  });

  test("a pot cooked alone gives a level 1 bowl; once someone joins, theirs is level 2", async () => {
    const beacon = new FakeBeacon();
    const cell = hearthCellFrom(HERE);
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await a.enter(cell);
    const things = [food(createWallet(), "mushroom", 1), food(createWallet(), "mushroom", 2)];
    things.push(food(createWallet(), "fish", 3), food(createWallet(), "fish", 4));
    for (const item of things) {
      await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item });
    }
    await a.enter(cell);
    for (const kind of ["mushroom", "mushroom", "fish"]) await a.take(kind);
    await a.cook("mushroom");
    await a.cook("mushroom");
    const alone = await a.cook("fish");
    if (typeof alone === "string") throw new Error(alone);
    expect(alone.meals.map(soupLevelOf)).toEqual([1]);
    // the pot as the server holds it: everything in it marked by alex alone
    const pot = (await beacon.resolveRoom("", a.location!.hearth!.id))!;
    const marks = objectsIn<OpaqueItem>(pot).map((i) => i.match?.levels?.cook);
    expect(new Set(marks)).toEqual(new Set([cookMark(a.did)]));
    // bo joins: a level 2 bowl for bo, and alex, who has had a bowl, has had their share
    await b.enter(cell);
    await b.take("fish");
    const together = await b.cook("fish");
    if (typeof together === "string") throw new Error(together);
    expect(together.meals.map(soupLevelOf)).toEqual([2]);
    expect(await a.cook("")).toBe("taken");
    await a.close();
    await b.close();
  });
});

describe("the locked door", () => {
  const doorCell = () => doorCellFrom(HERE);

  test("the first to arrive places the door with its rewards; a key opens it for everyone", async () => {
    const beacon = new FakeBeacon();
    const door = doorCell();
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    const doors: string[] = [];
    a.on((e) => e.type === "feature" && doors.push(`${e.own}:${e.room.version}`));
    await a.enter(door);
    expect(a.location?.door?.type).toBe("elsewhere-mud-door");
    expect(doorIsOpen(a.location!.door!)).toBe(false);
    expect(a.currentView?.features.has(door)).toBe(true);
    // alex has no key: nothing happens, nothing is paid
    expect(await a.unlock()).toBe("noKey");
    expect(await a.open()).toBe("locked");
    // a key lying here, picked up and used
    const key = aKeyAt(door);
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: key });
    await a.enter(door);
    expect((await a.take("key"))?.unique).toBe(key.unique);
    // alex opens it, and takes a share at once; results applied without a read
    const reads = beacon.calls.filter((c) => c.startsWith("resolve:")).length;
    const unlocked = await a.unlock();
    expect(unlocked).toMatchObject({ key: { unique: key.unique } });
    const paid = typeof unlocked === "string" ? [] : unlocked.share;
    expect(paid).toHaveLength(1);
    expect(beacon.calls.filter((c) => c.startsWith("resolve:")).length).toBe(reads);
    expect(doorIsOpen(a.location!.door!)).toBe(true);
    expect(await a.unlock()).toBe("alreadyOpen");
    expect((await a.inventory()).map((o) => o.birth.kind)).toContain(
      String((paid as OpaqueItem[])[0]?.birth.kind),
    );
    // a second collect pays nothing
    expect(await a.open()).toBe("taken");
    // bo arrives at the open door and collects too, without a key
    await b.enter(door);
    expect(doorIsOpen(b.location!.door!)).toBe(true);
    expect(await b.open()).toHaveLength(1);
    expect(doors.some((d) => d.startsWith("true:"))).toBe(true);
    await a.close();
    await b.close();
  });

  test("a bystander sees the door open when someone else unlocks it", async () => {
    const beacon = new FakeBeacon();
    const door = doorCell();
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await a.enter(door);
    await b.enter(door);
    const seen: boolean[] = [];
    b.on((e) => e.type === "feature" && seen.push(e.own));
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: aKeyAt(door) });
    await a.enter(door);
    await a.take("key");
    await a.unlock();
    await new Promise((r) => setTimeout(r, 0));
    expect(doorIsOpen(b.location!.door!)).toBe(true);
    // the key going in, and alex's share coming out: both someone else's doing
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((own) => !own)).toBe(true);
    await a.close();
    await b.close();
  });
});

describe("fishing", () => {
  test("a rod by the water casts a line; drawn in after a while, it brings a fish or nothing", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    const shore = shoreCellFrom(HERE);
    const a = session(beacon, "alex", () => clock.now);
    await a.enter(HERE);
    expect(await a.fish()).toBe("noWater");
    expect(a.fishingHere).toBeUndefined();
    await a.enter(shore);
    expect(await a.fish()).toBe("noRod");
    await pocket(beacon, a, "rod");
    expect(a.fishingHere).toBe("still");
    expect(await a.fish()).toEqual({ cast: true });
    expect(a.lineOut?.cell).toBe(shore);
    expect(a.lineAway).toBeUndefined();
    expect(a.castsAt(shore)).toBe(1);
    expect(a.fishingHere).toBe("out");
    clock.now += CAST_MS / 2;
    expect(await a.fish()).toEqual({ waiting: CAST_MS / 2 });
    clock.now += CAST_MS / 2;
    expect(a.fishingHere).toBe("ready");
    // the catch is the seed's, the cast's day's and slot's: the same the session would have minted
    const expected = catchOf(a.lineOut!, a.did);
    const drawn = await a.fish();
    const unique = typeof drawn === "string" || !("unique" in drawn) ? null : drawn.unique;
    expect(unique).toBe(expected?.unique ?? null);
    expect(a.lineOut).toBeUndefined();
    const packed = (await a.inventory()).map((o) => o.birth.kind);
    expect(packed).toEqual(expected ? ["lantern", "rod", "fish"] : ["lantern", "rod"]);
    // the day's casts run out
    for (let i = 1; i < CASTS_PER_DAY; i++) {
      expect(await a.fish()).toEqual({ cast: true });
      clock.now += CAST_MS;
      await a.fish();
    }
    expect(await a.fish()).toBe("spent");
    expect(a.fishingHere).toBeUndefined();
    await a.close();
  });

  test("no cast past a thing lying here; a line left behind is marked, and wound in for a cast elsewhere", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    const shore = shoreCellFrom(HERE);
    const other = shoreCellFrom(step(step(shore, "north"), "north"));
    const a = session(beacon, "alex", () => clock.now);
    await a.enter(shore);
    // something left on the ground is in the way, and the hint says nothing of the water; the
    // rod is asked for first
    const stone = aThingAt(shore, "stone");
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: stone });
    await a.enter(shore);
    expect(await a.fish()).toBe("noRod");
    await pocket(beacon, a, "rod");
    expect(await a.fish()).toEqual({ inTheWay: "a smooth stone", takeable: true });
    expect(a.fishingHere).toBeUndefined();
    await a.take("stone");
    expect(await a.fish()).toEqual({ cast: true });
    // walked off, the line is away; cast elsewhere once it has had its while, it is wound in with
    // what is on it
    await a.enter(other);
    expect(a.lineAway?.cell).toBe(shore);
    clock.now += CAST_MS;
    const left = catchOf(a.lineAway!, a.did);
    const wound = await a.fish();
    expect(wound).toMatchObject({ cast: true, wound: { cell: shore } });
    const caught = typeof wound === "object" && "cast" in wound ? wound.wound?.caught : undefined;
    expect(caught?.unique).toBe(left?.unique);
    expect(a.lineOut?.cell).toBe(other);
    expect(a.lineAway).toBeUndefined();
    await a.close();
  });
});

describe("the pack's size", () => {
  test("holds what the stitches have bought; a stitch that pays for a slot makes room", async () => {
    const beacon = new FakeBeacon();
    // ninety-nine cells discovered already: the hundredth earns a stitch, which pays the first slot
    const a = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => "alex",
      tally: { ...emptyTally(), discovered: 99 },
    });
    const tally: string[] = [];
    a.on((e) => e.type === "counted" && tally.push(`${e.kind}:${e.pack.slots}`));
    await a.enter(HERE); // a discovery: the hundredth, which buys a slot
    const slots = PACK_START + 1;
    expect(tally).toEqual([`discovered:${slots}`]);
    expect(a.packProgress.slots).toBe(slots);
    // fill it: the lantern and a stone for every other slot; one stone more is one too many
    for (let i = 0; i < slots - 1; i++) await pocket(beacon, a, "stone");
    const over = aThingAt(HERE, "stone", slots);
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: over });
    await a.enter(HERE);
    await expect(a.take("stone")).rejects.toMatchObject({ code: "full" });
    expect((await a.inventory()).length).toBe(slots);
    await a.close();
  });
});

describe("the week turning", () => {
  const WEEK = 7 * 86_400_000;

  test("a door that stood open is open again next week, with new things; left alone a month, it locks", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.UTC(2026, 10, 19, 12) };
    const door = doorCellFrom(HERE);
    const a = session(beacon, "alex", () => clock.now);
    await a.enter(door);
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: aKeyAt(door) });
    await a.enter(door);
    await a.take("key");
    expect(await a.unlock()).toMatchObject({ share: [{}] });
    const first = a.location!.door!.id;
    // next week: a new door, open from the start, with something in it for alex again
    clock.now += WEEK;
    await a.enter(door);
    expect(a.location!.door!.id).not.toBe(first);
    expect(doorIsOpen(a.location!.door!)).toBe(true);
    expect(await a.open()).toHaveLength(1);
    // the view shows this week's door, not last week's, though both are on the server
    expect(a.currentView?.features.get(door)?.id).toBe(a.location!.door!.id);
    // a few weeks nobody came: still open
    clock.now += DOOR_HOLD_WEEKS * WEEK;
    await a.enter(door);
    expect(doorIsOpen(a.location!.door!)).toBe(true);
    // a month nobody came: the door after it is locked again
    clock.now += (DOOR_HOLD_WEEKS + 1) * WEEK;
    await a.enter(door);
    expect(doorIsOpen(a.location!.door!)).toBe(false);
    await a.close();
  });

  test("a door's city holds a month, over weeks nobody came, then the next through chooses again", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.UTC(2026, 10, 19, 12) };
    const door = doorCellFrom(HERE);
    const a = session(beacon, "alex", () => clock.now);
    const b = session(beacon, "bo", () => clock.now);
    await a.enter(door);
    await beacon.sendOp("", createWallet(), a.location!.room.id, "add", { item: aKeyAt(door) });
    await a.enter(door);
    await a.take("key");
    await a.unlock();
    expect(await a.goThrough("Portland, Oregon")).toMatchObject({ chose: true });
    // three weeks on, nobody having come by: open, and still to Portland, whatever bo names
    clock.now += 3 * WEEK;
    await b.enter(door);
    expect(doorIsOpen(b.location!.door!)).toBe(true);
    expect(await b.doorLeads()).toMatchObject({ label: "Portland, Oregon, United States" });
    expect(await b.goThrough("edinburgh")).toEqual({
      label: "Portland, Oregon, United States",
      chose: false,
    });
    // the last week it holds: four full weeks after the week it was chosen in
    clock.now += (DOOR_HOLD_WEEKS - 3) * WEEK;
    await a.enter(door);
    expect(await a.doorLeads()).toMatchObject({ label: "Portland, Oregon, United States" });
    // the week after, the door is still open, but where it leads is the next through's to choose
    clock.now += WEEK;
    await a.enter(door);
    expect(doorIsOpen(a.location!.door!)).toBe(true);
    expect(await a.doorLeads()).toBe("unchosen");
    expect(await a.goThrough()).toBe("choose");
    expect(await a.goThrough("edinburgh")).toMatchObject({ chose: true });
    await a.close();
    await b.close();
  });

  test("the week turning while the view stands: this week's door, come upon by another, shows", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.UTC(2026, 10, 25, 12) }; // a Wednesday: the week turns tomorrow
    const door = doorCellFrom(HERE);
    const nextTo = step(door, "west");
    const a = session(beacon, "alex", () => clock.now);
    const b = session(beacon, "bo", () => clock.now);
    await a.enter(door);
    await a.enter(nextTo);
    const last = a.currentView!.features.get(door)!.id;
    clock.now += 2 * 86_400_000;
    expect(a.currentView!.features.has(door)).toBe(false); // last week's has dropped out
    const found: string[] = [];
    a.on((e) => e.type === "found" && found.push(e.cell));
    await b.enter(door); // places this week's
    const fresh = b.location!.door!;
    for (const l of beacon.mapListeners) {
      l({
        kind: "room",
        cell: door.slice(0, 5),
        room: { id: fresh.id, type: fresh.type, location: fresh.location },
      });
    }
    expect(a.currentView!.features.get(door)?.id).toBe(fresh.id);
    expect(fresh.id).not.toBe(last);
    expect(found).toEqual([door]);
    await a.close();
    await b.close();
  });

  test("a hearth's pot starts empty each week", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.UTC(2026, 10, 19, 12) };
    const hearth = hearthCellFrom(HERE);
    const a = session(beacon, "alex", () => clock.now);
    await a.enter(hearth);
    await fillPot(beacon, a.location!.hearth!, hearth, [createWallet(), createWallet()], 3);
    await a.enter(hearth);
    expect(hearthIsLit(a.location!.hearth!)).toBe(true);
    clock.now += WEEK;
    await a.enter(hearth);
    expect(stageOf(a.location!.hearth!)).toBe("cold");
    await a.close();
  });
});

describe("the postcard wall", () => {
  test("a player pins one postcard in plain words, which others read, newest first", async () => {
    const beacon = new FakeBeacon();
    const wall = wallCellFrom(HERE);
    const a = session(beacon, "alex");
    const b = session(beacon, "bo");
    await a.enter(wall);
    expect(a.location?.wall?.type).toBe(WALL_TYPE);
    expect(a.location?.wall?.policy.ops.take).toBeUndefined(); // no DM followed: nobody takes cards down
    expect(a.postcards()).toEqual([]);
    expect(await a.write("  \u001b[2J ")).toBe("empty");
    expect(await a.write("x".repeat(121))).toBe("tooLong");
    const card = await a.write("A \u001b[31mfine\u001b[0m view,\nfrom the bench.");
    expect(card).toMatchObject({ text: "A fine view, from the bench.", from: "alex", by: a.did });
    expect(await a.write("again")).toBe("already");
    await b.enter(wall);
    expect(b.postcards().map((c) => c.text)).toEqual(["A fine view, from the bench."]);
    expect(await b.write("Was here.")).toMatchObject({ from: "bo" });
    expect(b.postcards().map((c) => c.from)).toEqual(["bo", "alex"]);
    expect(await session(beacon).write("hello")).toBe("noWall");
    await a.close();
    await b.close();
  });

  test("on a host that follows a DM, only the DM may take a card down", async () => {
    const beacon = new FakeBeacon();
    const wall = wallCellFrom(HERE);
    const dm = createWallet();
    const a = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => "alex",
      dm: { did: dm.account.did, boardCell: HERE },
    });
    await a.enter(wall);
    const card = await a.write("Something unkind.");
    if (typeof card === "string") throw new Error(card);
    const id = a.location!.wall!.id;
    const other = await beacon.sendOp("", createWallet(), id, "take", { item: card.unique });
    expect(other.ok).toBe(false);
    expect((await beacon.sendOp("", dm, id, "take", { item: card.unique })).ok).toBe(true);
    await a.enter(wall);
    expect(a.postcards()).toEqual([]);
    await a.close();
  });
});

describe("beacons", () => {
  test("a look a minute old never brings back the player's own beacon after it is put out", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.now() };
    const shared = new WorldReader(beacon, [SERVER], { now: () => Date.now() });
    const mk = (name: string) =>
      new PlayerSession({
        client: beacon,
        servers: [SERVER],
        wallet: createWallet(),
        displayName: () => name,
        world: shared,
        now: () => clock.now,
      });
    const a = mk("alex");
    const b = mk("bo");
    let far = HERE;
    for (let i = 0; i < 20; i++) far = step(far, "north");
    await a.enter(far);
    await a.lightBeacon();
    await b.enter(HERE); // the shared look now holds alex's beacon, for a minute
    expect(b.currentView?.beacons).toHaveLength(1);
    await a.putOutBeacon();
    clock.now += 2 * 60_000; // alex looks again; the shared look is still the old one
    await a.enter(HERE);
    expect(a.currentView?.beacons).toEqual([]);
    expect(a.ownBeacon).toBeUndefined();
    await a.close();
    await b.close();
  });

  test("a beacon lit by one player is seen by another from beyond the map, and goes out", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.now() };
    let far = HERE;
    for (let i = 0; i < 20; i++) far = step(far, "north");
    const a = session(beacon, "alex");
    const b = session(beacon, "bo", () => clock.now);
    await a.enter(far);
    await b.enter(HERE);
    const told: string[] = [];
    b.on((e) => e.type === "beacon" && told.push(`${e.scout.name}@${e.cell}`));
    expect(await a.lightBeacon()).toMatchObject({ cell: far });
    expect(a.ownBeacon?.id).toBe(beaconUnique(a.did));
    const scout = beacon.scouts.get(beaconUnique(a.did));
    expect(scout?.movement).toMatchObject({ speedKmh: 0 });
    expect(scout?.movement.destination).toBeUndefined();
    expect(Date.parse(scout!.expiresAt) - Date.now()).toBeGreaterThan((BEACON_TTL_SEC - 5) * 1000);
    // bo looks again after a while, and is told once, however often he looks
    clock.now += 2 * 60_000;
    await b.enter(step(HERE, "east"));
    clock.now += 2 * 60_000;
    await b.enter(HERE);
    expect(told).toEqual([`alex@${far}`]);
    expect(b.currentView?.beacons.map((s) => s.id)).toEqual([beaconUnique(a.did)]);
    // a beacon is not company: it does not stand in the view as a player
    expect([...b.currentView!.players.values()].flat().some((s) => s.id === scout?.id)).toBe(false);
    // put out: gone from the server, and from bo's map when the server says so
    expect(await a.putOutBeacon()).toBe(true);
    expect(beacon.scouts.has(beaconUnique(a.did))).toBe(false);
    for (const l of beacon.mapListeners)
      l({ kind: "scoutGone", id: beaconUnique(a.did), cell: far });
    expect(b.currentView?.beacons).toEqual([]);
    expect(await a.putOutBeacon()).toBe(false);
    await a.close();
    await b.close();
  });

  test("a beacon first seen in the view is still listed after walking off the map", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: Date.now() };
    const near = step(step(HERE, "north"), "north");
    const a = session(beacon, "alex");
    const b = session(beacon, "bo", () => clock.now);
    await a.enter(near);
    await b.enter(HERE);
    expect(await a.lightBeacon()).toMatchObject({ cell: near });
    clock.now += 2 * 60_000;
    await b.enter(HERE); // the view sees it, close by
    expect(b.currentView?.beacons.map((s) => s.id)).toEqual([beaconUnique(a.did)]);
    // bo walks south, off the map's edge from it, inside the same search area and a moment later
    let away = HERE;
    for (let i = 0; i < 8; i++) {
      away = step(away, "south");
      clock.now += 5_000;
      await b.move("s");
    }
    expect(b.location?.cell).toBe(away);
    expect(b.currentView?.beacons.map((s) => s.id)).toEqual([beaconUnique(a.did)]);
    await a.close();
    await b.close();
  });
});
