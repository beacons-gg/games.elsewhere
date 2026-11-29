/**
 * Deterministic ids. A cell's room always has the same `unique`, so the first player to place it
 * wins on the server (`conflict` for anyone else, the existing room for the same account) and two
 * clients never create two rooms for one cell.
 */
import { sha256 } from "@noble/hashes/sha2";

export const GAME_SLUG = "elsewhere-mud";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const UTF8 = new TextEncoder();

/**
 * A ULID-shaped id (26 Crockford base32 characters) derived from a name. The first character is
 * forced to `0` so the id also passes a parser that checks the 48-bit time part's range.
 */
export function deterministicUlid(name: string): string {
  const digest = sha256(UTF8.encode(name));
  let out = "";
  for (let i = 0; i < 26; i++) out += CROCKFORD[(digest[i] as number) % 32];
  return "0" + out.slice(1);
}

/** The room id of a cell on any server: `<unique>@<host>` once placed. */
export function cellUnique(cell: string): string {
  return deterministicUlid(`${GAME_SLUG}:cell:${cell}`);
}

/** The pack room of an account. */
export function packUnique(did: string): string {
  return deterministicUlid(`${GAME_SLUG}:pack:${did}`);
}

/** An object a cell starts with, by slot. */
export function objectUnique(cell: string, slot: number | string): string {
  return deterministicUlid(`${GAME_SLUG}:object:${cell}:${slot}`);
}

/** The one starter object of an account. */
export function starterUnique(did: string): string {
  return deterministicUlid(`${GAME_SLUG}:starter:${did}`);
}

/** The locked door of a cell for a week (`weekOf`), when the cell has one: a new one every week. */
export function doorUnique(cell: string, week: number): string {
  return deterministicUlid(`${GAME_SLUG}:door:${cell}:${week}`);
}
