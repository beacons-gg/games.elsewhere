import { describe, expect, test } from "bun:test";
import { createWallet } from "@beaconsgg/identity";
import { cellCenter, cellOf, step } from "@elsewhere/game";
import { PlayerSession } from "@elsewhere/player";
import { mintObject } from "@elsewhere/player";
import { hintFor } from "../src/hints.js";
import { FakeBeacon, SERVER } from "../../player/test/fake-beacon.js";
import { aKeyAt, doorCellFrom } from "../../player/test/helpers.js";

/** The line a hint shows. */
const hintText = (...args: Parameters<typeof hintFor>) => hintFor(...args).text;

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });

function session(beacon: FakeBeacon) {
  return new PlayerSession({
    client: beacon,
    servers: [SERVER],
    wallet: createWallet(),
    displayName: () => undefined,
  });
}

describe("hints", () => {
  test("the peddler here, and something to spare: trade it; a thing lying here comes first", async () => {
    const bare = session(new FakeBeacon());
    await bare.enter(HERE);
    const here = bare.location;
    if (!here) throw new Error("not arrived");
    const empty = { ...here, room: { ...here.room, state: { contents: [] } } };
    const lantern = mintObject(createWallet(), "0LANTERN00000000000000000A", "lantern", HERE);
    const key = aKeyAt(HERE);
    expect(hintText(empty, [lantern], bare.currentView, bare.did, true)).toBe(
      "The peddler is here. Try: trade lantern",
    );
    // a key is for a door, not for trading; nothing to spare means no hint
    expect(hintText(empty, [key], bare.currentView, bare.did, true)).not.toContain("trade");
    expect(hintText(empty, [], bare.currentView, bare.did, true)).not.toContain("trade");
    const stone = mintObject(createWallet(), "0STONE000000000000000000A0", "stone", HERE);
    const littered = { ...here, room: { ...here.room, state: { contents: [stone] } } };
    expect(hintText(littered, [lantern], bare.currentView, bare.did, true)).toContain("take stone");
    // the command it suggests, for Tab to type, without the name after it
    expect(hintFor(littered, [lantern], bare.currentView, bare.did, true).command).toBe(
      "take stone",
    );
    await bare.close();
  });

  test("a line left behind: the way back to it, and a tug on it before anything else", async () => {
    const bare = session(new FakeBeacon());
    await bare.enter(HERE);
    const here = bare.location;
    if (!here) throw new Error("not arrived");
    const empty = { ...here, room: { ...here.room, state: { contents: [] } } };
    const args = [empty, [], bare.currentView, bare.did, false, false, false] as const;
    const away = { away: "3 blocks north, then a block west", ready: false };
    // said after anything nearer to hand
    expect(hintText(...args, away)).toBe(
      "Your line is out 3 blocks north, then a block west, marked ~ on the map.",
    );
    expect(hintText(...args, { ...away, ready: true })).toBe(
      "Something tugs your line, 3 blocks north, then a block west. Go back to it and: fish",
    );
    await bare.close();
  });

  test("a bare cell says walk; a place in view says go there", async () => {
    const bare = session(new FakeBeacon());
    await bare.enter(HERE);
    const here = bare.location;
    if (!here) throw new Error("not arrived");
    const empty = { ...here, room: { ...here.room, state: { contents: [] } } };
    expect(hintText(empty, [], bare.currentView, bare.did)).toContain("Walk with n s e w");
    await bare.close();

    // places are read once per area, so they must be there before the first look
    const beacon = new FakeBeacon();
    const north = step(HERE, "north");
    beacon.addPlace(north.slice(0, 6), {
      unique: "01Q",
      name: "Jetty Island Landing",
      point: cellCenter(north),
    });
    const s = session(beacon);
    await s.enter(HERE);
    const there = s.location;
    if (!there) throw new Error("not arrived");
    const quiet = { ...there, room: { ...there.room, state: { contents: [] } } };
    expect(hintText(quiet, [], s.currentView, s.did)).toBe(
      "Try walking to Jetty Island Landing, a block north.",
    );
    await s.close();
  });

  test("objects here, then the door's three states", async () => {
    const beacon = new FakeBeacon();
    const door = doorCellFrom(HERE);
    const s = session(beacon);
    await s.enter(door);
    const here = s.location;
    if (!here?.door) throw new Error("no door");
    const did = s.did;
    const bare = { ...here, room: { ...here.room, state: { contents: [] } } };
    expect(hintText(bare, [], s.currentView, did)).toContain("wants an iron key");
    expect(hintText(bare, [aKeyAt(door)], s.currentView, did)).toBe("You have a key. Try: unlock");
    const keyHere = { ...bare, room: { ...bare.room, state: { contents: [aKeyAt(door)] } } };
    expect(hintText(keyHere, [], s.currentView, did)).toBe("A key, and a door. Try: take key");
    const stone = mintObject(createWallet(), "0STONE000000000000000000A0", "stone", door);
    const noDoor = { ...here, door: null, room: { ...here.room, state: { contents: [stone] } } };
    expect(hintText(noDoor, [], s.currentView, did)).toBe(
      "Something is lying here. Try: take stone (a smooth stone)",
    );
    const opened = (rewards: unknown[], granted: Record<string, { rewards: string[] }>) => ({
      ...bare,
      door: { ...here.door!, state: { contents: [aKeyAt(door)], rewards, granted } },
    });
    expect(hintText(opened([{}], {}), [], s.currentView, did)).toBe("The door is open. Try: open");
    expect(hintText(opened([], {}), [], s.currentView, did)).not.toContain("Try: open");
    expect(
      hintText(opened([{}], { [did]: { rewards: ["x"] } }), [], s.currentView, did),
    ).not.toContain("Try: open");
    // from a block away, with and without a key in the pack
    const away = { ...bare, cell: step(door, "south"), door: null };
    expect(hintText(away, [], s.currentView, did)).toBe(
      "Someone found a door a block north. Doors want keys.",
    );
    expect(hintText(away, [aKeyAt(door)], s.currentView, did)).toBe(
      "You have a key, and a door lies a block north.",
    );
    await s.close();
  });
});
