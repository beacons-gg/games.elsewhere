/**
 * The player's file: their account and their settings, kept where the platform keeps such things.
 * The recovery phrase in it is the account itself, so the file is the player's alone (mode 0600,
 * in a directory of theirs). The first run writes it with a new account, or with the phrase the
 * player gives to play as someone they already are.
 */
import { createRecoveryPhrase, walletFromMnemonic, type Wallet } from "@beaconsgg/identity";
import { recoveryPhraseSchema, serverUseSchema } from "@elsewhere/player";
import { tallySchema, emptyTally, recipeSchema } from "@elsewhere/game";
import { PICTURE_STYLES, UNITS } from "@elsewhere/screen";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";

const profileSchema = z.object({
  phrase: recoveryPhraseSchema,
  displayName: z.string().nullable().default(null),
  units: z.enum(UNITS).default("km"),
  hints: z.boolean().default(true),
  // A file from before the game spoke American English says "colour".
  picture: z
    .preprocess((v) => (v === "colour" ? "color" : v), z.enum(PICTURE_STYLES))
    .default("color"),
  /** The player's own Beacon servers, after the world's, in their order. */
  servers: z.array(z.string()).default([]),
  /** What the player uses each server for, by origin, where they chose. */
  serverUse: serverUseSchema.default({}),
  serverOrder: z.array(z.string()).default([]),
  /** Where the player was last, to start there next time. */
  homeCell: z.string().nullable().default(null),
  /** The cookbook, newest page first. */
  recipes: z.array(recipeSchema).default([]),
  /** What the player has done, which the pack grows by. */
  tally: tallySchema.default(emptyTally),
  /** The commands the player has typed, newest first. */
  history: z.array(z.string()).default([]),
});

export type Profile = z.infer<typeof profileSchema>;

export const PROFILE_FILE = "player.json";

/**
 * Where the player's file lives: a directory named in `ELSEWHERE_HOME`, else the platform's
 * place for an application's own files.
 */
export function profilePath(
  home: string | undefined,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): string {
  if (home) return join(home, PROFILE_FILE);
  const base =
    platform === "win32"
      ? env.APPDATA || join(homedir(), "AppData", "Roaming")
      : platform === "darwin"
        ? join(homedir(), "Library", "Application Support")
        : env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "elsewhere", PROFILE_FILE);
}

/** Read the player's file, or make one with a new account, or with the phrase given. */
export async function openProfile(
  path: string,
  phrase: string | undefined,
): Promise<{ profile: Profile; wallet: Wallet }> {
  let text: string | undefined;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  let profile: Profile;
  if (text === undefined) {
    profile = profileSchema.parse({ phrase: phrase ?? createRecoveryPhrase() });
    await saveProfile(path, profile);
  } else {
    const parsed = profileSchema.safeParse(JSON.parse(text));
    if (!parsed.success) throw new Error(`${path} is not a player's file: ${parsed.error.message}`);
    profile = parsed.data;
  }
  return { profile, wallet: walletFromMnemonic(profile.phrase) };
}

/** The write under way for each file, so the next waits its turn. */
const writing = new Map<string, Promise<void>>();

/**
 * Write the player's file, whole and in place, readable by them alone. Writes to one file go one
 * at a time, each with the profile as it stands when its turn comes, so the last save always
 * lands last. On Windows two renames onto one file at once fail (EPERM), as can a rename while an
 * antivirus scan or the indexer has the file open for a moment; one at a time cures the first,
 * and `renameRetrying` waits out the second.
 */
export function saveProfile(path: string, profile: Profile): Promise<void> {
  const turn = (writing.get(path) ?? Promise.resolve())
    .catch(() => undefined) // a failed write is its own caller's to hear of, not the next's
    .then(() => writeWhole(path, profile));
  writing.set(path, turn);
  void turn.finally(() => writing.get(path) === turn && writing.delete(path)).catch(() => {});
  return turn;
}

async function writeWhole(path: string, profile: Profile): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(profile, null, 2) + "\n", { mode: 0o600 });
  try {
    await renameRetrying(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** The errors Windows gives while something else has a file open for a moment. */
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Rename, trying again a few times, a little longer each time, while the target is busy. */
export async function renameRetrying(
  from: string,
  to: string,
  move: (from: string, to: string) => Promise<void> = rename,
  tries = 6,
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await move(from, to);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= tries || !code || !BUSY.has(code)) throw err;
      await new Promise((r) => setTimeout(r, 25 * 2 ** attempt));
    }
  }
}
