/**
 * The screen, rendered by OpenTUI's test renderer against a fake Beacon: what a player sees after
 * arriving, naming themselves, walking with the arrow keys and asking who is here.
 */
import { describe, expect, test } from "bun:test";

import { testRender } from "@opentui/react/test-utils";
import { Arriving } from "../src/ui/Arriving.js";
import { createWallet } from "@beaconsgg/identity";
import {
  cellCenter,
  cellOf,
  dishName,
  npcScoutConfig,
  npcUnique,
  step,
  type Recipe,
  emptyTally,
  type Tally,
  weekOf,
  prizeSoupUnique,
  prizeSpec,
  winnersSpec,
  winUnique,
} from "@elsewhere/game";
import {
  ensureRoom,
  mintWin,
  beaconUnique,
  PlayerSession,
  cellRoomSpec,
  doorRoomSpec,
  featureRoomSpec,
  mintObject,
  placeDeterministic,
  playerScoutUnique,
  useOf,
  type Here,
  type ServerRef,
  type UseChoice,
} from "@elsewhere/player";
import { signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import { DungeonMaster } from "../../../apps/dm/src/dm.js";
import { FakeBeacon, SERVER } from "../../player/test/fake-beacon.js";
import {
  aKeyAt,
  aThingAt,
  doorCellFrom,
  fireAt,
  hearthCellFrom,
  shoreCellFrom,
  wallCellFrom,
} from "../../player/test/helpers.js";
import { App } from "../src/ui/App.js";
import { moved, orderOf, ordered } from "../src/order.js";
import { crossingText, startText, whereText } from "../src/place.js";
import { pictureSize } from "../src/ui/Scene.js";

const EVERETT = { lat: 47.979, lng: -122.2021 };
const HERE = cellOf(EVERETT);

/** The clock the characters' tests share with their DM. */
const DM_NOW = Date.UTC(2026, 10, 17, 20);

function player(
  beacon: FakeBeacon,
  name?: string,
  dmDid?: string,
  tally?: Tally,
  use?: (server: ServerRef) => ReturnType<typeof useOf>,
) {
  return new PlayerSession({
    ...(tally ? { tally } : {}),
    ...(use ? { use } : {}),
    client: beacon,
    servers: [SERVER],
    ...(dmDid ? { now: () => DM_NOW } : {}),
    wallet: createWallet(),
    displayName: () => name,
    ...(dmDid ? { dm: { did: dmDid, boardCell: HERE } } : {}),
  });
}

async function screen(
  beacon = new FakeBeacon(),
  start = HERE,
  dmDid?: string,
  tally = emptyTally(),
  arrivalMs = 0,
  locked: readonly ("rooms" | "seen")[] = [],
  history: readonly string[] = [],
  /** What the world holds for this player before they arrive. */
  prepare?: (session: PlayerSession) => Promise<void>,
) {
  beacon.geocodes.set(HERE.slice(0, 4), { city: "Everett", neighborhood: "Port Gardner" });
  beacon.addPlace(HERE.slice(0, 6), {
    unique: "01N",
    name: "Jetty Island Landing",
    point: cellCenter(step(HERE, "north")),
  });
  // the host's defaults, with what it locks, under the player's choices
  const hostUse = locked.length ? { locked } : undefined;
  const session = player(beacon, undefined, dmDid, tally, (srv) =>
    useOf(srv.origin === SERVER.origin ? hostUse : undefined, choices[srv.origin]),
  );
  await prepare?.(session);
  const renames: (string | null)[] = [];
  const hintToggles: boolean[] = [];
  const pictures: string[] = [];
  const recipesKept: Recipe[] = [];
  const tallyKept: Tally[] = [];
  const serverLists: string[][] = [];
  /** The player's own list and their saved order, as the play composition keeps them. */
  let ownList: string[] = [];
  let serverOrder: readonly string[] = [];
  /** The choices made, and the record as the play composition would keep it. */
  const serverUses: [string, UseChoice][] = [];
  const choices: Record<string, UseChoice> = {};
  let quit = false;
  const historySaves: (readonly string[])[] = [];
  const setup = await testRender(
    <App
      session={session}
      startCell={start}
      displayName={null}
      units="km"
      hints
      picture="color"
      recipes={[]}
      history={history}
      onHistory={(h) => {
        historySaves.push(h);
      }}
      size={{ cols: 100, rows: 32 }}
      onRename={async (n) => {
        renames.push(n);
      }}
      onUnits={async () => {}}
      onHints={async (h) => {
        hintToggles.push(h);
      }}
      onPicture={async (p) => {
        pictures.push(p);
      }}
      onRecipes={async (r) => {
        recipesKept.splice(0, recipesKept.length, ...r);
      }}
      onTally={async (d) => {
        tallyKept.push(d);
      }}
      onRevealPhrase={async () => "legal winner thank year"}
      hostServers={[SERVER.origin]}
      ownServers={[]}
      unreachable={[]}
      onServerUse={async (origin, choice) => {
        if (origin === SERVER.origin && locked.some((w) => choice[w] !== undefined))
          return "locked";
        serverUses.push([origin, choice]);
        choices[origin] = { ...choices[origin], ...choice };
        await session.useServers([SERVER]); // as the play composition re-enters
      }}
      onServerMove={async (origin, dir) => {
        // as the play composition does, over the shared rules
        const live = new Set(session.serverList.map((x) => x.origin));
        const next = moved(orderOf([SERVER.origin], ownList, serverOrder), live, origin, dir);
        if (typeof next === "string") return next;
        serverOrder = next;
        await session.useServers(ordered(session.serverList, next));
        return session.serverList.map((x) => x.origin);
      }}
      onServers={async (own) => {
        serverLists.push([...own]);
        ownList = [...own];
        // as the play composition does: those that answer, in the player's order
        const answered = own
          .filter((a) => !a.includes("down"))
          .map((a): ServerRef => ({ origin: a, host: new URL(a).host }));
        const order = orderOf([SERVER.origin], own, serverOrder);
        await session.useServers(ordered([SERVER, ...answered], order));
        return own
          .filter((a) => a.includes("down"))
          .map((address) => ({ address, reason: "no answer" }));
      }}
      directory={async () => [
        {
          origin: "https://known.example",
          host: "known",
          name: "The Known Realm",
          coverage: ["c2"],
          accessLevel: "request",
          online: true,
        },
        {
          origin: SERVER.origin,
          host: SERVER.host,
          name: "fake",
          coverage: [],
          accessLevel: "open",
          online: true,
        },
      ]}
      arrivalMs={arrivalMs}
      onQuit={() => void (quit = true)}
    />,
    { width: 100, height: 32 },
  );
  // testRender turns the act() environment on. The screen's updates come from the session's
  // own async events, which no test can wrap in act(), so turn it off for the run.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  /**
   * Like waitForFrame, but yielding to timers between passes: an update that comes from a server
   * push (not from a key) is scheduled by React on a timer, which frame passes alone never reach.
   */
  const settle = async (pred: (frame: string) => boolean): Promise<string> => {
    for (let i = 0; i < 40; i++) {
      await setup.flush();
      const frame = setup.captureCharFrame();
      if (pred(frame)) return frame;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`frame never matched; last:\n${setup.captureCharFrame()}`);
  };
  return {
    ...setup,
    session,
    renames,
    hintToggles,
    pictures,
    recipesKept,
    tallyKept,
    serverLists,
    serverUses,
    historySaves,
    settle,
    isQuit: () => quit,
  };
}

describe("App", () => {
  test("while arriving: the start cell's picture, the name of the game, and the line", async () => {
    const setup = await testRender(
      <Arriving cell={HERE} style="color" picture={{ width: 40, rows: 8 }} now={Date.now()} />,
      { width: 100, height: 32 },
    );
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false }); // its steps tick on a timer
    const frame = await setup.waitForFrame((f) => f.includes("Arriving"));
    expect(frame).toContain("▀"); // the picture
    expect(frame).toContain("A co-op text adventure");
    await setup.dispose();
  });

  test("the arrival screen stays its while, with the prompt live under it", async () => {
    const s = await screen(new FakeBeacon(), HERE, undefined, emptyTally(), 400);
    const first = await s.settle((f) => f.includes("Elsewhere. Walk with"));
    expect(first).toContain("Arriving");
    expect(first).not.toContain("Exits");
    await s.settle((f) => f.includes("Exits"));
    await s.session.close();
    await s.dispose();
  });

  test("arrives, shows the scene, the map and the prompt", async () => {
    const s = await screen();
    const frame = await s.waitForFrame((f) => f.includes("Exits"));
    expect(frame).toContain("Elsewhere. Walk with");
    await s.settle((f) => f.includes("You are elsewhere: Everett."));
    expect(frame).toContain("Nobody else is here");
    expect(frame).toContain("You are the first to come this way");
    // the player at the center of the 9x9 map pane: four cells, then @
    expect(frame).toMatch(/│(?:. ){7}@ /);
    expect(frame).toContain("a stranger ·");
    expect(frame).toContain("Port Gardner, Everett (fake)");
    expect(frame).toContain("Exits: north (Jetty Island Landing), east, south, west.");
    expect(frame).toContain("Nearby: Jetty Island Landing, a block north.");
    expect(frame).toContain("◆");
    // the picture fills the scene pane: 100 columns, less the map and the padding
    const pictureLine = frame.split("\n").find((l) => l.includes("▀"));
    expect(pictureLine?.replace(/[^▀]/g, "").length).toBe(100 - 32 - 2);
    expect(frame).toContain("a step is 153 m north and 102 m east");
    await s.mockInput.typeText("where");
    s.mockInput.pressEnter();
    await s.settle(
      (f) => f.includes("You are elsewhere: Port Gardner, Everett.") && f.includes("° N"),
    );
    await s.session.close();
    await s.dispose();
  });

  test("objects: the starter, take, look, inventory, drop", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon);
    await s.settle((f) => f.includes("a brass lantern in your pack"));
    // leave a stone here through the server, as another player would
    const here = s.session.location;
    if (!here) throw new Error("not arrived");
    await beacon.sendOp("", createWallet(), here.room.id, "add", {
      item: mintObject(createWallet(), "0STONE000000000000000000A0", "stone", HERE),
    });
    const left = await s.settle((f) => f.includes("You see a smooth stone."));
    expect(left).toContain("a smooth stone is left here.");

    await s.mockInput.typeText("take stone");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You take a smooth stone."));
    await s.settle((f) => !f.includes("You see a smooth stone."));
    expect(s.captureCharFrame()).not.toContain("Someone picks something up.");

    await s.mockInput.typeText("i");
    s.mockInput.pressEnter();
    const packScreen = await s.settle((f) => f.includes("YOUR PACK"));
    expect(packScreen).toContain("2 of 12 slots");
    expect(packScreen).toContain("▸ ⚲ a brass lantern");
    expect(packScreen).toContain("● a smooth stone new");
    expect(packScreen).not.toContain("a brass lantern new"); // in the pack before this session
    expect(packScreen).toContain("dented");
    // sorted by type, under a heading per group: the lantern a tool, the stone a keepsake
    const lines = packScreen.split("\n");
    const at = (text: string) => lines.findIndex((l) => l.includes(text));
    expect(at("Tools")).toBeLessThan(at("a brass lantern"));
    expect(at("a brass lantern")).toBeLessThan(at("Keepsakes"));
    expect(at("Keepsakes")).toBeLessThan(at("a smooth stone"));
    s.mockInput.pressKey("ARROW_DOWN");
    await s.settle((f) => f.includes("▸ ● a smooth stone") && f.includes("worn smooth"));
    // d drops the chosen row, and the pack screen says so itself
    s.mockInput.pressKey("d");
    const dropped = await s.settle((f) => f.includes("You leave a smooth stone here."));
    expect(dropped).toContain("1 of 12 slots");
    expect(dropped).toContain("▸ ⚲ a brass lantern");
    expect(dropped).not.toContain("● a smooth stone");
    s.mockInput.pressKey("d");
    await s.settle((f) => f.includes("You leave a brass lantern here."));
    expect(s.captureCharFrame()).toContain("Nothing but lint.");
    s.mockInput.pressKey("d");
    await s.settle((f) => f.includes("There is nothing to drop."));
    s.mockInput.pressKey("q");
    const back = await s.settle((f) => f.includes("Exits"));
    expect(back).toContain("You see a smooth stone, a brass lantern.");

    await s.mockInput.typeText("look stone");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("worn smooth by water"));

    await s.mockInput.typeText("take sword");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("There is no sword here."));
    await s.session.close();
    await s.dispose();
  });

  test("a postcard wall: write one, read them; a beacon lit here", async () => {
    const beacon = new FakeBeacon();
    const wall = wallCellFrom(HERE);
    const s = await screen(beacon, wall);
    await s.settle((f) => f.includes("A bare wall stands here, waiting for postcards."));
    await s.mockInput.typeText("read");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The wall is bare. Be the first: write <words>"));
    await s.mockInput.typeText("write Meet at the hearth.");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes('You pin a postcard on the wall: "Meet at the hearth."'));
    await s.settle((f) => f.includes("A wall stands here with 1 postcard pinned to it."));
    await s.mockInput.typeText("read");
    s.mockInput.pressEnter();
    const read = await s.settle((f) => f.includes('"Meet at the hearth." (unsigned,'));
    expect(read).toContain("The wall holds 1 postcard:");
    await s.mockInput.typeText("beacon");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You light a beacon here. It burns for an hour"));
    await s.settle((f) => f.includes("A beacon burns here, lit by you."));
    await s.mockInput.typeText("beacons");
    s.mockInput.pressEnter();
    await s.settle((f) => /Your beacon burns right here, for 5\d more minutes\./.test(f));
    await s.mockInput.typeText("beacon out");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You put your beacon out."));
    await s.session.close();
    await s.dispose();
  });

  test("a locked door: unlock with a key, then open", async () => {
    const beacon = new FakeBeacon();
    // walking from the start to a door cell takes too long on screen: start at the door
    const door = doorCellFrom(HERE);
    const s = await screen(beacon, door);
    await s.settle((f) => f.includes("An iron door stands here, locked."));
    await s.mockInput.typeText("look door");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The iron door is locked. It wants a key."));
    await s.mockInput.typeText("open");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The door is locked."));
    await s.mockInput.typeText("unlock");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You have no key."));
    const here = s.session.location;
    if (!here) throw new Error("not arrived");
    await beacon.sendOp("", createWallet(), here.room.id, "add", { item: aKeyAt(door) });
    const seen = await s.settle((f) => /You see .*an iron key\./.test(f));
    expect(seen).toContain("» A key, and a door. Try: take key");
    await s.mockInput.typeText("take key");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You take an iron key."));
    await s.mockInput.typeText("unlock");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The iron door swings open."));
    await s.settle((f) => f.includes("something waits inside"));
    await s.mockInput.typeText("open");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("Inside you find"));
    await s.mockInput.typeText("open");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You already took your share"));
    await s.session.close();
    await s.dispose();
  });

  test("the picture screen fills the terminal, and the scene shows what stands here", async () => {
    const beacon = new FakeBeacon();
    const hearth = hearthCellFrom(HERE);
    const s = await screen(beacon, hearth);
    await s.settle((f) => f.includes("A stone hearth stands here, cold."));
    await s.mockInput.typeText("picture");
    s.mockInput.pressEnter();
    const big = await s.settle((f) => f.includes("[any key] back"));
    const lines = big.split("\n").filter((l) => l.includes("▀"));
    expect(lines[0]?.replace(/[^▀]/g, "").length).toBe(100 - 4);
    expect(lines).toHaveLength(32 - 7); // every row of the picture fits above the name
    s.mockInput.pressKey("x");
    await s.settle((f) => f.includes("Exits"));
    await s.session.close();
    await s.dispose();
  });

  test("the picture scales with the terminal", () => {
    expect(pictureSize({ cols: 100, rows: 32 }, true)).toEqual({ width: 66, rows: 10 });
    expect(pictureSize({ cols: 100, rows: 32 }, false)).toEqual({ width: 98, rows: 10 });
    expect(pictureSize({ cols: 80, rows: 24 }, true)).toEqual({ width: 46, rows: 6 });
    expect(pictureSize({ cols: 30, rows: 10 }, true)).toEqual({ width: 20, rows: 4 });
    expect(pictureSize({ cols: 200, rows: 60 }, true)).toEqual({ width: 166, rows: 18 });
  });

  test("a whisper is sent to a player seen here, and one that arrives is said", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon);
    await s.settle((f) => f.includes("Exits"));
    const bo = player(beacon, "bo");
    const heard: string[] = [];
    bo.on((e) => e.type === "whisper" && heard.push(e.text));
    await bo.enter(HERE);
    beacon.map({ kind: "scout", cell: HERE, scout: beacon.scouts.get(playerScoutUnique(bo.did))! });
    await s.settle((f) => f.includes("bo arrives."));
    await s.mockInput.typeText("whisper nobody hello");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You have seen nobody by that name."));
    await s.mockInput.typeText("tell bo the key is north");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You whisper to bo: the key is north"));
    expect(heard).toEqual(["the key is north"]); // bo is in the world: it reached them live
    await bo.whisper(s.session.did, "on my way");
    await s.settle((f) => f.includes("bo whispers: on my way"));
    await bo.close();
    await s.session.close();
    await s.dispose();
  });

  test("the ticker: a player seen moving in view, once in a while, and a door come upon", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon);
    await s.settle((f) => f.includes("Exits"));
    const bo = player(beacon, "bo");
    const north = step(HERE, "north");
    await bo.enter(north);
    const scout = beacon.scouts.get(playerScoutUnique(bo.did))!;
    beacon.map({ kind: "scout", cell: north, scout });
    await s.settle((f) => f.includes("bo is seen a block north."));
    // a second step soon after is not a second line
    await bo.move("north");
    const further = beacon.scouts.get(playerScoutUnique(bo.did))!;
    beacon.map({ kind: "scout", cell: step(north, "north"), scout: further });
    await bo.move("east");
    beacon.map({
      kind: "scout",
      cell: step(step(north, "north"), "east"),
      scout: beacon.scouts.get(playerScoutUnique(bo.did))!,
    });
    await s.flush();
    const frame = s.captureCharFrame();
    expect(frame.split("bo is seen").length - 1).toBe(1);
    // a door placed in view is news (any cell in view will do for the summary's type)
    const door = step(HERE, "east");
    await placeDeterministic(
      beacon,
      SERVER,
      createWallet(),
      featureRoomSpec("door", door, weekOf(Date.now()), () => []),
    );
    await s.settle((f) => f.includes("An iron door has been come upon"));
    await bo.close();
    await s.session.close();
    await s.dispose();
  });

  test("a watchfire from the other game shows on the map and in the scene", async () => {
    const beacon = new FakeBeacon();
    const north = step(HERE, "north");
    fireAt(beacon, north, 4);
    const s = await screen(beacon);
    const frame = await s.settle((f) => f.includes("*"));
    expect(frame).toMatch(/│(?:. ){7}\* /);
    s.mockInput.pressKey("ARROW_UP");
    const there = await s.settle((f) => f.includes("A watchfire burns here with 4 logs on it"));
    expect(there).toContain("A pot would hang well over it.");
    // hands are warmed at it once; the scene counts the warmth
    await s.mockInput.typeText("warm");
    s.mockInput.pressEnter();
    const warmed = await s.settle((f) => f.includes("You warm your hands at the fire."));
    expect(warmed).toContain("One pair of hands has been warmed at it.");
    await s.mockInput.typeText("warm");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You have warmed your hands here already."));
    await s.session.close();
    await s.dispose();
  });

  test("the tally is kept as things are done, and the pack grows when a stitch pays for a slot", async () => {
    // ninety-nine cells already discovered: the hundredth earns the stitch that pays the first slot
    const s = await screen(new FakeBeacon(), HERE, undefined, { ...emptyTally(), discovered: 99 });
    await s.settle((f) => f.includes("Exits"));
    // arriving placed the start cell: a discovery, said as the pack growing
    await s.settle((f) => f.includes("Your pack has grown. It holds 13 things now."));
    expect(s.tallyKept.at(-1)).toMatchObject({ discovered: 100 });
    await s.mockInput.typeText("i");
    s.mockInput.pressEnter();
    const pack = await s.settle((f) => f.includes("YOUR PACK"));
    expect(pack).toContain("1 of 13 slots");
    expect(pack).toContain("1 stitch to the next slot");
    s.mockInput.pressKey("q");
    await s.settle((f) => f.includes("Exits"));
    await s.session.close();
    await s.dispose();
  });

  test("rooms and seen are turned per server, and the player's own keep their order", async () => {
    const s = await screen();
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("servers");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("SERVERS") && f.includes("✓ rooms ✓ seen"));
    // `s` on the host's row: the player is no longer seen there, and the row says so
    s.mockInput.pressKey("s");
    await s.settle((f) => f.includes("Players on http://fake no longer see you"));
    expect(s.serverUses.at(-1)).toEqual(["http://fake", { seen: false }]);
    // the chosen row's meaning follows, and with the only server unseen the screen warns
    await s.settle(
      (f) =>
        f.includes("✓ rooms · seen") &&
        f.includes("Players here do not see you.") &&
        f.includes("Seen is off on every server"),
    );
    s.mockInput.pressKey("r");
    await s.settle((f) => f.includes("New places you open are no longer saved on http://fake."));
    await s.settle(
      (f) =>
        f.includes("· rooms · seen") &&
        f.includes("New places you open are saved on another server.") &&
        f.includes("Rooms and seen are off on every server"),
    );
    s.mockInput.pressEscape();
    await s.settle((f) => f.includes("Exits"));
    // typed, and back on
    await s.mockInput.typeText("servers rooms fake on");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("New places you open may be saved on http://fake."));
    expect(s.serverUses.at(-1)).toEqual(["http://fake", { rooms: true }]);
    // two of the player's own, and the second moved above the first
    await s.mockInput.typeText("servers add known.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You now play on https://known.example as well."));
    await s.mockInput.typeText("servers add beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You now play on https://beacon.example as well."));
    await s.mockInput.typeText("servers up beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("https://beacon.example moves up."));
    expect(s.session.serverList.map((x) => x.origin)).toEqual([
      "http://fake",
      "https://beacon.example",
      "https://known.example",
    ]);
    // the player's own list is untouched by the order: the host's never joins it
    expect(s.serverLists.at(-1)).toEqual(["https://known.example", "https://beacon.example"]);
    // above the host's too, with what that means said
    await s.mockInput.typeText("servers up beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("https://beacon.example moves up. One of yours is above"));
    expect(s.session.serverList.map((x) => x.origin)).toEqual([
      "https://beacon.example",
      "http://fake",
      "https://known.example",
    ]);
    await s.mockInput.typeText("servers up beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("It is at the top already."));
    // the host's moves, and is still not the player's to remove
    await s.mockInput.typeText("servers up fake");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("http://fake moves up."));
    expect(s.session.serverList[0]?.origin).toBe("http://fake");
    await s.mockInput.typeText("servers remove fake");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("That is one of the host's own servers; it stays."));
    await s.session.close();
    await s.dispose();
  });

  test("a switch the host locks on its server cannot be turned there", async () => {
    const s = await screen(new FakeBeacon(), HERE, undefined, emptyTally(), 0, ["seen"]);
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("servers seen fake off");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The host keeps seen as it is on http://fake."));
    expect(s.serverUses).toEqual([]);
    await s.mockInput.typeText("servers");
    s.mockInput.pressEnter();
    const screenFrame = await s.settle((f) => f.includes("SERVERS") && f.includes("[r] rooms"));
    expect(screenFrame).not.toContain("[s] seen");
    expect(screenFrame.replace(/[║\s]+/g, " ")).toContain("The host sets seen here.");
    expect(screenFrame).not.toContain("[⇧↑↓] move"); // one server: nothing to move past
    s.mockInput.pressKey("s"); // nothing: the key is not offered
    s.mockInput.pressKey("r");
    await s.settle((f) => f.includes("New places you open are no longer saved on http://fake."));
    expect(s.serverUses).toEqual([["http://fake", { rooms: false }]]);
    await s.session.close();
    await s.dispose();
  });

  test("the servers screen lists the host's server; add and remove change the player's own", async () => {
    const s = await screen();
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("servers");
    s.mockInput.pressEnter();
    const list = await s.settle((f) => f.includes("SERVERS") && f.includes("The Known Realm"));
    expect(list).toMatch(/● fake\s+fake\s+everywhere\s+open\s+✓ rooms ✓ seen\s+the host's/);
    // the directory's list, less what the player has already
    expect(list).toMatch(/The Known Realm\s+known\s+1 area\s+members only/);
    // the host's row and the chosen row's meaning under the list, not the directory's copy
    expect(list.split("fake").length - 1).toBe(3);
    expect(list).toContain("fake: New places you open may be saved here.");
    // the arrows reach the known one; Enter adds it
    s.mockInput.pressKey("ARROW_DOWN");
    await s.settle((f) => f.includes("▸   The Known Realm"));
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You now play on https://known.example as well."));
    expect(s.serverLists).toEqual([["https://known.example"]]);
    // `a` adds an address typed on the line; Escape goes back
    s.mockInput.pressKey("a");
    await s.settle((f) => f.includes("address>"));
    await s.mockInput.typeText("beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You now play on https://beacon.example as well."));
    s.mockInput.pressEscape();
    await s.settle((f) => f.includes("Exits"));
    await s.flush();
    // the typed commands still work
    await s.mockInput.typeText("servers remove known.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You no longer play on https://known.example."));
    await s.mockInput.typeText("servers add down.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("https://down.example did not answer: no answer."));
    await s.mockInput.typeText("servers remove beacon.example");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You no longer play on https://beacon.example."));
    expect(s.serverLists.at(-1)).toEqual(["https://down.example"]);
    await s.mockInput.typeText("servers remove fake");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("one of the host's own servers; it stays."));
    // from settings, [s] opens the same screen, and Escape comes back to settings
    await s.mockInput.typeText("settings");
    s.mockInput.pressEnter();
    const settings = await s.settle((f) => f.includes("SETTINGS"));
    expect(settings).toMatch(/\[s\] servers\s+2, 1 of them yours, 1 not answering/);
    s.mockInput.pressKey("s");
    const again = await s.settle((f) => f.includes("SERVERS"));
    expect(again).toContain("https://down.example");
    s.mockInput.pressEscape();
    await s.settle((f) => f.includes("SETTINGS"));
    s.mockInput.pressKey("q");
    await s.settle((f) => f.includes("Exits"));
    await s.session.close();
    await s.dispose();
  });

  /** A door already open this week at a cell near the start: a key in its lock. */
  async function openDoor(beacon: FakeBeacon): Promise<string> {
    const door = doorCellFrom(HERE);
    const spec = doorRoomSpec(door, weekOf(Date.now()), [], [aKeyAt(door)]);
    await placeDeterministic(beacon, SERVER, createWallet(), spec);
    return door;
  }

  test("there is no warp; through an open door to a city by name, which holds for the next", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon, await openDoor(beacon));
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("warp portland");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("There is no warp."));
    await s.mockInput.typeText("through portland");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("There are several of that name"));
    await s.mockInput.typeText("through Portland, Oregon");
    s.mockInput.pressEnter();
    const frame = await s.settle((f) => f.includes("You are elsewhere: Portland, Oregon"));
    expect(frame).toContain("You choose Portland, Oregon, United States and step through.");
    expect(s.session.location?.cell).toBe(cellOf({ lat: 45.52345, lng: -122.67621 }));
    // no door in Portland to go back by
    await s.mockInput.typeText("look door");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You see no door here."));
    await s.mockInput.typeText("through");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("There is no door here to go through."));
    await s.session.close();
    await s.dispose();
  });

  test("an animal's answer, coming a while after the feeding, stands out in a color of its own", async () => {
    const s = await screen();
    await s.settle((f) => f.includes("a brass lantern in your pack"));
    // the session's own event, as a feeding answered on the DM's round brings it
    (s.session as unknown as { emit(event: unknown): void }).emit({
      type: "answer",
      npc: "cat",
      text: "The cat purrs once, and looks off north.",
      gifts: [mintObject(createWallet(), "0COIN00000000000000000000A", "coin", HERE)],
    });
    // the answer and what it left, one line
    await s.settle((f) => f.includes("The cat purrs once") && f.includes("in your pack."));
    const colorOf = (words: string) => {
      const span = s
        .captureSpans()
        .lines.flatMap((l) => l.spans)
        .find((sp) => sp.text.includes(words));
      if (!span) throw new Error(`no span with ${words}`);
      return [span.fg.r, span.fg.g, span.fg.b].join();
    };
    expect(colorOf("The cat purrs once")).not.toBe(colorOf("a brass lantern in your pack"));
    expect(colorOf("You put a")).toBe(colorOf("The cat purrs once"));
    await s.session.close();
    await s.dispose();
  });

  test("a lottery win is made much of: the winner's own screen, gold news, the board, winners", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    const week = weekOf(DM_NOW) - 1;
    const tell = async (by: string, name: string, level: number) => {
      const { room } = await ensureRoom(
        beacon,
        SERVER,
        dm,
        winnersSpec(HERE, dm.account.did, week),
      );
      const win = { by, name, level, place: "Jetty Island", coins: 4, entrants: 2 };
      await beacon.sendOp("", dm, room.id, "add", { item: mintWin(dm, winUnique(by), win) });
    };
    const s = await screen(beacon, HERE, dm.account.did, emptyTally(), 0, [], [], async (me) => {
      await tell(me.did, "Bo", 5);
      await tell("did:key:z6Mkother", "Ada", 2);
      const prize = prizeSpec(dm.account.did, me.did, week, HERE);
      const { room } = await ensureRoom(beacon, SERVER, dm, prize);
      const soup = mintObject(dm, prizeSoupUnique("a bank"), "stew", HERE, 5);
      await beacon.sendOp("", dm, room.id, "add", { item: soup });
    });
    const won = await s.settle((f) => f.includes("YOU WON THE PIGGY BANK"));
    expect(won).toContain("Congratulations, Bo!");
    expect(won).toContain("Bo won the piggy bank near Jetty Island: a level 5 soup, from 4 coins");
    // Enter claims it, and the history has the news, in gold
    s.mockInput.pressEnter();
    const play = await s.settle((f) => f.includes("Well done,"));
    expect(play).toContain("That's you!");
    expect(play).toContain("Hooray! Last week's piggy bank near Jetty Island went to Ada");
    const colorOf = (words: string) => {
      const span = s
        .captureSpans()
        .lines.flatMap((l) => l.spans)
        .find((sp) => sp.text.includes(words));
      if (!span) throw new Error(`no span with ${words}`);
      return [span.fg.r, span.fg.g, span.fg.b].join();
    };
    // gold, as #f5c542, and not the plain lines' color
    expect(colorOf("Hooray!")).toBe([0xf5, 0xc5, 0x42].map((c) => c / 255).join());
    expect(colorOf("Hooray!")).not.toBe(colorOf("a brass lantern in your pack"));
    // the board's headline, and the list of the last weeks
    await s.mockInput.typeText("news");
    s.mockInput.pressEnter();
    const board = await s.settle((f) => f.includes("LAST WEEK'S LUCKY WINNERS"));
    expect(board).toContain("Ada won the piggy bank near Jetty Island: a level 2 soup");
    s.mockInput.pressKey("q");
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("winners");
    s.mockInput.pressEnter();
    const list = await s.settle((f) => f.includes("The week of 2026-11-05:"));
    expect(list).toContain("The lottery's winners:");
    expect(list).toContain("Ada won the piggy bank near Jetty Island: a level 2 soup");
    await s.session.close();
    await s.dispose();
  });

  test("look at a door: whether it is open, and where it leads once the first through has chosen", async () => {
    const beacon = new FakeBeacon();
    const door = await openDoor(beacon);
    const first = await screen(beacon, door);
    await first.settle((f) => f.includes("Exits"));
    await first.mockInput.typeText("look door");
    first.mockInput.pressEnter();
    await first.settle((f) => f.includes("Nobody has gone through it yet."));
    await first.mockInput.typeText("through Portland, Oregon");
    first.mockInput.pressEnter();
    await first.settle((f) => f.includes("You are elsewhere: Portland, Oregon"));
    await first.session.close();
    await first.dispose();
    // the next to look sees where it leads
    const next = await screen(beacon, door);
    await next.settle((f) => f.includes("Exits"));
    await next.mockInput.typeText("look at the door");
    next.mockInput.pressEnter();
    const seen = await next.settle((f) => f.includes("It leads to Portland, Oregon"));
    expect(seen).toContain("The iron door stands open");
    await next.session.close();
    await next.dispose();
  });

  test("first through a door opens the picker: cities appear as you type, Enter goes", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon, await openDoor(beacon));
    await s.settle((f) => f.includes("Exits"));
    const openPicker = async () => {
      await s.mockInput.typeText("through");
      s.mockInput.pressEnter();
      await s.settle((f) => f.includes("THROUGH THE DOOR") && f.includes("to>"));
    };
    // Escape comes back, going nowhere; Enter before the list catches up is the typed command
    await openPicker();
    s.mockInput.pressEscape();
    await s.settle((f) => f.includes("Exits"));
    await openPicker();
    await s.mockInput.typeText("zzzzqqq");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("No city by that name is known"));
    await openPicker();
    await s.mockInput.typeText("portl");
    const list = await s.settle((f) => f.includes("▸ Portland, Oregon, United States"));
    expect(list).toContain("  Portland, Maine, United States");
    s.mockInput.pressKey("ARROW_DOWN");
    await s.settle((f) => f.includes("▸ Portland, Maine, United States"));
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You are elsewhere: Portland, Maine, United States."));
    expect(s.session.location?.cell).toBe(cellOf({ lat: 43.6574, lng: -70.2589 }));
    await s.session.close();
    await s.dispose();
  });

  test("a hearth: something to eat goes in the pot (cook, or give), three light it, a bowl comes out", async () => {
    const beacon = new FakeBeacon();
    const hearth = hearthCellFrom(HERE);
    const s = await screen(beacon, hearth);
    const arrived = await s.settle((f) => f.includes("A stone hearth stands here, cold."));
    expect(arrived).toContain("A hearth wants three things to eat:");
    // cook alone opens the pack, and Enter puts the thing chosen in the pot
    await s.mockInput.typeText("cook");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("YOUR PACK") && f.includes("[enter] cook it"));
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("That would not go in a pot."));
    // two things from others are already in the pot; a mushroom lying here is the third
    const here = s.session.location;
    if (!here?.hearth) throw new Error("no hearth");
    for (let i = 0; i < 2; i++) {
      const w = createWallet();
      await beacon.sendOp("", w, here.hearth.id, "contribute", {
        item: mintObject(w, `0HERB0000000000000000000${i}0`, "herb", hearth),
      });
    }
    const w = createWallet();
    await beacon.sendOp("", w, here.room.id, "add", {
      item: mintObject(w, "0MUSHROOM0000000000000000A", "mushroom", hearth),
    });
    await s.settle((f) => f.includes("You see a brown mushroom."));
    await s.mockInput.typeText("take mushroom");
    s.mockInput.pressEnter();
    const taken = await s.settle((f) => f.includes("You take a brown mushroom."));
    expect(taken).toContain("» A hearth. Try: cook mushroom");
    // give alone, at a hearth with nobody here: the pot takes it
    await s.mockInput.typeText("give");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("YOUR PACK") && f.includes("[enter] give it"));
    // things to cook sort before tools: the mushroom comes first
    await s.settle((f) => /▸ . a brown mushroom/.test(f));
    s.mockInput.pressEnter();
    const dish = dishName(hearth);
    // the history wraps long lines, so these are read with the wrapping flattened
    const flat = (f: string) => f.replace(/[│█]/g, " ").replace(/\s+/g, " ");
    const lit = flat(
      await s.settle((f) => flat(f).includes(`you ladle out a bowl of ${dish} (level 2).`)),
    );
    // three cooks: a level 2 soup, and the player is told what that means
    expect(lit).toContain("Cooked together, it is a level 2 soup.");
    expect(lit).toContain("You put a brown mushroom in the pot.");
    expect(lit).toContain(`The hearth is lit. There is ${dish} for whoever put something in.`);
    expect(lit).toContain("It goes in your cookbook, cooked with 2 strangers.");
    expect(s.recipesKept).toHaveLength(1);
    expect(s.recipesKept[0]).toMatchObject({
      dish,
      cell: hearth,
      ingredients: ["herb", "herb", "mushroom"],
    });
    // the cookbook screen has the page
    await s.mockInput.typeText("cookbook");
    s.mockInput.pressEnter();
    const book = flat(await s.settle((f) => f.includes("YOUR COOKBOOK")));
    expect(book).toContain(`∪ ${dish}`);
    expect(book).toContain(
      "a sprig of wild herb, a sprig of wild herb and a brown mushroom · with 2 strangers",
    );
    s.mockInput.pressKey("x");
    await s.settle((f) => f.includes("Exits"));
    await s.session.close();
    await s.dispose();
  });

  test("fishing: no rod, then a line cast by the shore, and the hint follows the line", async () => {
    const beacon = new FakeBeacon();
    const shore = shoreCellFrom(HERE);
    const s = await screen(beacon, shore);
    await s.settle((f) => f.includes("Exits"));
    await s.mockInput.typeText("fish");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You have no rod."));
    await beacon.sendOp("", createWallet(), s.session.location!.room.id, "add", {
      item: aThingAt(shore, "rod"),
    });
    await s.settle((f) => f.includes("You see a fishing rod."));
    await s.mockInput.typeText("take rod");
    s.mockInput.pressEnter();
    const held = await s.settle((f) => f.includes("You take a fishing rod."));
    expect(held).toContain("» The water is still. Try: fish");
    await s.mockInput.typeText("fish");
    s.mockInput.pressEnter();
    const cast = await s.settle((f) => f.includes("You cast your line and wait."));
    expect(cast).toContain("» The line is out. Wait a while, then: fish");
    await s.mockInput.typeText("fish");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The line is out. Give it another"));
    // walked off, the line is left behind: the map marks it where it went out
    await s.mockInput.typeText("n");
    s.mockInput.pressEnter();
    const away = await s.settle((f) => f.includes("You go north."));
    const map = away.split("\n").filter((l) => l.includes("│") && l.includes("@"));
    expect(map.length).toBe(1);
    const below = away.split("\n")[away.split("\n").indexOf(map[0]!) + 1] ?? "";
    expect(below.indexOf("~")).toBe(map[0]!.indexOf("@"));
    await s.session.close();
    await s.dispose();
  });

  test("the characters walk the map, and the board carries the news", async () => {
    const beacon = new FakeBeacon();
    // a town somebody has walked, and the DM's first pass over it
    const walker = createWallet();
    const north = step(HERE, "north");
    for (const c of [HERE, north]) {
      await placeDeterministic(beacon, SERVER, walker, cellRoomSpec(c, c));
    }
    const dm = createWallet();
    const master = new DungeonMaster({
      client: beacon,
      servers: [SERVER],
      wallet: dm,
      spawn: cellCenter(HERE),
      now: () => DM_NOW,
    });
    await master.tick();

    const s = await screen(beacon, HERE, master.did);
    const frame = await s.settle((f) => f.includes("Try: news"));
    expect(frame).toContain("☻");
    expect(frame).not.toContain("☺");

    // a character walks in: its line, and the company line, name it from its signed config
    const report = async (
      wallet: ReturnType<typeof createWallet>,
      npc: "troll" | "dog" | "peddler",
      unique = npcUnique(npc),
    ) => {
      const config = npcScoutConfig(npc);
      await beacon.reportScout("", wallet, {
        unique,
        config,
        mintedBy: signScoutProvenance({ unique, config }, walletMinter(wallet)),
        name: "Mr. Fluffy",
        movement: {
          lastKnownLocation: cellCenter(north),
          locationTimestamp: new Date().toISOString(),
          destination: cellCenter(HERE),
          speedKmh: 3,
        },
      });
      const reported = beacon.scouts.get(unique);
      if (!reported) throw new Error("not reported");
      beacon.map({ kind: "scout", cell: HERE, scout: reported });
      return reported;
    };
    const troll = await report(dm, "troll");
    const visited = await s.settle((f) => f.includes("A troll lumbers through"));
    expect(visited).toContain("Here: a troll");
    expect(visited).not.toContain("Fluffy");
    // the same report again is a refresh, not a second arrival
    beacon.map({ kind: "scout", cell: HERE, scout: troll });
    await s.flush();
    expect(s.captureCharFrame().split("A troll lumbers through").length).toBe(2);
    // look names the company, and a character can be looked at and spoken to
    await s.mockInput.typeText("look");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("A troll sits on its heels here"));
    await s.mockInput.typeText("look troll");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("Gray as a curbstone"));
    await s.mockInput.typeText("talk to the troll");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("Answer me this"));
    await s.mockInput.typeText("answer lantern");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("snorts, and hands it back"));
    await s.mockInput.typeText("talk peddler");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes('Nobody answers to "peddler" here.'));
    await s.mockInput.typeText("feed the dog lantern");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("It looks at that, and at you, and declines."));

    // the peddler walks in with the week's stall standing: a thing for a ware, once
    await report(dm, "peddler");
    await s.settle((f) => f.includes("A peddler goes by"));
    await s.mockInput.typeText("trade lantern");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("The peddler takes it and hands you"));
    await s.mockInput.typeText("trade stone");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("traded with you this week already"));

    // a character reported by anyone but the DM is nobody, whatever id it picks
    const company = s.session.whoIsHere().length;
    await report(createWallet(), "dog", "0FAKEDOG0000000000000000A0");
    await s.flush();
    expect(s.session.whoIsHere().length).toBe(company);
    expect(s.captureCharFrame()).not.toContain("Fluffy");

    await s.mockInput.typeText("news");
    s.mockInput.pressEnter();
    const board = await s.settle((f) => f.includes("BULLETIN"));
    expect(board).toContain("2026-11-17");
    expect(board).toContain("2 places have been walked.");
    await s.flush();
    s.mockInput.pressKey("q");
    await s.settle((f) => f.includes("Exits"));
    await master.stop();
    await s.session.close();
    await s.dispose();
  });

  test("commands: name, who, help, and walking with the arrow keys", async () => {
    const beacon = new FakeBeacon();
    const bo = player(beacon, "Bo");
    await bo.enter(HERE);
    const s = await screen(beacon);
    await s.waitForFrame((f) => f.includes("Exits"));
    expect(s.captureCharFrame()).toContain("Here: Bo.");

    // settings: name yourself, then back
    await s.mockInput.typeText("settings");
    s.mockInput.pressEnter();
    await s.waitForFrame((f) => f.includes("SETTINGS"));
    await s.flush();
    s.mockInput.pressKey("n");
    await s.waitForFrame((f) => f.includes("name>"));
    await s.flush();
    await s.mockInput.typeText("Alex");
    s.mockInput.pressEnter();
    await s.waitForFrame((f) => f.includes("[n] name Alex"));
    expect(s.renames).toEqual(["Alex"]);
    s.mockInput.pressKey("q");
    const named = await s.waitForFrame((f) => f.includes("known as Alex"));
    expect(named).toContain("Alex ·");
    await s.flush();

    await s.mockInput.typeText("who");
    s.mockInput.pressEnter();
    await s.waitForFrame((f) => f.includes("Here with you: Bo."));

    // arrows while a command is being typed edit the line, not the player
    await s.mockInput.typeText("nam");
    s.mockInput.pressKey("ARROW_LEFT");
    await s.flush();
    expect(s.session.location?.cell).toBe(HERE);
    await s.mockInput.pressKeys(["ARROW_RIGHT", "BACKSPACE", "BACKSPACE", "BACKSPACE"]);
    await s.flush();

    s.mockInput.pressKey("ARROW_UP");
    const walked = await s.waitForFrame((f) => f.includes("You go north"));
    expect(walked).toContain("Nobody else is here");
    expect(s.session.location?.cell).not.toBe(HERE);

    await s.mockInput.typeText("dance");
    s.mockInput.pressEnter();
    await s.waitForFrame((f) => f.includes(`You can't "dance"`));

    // ? opens the help screen: what to do first, then the map's marks
    s.mockInput.pressKey("?");
    const help = await s.waitForFrame((f) => f.includes("any other key"));
    expect(help).toContain("Getting started");
    expect(help).toContain("give opens your pack");
    // more than a 32-row terminal shows: the arrow keys scroll to the rest
    for (let i = 0; i < 20; i++) s.mockInput.pressKey("ARROW_DOWN");
    const scrolled = await s.waitForFrame((f) => f.includes("a hearth, lit"));
    expect(scrolled).toContain("a soup stand");
    // w is the world, ? help again, and any other key leaves
    s.mockInput.pressKey("w");
    await s.waitForFrame((f) => f.includes("Giving soup away"));
    s.mockInput.pressKey("?");
    await s.waitForFrame((f) => f.includes("Getting started"));
    s.mockInput.pressKey("x");
    await s.waitForFrame((f) => f.includes("Exits"));
    await s.flush(); // the play screen's prompt has to be back before the next command is typed

    // settings: units and the map
    await s.mockInput.typeText("settings");
    s.mockInput.pressEnter();
    await s.waitForFrame((f) => f.includes("SETTINGS"));
    await s.flush();
    s.mockInput.pressKey("u");
    await s.waitForFrame((f) => f.includes("feet and miles"));
    s.mockInput.pressKey("m");
    await s.waitForFrame((f) => f.includes("[m] map hidden"));
    s.mockInput.pressKey("h");
    await s.waitForFrame((f) => f.includes("[h] hints hidden"));
    expect(s.hintToggles).toEqual([false]);
    s.mockInput.pressKey("c");
    await s.waitForFrame((f) => f.includes("[c] picture in grays"));
    s.mockInput.pressKey("c");
    await s.waitForFrame((f) => f.includes("[c] picture off"));
    expect(s.pictures).toEqual(["mono", "off"]);
    // (a lone Escape leaves the mock key parser waiting for a sequence; q does the same here)
    s.mockInput.pressKey("q");
    const back = await s.waitForFrame((f) => /a step is 50\d ft north/.test(f));
    expect(back).not.toContain("─map─");
    expect(back).not.toContain("» ");
    expect(back).not.toContain("▀"); // the picture is off
    expect(back).toContain("[i] inv");
    await s.flush();

    await s.mockInput.typeText("quit");
    s.mockInput.pressEnter();
    await s.waitFor(() => s.isQuit());
    await s.session.close();
    await bo.close();
    await s.dispose();
  });
});

describe("where the player starts", () => {
  const at = (lat: number, lng: number, where: Here["where"] = null) =>
    ({ cell: cellOf({ lat, lng }), where }) as Here;
  const geocode = { geohash: "c20f", source: "test", attribution: "test", cachedAt: "" };

  test("named as a warp names a city: the servers' place, or the nearest city", async () => {
    const portland = { ...geocode, city: "Portland", state: "Oregon", country: "United States" };
    expect(await startText(at(45.52, -122.68, portland), "km")).toBe(
      "You are elsewhere: Portland, Oregon, United States.",
    );
    const singapore = { ...geocode, city: "Singapore", country: "Singapore" };
    expect(await startText(at(1.29, 103.85, singapore), "km")).toBe(
      "You are elsewhere: Singapore.",
    );
    // no server can say: the warp list's nearest city, near it or how far and which way
    expect(await startText(at(45.5265, -122.6826), "km")).toBe(
      "You are elsewhere: near Portland, Oregon, United States.",
    );
    expect(await startText(at(45.0, -124.6), "mi")).toMatch(
      /^You are elsewhere: [\d.]+ mi (west|south-west|north-west) of .+, Oregon, United States\.$/,
    );
  });

  test("where: the place with its neighborhood, the hour, the weather and the point", async () => {
    const pearl = {
      ...geocode,
      neighborhood: "Pearl District",
      city: "Portland",
      state: "Oregon",
      country: "United States",
    };
    // 15:00 UTC is about seven in the morning in Portland, by the sun
    const [place, moment] = await whereText(
      at(45.5265, -122.6826, pearl),
      "km",
      Date.UTC(2026, 10, 20, 15),
    );
    expect(place).toBe("You are elsewhere: Pearl District, Portland, Oregon, United States.");
    expect(moment).toMatch(
      /^It is early morning here, and (the sky is clear|overcast|raining|foggy)\. 45\.\d{4}° N, 122\.\d{4}° W, cell c20f\w+\.$/,
    );
  });

  test("crossing into another city or neighborhood is said, and leaving one", () => {
    const portland = { city: "Portland", state: "Oregon", country: "United States" };
    expect(crossingText(portland, { ...portland, city: "Gresham" })).toBe("You come into Gresham.");
    expect(
      crossingText(portland, { city: "Vancouver", state: "Washington", country: "United States" }),
    ).toBe("You come into Vancouver, Washington.");
    expect(crossingText(portland, { ...portland, neighborhood: "Pearl District" })).toBe(
      "You come into Pearl District, Portland.",
    );
    expect(crossingText(portland, { state: "Oregon", country: "United States" })).toBe(
      "You leave Portland behind.",
    );
    // the same place, or one no server could name, is no news
    expect(crossingText(portland, { ...portland })).toBeNull();
    expect(crossingText(portland, null)).toBeNull();
    expect(crossingText(null, portland)).toBeNull();
  });
});

describe("the player's order", () => {
  const MAIN = "https://main.example";
  const FIRES = "https://fires.example";
  const MINE = "http://localhost:3011";
  const DOWN = "https://down.example";
  const host = [MAIN, FIRES];

  test("the host's first until moved, the player's own after in the order added", () => {
    expect(orderOf(host, [MINE, DOWN], [])).toEqual([MAIN, FIRES, MINE, DOWN]);
    // the saved order wins; a host server added later goes on top, one of theirs below
    expect(orderOf(host, [MINE, DOWN], [MINE, MAIN])).toEqual([FIRES, MINE, MAIN, DOWN]);
    // a server no longer anywhere is forgotten, the host's retired one among them
    expect(orderOf([MAIN], [], [FIRES, MAIN])).toEqual([MAIN]);
    const refs = [MAIN, FIRES, MINE].map((origin) => ({ origin, host: new URL(origin).host }));
    expect(ordered(refs, [MINE, MAIN, FIRES]).map((r) => r.origin)).toEqual([MINE, MAIN, FIRES]);
  });

  test("a move steps past the next server that answered; one that is down keeps its place", () => {
    const order = [MAIN, DOWN, MINE];
    const live = new Set([MAIN, MINE]);
    expect(moved(order, live, MINE, "up")).toEqual([MINE, DOWN, MAIN]);
    expect(moved(order, live, MAIN, "up")).toBe("top");
    expect(moved(order, live, MINE, "down")).toBe("bottom");
    expect(moved(order, live, DOWN, "up")).toBe("unknown");
  });

  test("the command history: !!, the picker, the arrows on a typed line, saved on leaving", async () => {
    const s = await screen(undefined, HERE, undefined, emptyTally(), 0, [], ["warm"]);
    await s.settle((f) => f.includes("Exits"));
    const typed = async (line: string) => {
      await s.mockInput.typeText(line);
      s.mockInput.pressEnter();
    };
    await typed("look");
    await typed("who");
    await typed("!!");
    await s.settle((f) => f.includes("> who"));
    // the arrows step back through lines that begin as typed, leaving walking to an empty line
    await s.mockInput.typeText("wa");
    s.mockInput.pressKey("ARROW_UP");
    await s.settle((f) => f.includes("> warm"));
    s.mockInput.pressKey("ARROW_DOWN");
    await s.settle((f) => f.includes("> wa") && !f.includes("> warm"));
    for (let i = 0; i < 2; i++) s.mockInput.pressBackspace();
    // Ctrl+R opens the picker, narrowed by what was typed; Escape gives the line back
    await s.mockInput.typeText("lo");
    s.mockInput.pressKey("r", { ctrl: true });
    const picker = await s.settle((f) => f.includes("YOUR COMMANDS") && f.includes("look"));
    expect(picker).not.toContain("who");
    s.mockInput.pressEscape();
    await s.settle((f) => f.includes("Exits") && f.includes("> lo"));
    for (let i = 0; i < 2; i++) s.mockInput.pressBackspace();
    // the history is handed to the play after each typed line, never a walk with the arrows
    expect(s.historySaves.at(-1)).toEqual(["who", "look", "warm"]);
    await s.session.close();
    await s.dispose();
  });
  test("give alone opens the pack: the soup chosen, then who, when more than one would take it", async () => {
    const beacon = new FakeBeacon();
    const dm = createWallet();
    const s = await screen(beacon, HERE, dm.account.did);
    await s.settle((f) => f.includes("a brass lantern in your pack"));
    const here = s.session.location;
    if (!here) throw new Error("not arrived");
    for (const [unique, level] of [
      ["0SOUPONE0000000000000000A1", 1],
      ["0SOUPTWO0000000000000000A2", 2],
    ] as const) {
      await beacon.sendOp("", createWallet(), here.room.id, "add", {
        item: mintObject(createWallet(), unique, "stew", HERE, level),
      });
    }
    await s.settle((f) => f.includes("(level 2) is left here"));
    for (const n of [1, 2]) {
      await s.mockInput.typeText("take soup");
      s.mockInput.pressEnter();
      await s.settle((f) => f.split("You take a bowl of").length > n);
    }
    // with nobody here, there is nobody to give to
    await s.mockInput.typeText("give");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("There is nobody here to give anything to."));
    // the dog and the troll come by
    for (const npc of ["dog", "troll"] as const) {
      const unique = npcUnique(npc);
      const config = npcScoutConfig(npc);
      await beacon.reportScout("", dm, {
        unique,
        config,
        mintedBy: signScoutProvenance({ unique, config }, walletMinter(dm)),
        movement: {
          lastKnownLocation: cellCenter(HERE),
          locationTimestamp: new Date().toISOString(),
          speedKmh: 0,
        },
      });
      beacon.map({ kind: "scout", cell: HERE, scout: beacon.scouts.get(unique)! });
      await s.settle(() => s.session.characterHere(npc) !== undefined);
    }
    // the pack: the lantern, then the soups; the level 2 one chosen and given
    await s.mockInput.typeText("give");
    s.mockInput.pressEnter();
    const pack = await s.settle((f) => f.includes("YOUR PACK") && f.includes("(level 2)"));
    const rows = pack.split("\n").filter((l) => l.includes("lantern") || l.includes("(level"));
    const at = rows.findIndex((l) => l.includes("(level 2)"));
    for (let i = 0; i < at; i++) {
      s.mockInput.pressKey("ARROW_DOWN");
      await s.flush();
    }
    await s.settle((f) => /▸ ∪ .*\(level 2\)/.test(f));
    s.mockInput.pressEnter();
    // both would take a soup: the dog first, the troll a step away
    await s.settle((f) => /Give it to: ▸ the stray dog\s+the troll/.test(f));
    s.mockInput.pressKey("ARROW_RIGHT");
    await s.settle((f) => /the stray dog\s+▸ the troll/.test(f));
    s.mockInput.pressKey("ARROW_LEFT");
    await s.settle((f) => /▸ the stray dog/.test(f));
    s.mockInput.pressEnter();
    const given = await s.settle((f) => f.includes("The dog eats"));
    expect(given).toMatch(/The dog eats a bowl of .* \(level 2\)/);
    expect((await s.session.inventory()).map((i) => i.unique)).toContain(
      "0SOUPONE0000000000000000A1",
    );
    await s.session.close();
    await s.dispose();
  });

  test("track: a beacon followed shows which way and how far, until it is put out", async () => {
    const beacon = new FakeBeacon();
    let far = HERE;
    for (let i = 0; i < 12; i++) far = step(far, "north");
    const ada = player(beacon, "Ada");
    await ada.enter(far);
    await ada.lightBeacon();
    const s = await screen(beacon);
    await s.settle((f) => f.includes("Ada has a beacon burning"));
    await s.mockInput.typeText("track ad");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You follow ↑ Ada's beacon"));
    // the line under the history says which way and how far, in place of the step
    const shown = await s.settle((f) => /· ↑ Ada's beacon, [\d.]+ (km|m) north/.test(f));
    expect(shown).not.toContain("a step is");
    await s.mockInput.typeText("track off");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You stop following beacons.") && f.includes("a step is"));
    // followed again, and put out: said once, and followed no longer
    await s.mockInput.typeText("track");
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("· ↑ Ada's beacon"));
    await ada.putOutBeacon();
    for (const l of beacon.mapListeners)
      l({ kind: "scoutGone", id: beaconUnique(ada.did), cell: far });
    await s.settle((f) => f.includes("The beacon you were following has gone out."));
    await ada.close();
    await s.session.close();
    await s.dispose();
  });

  test("Tab completes the command and the thing, and lists the words that fit", async () => {
    const beacon = new FakeBeacon();
    const s = await screen(beacon);
    await s.settle((f) => f.includes("a brass lantern in your pack"));
    const here = s.session.location;
    if (!here) throw new Error("not arrived");
    await beacon.sendOp("", createWallet(), here.room.id, "add", {
      item: mintObject(createWallet(), "0STONE000000000000000000A0", "stone", HERE),
    });
    await s.settle((f) => f.includes("You see a smooth stone."));
    // the command word, then the thing lying here
    await s.mockInput.typeText("tak");
    s.mockInput.pressTab();
    await s.mockInput.typeText("st");
    s.mockInput.pressTab();
    await s.settle((f) => f.includes("> take stone"));
    s.mockInput.pressEnter();
    await s.settle((f) => f.includes("You take a smooth stone."));
    // more than one word fits: they are listed and the line stays
    await s.mockInput.typeText("w");
    s.mockInput.pressTab();
    await s.settle((f) => /One of: .*warm.*who/.test(f));
    s.mockInput.pressTab(); // again: the same choices are not listed twice
    await s.settle((f) => f.includes("> w"));
    expect(s.captureCharFrame().split("One of:").length - 1).toBe(1);
    await s.session.close();
    await s.dispose();
  });
});
