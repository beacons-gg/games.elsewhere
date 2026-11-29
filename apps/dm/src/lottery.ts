/**
 * The weekly lottery (`doc/lore.md`): when the week turns, each piggy bank of the week gone with
 * coins in it is drawn. The DM picks a winner from its entrants (the same pick however often it
 * looks, and nobody else can know it beforehand: `drawWinner`), leaves them a prize at the bank, a soup of the bank's level only they may
 * take, and takes every coin out, so the empty bank closes. The DM finds the banks by looking at
 * a quarter of the world each round; every write has an id from the bank's, so a restart or a
 * second look draws nothing twice. Each win is made much of: a record in the week's winners at
 * the spawn, which every game reads, and a whisper to the winner. A win that could not be told
 * at the draw, or a prize drawn before wins were told of, is told when the look comes upon its
 * prize, with what the prize shows.
 */
import type { OpaqueItem, Room } from "@beaconsgg/protocol-types";
import { parseGlobalId } from "@beaconsgg/protocol-types";
import { signUtf8 } from "@beaconsgg/identity";
import {
  BANK_TYPE,
  bankLevel,
  cellOf,
  cheerWhispers,
  coinsIn,
  coinsOf,
  contributorsOf,
  drawText,
  drawWinner,
  isBankOf,
  isDmBank,
  listIn,
  plainText,
  PRIZE_TYPE,
  prizeSoupUnique,
  prizeSpec,
  prizeUnique,
  soupLevelOf,
  weekOf,
  winnerName,
  winnersSpec,
  winUnique,
  type Win,
} from "@elsewhere/game";
import { ensureRoom, mintObject, mintWin, type Mailbox } from "@elsewhere/player";
import { RecordRoom, type RecordRoomOptions } from "./records.js";
import { SWEEP_ROUNDS, sendDmOp, sweepCells } from "./sweep.js";

/** How many weeks back a bank is still drawn, for a DM that was away when the week turned. */
const WEEKS_BACK = 2;

/** A soup won, to be told of: its id, and what the DM knows of the bank it came from. */
interface Won {
  soupId: string;
  level: number;
  /** The bank's cell, for the place's name; undefined when it is not known. */
  cell: string | undefined;
  coins: number;
  entrants: number;
}

export class Lottery {
  private round = 0;
  /** The week whose draws are all done: a full sweep found nothing due, and nothing failed. */
  private doneWeek: number | undefined;
  /** Whether this week's sweep so far found anything due or failed. */
  private busy = false;
  /** The prizes whose wins are on record, by id: not read again. */
  private readonly told = new Set<string>();
  /** The weeks' winners rooms, by week. */
  private readonly winners = new Map<number, RecordRoom>();

  constructor(
    private readonly options: RecordRoomOptions & {
      /** Where the week's winners are kept: the spawn. */
      cell: string;
      /** For a winner's name, from their profile, and the whisper to them. */
      mailbox: Pick<Mailbox, "profileOf" | "send">;
      log?: (line: string) => void;
    },
  ) {}

  private get dm(): string {
    return this.options.wallet.account.did;
  }

  /** Draw the banks of weeks gone in this round's share of the world. Returns how many. */
  async tick(now: number): Promise<number> {
    const week = weekOf(now);
    if (this.doneWeek === week) return 0;
    const cells = sweepCells(this.round++);
    const past = Array.from({ length: WEEKS_BACK }, (_, i) => week - 1 - i);
    const found = (await this.options.world.discover(cells, [BANK_TYPE, PRIZE_TYPE])).filter(
      (r) => Number(r.summary?.count ?? 1) > 0,
    );
    const due = found.filter((b) => b.type === BANK_TYPE && past.some((w) => isBankOf(b, w)));
    let drawn = 0;
    for (const { id, location } of due) {
      this.busy = true;
      try {
        const w = past.find((x) => isBankOf({ id, location }, x)) ?? week - 1;
        if (await this.draw(id, w)) drawn++;
      } catch (err) {
        this.options.log?.(`a piggy bank: ${String(err)}`);
      }
    }
    // The prizes not told of yet, read together, told one after another.
    const untold = found.filter(
      (p) => p.type === PRIZE_TYPE && p.mintedBy?.id === this.dm && !this.told.has(p.id),
    );
    const prizes = await Promise.all(
      untold.map((p) => this.options.world.resolve(p.id).catch(() => null)),
    );
    for (const prize of prizes) {
      if (!prize) continue;
      try {
        await this.tellPrize(prize, past);
        this.told.add(prize.id);
      } catch (err) {
        this.options.log?.(`a lottery prize: ${String(err)}`);
      }
    }
    // A whole sweep with nothing due: this week's draws are done until the next turns.
    if (this.round % SWEEP_ROUNDS === 0) {
      if (!this.busy) this.doneWeek = week;
      this.busy = false;
    }
    return drawn;
  }

  /**
   * Draw one bank of a week gone: its soup into the winner's prize for that week, then its
   * coins out. A bank whose soup is in a prize already is only emptied. True when drawn now.
   */
  private async draw(id: string, week: number): Promise<boolean> {
    const { client, wallet, write, world } = this.options;
    const dm = this.dm;
    const bank = await world.resolve(id);
    if (!bank || !isDmBank(bank, dm)) return false;
    // Seeded by the DM's own signature, which only the DM can make: Ed25519 signs the same text
    // the same way every time, so the pick holds however often the DM looks.
    const winner = drawWinner(bank, signUtf8(drawText(id), wallet.account.root.privateKey));
    const coins = coinsIn(bank);
    if (!winner || coins === 0) return false;
    const cell = cellOf(bank.location);
    const { room: prize } = await ensureRoom(
      client,
      write,
      wallet,
      prizeSpec(dm, winner, week, cell),
    );
    const soupId = prizeSoupUnique(id);
    const drawnBefore = listIn<OpaqueItem>(prize.state, "contents").some(
      (i) => i.unique === soupId,
    );
    if (!drawnBefore) {
      const soup = mintObject(wallet, soupId, "stew", cell, bankLevel(coins));
      await sendDmOp(this.options, prize.id, "add", { item: soup });
    }
    // Told before the coins come out, while the bank still says how many and by whom. A win
    // that cannot be told holds up no draw: its prize is told of when the look comes upon it.
    const won = {
      soupId,
      level: bankLevel(coins),
      cell,
      coins,
      entrants: contributorsOf(bank).length,
    };
    await this.tell(winner, week, [won]).then(
      () => this.told.add(prize.id),
      (err: unknown) => this.options.log?.(`the win of ${id} is not told yet: ${String(err)}`),
    );
    for (const coin of coinsOf(bank))
      await sendDmOp(this.options, id, "take", { item: coin.unique });
    if (drawnBefore) return false;
    this.options.log?.(`drew the piggy bank ${id}: a level ${bankLevel(coins)} soup`);
    return true;
  }

  /**
   * A prize of a week gone, with each soup in it told of as won. Only a prize the DM placed
   * counts: the winner is the one it lets take, the week the one whose prize id it has; another
   * is let be. The place is its cell's when it holds one soup; more were won at banks it does
   * not say.
   */
  private async tellPrize(prize: Room, past: readonly number[]): Promise<void> {
    const role = prize.policy.ops.take?.role;
    const winner = Array.isArray(role) && role.length === 1 ? role[0] : undefined;
    if (prize.placedBy !== this.dm || !winner) return;
    const unique = parseGlobalId(prize.id)?.unique;
    const week = past.find((w) => prizeUnique(this.dm, winner, w) === unique);
    if (week === undefined) return;
    const soups = listIn<OpaqueItem>(prize.state, "contents").filter(
      (soup) => soup.mintedBy?.id === this.dm,
    );
    const cell = soups.length === 1 ? cellOf(prize.location) : undefined;
    const won = soups.map((soup) => ({
      soupId: soup.unique,
      level: soupLevelOf(soup) ?? 1,
      cell,
      coins: 0,
      entrants: 0,
    }));
    await this.tell(winner, week, won);
  }

  /**
   * Put a winner's soups on record in their week's winners, each once, and whisper them once for
   * all of them. The name is the one their profile gives now; the place, the bank's cell's, when
   * it is known. A whisper that does not go is let be.
   */
  private async tell(winner: string, week: number, soups: readonly Won[]): Promise<void> {
    const { wallet, world, mailbox, log } = this.options;
    const winners = await this.winnersOf(week);
    const untold = soups.filter((s) => !winners.has(winUnique(s.soupId)));
    if (untold.length === 0) return;
    const profile = await mailbox.profileOf(winner).catch(() => null);
    const name = plainText(profile?.displayName ?? "");
    const wins: Win[] = [];
    for (const { soupId, cell, ...won } of untold) {
      const place = cell
        ? await world.describe(cell).then(
            (d) => d.name,
            () => "",
          )
        : "";
      const win: Win = { ...won, by: winner, name, place };
      await winners.add(mintWin(wallet, winUnique(soupId), win));
      log?.(`a level ${win.level} soup to ${winnerName(win)} (${winner})`);
      wins.push(win);
    }
    const best = wins.reduce((a, b) => (b.level > a.level ? b : a));
    await this.cheer(best).catch((err: unknown) =>
      log?.(`no whisper to the winner: ${String(err)}`),
    );
  }

  /** A week's winners room, placed if need be; only the weeks still drawn are kept. */
  private async winnersOf(week: number): Promise<RecordRoom> {
    const known = this.winners.get(week);
    if (known) return known;
    const spec = winnersSpec(this.options.cell, this.dm, week);
    const room = await RecordRoom.open(this.options, spec, `the winners of week ${week}`);
    for (const w of this.winners.keys()) if (w < week - WEEKS_BACK) this.winners.delete(w);
    this.winners.set(week, room);
    return room;
  }

  /** Whisper the winner, in the shorter words if the longer will not fit. */
  private async cheer(win: Win): Promise<void> {
    for (const text of cheerWhispers(win)) {
      const sent = await this.options.mailbox.send(win.by, text);
      if (sent !== "tooLong") return;
    }
  }
}
