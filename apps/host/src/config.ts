/**
 * Everything the host needs comes from the environment, so a deployment is the image, an env file
 * and a Postgres. `.env.example` at the repository root lists every variable with its default.
 */
import {
  addressListSchema,
  beaconServersSchema,
  lockedSwitchesSchema,
  didSchema,
  loadEnv,
  spawnSchema,
  unset,
} from "@elsewhere/player";
import { z } from "zod";

const schema = z.object({
  /** Where the SSH server listens. `0.0.0.0` in a container. */
  ELSEWHERE_SSH_HOST: z.string().default("127.0.0.1"),
  ELSEWHERE_SSH_PORT: z.coerce.number().int().positive().default(2222),
  /** The SSH host key: a PEM, or a path where one is generated and kept. */
  ELSEWHERE_HOST_KEY_PEM: z.string().optional(),
  ELSEWHERE_HOST_KEY_PATH: z.string().default("./host_key"),
  /** The host's own database: wallets, key bindings, caches. */
  ELSEWHERE_DATABASE_URL: z.string().url(),
  /** 32 bytes as 64 hex characters. Encrypts recovery phrases at rest. Losing it loses every wallet. */
  ELSEWHERE_SECRET: z.string().regex(/^[0-9a-fA-F]{64}$/, "64 hex characters (32 bytes)"),
  /** Beacon servers to read from, comma-separated, most trusted first: every player plays on them. */
  ELSEWHERE_BEACON_SERVERS: beaconServersSchema,
  /** Which of those take players' new rooms, and which players are seen on; unset means all of them. */
  ELSEWHERE_ROOMS_ON: unset(addressListSchema),
  ELSEWHERE_SEEN_ON: unset(addressListSchema),
  /** The switches players cannot turn on the host's servers (`rooms`, `seen`); unset means none. */
  ELSEWHERE_LOCKED_SWITCHES: unset(lockedSwitchesSchema),
  /** Where new players start, as `lat,lng`. */
  ELSEWHERE_SPAWN: spawnSchema,
  /** Close a session after this long with no input. */
  ELSEWHERE_IDLE_TIMEOUT: z.string().default("30m"),
  /** How many players at once. */
  ELSEWHERE_MAX_SESSIONS: z.coerce.number().int().positive().default(200),
  /**
   * The dungeon master this host follows: whose characters show, whose board `news` reads. The
   * DM prints it on start, and `bun run dm:phrase` prints it with a new phrase. Without it there
   * are no characters and no news.
   */
  ELSEWHERE_DM_DID: unset(didSchema),
});

export type HostConfig = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): HostConfig {
  return loadEnv("host", schema, env);
}
