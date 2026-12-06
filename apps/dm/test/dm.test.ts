import { describe, expect, test } from "bun:test";
import { createWallet, signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import {
  cellDay,
  cellOf,
  describeCell,
  DOG_FOLLOW_MS,
  riddleOf,
  riddleUnique,
  npcLeg,
  npcOf,
  npcRoute,
  npcUnique,
  CHARACTER_NAMES,
  cellCenter,
  exits,
  isAnimal,
  stallUnique,
  step,
  whereabouts,
  listIn,
  objectName,
  dishName,
  bankCell,
  weekOf,
  ANIMALS_PER_AREA,
  ANIMAL_START_CELLS,
  prizeSoupUnique,
  prizeSpec,
} from "@elsewhere/game";
import {
  ensureRoom,
  cellRoomSpec,
  feedingRoomSpec,
  mintObject,
  PlayerSession,
  placeDeterministic,
  roomId,
  scoutCell,
} from "@elsewhere/player";
import { FakeBeacon, SERVER } from "../../../packages/player/test/fake-beacon.js";
import { fillPot, hearthCellFrom } from "../../../packages/player/test/helpers.js";
import { ANIMAL_STEP_MS } from "../src/animals.js";
import { DungeonMaster, type TickReport } from "../src/dm.js";
import { SWEEP_ROUNDS } from "../src/sweep.js";

const SPAWN = { lat: 47.979, lng: -122.2021 };
const HERE = cellOf(SPAWN);

/**
 * Tick until the DM's look at the world, a share of it a round, has come round to the players:
 * the report of the round that found them, or of the last round of a whole look.
 */
async function untilFound(master: DungeonMaster): Promise<TickReport> {
  let report = await master.tick();
  for (let i = 1; i < SWEEP_ROUNDS && report.animals.areas === 0; i++) report = await master.tick();
  return report;
}
/**
 * A Thursday at noon in Everett (20:00 UTC): well inside the spawn's solar day, and early in the
 * week, which turns at midnight UTC going into Thursday, so the days after it share its hearths.
 */
const NOON = Date.UTC(2026, 10, 19, 20, 0);
const DAY = 86_400_000;

/** A town: the spawn and a few cells near it, placed by players. */
async function town(beacon: FakeBeacon, cells: string[]) {
  const wallet = createWallet();
  for (const cell of cells)
    await placeDeterministic(beacon, SERVER, wallet, cellRoomSpec(cell, cell));
}

function dm(beacon: FakeBeacon, clock: { now: number }, wallet = createWallet()) {
  return new DungeonMaster({
    client: beacon,
    servers: [SERVER],
    wallet,
    spawn: SPAWN,
    now: () => clock.now,
  });
}

describe("the dungeon master", () => {
  test("with nothing explored it walks nobody and still pins a notice", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    const master = dm(beacon, clock);
    const r = await master.tick();
    expect(r).toEqual({
      explored: 0,
      walked: [],
      animals: { areas: 0, reported: 0, answered: 0 },
      drawn: 0,
      supplied: 0,
      pinned: true,
      fixtures: ["stall", "riddle"],
    });
    expect(beacon.scouts.size).toBe(0);
    const board = await beacon.resolveRoom("", master.boardId);
    expect(board?.policy.ops.add?.role).toEqual([master.did]);
    const player = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      dm: { did: master.did, boardCell: HERE },
    });
    const lines = (await player.news()).map((n) => n.lines);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[0]).toBe("Nobody has walked anywhere yet. The map is all fog.");
    expect(lines[0]?.[1]).toMatch(/^The troll is asking: /);
  });

  test("walks the characters over explored cells, and players see them", async () => {
    const beacon = new FakeBeacon();
    const cells = [HERE, step(HERE, "north"), step(HERE, "east"), step(step(HERE, "east"), "east")];
    await town(beacon, cells);
    const clock = { now: NOON };
    const master = dm(beacon, clock);
    const r = await master.tick();
    expect(r.explored).toBe(4);
    expect(r.walked).toEqual(CHARACTER_NAMES);
    // the week's stall stands at the spawn, stocked, and is set up once
    expect(r.fixtures).toContain("stall");
    const stall = await beacon.resolveRoom(
      "",
      roomId(SERVER, stallUnique(master.did, weekOf(NOON))),
    );
    expect(stall?.type).toBe("elsewhere-mud-stall");
    expect((stall?.state.rewards as unknown[]).length).toBe(12);
    expect(cellOf(stall?.location ?? { lat: 0, lng: 0 })).toBe(HERE);
    expect((await master.tick()).fixtures).toEqual([]);
    // the day's riddle stands beside the board with six keys, and the notice asks it
    const day = cellDay(HERE, NOON);
    const riddle = await beacon.resolveRoom("", roomId(SERVER, riddleUnique(master.did, day)));
    expect(riddle?.policy.accept?.tags?.kind).toEqual([riddleOf(master.did, day).answer]);
    expect(riddle?.name).toBe(riddleOf(master.did, day).question);
    expect((riddle?.state.rewards as unknown[]).length).toBe(6);
    expect(beacon.scouts.size).toBe(CHARACTER_NAMES.length);
    for (const scout of beacon.scouts.values()) {
      const npc = npcOf(scout);
      expect(npc).toBeDefined();
      expect(scout.name).toBeDefined();
      expect(scout.movement.destination).toBeDefined();
      expect(cells).toContain(scoutCell(scout));
    }
    // a player's view carries them apart from other players
    const player = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      dm: { did: master.did, boardCell: HERE },
    });
    await player.enter(HERE);
    const view = player.currentView;
    expect(view?.players.size).toBe(0);
    expect([...(view?.npcs.values() ?? [])].flat()).toHaveLength(CHARACTER_NAMES.length);
    await player.close();
    // the same moment reports the same legs; a later one moves them
    const before = [...beacon.scouts.values()].map((s) => s.movement);
    await master.tick();
    expect([...beacon.scouts.values()].map((s) => s.movement)).toEqual(before);
    clock.now += 60 * 60_000;
    await master.tick();
    expect([...beacon.scouts.values()].map((s) => s.movement)).not.toEqual(before);
    await master.stop();
    expect(beacon.scouts.size).toBe(0);
  });

  test("the dog follows whoever fed it last, a cell a round, until the feeding goes stale; a soup fed it counts", async () => {
    const beacon = new FakeBeacon();
    const cells = [HERE, step(HERE, "north"), step(HERE, "east")];
    await town(beacon, cells);
    const clock = { now: NOON };
    beacon.now = () => clock.now;
    const account = createWallet();
    const master = dm(beacon, clock, account);
    await master.tick();
    // a player three cells away feeds the dog where it is reported
    const far = step(step(step(HERE, "east"), "east"), "east");
    const player = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => "Alex",
      dm: { did: master.did, boardCell: HERE },
      now: () => clock.now,
    });
    await player.enter(far);
    const bowl = mintObject(createWallet(), "0BOWL0000000000000000000AB", "stew", far, 1);
    await beacon.sendOp("", createWallet(), player.location!.room.id, "add", { item: bowl });
    await player.enter(far);
    await player.take("soup");
    await beacon.reportNpc(account, "dog", far);
    await player.enter(far);
    expect(await player.feed("dog soup")).toMatchObject({
      npc: "dog",
      item: { birth: { kind: "stew" } },
    });
    // the player walks on three cells (presence reports at most every few seconds, so the
    // clock moves between steps); each round the dog is beside them again
    const dogCell = () => scoutCell(beacon.scouts.get(npcUnique("dog"))!);
    for (let i = 0; i < 3; i++) {
      clock.now += 5_000;
      await player.move("n");
      clock.now += 60_000;
      await master.tick();
      expect(dogCell()).toBe(player.location!.cell);
    }
    // the soup counts on the month's leaderboard, once, however many rounds see it
    expect(await player.givers()).toEqual([{ by: player.did, name: "Alex", bowls: 1 }]);
    // a forged feeding of the type, placed with a policy of its own, does not steer the dog
    const forger = createWallet();
    await placeDeterministic(beacon, SERVER, forger, {
      ...feedingRoomSpec(HERE, master.did, forger.account.did, clock.now, "dog"),
      unique: "0FORGED000000000000000000A",
    });
    clock.now += 60_000;
    await master.tick();
    expect(dogCell()).toBe(player.location!.cell);
    // the feeding goes stale: its own dog again, on the leg of its loop and nowhere else
    clock.now += DOG_FOLLOW_MS;
    await master.tick();
    const explored = [...beacon.rooms.values()]
      .filter((r) => r.type === "elsewhere-mud-cell")
      .map((r) => cellOf(r.location));
    const loop = npcLeg(npcRoute("dog", explored, weekOf(clock.now)), clock.now);
    expect(dogCell()).toBe(loop.to);
    await player.close();
    await master.stop();
  });

  test("leaves supplies once a night and says so on the board", async () => {
    const beacon = new FakeBeacon();
    const cells = [HERE, step(HERE, "north"), step(HERE, "east")];
    await town(beacon, cells);
    const clock = { now: NOON };
    const account = createWallet();
    const master = dm(beacon, clock, account);
    const adds = () => beacon.calls.filter((c) => c === "op:add").length;
    const first = await master.tick();
    expect(first.supplied).toBe(1);
    expect(first.pinned).toBe(true);
    const afterFirst = adds();
    // the same day again, and a restarted DM (the same account) on the same day: nothing twice
    await master.tick();
    await dm(beacon, clock, account).tick();
    expect(adds()).toBe(afterFirst);
    // the player's clock is the test's, so the board's cache turns over with the day
    const player = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => undefined,
      dm: { did: master.did, boardCell: HERE },
      now: () => clock.now,
    });
    let news = await player.news();
    expect(news).toHaveLength(1);
    expect(news[0]?.lines[0]).toBe("3 places have been walked.");
    expect(news[0]?.lines).toContain("The night left 1 thing lying about.");
    expect(news[0]?.lines.some((l) => l.includes("was seen near"))).toBe(true);
    // the next day: another drop, another notice that counts what is new
    await town(beacon, [step(HERE, "south")]);
    clock.now += DAY;
    const next = await master.tick();
    expect(next.supplied).toBe(1);
    expect(next.pinned).toBe(true);
    news = await player.news();
    expect(news.map((n) => n.day)).toEqual(["2026-11-20", "2026-11-19"]);
    expect(news[0]?.lines[0]).toBe("4 places have been walked, 1 of them since yesterday.");
    // a hearth filled by three cooks is a feast the next notice tells of
    const hearthCell = hearthCellFrom(HERE);
    await player.enter(hearthCell); // places the hearth, as the first to arrive does
    await fillPot(beacon, player.location!.hearth!, hearthCell, [
      createWallet(),
      createWallet(),
      createWallet(),
    ]);
    clock.now += DAY;
    await master.tick();
    news = await player.news();
    const feastLine = `A feast at ${describeCell(hearthCell).name}: 3 strangers filled the pot.`;
    expect(news[0]?.lines).toContain(feastLine);
    // told once: the pot never empties, and the next notice knows it was told
    clock.now += DAY;
    await master.tick();
    news = await player.news();
    expect(news[0]?.lines).not.toContain(feastLine);
    expect(news[0]?.feasts).toEqual([player.location!.hearth!.id]);
  });

  test("sends a few animals to a player, a short walk away; walks them; lets them go when they leave", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    const wallet = createWallet();
    const master = dm(beacon, clock, wallet);
    // a player out in the world, far from the spawn
    const far = cellOf({ lat: 51.5072, lng: -0.1276 });
    const bo = createWallet();
    const unique = "0PLAYERB0000000000000000AA";
    const config = { kind: "player" };
    await beacon.reportScout("", bo, {
      unique,
      config,
      mintedBy: signScoutProvenance({ unique, config }, walletMinter(bo)),
      name: "bo",
      movement: {
        lastKnownLocation: cellCenter(far),
        locationTimestamp: new Date(NOON).toISOString(),
        speedKmh: 0,
      },
    });
    const animals = () =>
      [...beacon.scouts.values()].filter((sc) => {
        const npc = npcOf(sc);
        return npc !== undefined && isAnimal(npc) && sc.owner.id === master.did;
      });
    const r = await untilFound(master);
    expect(r.animals).toMatchObject({ areas: 1, reported: ANIMALS_PER_AREA });
    const first = animals();
    expect(first).toHaveLength(ANIMALS_PER_AREA);
    for (const a of first) {
      const from = cellOf(a.movement.lastKnownLocation);
      // a short walk away from the player: 4 to 10 cells as the crow flies
      expect(whereabouts(far, from).blocks).toBeGreaterThanOrEqual(ANIMAL_START_CELLS.min - 2);
      expect(whereabouts(far, from).blocks).toBeLessThanOrEqual(ANIMAL_START_CELLS.max * 1.5);
      expect(Object.values(exits(from))).toContain(scoutCell(a));
    }
    // a round sooner than a step takes moves nobody
    clock.now += ANIMAL_STEP_MS / 4;
    expect((await master.tick()).animals).toMatchObject({ areas: 1, reported: 0 });
    // the next round goes on from where each was headed
    clock.now += ANIMAL_STEP_MS;
    await master.tick();
    for (const a of animals()) {
      const before = first.find((f) => f.id === a.id);
      expect(cellOf(a.movement.lastKnownLocation)).toBe(scoutCell(before!));
    }
    // a DM that restarts picks each up where the server last saw it
    const again = animals();
    clock.now += ANIMAL_STEP_MS;
    await untilFound(dm(beacon, clock, wallet));
    for (const a of animals()) {
      const before = again.find((f) => f.id === a.id);
      expect(cellOf(a.movement.lastKnownLocation)).toBe(scoutCell(before!));
    }
    // the week turns with the player still there: last week's are withdrawn, new ones come
    const lastWeek = animals().map((a) => a.id);
    clock.now = (weekOf(clock.now) + 1) * 7 * DAY + 60_000;
    expect((await master.tick()).animals).toMatchObject({ areas: 1, reported: ANIMALS_PER_AREA });
    expect(animals().map((a) => a.id)).not.toContain(lastWeek[0]);
    expect(animals()).toHaveLength(ANIMALS_PER_AREA);
    // the player leaves: the animals are no longer walked, but stand until their report runs out
    beacon.scouts.delete(unique);
    const calls = beacon.calls.length;
    clock.now += ANIMAL_STEP_MS;
    expect((await master.tick()).animals).toMatchObject({ areas: 0, reported: 0 });
    expect(animals()).toHaveLength(ANIMALS_PER_AREA);
    expect(beacon.calls.slice(calls).filter((c) => c.startsWith("scout:"))).toHaveLength(0);
  });

  test("a player feeds an animal a soup cooked together; the DM answers with thanks and a key", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    beacon.now = () => clock.now;
    const master = dm(beacon, clock);
    const bo = createWallet();
    const session = () =>
      new PlayerSession({
        client: beacon,
        servers: [SERVER],
        wallet: bo,
        displayName: () => "bo",
        dm: { did: master.did, boardCell: HERE },
        now: () => clock.now,
      });
    const player = session();
    await player.enter(HERE);
    await untilFound(master);
    const animal = [...beacon.scouts.values()].find((sc) => {
      const npc = npcOf(sc);
      return npc !== undefined && isAnimal(npc);
    });
    if (!animal) throw new Error("no animal came");
    // the player walks to it, a bowl cooked together in the pack
    const cell = scoutCell(animal);
    await player.enter(cell);
    const bowl = mintObject(createWallet(), "0BOWL0000000000000000000AA", "stew", cell, 2);
    await beacon.sendOp("", createWallet(), player.location!.room.id, "add", { item: bowl });
    await player.enter(cell);
    expect((await player.take("stew"))?.unique).toBe(bowl.unique);
    const fed = await player.feed("stew");
    if (typeof fed === "string") throw new Error(fed);
    expect(isAnimal(fed.npc)).toBe(true);
    // the same animal again in the window: it has had enough; and nobody else puts anything in
    const more = mintObject(createWallet(), "0MUSHROOM00000000000000AAA", "mushroom", cell);
    await beacon.sendOp("", createWallet(), player.location!.room.id, "add", { item: more });
    await player.enter(cell);
    await player.take("mushroom");
    expect(await player.feed("mushroom")).toBe("fed");
    expect(player.hasFed(animal.id)).toBe(true);
    const feeding = [...beacon.rooms.values()].find(
      (r) => r.type === "elsewhere-mud-feeding-animal",
    );
    const stranger = mintObject(createWallet(), "0STRANGER0000000000000AAAA", "berries", cell);
    expect(
      await beacon.sendOp("", createWallet(), feeding!.id, "contribute", { item: stranger }),
    ).toMatchObject({ ok: false, error: "denied" });
    // nothing yet: the DM answers on its round
    const answers: { text: string; gifts: number }[] = [];
    player.on((e) => e.type === "answer" && answers.push({ text: e.text, gifts: e.gifts.length }));
    await player.collectAnswers();
    expect(answers).toEqual([]);
    // the game closes before the DM's round: with nobody there, the DM waits; the next game,
    // back nearby, brings the DM's round and finds the answer
    await player.close();
    clock.now += 2 * 60_000;
    expect((await master.tick()).animals.answered).toBe(0);
    const later = session();
    later.on((e) => e.type === "answer" && answers.push({ text: e.text, gifts: e.gifts.length }));
    await later.enter(cell);
    expect(await later.collectAnswers()).toBe(true); // still waiting
    clock.now += 2 * 60_000;
    expect((await untilFound(master)).animals.answered).toBe(1);
    expect(await later.collectAnswers()).toBe(false);
    expect(answers).toHaveLength(1);
    expect(answers[0]?.text).toMatch(/^The /);
    expect(answers[0]?.text).toContain("iron key");
    expect((await later.inventory()).map((o) => o.birth.kind)).toContain("key");
    // the soup counts on the month's leaderboard, once
    expect(await later.givers()).toEqual([{ by: bo.account.did, name: "bo", bowls: 1 }]);
    // the room is left empty, and the next round does not answer it again
    clock.now += 2 * 60_000;
    expect((await master.tick()).animals.answered).toBe(0);
    await later.close();
  });

  test("a soup won at the lottery, given to an animal, becomes its soup stand", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    beacon.now = () => clock.now;
    const dmWallet = createWallet();
    const master = dm(beacon, clock, dmWallet);
    const session = (wallet: ReturnType<typeof createWallet>, name: string) =>
      new PlayerSession({
        client: beacon,
        servers: [SERVER],
        wallet,
        displayName: () => name,
        dm: { did: master.did, boardCell: HERE },
        now: () => clock.now,
      });
    const bo = createWallet();
    const player = session(bo, "bo");
    await player.enter(HERE);
    await untilFound(master);
    const animal = [...beacon.scouts.values()].find((sc) => {
      const npc = npcOf(sc);
      return npc !== undefined && isAnimal(npc);
    })!;
    const cell = scoutCell(animal);
    await player.enter(cell);
    // a level 3 soup the DM made (the lottery's), and a forged one a player made
    const won = mintObject(dmWallet, "0WON00000000000000000000AA", "stew", cell, 3);
    await beacon.sendOp("", createWallet(), player.location!.room.id, "add", { item: won });
    await player.enter(cell);
    await player.take("stew");
    // named for a dish in bo's cookbook: the dish of the cell it was cooked in
    const cooked = step(HERE, "north");
    const fed = await player.feed("stew", cooked);
    if (typeof fed === "string") throw new Error(fed);
    expect(fed.stand).toBe(true);
    clock.now += 2 * 60_000;
    expect((await master.tick()).animals.answered).toBe(1);
    // a stand of five where the animal stood, its keeper standing still at it
    const stand = [...beacon.rooms.values()].find((r) => r.type === "elsewhere-mud-stand")!;
    expect(cellOf(stand.location)).toBe(cell);
    expect((stand.state.rewards as unknown[]).length).toBe(5);
    clock.now += 2 * 60_000;
    await master.tick();
    const keeper = beacon.scouts.get(animal.id)!;
    expect(keeper.movement.destination).toBeUndefined();
    expect(scoutCell(keeper)).toBe(cell);
    // the stand counts all its bowls on the leaderboard, at once
    expect(await player.givers()).toEqual([{ by: bo.account.did, name: "bo", bowls: 5 }]);
    // another player takes a bowl, once; the giver takes none
    const cy = session(createWallet(), "cy");
    await cy.enter(cell);
    expect(cy.standHere).toContain(`bo's ${dishName(cooked)}`);
    // `eat` with no hearth owing a bowl takes one from the stand
    const ate = await cy.eat();
    if (!("stand" in ate) || typeof ate.stand === "string") throw new Error(JSON.stringify(ate));
    const got = ate.stand;
    expect(objectName(got[0]!)).toBe(`a bowl of ${dishName(cell)} (level 1)`);
    expect(await cy.fromStand()).toBe("taken");
    await player.enter(cell);
    expect(await player.fromStand()).toBe("yours");
    // the last bowls taken, the DM takes the sign down and the stand is gone
    for (let i = 0; i < 4; i++) {
      const w = createWallet();
      await beacon.sendOp("", w, stand.id, "collect", {});
    }
    clock.now += 2 * 60_000;
    await master.tick();
    expect(listIn(beacon.rooms.get(stand.id)?.state ?? {}, "contents")).toEqual([]);
    await player.close();
    await cy.close();
  });

  test("a piggy bank: found, coins in, drawn when the week turns, claimed from afar", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    beacon.now = () => clock.now;
    const master = dm(beacon, clock);
    const session = (name: string) =>
      new PlayerSession({
        client: beacon,
        servers: [SERVER],
        wallet: createWallet(),
        displayName: () => name,
        dm: { did: master.did, boardCell: HERE },
        now: () => clock.now,
      });
    const week = weekOf(NOON);
    const cell = bankCell(HERE, week);
    const bo = session("bo");
    const cy = session("cy");
    // the first into the cell sets the bank up
    await bo.enter(cell);
    expect(bo.location?.bank).not.toBeNull();
    expect(await bo.bankCoin()).toBe("noCoin");
    const coins = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) =>
        mintObject(createWallet(), `0COIN${tag}${i}`.padEnd(26, "0"), "coin", cell),
      );
    for (const coin of [...coins(1, "B"), ...coins(4, "C")]) {
      await beacon.sendOp("", createWallet(), bo.location!.room.id, "add", { item: coin });
    }
    await bo.enter(cell);
    await bo.take("coin");
    expect(await bo.bankCoin()).toEqual({ coins: 1, level: 1, entered: true });
    await cy.enter(cell);
    for (let i = 0; i < 4; i++) await cy.take("coin");
    expect(await cy.bankCoin()).toMatchObject({ entered: true });
    for (let i = 0; i < 3; i++) await cy.bankCoin();
    expect(await cy.bankCoin()).toBe("noCoin");
    // the DM whispers the winner, who is still about
    const cheers: string[] = [];
    for (const p of [bo, cy])
      p.on((e) => {
        if (e.type === "whisper" && e.fromDm) cheers.push(`${p === bo ? "bo" : "cy"}: ${e.text}`);
      });
    // the week turns; the DM's look comes round to the bank's part of the world
    clock.now = (week + 1) * 7 * DAY + 60_000;
    let drawn = 0;
    for (let i = 0; i < 4; i++) drawn += (await master.tick()).drawn;
    expect(drawn).toBe(1);
    const won = (await bo.prizes()).length ? bo : cy;
    const lost = won === bo ? cy : bo;
    const name = won === bo ? "bo" : "cy";
    // the win is on record for everyone, and whispered to the winner alone
    const wins = await lost.wins(week);
    expect(wins).toEqual([
      { by: won.did, name, level: 2, place: expect.any(String), coins: 5, entrants: 2 },
    ]);
    expect(wins[0]?.place).not.toBe("");
    expect(await lost.recentWins(2)).toEqual([
      { week, wins },
      { week: week - 1, wins: [] },
    ]);
    expect(cheers).toEqual([
      `${name}: Congratulations, ${name}! You won the piggy bank near ${wins[0]?.place}: a level 2 soup waits for you. Try: claim`,
    ]);
    // the winner claims a level 2 soup from wherever they are; the other has nothing
    await won.enter(HERE);
    const got = await won.claim();
    expect(got.map((g) => [g.birth.kind, g.birth.level])).toEqual([["stew", 2]]);
    expect(await lost.claim()).toEqual([]);
    // the bank, drained, is drawn no more, and the win told only once
    for (let i = 0; i < 4; i++) drawn += (await master.tick()).drawn;
    expect(drawn).toBe(1);
    expect(await lost.wins(week)).toHaveLength(1);
    expect(cheers).toHaveLength(1);
    await bo.close();
    await cy.close();
  });

  test("a prize drawn before wins were told of is told of when the DM comes upon it", async () => {
    const beacon = new FakeBeacon();
    const clock = { now: NOON };
    beacon.now = () => clock.now;
    const wallet = createWallet();
    const master = dm(beacon, clock, wallet);
    const winner = new PlayerSession({
      client: beacon,
      servers: [SERVER],
      wallet: createWallet(),
      displayName: () => "ThatGuy!",
      dm: { did: master.did, boardCell: HERE },
      now: () => clock.now,
    });
    await winner.enter(HERE); // publishes the profile that names them and their mailbox
    const week = weekOf(NOON) - 1;
    const cell = bankCell(HERE, week);
    const { room: prize } = await ensureRoom(
      beacon,
      SERVER,
      wallet,
      prizeSpec(master.did, winner.did, week, cell),
    );
    const soup = mintObject(wallet, prizeSoupUnique("an old bank"), "stew", cell, 5);
    await beacon.sendOp("", wallet, prize.id, "add", { item: soup });
    // a prize a player placed for themselves, with a soup the DM made in it, is no win
    const cheat = createWallet();
    const { room: forged } = await ensureRoom(
      beacon,
      SERVER,
      cheat,
      prizeSpec(master.did, cheat.account.did, week, cell),
    );
    const theirs = mintObject(wallet, prizeSoupUnique("no bank"), "stew", cell, 5);
    await beacon.sendOp("", cheat, forged.id, "add", { item: theirs });
    for (let i = 0; i < SWEEP_ROUNDS; i++) await master.tick();
    clock.now += 2 * 60_000; // past what the arrival read of the winners keeps
    expect(await winner.wins(week)).toEqual([
      {
        by: winner.did,
        name: "ThatGuy!",
        level: 5,
        place: expect.any(String),
        coins: 0,
        entrants: 0,
      },
    ]);
    expect(beacon.calls.filter((c) => c === `mail:${winner.did}`)).toHaveLength(1);
    await winner.close();
  });
});
