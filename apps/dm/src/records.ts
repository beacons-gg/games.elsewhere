/**
 * A room the DM keeps records in, at the spawn, that only it adds to: the month's leaderboard,
 * the week's winners. A server keeps a second copy of an item added twice, so the room's records
 * are read once, when it is opened, and each is added only once after.
 */
import type { Wallet } from "@beaconsgg/identity";
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import { listIn } from "@elsewhere/game";
import {
  ensureRoom,
  type BeaconClient,
  type RoomSpec,
  type ServerRef,
  type WorldReader,
} from "@elsewhere/player";

export interface RecordRoomOptions {
  client: BeaconClient;
  wallet: Wallet;
  write: ServerRef;
  world: WorldReader;
}

export class RecordRoom {
  private constructor(
    private readonly options: RecordRoomOptions,
    readonly id: string,
    private readonly recorded: Set<string>,
  ) {}

  /**
   * The room, placed if need be, with the records it holds. One somebody else placed first, at
   * the id, is not the DM's and is not written to: `what` names it in the refusal.
   */
  static async open(options: RecordRoomOptions, spec: RoomSpec, what: string): Promise<RecordRoom> {
    const { client, wallet, write } = options;
    const { room } = await ensureRoom(client, write, wallet, spec);
    if (room.placedBy !== wallet.account.did) throw new Error(`${what} is not this DM's`);
    const recorded = new Set(listIn<OpaqueItem>(room.state, "contents").map((i) => i.unique));
    return new RecordRoom(options, room.id, recorded);
  }

  has(unique: string): boolean {
    return this.recorded.has(unique);
  }

  /** Add a record, once. */
  async add(item: OpaqueItem): Promise<void> {
    if (this.recorded.has(item.unique)) return;
    const { client, wallet, world } = this.options;
    const sent = await client.sendOp(world.originOf(this.id), wallet, this.id, "add", { item });
    if (!sent.ok) throw new Error(`a record in ${this.id}: ${sent.error}`);
    this.recorded.add(item.unique);
  }
}
