/**
 * Soup stands (`doc/lore.md`): a level 3, 4 or 5 soup given to an animal becomes a stand of 5,
 * 10 or 20 free bowls where the animal stood, run by the animal, which stops wandering until the
 * last bowl is gone. The DM sets it up and keeps it: the room holds a sign (who runs it, who gave
 * it, what the soup is called) and the bowls in its pool; the server pays each account one bowl.
 * The giver takes none, which their game holds to.
 */
import type { OpaqueItem, Policy, Room } from "@beaconsgg/protocol-types";
import { cellCenter } from "./cells.js";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { giverName } from "./leaderboard.js";
import { NPCS, npcCalled, npcNamed, type NpcName } from "./npcs.js";
import { listIn, soupLevelOf, type ObjectSpec } from "./objects.js";
import { capital, count, plainText } from "./prose.js";
import { GRANT_POOL, poolLeft } from "./puzzles.js";

export const STAND_TYPE = `${GAME_SLUG}-stand`;
export const SIGN_CLASS = `${GAME_SLUG}-sign`;
/** The longest soup name a stand shows. */
const SOUP_MAX = 60;

/** How many bowls a stand of a soup's level has: none below 3. */
export function standBowls(level: number): number {
  return level >= 5 ? 20 : level === 4 ? 10 : level === 3 ? 5 : 0;
}

/**
 * The level a bowl is good for: what it states, but 3 and above only when the DM made it, since
 * only the lottery makes those. Undefined for anything not a soup.
 */
export function trustedSoupLevel(item: OpaqueItem, dmDid: string): number | undefined {
  const level = soupLevelOf(item);
  return level !== undefined && level >= 3 && item.mintedBy?.id !== dmDid ? 2 : level;
}

/** The stand a feeding sets up: one, however often the DM answers. */
function standUnique(feedingId: string): string {
  return deterministicUlid(`${GAME_SLUG}:stand:${feedingId}`);
}

/** The sign a feeding's stand carries: one, however often the DM answers. */
export function signUnique(feedingId: string): string {
  return deterministicUlid(`${GAME_SLUG}:stand:${feedingId}:sign`);
}

/** Anyone takes a bowl, once; the DM takes the sign down when the bowls are gone. */
export function standPolicy(dmDid: string): Policy {
  return {
    type: STAND_TYPE,
    ops: { collect: { role: "public" }, take: { role: [dmDid] }, list: { role: "public" } },
    accept: { class: [SIGN_CLASS], capacity: 1 },
    grant: { op: "collect", from: GRANT_POOL, count: 1 },
    onEmpty: "close",
  };
}

/** Whether a room, or its summary, is a stand the DM placed: anyone may place one of the type. */
export function isDmStand(
  room: { type: string; mintedBy?: { id: string } | undefined },
  dmDid: string | undefined,
): boolean {
  return room.type === STAND_TYPE && dmDid !== undefined && room.mintedBy?.id === dmDid;
}

/** What a stand's sign says: who runs it, who gave it, and its soup. */
export interface Sign {
  /** The animal running it: its scout id, and its kind. */
  keeper: string;
  npc: NpcName;
  /** The giver's account, and what they went by. */
  by: string;
  name: string;
  /** The soup's name: "ada's Long Lane soup". */
  soup: string;
}

export function signBirth(sign: Sign): Record<string, unknown> {
  return { kind: "sign", ...sign };
}

/** A stand's soup: the giver's name and a dish from their cookbook. */
export function standSoup(name: string, dish: string): string {
  return plainText(`${name}'s ${dish}`).slice(0, SOUP_MAX);
}

/** The sign on a stand the DM set up, or undefined for anything else. */
export function signOf(stand: Pick<Room, "state">, dmDid: string): Sign | undefined {
  const item = listIn<OpaqueItem>(stand.state, "contents").find(
    (i) => i.mintedBy?.id === dmDid && i.birth.kind === "sign",
  );
  if (!item) return undefined;
  const { keeper, by, name, soup } = item.birth;
  const npc = npcNamed(item.birth.npc);
  if (typeof keeper !== "string" || typeof by !== "string" || !npc) return undefined;
  return {
    keeper,
    npc,
    by,
    name: giverName(name),
    soup: typeof soup === "string" ? plainText(soup).slice(0, SOUP_MAX) : "soup",
  };
}

/** A stand's bowls, minted by the DM: level 1, of the dish of the stand's cell. */
export function standBowlSpecs(feedingId: string, count: number): ObjectSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    unique: deterministicUlid(`${GAME_SLUG}:stand:${feedingId}:bowl:${i}`),
    kind: "stew",
    level: 1,
  }));
}

/** What the animal does with a soup good for a stand: the answer to the feeding. */
export function standAnswer(sign: Sign, bowls: number): string {
  const keeper = capital(npcCalled(sign.npc));
  return `${keeper} takes the bowl, looks about for a good spot, and sets up a soup stand right here: ${bowls} bowls of ${sign.soup}, free to all.`;
}

export function standSpec(feedingId: string, cell: string, dmDid: string, sign: Sign) {
  return {
    unique: standUnique(feedingId),
    type: STAND_TYPE,
    policy: standPolicy(dmDid),
    location: cellCenter(cell),
    name: `${sign.name}'s soup stand`,
  };
}

/** Whether a stand still has a bowl to give. */
export function standOpen(stand: Pick<Room, "state">): boolean {
  return poolLeft(stand) > 0;
}

/** What the scene says of a stand. */
export function standText(stand: Pick<Room, "state">, sign: Sign): string {
  const left = poolLeft(stand);
  const keeper = capital(NPCS[sign.npc].name);
  return left > 0
    ? `${keeper} minds ${sign.name}'s soup stand here: ${count(left, "bowl", "bowls")} of ${sign.soup}, free to all.`
    : `${sign.name}'s soup stand is bare: every bowl is gone.`;
}
