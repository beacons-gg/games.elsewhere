/**
 * Custody: the wallet behind an SSH key. The first login makes an account and seals its recovery
 * phrase; later logins unseal it. The phrase is the account, so a player can take it elsewhere.
 */
import { createRecoveryPhrase, walletFromMnemonic, type Wallet } from "@beaconsgg/identity";
import type { PhraseCipher } from "./crypto.js";
import type { HostDb, PlayerRow } from "./db.js";
import { tallySchema, emptyTally, isRecipe, type Tally, type Recipe } from "@elsewhere/game";
import { serverUseSchema, type UseChoice } from "@elsewhere/player";
import type { PictureStyle, Settings, Units } from "@elsewhere/screen";

export interface Player {
  row: PlayerRow;
  wallet: Wallet;
}

export class Players {
  constructor(
    private readonly db: HostDb,
    private readonly cipher: PhraseCipher,
  ) {}

  /** The player behind a key, created on first sight. */
  async login(fingerprint: string): Promise<Player> {
    const existing = await this.db.player(fingerprint);
    if (existing) {
      await this.db.touch(fingerprint);
      const wallet = walletFromMnemonic(await this.cipher.open(existing.sealed_phrase));
      return { row: existing, wallet };
    }
    const phrase = createRecoveryPhrase();
    const wallet = walletFromMnemonic(phrase);
    const row = await this.db.createPlayer({
      fingerprint,
      did: wallet.account.did,
      sealed_phrase: await this.cipher.seal(phrase),
    });
    return { row, wallet };
  }

  /** The player's recovery phrase, for taking the account to another host or app. */
  async revealPhrase(player: Player): Promise<string> {
    return this.cipher.open(player.row.sealed_phrase);
  }

  async rename(player: Player, name: string | null): Promise<void> {
    await this.db.setDisplayName(player.row.fingerprint, name);
    player.row.display_name = name;
  }

  async setUnits(player: Player, units: Units): Promise<void> {
    await this.db.setUnits(player.row.fingerprint, units);
    player.row.units = units;
  }

  async setPicture(player: Player, picture: PictureStyle): Promise<void> {
    await this.db.setPicture(player.row.fingerprint, picture);
    player.row.picture = picture;
  }

  async setHints(player: Player, hints: boolean): Promise<void> {
    await this.db.setHints(player.row.fingerprint, hints);
    player.row.hints = hints;
  }

  /** The servers the player added, after the host's own. A row that will not parse is empty. */
  serversOf(player: Player): string[] {
    return listOf(player.row.servers, (s): s is string => typeof s === "string");
  }

  /** What the player uses each server for, by origin. A row that will not parse is no choice. */
  serverUseOf(player: Player): Record<string, UseChoice> {
    const parsed = serverUseSchema.safeParse(jsonOf(player.row.server_use));
    return parsed.success ? parsed.data : {};
  }

  async setServerUse(player: Player, use: Readonly<Record<string, UseChoice>>): Promise<void> {
    const json = JSON.stringify(use);
    await this.db.setServerUse(player.row.fingerprint, json);
    player.row.server_use = json;
  }

  /** The player's order of every server, as origins. A row that will not parse is no order. */
  serverOrderOf(player: Player): string[] {
    return listOf(player.row.server_order, (s): s is string => typeof s === "string");
  }

  async setServerOrder(player: Player, order: readonly string[]): Promise<void> {
    const json = JSON.stringify(order);
    await this.db.setServerOrder(player.row.fingerprint, json);
    player.row.server_order = json;
  }

  async setServers(player: Player, servers: readonly string[]): Promise<void> {
    const json = JSON.stringify(servers);
    await this.db.setServers(player.row.fingerprint, json);
    player.row.servers = json;
  }

  /** The player's cookbook. A row that will not parse is an empty book. */
  recipesOf(player: Player): Recipe[] {
    return listOf(player.row.recipes, isRecipe);
  }

  /** What the player has done, which the pack grows by. A row that will not parse is a fresh start. */
  tallyOf(player: Player): Tally {
    const parsed = tallySchema.safeParse(jsonOf(player.row.tally));
    return parsed.success ? parsed.data : emptyTally();
  }

  async setTally(player: Player, tally: Tally): Promise<void> {
    const json = JSON.stringify(tally);
    await this.db.setTally(player.row.fingerprint, json);
    player.row.tally = json;
  }

  /** The commands the player has typed, newest first. A row that will not parse is none. */
  historyOf(player: Player): string[] {
    return listOf(player.row.history, (v): v is string => typeof v === "string");
  }

  async setHistory(player: Player, history: readonly string[]): Promise<void> {
    const json = JSON.stringify(history);
    await this.db.setHistory(player.row.fingerprint, json);
    player.row.history = json;
  }

  async setRecipes(player: Player, recipes: readonly Recipe[]): Promise<void> {
    const json = JSON.stringify(recipes);
    await this.db.setRecipes(player.row.fingerprint, json);
    player.row.recipes = json;
  }

  async setHome(player: Player, cell: string): Promise<void> {
    await this.db.setHomeCell(player.row.fingerprint, cell);
    player.row.home_cell = cell;
  }

  /** The settings in a patch, each to its own column. */
  async update(player: Player, patch: Partial<Settings>): Promise<void> {
    if (patch.displayName !== undefined) await this.rename(player, patch.displayName);
    if (patch.units !== undefined) await this.setUnits(player, patch.units);
    if (patch.hints !== undefined) await this.setHints(player, patch.hints);
    if (patch.picture !== undefined) await this.setPicture(player, patch.picture);
    if (patch.servers !== undefined) await this.setServers(player, patch.servers);
    if (patch.serverUse !== undefined) await this.setServerUse(player, patch.serverUse);
    if (patch.serverOrder !== undefined) await this.setServerOrder(player, patch.serverOrder);
    if (patch.recipes !== undefined) await this.setRecipes(player, patch.recipes);
    if (patch.tally !== undefined) await this.setTally(player, patch.tally);
    if (patch.history !== undefined) await this.setHistory(player, patch.history);
    if (patch.homeCell) await this.setHome(player, patch.homeCell);
  }
}

/** The items of a JSON list column that are what they should be; nothing for a row that will not parse. */
function listOf<T>(json: string, is: (v: unknown) => v is T): T[] {
  const list = jsonOf(json);
  return Array.isArray(list) ? list.filter(is) : [];
}

/** A column's JSON, or undefined for a row that will not parse. */
function jsonOf(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
