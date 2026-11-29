/**
 * The DM's configuration, from the environment like the host's. The DM is a Beacon account of its
 * own: its phrase is the account, and the board at the spawn only takes notices from it.
 */
import { parseDuration } from "@beaconsgg/protocol-types";
import { beaconServersSchema, loadEnv, recoveryPhraseSchema, spawnSchema } from "@elsewhere/player";
import { z } from "zod";

const schema = z.object({
  /** The DM's recovery phrase (BIP39 words). The board is bound to the account it opens. */
  ELSEWHERE_DM_PHRASE: recoveryPhraseSchema,
  /** Beacon servers, the world server first. The DM writes to the first. */
  ELSEWHERE_BEACON_SERVERS: beaconServersSchema,
  /** Where the board stands and the survey is centered: the players' spawn. */
  ELSEWHERE_SPAWN: spawnSchema,
  /** How often the DM looks at the world and moves its characters. */
  ELSEWHERE_DM_TICK: z
    .string()
    .default("2m")
    .transform((s, ctx) => {
      const seconds = parseDuration(s);
      if (seconds === undefined || seconds < 10) {
        ctx.addIssue({ code: "custom", message: "a duration of 10s or more, such as 2m" });
        return z.NEVER;
      }
      return seconds * 1000;
    }),
  /** How far the survey reaches around the spawn, in coarse (precision 5, ~5 km) cells. */
  ELSEWHERE_DM_REACH: z.coerce.number().int().min(0).max(3).default(1),
});

export type DmConfig = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): DmConfig {
  return loadEnv("dm", schema, env);
}
