/**
 * Objects as a player handles them: minting one, and moving one between rooms. A move is two
 * ops the server adjudicates, out of one room and into another: an object exists in one room at a
 * time, and a contested take has one winner. If the second op is refused, the object goes back.
 */
import type { Wallet } from "@beaconsgg/identity";
import { signItemProvenance, walletMinter } from "@beaconsgg/identity";
import type { OpaqueItem, OpResult, Room } from "@beaconsgg/protocol-types";
import {
  ANSWER_CLASS,
  ANSWER_KIND,
  answerBirth,
  GIVEN_CLASS,
  LINK_CLASS,
  linkBirth,
  type Link,
  SIGN_CLASS,
  signBirth,
  type Sign,
  givenBirth,
  type Given,
  NOTICE_CLASS,
  objectBirth,
  objectMatch,
  POSTCARD_CLASS,
  type NoticeBirth,
  type ObjectKindName,
  type ObjectSpec,
  type PostcardBirth,
  WIN_CLASS,
  winBirth,
  type Win,
} from "@elsewhere/game";
import type { BeaconWrites } from "./beacon.js";

/** A signed object, ready to put in a room. */
export function mintObject(
  wallet: Wallet,
  unique: string,
  kind: ObjectKindName,
  origin: string,
  level?: number,
): OpaqueItem {
  const birth = objectBirth(kind, origin, level);
  return {
    unique,
    birth,
    mintedBy: signItemProvenance({ unique, birth }, walletMinter(wallet)),
    match: objectMatch(kind),
  };
}

/** Several signed objects of one origin. */
export function mintObjects(
  wallet: Wallet,
  origin: string,
  specs: readonly ObjectSpec[],
): OpaqueItem[] {
  return specs.map((o) => mintObject(wallet, o.unique, o.kind, origin, o.level));
}

/** A signed record of a class: a body the game writes, not a thing to carry. */
function mintRecord(wallet: Wallet, unique: string, body: object, cls: string): OpaqueItem {
  const birth: Record<string, unknown> = { ...body };
  return {
    unique,
    birth,
    mintedBy: signItemProvenance({ unique, birth }, walletMinter(wallet)),
    match: { class: cls },
  };
}

/** A signed answer to a feeding: what an animal did. The DM mints these. */
export function mintAnswer(wallet: Wallet, unique: string, text: string): OpaqueItem {
  const record = mintRecord(wallet, unique, answerBirth(text), ANSWER_CLASS);
  // A feeding's accept rule reads the kind, as it does of the food and the gifts.
  return { ...record, match: { class: ANSWER_CLASS, tags: { kind: [ANSWER_KIND] } } };
}

/** A signed sign for a soup stand: who runs it, who gave it, its soup. The DM mints these. */
export function mintSign(wallet: Wallet, unique: string, sign: Sign): OpaqueItem {
  return mintRecord(wallet, unique, signBirth(sign), SIGN_CLASS);
}

/** A signed record of where a door leads, minted by the player who went through first. */
export function mintLink(wallet: Wallet, unique: string, link: Link): OpaqueItem {
  return mintRecord(wallet, unique, linkBirth(link), LINK_CLASS);
}

/** A signed record of a soup given, for the leaderboard. The DM mints these. */
export function mintGiven(wallet: Wallet, unique: string, given: Given): OpaqueItem {
  return mintRecord(wallet, unique, givenBirth(given), GIVEN_CLASS);
}

/** A signed record of a lottery win, for the week's winners. The DM mints these. */
export function mintWin(wallet: Wallet, unique: string, win: Win): OpaqueItem {
  return mintRecord(wallet, unique, winBirth(win), WIN_CLASS);
}

/** A signed notice for the board. The DM mints these; nothing else accepts them. */
export function mintNotice(wallet: Wallet, unique: string, notice: NoticeBirth): OpaqueItem {
  return mintRecord(wallet, unique, notice, NOTICE_CLASS);
}

/** A signed postcard for a wall, minted by the player who writes it. */
export function mintPostcard(wallet: Wallet, unique: string, card: PostcardBirth): OpaqueItem {
  return mintRecord(wallet, unique, card, POSTCARD_CLASS);
}

/** The server said no. `code` is Beacon's refusal code: `gone`, `full`, `denied`, ... */
export class RefusedError extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "RefusedError";
  }
}

/** A move that was refused after the object had already left its room, and could not be put back. */
export class StrandedError extends RefusedError {
  constructor(
    readonly refusal: RefusedError,
    readonly item: OpaqueItem,
    readonly putBack: unknown,
  ) {
    super(refusal.code, refusal.message);
    this.name = "StrandedError";
  }
}

function unwrap(result: OpResult): { version: number; result: Record<string, unknown> } {
  if (!result.ok) throw new RefusedError(result.error, result.message);
  return { version: result.version, result: (result.result ?? {}) as Record<string, unknown> };
}

/** What a move did: the object, and each room's version after its op. */
export interface Moved {
  item: OpaqueItem;
  fromVersion: number;
  toVersion: number;
}

/** The object ops of one player, bound to their wallet; each goes to the room's own server. */
export interface ObjectOps {
  /** Take an object out of a room. The server hands it back with the player as its owner. */
  take(room: Room, unique: string): Promise<{ item: OpaqueItem; version: number }>;
  /** Put an object the player holds into a room: `add` to a cell, `contribute` anywhere else. */
  put(room: Room, item: OpaqueItem): Promise<{ version: number }>;
  /**
   * Move an object from one room to another. When the destination refuses, the object is put
   * back where it came from and the refusal is thrown; if even that fails, a `StrandedError`.
   * `reshape` changes what the destination is sent (its `match`, say); the way back sends it as
   * it was.
   */
  move(
    from: Room,
    to: Room,
    unique: string,
    reshape?: (item: OpaqueItem) => OpaqueItem,
  ): Promise<Moved>;
  /** Ask a room for what its grant pays this player, if anything. */
  collect(room: Room): Promise<{ granted: OpaqueItem[]; version: number }>;
  /** Leave a reaction of a kind on something a room holds. */
  react(room: Room, target: string, kind: string): Promise<{ version: number }>;
}

export function objectOps(
  client: BeaconWrites,
  wallet: Wallet,
  /** The origin a room's ops go to: the server that minted its id. */
  originOf: (roomId: string) => string,
): ObjectOps {
  const send = (room: Room, op: string, params: Record<string, unknown>) =>
    client.sendOp(originOf(room.id), wallet, room.id, op, params).then(unwrap);
  const take = async (room: Room, unique: string) => {
    const { version, result } = await send(room, "take", { item: unique });
    return { item: result.item as OpaqueItem, version };
  };
  const put = async (room: Room, item: OpaqueItem) => {
    // The server sets `owner` itself; an item is sent in without one.
    const { owner: _owner, ...sent } = item;
    // `contribute` keeps it the player's (a pack, a puzzle, a feeding); a room with only `add`
    // (a cell) leaves it for anyone.
    const op = room.policy.ops.contribute ? "contribute" : "add";
    return { version: (await send(room, op, { item: sent })).version };
  };
  return {
    take,
    put,
    async collect(room) {
      const { version, result } = await send(room, "collect", {});
      const granted = Array.isArray(result.granted) ? (result.granted as OpaqueItem[]) : [];
      return { granted, version };
    },
    async react(room, target, kind) {
      return { version: (await send(room, "react", { target, kind })).version };
    },
    async move(from, to, unique, reshape = (i) => i) {
      const { item, version: fromVersion } = await take(from, unique);
      try {
        const sent = reshape(item);
        const { version: toVersion } = await put(to, sent);
        return { item: sent, fromVersion, toVersion };
      } catch (err) {
        if (!(err instanceof RefusedError)) throw err;
        try {
          await put(from, item);
        } catch (back) {
          throw new StrandedError(err, item, back);
        }
        throw err;
      }
    },
  };
}
