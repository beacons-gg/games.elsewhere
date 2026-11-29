/**
 * The little the local client takes from the environment. Everything has a default: the servers
 * and the dungeon master are baked in by the build, and the player's file goes where the platform
 * keeps such things. Set these to play elsewhere, or from a file of your choosing; an empty value
 * is as good as none.
 */
import {
  addressListSchema,
  beaconServersSchema,
  lockedSwitchesSchema,
  didSchema,
  loadEnv,
  recoveryPhraseSchema,
  spawnSchema,
  unset,
} from "@elsewhere/player";
import { z } from "zod";
import { BUILT } from "./built.js";

const schema = z.object({
  /** The world's Beacon servers, comma-separated, most trusted first; the build's by default. */
  ELSEWHERE_BEACON_SERVERS: beaconServersSchema,
  /** Which of those take new rooms, and which the player is seen on; unset means all of them. */
  ELSEWHERE_ROOMS_ON: unset(addressListSchema),
  ELSEWHERE_SEEN_ON: unset(addressListSchema),
  /** The switches the player cannot turn on those servers (`rooms`, `seen`); unset means none. */
  ELSEWHERE_LOCKED_SWITCHES: unset(lockedSwitchesSchema),
  /** Where a new player starts, as `lat,lng`. */
  ELSEWHERE_SPAWN: spawnSchema,
  /** The dungeon master followed: whose characters show, whose board `news` reads. */
  ELSEWHERE_DM_DID: unset(didSchema),
  /** The directory the player's file lives in, instead of the platform's place for it. */
  ELSEWHERE_HOME: unset(z.string()),
  /** A recovery phrase to play as, taken into the player's file on the first run only. */
  ELSEWHERE_PHRASE: unset(recoveryPhraseSchema),
});

export type PlayConfig = z.infer<typeof schema>;

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  built: typeof BUILT = BUILT,
): PlayConfig {
  return loadEnv("play", schema, {
    ...env,
    ELSEWHERE_BEACON_SERVERS: env.ELSEWHERE_BEACON_SERVERS || built.servers,
    // The build's lists name the build's servers: they go with them, not with a list of your own.
    ELSEWHERE_ROOMS_ON:
      env.ELSEWHERE_ROOMS_ON || (env.ELSEWHERE_BEACON_SERVERS ? "" : built.roomsOn),
    ELSEWHERE_SEEN_ON: env.ELSEWHERE_SEEN_ON || (env.ELSEWHERE_BEACON_SERVERS ? "" : built.seenOn),
    ELSEWHERE_LOCKED_SWITCHES:
      env.ELSEWHERE_LOCKED_SWITCHES || (env.ELSEWHERE_BEACON_SERVERS ? "" : built.locked),
    ELSEWHERE_DM_DID: env.ELSEWHERE_DM_DID || built.dmDid,
  });
}
