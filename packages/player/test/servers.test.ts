import { describe, expect, test } from "bun:test";
import { createWallet } from "@beaconsgg/identity";
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import { cellOf, objectsIn, step } from "@elsewhere/game";
import type { ServerRef } from "../src/beacon.js";
import { connectEach } from "../src/client.js";
import {
  accessLabel,
  canWriteTo,
  coveringServer,
  serverOf,
  useFromLists,
  useOf,
} from "../src/servers.js";
import { PlayerSession } from "../src/session.js";
import { playerScoutUnique, scoutCell } from "../src/presence.js";
import { FakeBeacon, FakeFederation, SERVER } from "./fake-beacon.js";
import { bareCellFrom, fireAt } from "./helpers.js";

const EVERETT = { lat: 47.979, lng: -122.2021 };
const HERE = cellOf(EVERETT);
/** The world server: everywhere, open. */
const WORLD: ServerRef = { origin: "http://world", host: "world" };
/** A realm covering Everett's corner of the map more closely, with a members list. */
const REALM: ServerRef = {
  origin: "http://realm",
  host: "realm",
  name: "The Realm",
  coverage: [HERE.slice(0, 4)],
  accessLevel: "request",
  enforcesAccess: true,
};
/** A server that admits another game only. */
const OTHER: ServerRef = { origin: "http://other", host: "other", admits: false };

const session = (client: FakeFederation, servers: ServerRef[], name = "alex") =>
  new PlayerSession({ client, servers, wallet: createWallet(), displayName: () => name });

describe("routing", () => {
  test("a room's ops go to the server that minted its id; a new room to the closest coverage", () => {
    expect(serverOf([WORLD, REALM], "01ABC@realm")?.host).toBe("realm");
    expect(serverOf([WORLD, REALM], "01ABC@elsewhere")).toBeUndefined();
    expect(coveringServer([WORLD, REALM], HERE)?.host).toBe("realm");
    expect(coveringServer([WORLD, REALM], "u4pruyd")?.host).toBe("world"); // outside the realm
    expect(coveringServer([REALM], "u4pruyd")).toBeUndefined();
    expect(coveringServer([WORLD, { ...WORLD, host: "world2" }], HERE)?.host).toBe("world"); // a tie: the earlier
  });

  test("a server's use: the host's lists set it, the player's choice overrides a switch, absent is both", () => {
    expect(useOf()).toEqual({ rooms: true, seen: true });
    expect(useOf({ rooms: false, seen: true }, { seen: false })).toEqual({
      rooms: false,
      seen: false,
    });
    expect(useOf({ rooms: false }, {})).toEqual({ rooms: false, seen: true });
    const both = [WORLD, REALM];
    expect(useFromLists(both, undefined, undefined)).toEqual({
      "http://world": { rooms: true, seen: true },
      "http://realm": { rooms: true, seen: true },
    });
    expect(useFromLists(both, ["http://world"], undefined)["http://realm"]).toEqual({
      rooms: false,
      seen: true,
    });
    // a list that names a stranger is a mistake, not an empty choice
    expect(() => useFromLists(both, ["http://elsewhere"], undefined)).toThrow("http://elsewhere");
  });

  test("a switch the host locks is its default whatever the player chose", () => {
    const host = useFromLists([WORLD], undefined, ["http://world"], ["seen"])["http://world"];
    expect(host).toEqual({ rooms: true, seen: true, locked: ["seen"] });
    // the player turns both off: rooms goes, seen is kept
    expect(useOf(host, { rooms: false, seen: false })).toEqual({
      rooms: false,
      seen: true,
      locked: ["seen"],
    });
    // the host keeps seen off, and the player cannot turn it on
    const unseen = useFromLists([WORLD], undefined, [], ["seen"])["http://world"];
    expect(useOf(unseen, { seen: true }).seen).toBe(false);
  });

  test("writes need the game admitted and, on a members-only server, membership", () => {
    expect(canWriteTo(WORLD, undefined)).toBe(true);
    expect(canWriteTo(OTHER, undefined)).toBe(false);
    expect(canWriteTo(REALM, undefined)).toBe(true); // unknown: the server judges
    expect(canWriteTo(REALM, "member")).toBe(true);
    expect(canWriteTo(REALM, "pending")).toBe(false);
    expect(accessLabel(REALM, "pending")).toBe("asked to join");
    expect(accessLabel(REALM, undefined)).toBe("members only");
    expect(accessLabel(WORLD, undefined)).toBe("open");
  });
});

describe("two servers over one map", () => {
  test("rooms from either server show, ops go to each room's own server, presence reaches both", async () => {
    const world = new FakeBeacon(WORLD);
    const realm = new FakeBeacon({ ...REALM, accessLevel: "open", enforcesAccess: false });
    const client = new FakeFederation([world, realm]);
    const cell = bareCellFrom(HERE);
    const north = step(cell, "north");
    // alex plays on the world server alone and explores first: the rooms land on the world server
    const alex = session(client, [WORLD]);
    await alex.enter(cell);
    await alex.move("north");
    expect(world.rooms.size).toBe(2);
    expect(realm.rooms.size).toBe(0);
    await alex.drop((await alex.inventory())[0]!.unique);
    const placedByAlex = world.rooms.size; // the two cells and alex's pack
    // bo trusts the realm first, then the world: the cells are found on the world server, not
    // placed again, and a thing lying there is taken into a pack on the realm (the closest cover)
    const bo = session(client, [REALM, WORLD], "bo");
    await bo.enter(cell);
    await bo.enter(north);
    expect(world.rooms.size).toBe(placedByAlex);
    expect(bo.location?.room.id.endsWith("@world")).toBe(true);
    const lantern = await bo.take("lantern");
    expect(lantern).not.toBeNull();
    expect([...realm.rooms.keys()]).toEqual([expect.stringMatching(/@realm$/)]);
    const there = objectsIn<OpaqueItem>(world.rooms.get(bo.location!.room.id)!);
    expect(there.some((i) => i.unique === lantern!.unique)).toBe(false);
    // and dropped again somewhere new, the room goes to the realm, bo's closest cover
    await bo.move("north");
    expect(bo.location?.room.id.endsWith("@realm")).toBe(true);
    await bo.drop(lantern!.unique);
    expect(objectsIn(realm.rooms.get(bo.location!.room.id)!)).toHaveLength(1);
    // bo's scout stands on both servers; alex, reading the world alone, still sees bo
    const scout = playerScoutUnique(bo.did);
    expect(world.scouts.has(scout)).toBe(true);
    expect(realm.scouts.has(scout)).toBe(true);
    // cy reads both: bo leaving one server's ground is not bo leaving, until both say so
    // (bo's scout stands where its last report said: a run of steps is one report)
    const cy = session(client, [WORLD, REALM], "cy");
    const at = scoutCell(world.scouts.get(scout)!);
    await cy.enter(at);
    const sees = () => cy.whoIsHere().some((x) => x.id === scout);
    expect(sees()).toBe(true);
    realm.map({ kind: "scoutGone", cell: at, id: scout });
    expect(sees()).toBe(true);
    world.map({ kind: "scoutGone", cell: at, id: scout });
    expect(sees()).toBe(false);
    await cy.close();
    await bo.close();
    expect(world.scouts.has(scout)).toBe(false);
    expect(realm.scouts.has(scout)).toBe(false);
    await alex.close();
  });

  test("rooms off: no new room goes there, though its rooms are read and acted on; seen off: no scout there", async () => {
    const world = new FakeBeacon(WORLD);
    const realm = new FakeBeacon({ ...REALM, accessLevel: "open", enforcesAccess: false });
    const client = new FakeFederation([world, realm]);
    const cell = bareCellFrom(HERE);
    // alex plays on the realm alone and leaves a lantern there
    const alex = session(client, [REALM]);
    await alex.enter(cell);
    await alex.drop((await alex.inventory())[0]!.unique);
    expect(realm.rooms.size).toBe(2); // the cell and alex's pack
    // bo lists the realm first, the closer cover, but only reads it: no rooms, not seen
    const bo = new PlayerSession({
      client,
      servers: [REALM, WORLD],
      wallet: createWallet(),
      displayName: () => "bo",
      use: (s) => (s.origin === REALM.origin ? { rooms: false, seen: false } : useOf()),
    });
    await bo.enter(cell);
    // the realm's room for the cell is the one bo stands in, and the lantern there is taken
    expect(bo.location?.room.id.endsWith("@realm")).toBe(true);
    const lantern = await bo.take("lantern");
    expect(lantern).not.toBeNull();
    // bo's pack went to the world server, not the closer realm
    expect(realm.rooms.size).toBe(2);
    expect([...world.rooms.keys()]).toEqual([expect.stringMatching(/@world$/)]);
    expect((await bo.inventory()).some((i) => i.unique === lantern!.unique)).toBe(true);
    // and a new cell's room goes to the world too
    await bo.move("north");
    expect(bo.location?.room.id.endsWith("@world")).toBe(true);
    // bo's scout stands on the world server alone
    const scout = playerScoutUnique(bo.did);
    expect(world.scouts.has(scout)).toBe(true);
    expect(realm.scouts.has(scout)).toBe(false);
    await bo.close();
    await alex.close();
  });

  test("a members-only server takes nothing until the player is let in, and the standing says so", async () => {
    const world = new FakeBeacon(WORLD);
    const realm = new FakeBeacon(REALM);
    const client = new FakeFederation([world, realm]);
    const cell = bareCellFrom(HERE);
    const s = session(client, [REALM, WORLD]);
    await s.enter(cell);
    // not a member: the cell room went to the world server, and the scout to it alone
    expect(s.location?.room.id.endsWith("@world")).toBe(true);
    expect(realm.scouts.size).toBe(0);
    let standings = await s.standings();
    expect(standings.map((st) => [st.server.host, st.access, st.playable])).toEqual([
      ["realm", "none", false],
      ["world", undefined, true],
    ]);
    expect(await s.requestAccess(REALM.origin, "it is alex")).toBe("pending");
    expect((await s.standings())[0]?.playable).toBe(false);
    // the operator lets alex in: the standing says so, the scout moves there at once, and
    // the next new room goes to the realm
    realm.members.set(s.did, "member");
    standings = await s.standings();
    expect(standings[0]?.playable).toBe(true);
    expect(realm.scouts.size).toBe(1);
    await s.move("north");
    expect(s.location?.room.id.endsWith("@realm")).toBe(true);
    await s.close();
  });

  test("a server that does not host the game is read, never written", async () => {
    const world = new FakeBeacon(WORLD);
    const other = new FakeBeacon(OTHER);
    const client = new FakeFederation([other, world]);
    const cell = bareCellFrom(HERE);
    const s = session(client, [OTHER, WORLD]);
    await s.enter(cell);
    expect(s.location?.room.id.endsWith("@world")).toBe(true);
    expect(other.calls.some((c) => c.startsWith("place:"))).toBe(false);
    expect(other.calls.some((c) => c.startsWith("discover:"))).toBe(true);
    await s.close();
  });

  test("nowhere to place: none of the player's servers covers the cell", async () => {
    const realm = new FakeBeacon(REALM);
    realm.members.set("x", "member");
    const client = new FakeFederation([realm]);
    const s = session(client, [{ ...REALM, accessLevel: "open", enforcesAccess: false }]);
    await expect(s.enter("u4pruyd")).rejects.toMatchObject({ code: "uncovered" });
    await s.close();
  });
});

describe("warming hands", () => {
  test("a reaction on the fire's kindling, once, and the fire's warmth afterward", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: 1_800_000_000_000 };
    beacon.now = () => clock.now;
    const cell = bareCellFrom(HERE);
    const fire = fireAt(beacon, cell, 2, clock.now);
    const s = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => "alex",
      now: () => clock.now,
    });
    await s.enter(step(cell, "north"));
    expect(await s.warm()).toBe("noFire");
    await s.enter(cell);
    // someone from Watchfire warmed theirs already
    await beacon.sendOp("", createWallet(), fire.id, "react", {
      target: "0KINDLING00000000000000000",
      kind: "warm",
    });
    expect(await s.warm()).toEqual({ others: 1 });
    expect(await s.warm()).toBe("already");
    const reactions = beacon.rooms.get(fire.id)!.state.reactions as { by: string }[];
    expect(reactions.map((r) => r.by)).toContain(s.did);
    // the one op ever sent to the fire is the reaction
    expect(beacon.calls.filter((c) => c.startsWith("op:"))).toEqual(["op:react", "op:react"]);
    clock.now += 2 * 3_600_000;
    expect(await s.warm()).toBe("out");
    await s.close();
  });
});

describe("connecting a list of servers", () => {
  /** A client whose servers answer at their own origin, but `alias` answers as `world`. */
  const asked: string[] = [];
  const client = {
    addServer: (address: string) => {
      asked.push(address);
      if (address.includes("down")) return Promise.reject(new Error("no answer"));
      const origin = new URL(address.replace("alias", "world")).origin;
      return Promise.resolve({
        origin,
        verified: true,
        descriptor: {
          host: new URL(origin).host,
          coverage: [""],
          accessLevel: "open",
          capabilities: [],
        },
      });
    },
  } as never;

  test("each server comes once, the first place it is named winning", async () => {
    const { servers, failed } = await connectEach(
      client,
      [
        "https://host.example/",
        "https://mine.example",
        "mine.example",
        "https://alias.example",
        "https://down.example",
        "https://down.example/",
      ],
      ["https://host.example"],
    );
    expect(servers.map((s) => s.origin)).toEqual(["https://mine.example", "https://world.example"]);
    expect(failed.map((f) => f.address)).toEqual(["https://down.example"]);
    // the host's own and the second spellings were never asked
    expect(asked).toEqual([
      "https://mine.example",
      "https://alias.example",
      "https://down.example",
    ]);
  });

  test("a server answering under another's name is passed over", async () => {
    const { servers } = await connectEach(client, [
      "https://world.example",
      "https://alias.example",
    ]);
    expect(servers.map((s) => s.origin)).toEqual(["https://world.example"]);
  });
});
