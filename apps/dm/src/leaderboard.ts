/**
 * The DM's leaderboard (`doc/lore.md`): one room a month at the spawn, the DM alone writing a
 * record for each soup given. Anything that sees soup given (an animal's feeding, a stand set up)
 * records it here, once (`RecordRoom`).
 */
import { givenUnique, leaderboardSpec, monthOf, type Given } from "@elsewhere/game";
import { mintGiven } from "@elsewhere/player";
import { RecordRoom, type RecordRoomOptions } from "./records.js";

/** Count a soup given, once, by an id from what was given, on the board of the month it was. */
export type RecordGiven = (source: string, given: Given, atMs: number) => Promise<void>;

export class Leaderboard {
  /** This month's board, and the records it holds. */
  private month: { month: string; room: RecordRoom } | undefined;

  constructor(
    private readonly options: RecordRoomOptions & {
      /** Where the board stands: the spawn. */
      cell: string;
    },
  ) {}

  readonly record: RecordGiven = async (source, given, atMs) => {
    const board = await this.board(monthOf(atMs));
    const unique = givenUnique(source);
    if (!board.has(unique)) await board.add(mintGiven(this.options.wallet, unique, given));
  };

  /** The month's board, placed if need be, with the records it holds. */
  private async board(month: string): Promise<RecordRoom> {
    if (this.month?.month === month) return this.month.room;
    const spec = leaderboardSpec(this.options.cell, this.options.wallet.account.did, month);
    const room = await RecordRoom.open(this.options, spec, `the leaderboard for ${month}`);
    this.month = { month, room };
    return room;
  }
}
