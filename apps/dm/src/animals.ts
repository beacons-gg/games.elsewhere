/**
 * The DM's animals (`doc/lore.md`): it looks for players a few parts of the world at a time, and
 * keeps six animals in each area a player is in (`ANIMALS_PER_AREA`). An animal starts a short
 * walk from the player and steps a cell a round, wandering, and heading back toward the nearest
 * player once it has wandered off from them. An area nobody is in any more is let go: its animals are
 * no longer reported, and stand where they were until their report runs out, an hour later.
 *
 * Where an animal is lives on the server alone, as its scout: each round reads every animal's
 * last leg from it, so a DM that restarts carries on as if it had not.
 */
import type { Wallet } from "@beaconsgg/identity";
import type { OpaqueItem, Room, RoomSummary, ScoutSummary } from "@beaconsgg/protocol-types";
import {
  ANIMAL_FEEDING_TYPE,
  animalAnswer,
  animalArea,
  animalFed,
  answerUnique,
  giftUnique,
  isAnswerOf,
  stateMs,
  listIn,
  objectsIn,
  cellCenter,
  isDmStand,
  dishName,
  feedingDish,
  signOf,
  signUnique,
  standAnswer,
  standBowls,
  standBowlSpecs,
  standOpen,
  standSoup,
  standSpec,
  STAND_TYPE,
  trustedSoupLevel,
  type NpcName,
  animalStart,
  animalStep,
  animalsOf,
  cellOf,
  closest,
  isAnimal,
  neighborhood,
  npcMovement,
  npcOf,
  weekOf,
  type Animal,
  type NpcLeg,
} from "@elsewhere/game";
import {
  ensureRoom,
  isPlayerScout,
  mintAnswer,
  mintObject,
  mintObjects,
  mintSign,
  scoutCell,
  type BeaconClient,
  type ServerRef,
  type WorldReader,
} from "@elsewhere/player";
import type { RecordGiven } from "./leaderboard.js";
import { cancelNpcScouts, reportNpcScout } from "./scouts.js";
import { sendDmOp, sweepCells } from "./sweep.js";

/** How long an animal takes over a cell: about the DM's round, at a walk. */
export const ANIMAL_STEP_MS = 2 * 60_000;
/** An animal's report outlives its area by about an hour: a server keeps one an hour at most. */
const ANIMAL_TTL_SEC = 58 * 60;
/** How often a keeper standing at its stand is reported again: well inside its report's hour. */
const KEEPER_REPORT_MS = 20 * 60_000;

export interface AnimalKeeperOptions {
  client: BeaconClient;
  wallet: Wallet;
  /** Where the animals are reported. */
  write: ServerRef;
  world: WorldReader;
  /** Counts a soup given on the leaderboard. */
  record: RecordGiven;
  log?: (line: string) => void;
}

/** What a round with the animals did. */
export interface AnimalRound {
  /** The areas with a player in them. */
  areas: number;
  /** The animals reported. */
  reported: number;
  /** The feedings answered. */
  answered: number;
}

export class AnimalKeeper {
  /** The animals walked at the last round, by id: withdrawn when the DM shuts down. */
  private walked = new Set<string>();
  /** The areas a player was in at the last round: looked at again first. */
  private active: string[] = [];
  /** The feedings this process has settled, while they stand, so they are not read again. */
  private readonly settled = new Set<string>();
  private round = 0;

  constructor(private readonly options: AnimalKeeperOptions) {}

  private get did(): string {
    return this.options.wallet.account.did;
  }

  /**
   * The cells to look in this round: a share of the world, so all of it is looked at every few
   * rounds, and the areas players were last in with those beside them, so a player who walks on is
   * not lost.
   */
  private lookCells(): string[] {
    return [...new Set([...sweepCells(this.round), ...this.active.flatMap(neighborhood)])];
  }

  async tick(now: number): Promise<AnimalRound> {
    const looked = this.lookCells();
    const scouts = await this.options.world.scoutsIn(looked);
    this.round++;
    // Every player's cell, by area: new animals are sent from the one nearest the start of the
    // area's cells, and one that wanders off heads back toward the nearest. And what each goes
    // by, for the leaderboard.
    const players = new Map<string, string[]>();
    const names = new Map<string, string>();
    for (const scout of scouts) {
      if (!isPlayerScout(scout) || scout.owner.id === this.did) continue;
      if (scout.name) names.set(scout.owner.id, scout.name);
      const cell = scoutCell(scout);
      const area = animalArea(cell);
      const here = players.get(area);
      if (here) here.push(cell);
      else players.set(area, [cell]);
    }
    // An area new this round is looked around too, where this round's look did not reach: an
    // animal of its may be over the edge of the part of the world just looked at.
    const fresh = [...players.keys()].filter((area) => !this.active.includes(area));
    const unlooked = fresh
      .flatMap(neighborhood)
      .filter((cell) => !looked.some((l) => cell.startsWith(l)));
    const all = unlooked.length
      ? [...scouts, ...(await this.options.world.scoutsIn(unlooked))]
      : scouts;
    this.active = [...players.keys()].sort();
    // Where each of the DM's animals is lives on the server, as its scout.
    const own = new Map<string, ScoutSummary>();
    for (const scout of all) {
      const npc = npcOf(scout);
      if (scout.owner.id === this.did && npc && isAnimal(npc)) own.set(scout.id, scout);
    }
    const week = weekOf(now);
    const turn = Math.floor(now / ANIMAL_STEP_MS);
    const wanted = [...players].flatMap(([area, cells]) =>
      animalsOf(this.did, area, week).map((animal) => ({ animal, cells })),
    );
    // The feedings to answer and the stands running, around the areas with players. An animal
    // minding a stand stands at it, and is neither walked nor withdrawn until it is bare.
    const around = [...new Set(this.active.flatMap(neighborhood))];
    const found = await this.options.world.discover(around, [ANIMAL_FEEDING_TYPE, STAND_TYPE]);
    const keepers = await this.standKeepers(found.filter((r) => r.type === STAND_TYPE));
    let reported = 0;
    const report = async (unique: string, npc: NpcName, movement: ScoutSummary["movement"]) => {
      try {
        await reportNpcScout(this.options.client, this.options.write, this.options.wallet, {
          unique,
          npc,
          movement,
          ttlSec: ANIMAL_TTL_SEC,
        });
        reported++;
      } catch (err) {
        this.options.log?.(`an animal: ${String(err)}`);
      }
    };
    await Promise.all([
      ...wanted.map(async ({ animal, cells }) => {
        if (keepers.has(animal.unique)) return;
        const leg = nextLeg(animal, cells, own.get(animal.unique), now, turn);
        if (leg) await report(animal.unique, animal.kind, npcMovement(leg, ANIMAL_STEP_MS));
      }),
      ...[...keepers].map(async ([unique, { npc, cell }]) => {
        if (standing(own.get(unique), cell, now)) return;
        await report(unique, npc, {
          lastKnownLocation: cellCenter(cell),
          locationTimestamp: new Date(now).toISOString(),
          speedKmh: 0,
        });
      }),
    ]);
    this.walked = new Set([...wanted.map(({ animal }) => animal.unique), ...keepers.keys()]);
    // An area nobody is in is let go: its animals stand until their reports run out. Around an
    // area still with a player in it, an animal no longer wanted is last week's, and is
    // withdrawn, so the new ones are not seen beside it. Animals stray past their area's edge,
    // so its neighbors count.
    const turned = [...own.values()].filter(
      (s) => !this.walked.has(s.id) && around.some((c) => scoutCell(s).startsWith(c)),
    );
    await this.cancel(turned.map((s) => s.id));
    const feedings = found.filter((r) => r.type === ANIMAL_FEEDING_TYPE).map((r) => r.id);
    const answered = await this.answerFeedings(feedings, names, new Set(keepers.keys()));
    return { areas: players.size, reported, answered };
  }

  /**
   * The animals minding stands with bowls left, by scout id, with where they stand. A bare stand
   * has its sign taken down, which empties it, so the server closes it, and its keeper walks
   * again.
   */
  private async standKeepers(
    stands: readonly RoomSummary[],
  ): Promise<Map<string, { npc: NpcName; cell: string }>> {
    const keepers = new Map<string, { npc: NpcName; cell: string }>();
    const { world } = this.options;
    // Only the DM's own stands: anyone may place a room of the type.
    const own = stands.filter((r) => isDmStand(r, this.did));
    await Promise.all(
      own.map(async ({ id }) => {
        const stand = await world.resolve(id).catch(() => null);
        const sign = stand && stand.placedBy === this.did ? signOf(stand, this.did) : undefined;
        if (!stand || !sign) return;
        if (standOpen(stand)) {
          keepers.set(sign.keeper, { npc: sign.npc, cell: cellOf(stand.location) });
          return;
        }
        try {
          for (const item of listIn<OpaqueItem>(stand.state, "contents")) {
            await this.send(id, "take", { item: item.unique });
          }
        } catch (err) {
          this.options.log?.(`a bare stand: ${String(err)}`);
        }
      }),
    );
    return keepers;
  }

  /**
   * Answer the feedings of the DM's animals in some cells: in each, the animal eats what it was
   * given and answers (`animalAnswer`). Every write has an id from the feeding's, so an answer half made before a
   * failure is finished next round, never made twice.
   */
  private async answerFeedings(
    feedings: readonly string[],
    names: ReadonlyMap<string, string>,
    keepers: ReadonlySet<string>,
  ): Promise<number> {
    // A feeding settled stays settled: answered and eaten, or not one of this DM's.
    const live = new Set(feedings);
    for (const id of this.settled) if (!live.has(id)) this.settled.delete(id);
    const made = await Promise.all(
      [...live]
        .filter((id) => !this.settled.has(id))
        .map((id) =>
          this.answer(id, names, keepers).catch((err: unknown) => {
            this.options.log?.(`a feeding: ${String(err)}`);
            return false;
          }),
        ),
    );
    return made.filter(Boolean).length;
  }

  /**
   * Answer one feeding of one of the DM's animals: its gifts, then the answer, then the animal
   * eats the food. One answered but with the food still in it is finished. True when this call
   * made the answer.
   */
  private async answer(
    id: string,
    names: ReadonlyMap<string, string>,
    keepers: ReadonlySet<string>,
  ): Promise<boolean> {
    const { wallet, world } = this.options;
    const room = await world.resolve(id);
    if (!room) return false;
    const animal = animalFed(this.did, room);
    if (!animal) {
      this.settled.add(id);
      return false;
    }
    const send = (op: string, params: Record<string, unknown>) => this.send(id, op, params);
    const contents = listIn<OpaqueItem>(room.state, "contents");
    const food = objectsIn<OpaqueItem>(room).find((i) => i.owner === room.placedBy);
    const made = contents.some((i) => isAnswerOf(this.did, id, i));
    const level = food && trustedSoupLevel(food, this.did);
    const name = names.get(room.placedBy) ?? "";
    // An animal minding a stand already eats a soup fit for another one itself, as a soup cooked
    // together: one stand at a time.
    const busy = keepers.has(animal.unique);
    const bowls = level === undefined || busy ? 0 : standBowls(level);
    if (!made) {
      if (!food) return false; // placed, and its food not in yet
      const text = bowls
        ? await this.setUpStand(room, animal, name || "someone", bowls)
        : // a soup not made a stand of is answered as one cooked together at most
          await this.leaveGifts(
            room,
            animal,
            level === undefined ? level : Math.min(level, 2),
            contents,
          );
      await send("add", { item: mintAnswer(wallet, answerUnique(id), text) });
    }
    // A soup given counts on the month's leaderboard, a stand's bowls all at once, after the
    // answer so a failure here never keeps the player waiting; the animal eats it only once it
    // is counted, so a failure is tried again next round.
    if (level !== undefined) {
      const at = stateMs(room.state, "placedAt");
      await this.options.record(id, { by: room.placedBy, name, bowls: bowls || 1 }, at);
    }
    // The animal eats it.
    if (food) await send("take", { item: food.unique });
    this.settled.add(id);
    return !made;
  }

  /** An animal's answer to a soup or something raw: its thanks, and any gifts, left in the room. */
  private async leaveGifts(
    room: Room,
    animal: Animal,
    level: number | undefined,
    contents: readonly OpaqueItem[],
  ): Promise<string> {
    const cell = cellOf(room.location);
    const week = weekOf(stateMs(room.state, "placedAt"));
    const answer = animalAnswer(room.id, animal.kind, level, cell, week);
    await Promise.all(
      answer.gifts.map(async (kind, slot) => {
        const unique = giftUnique(room.id, slot);
        if (contents.some((c) => c.unique === unique)) return;
        const item = mintObject(this.options.wallet, unique, kind, cell);
        await this.send(room.id, "add", { item });
      }),
    );
    return answer.text;
  }

  /**
   * A soup good for a stand: the animal sets one up where it was fed, with its sign and its
   * bowls, named for the giver and a dish from their cookbook. Placed once, by an id from the
   * feeding's. The answer says so.
   */
  private async setUpStand(
    room: Room,
    animal: Animal,
    name: string,
    bowls: number,
  ): Promise<string> {
    const { client, wallet, write } = this.options;
    const cell = cellOf(room.location);
    const soup = standSoup(name, feedingDish(room) ?? dishName(cell));
    const sign = { keeper: animal.unique, npc: animal.kind, by: room.placedBy, name, soup };
    await ensureRoom(client, write, wallet, {
      ...standSpec(room.id, cell, this.did, sign),
      initialContents: [mintSign(wallet, signUnique(room.id), sign)],
      initialRewards: mintObjects(wallet, cell, standBowlSpecs(room.id, bowls)),
    });
    return standAnswer(sign, bowls);
  }

  /** An op of the DM's on a room; a thing already gone is no failure. */
  private send(id: string, op: string, params: Record<string, unknown>): Promise<void> {
    return sendDmOp(this.options, id, op, params);
  }

  /** Withdraw the animals walked at the last round. Called when the DM shuts down. */
  async stop(): Promise<void> {
    await this.cancel(this.walked);
    this.walked.clear();
  }

  private cancel(uniques: Iterable<string>): Promise<void> {
    const { client, write, wallet } = this.options;
    return cancelNpcScouts(client, write, wallet, uniques);
  }
}

/**
 * An animal's next leg: on from where its scout was headed, or, new to the map, from a walk away
 * from the player nearest the start of its area's cells; toward the nearest of `players`, the
 * cells of the players in its area, once it has wandered off from them. None while its last leg
 * has not had its time, so a DM that ticks faster than an animal walks does not hurry it.
 */
function nextLeg(
  animal: Animal,
  players: readonly string[],
  scout: ScoutSummary | undefined,
  now: number,
  turn: number,
): NpcLeg | undefined {
  const last = scout && {
    from: cellOf(scout.movement.lastKnownLocation),
    to: scoutCell(scout),
    startedAt: Date.parse(scout.movement.locationTimestamp),
  };
  if (last && now < last.startedAt + ANIMAL_STEP_MS) return undefined;
  const from =
    last?.to ??
    animalStart(
      animal.unique,
      players.reduce((a, b) => (b < a ? b : a)),
    );
  return {
    from,
    to: animalStep(animal, from, last?.from, turn, closest(players, from)),
    startedAt: now,
  };
}

/** Whether a keeper's scout already stands at its stand, reported lately enough. */
function standing(scout: ScoutSummary | undefined, cell: string, now: number): boolean {
  if (!scout || scout.movement.destination) return false;
  const at = Date.parse(scout.movement.locationTimestamp);
  return cellOf(scout.movement.lastKnownLocation) === cell && now - at < KEEPER_REPORT_MS;
}
