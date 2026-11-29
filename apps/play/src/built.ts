/**
 * What the build bakes into the executable (`build.ts` defines these from its own environment):
 * the world's public servers and its dungeon master, so a player need set nothing. A run from
 * source takes the same names from the environment, and falls back to the dev stack.
 */
export const BUILT = {
  servers: process.env.ELSEWHERE_BUILT_SERVERS || "http://localhost:3011",
  /** Which of the servers take new rooms, and which the player is seen on; empty is all. */
  roomsOn: process.env.ELSEWHERE_BUILT_ROOMS_ON || "",
  seenOn: process.env.ELSEWHERE_BUILT_SEEN_ON || "",
  /** Which switches players cannot turn on those servers: rooms, seen, both; empty is none. */
  locked: process.env.ELSEWHERE_BUILT_LOCKED_SWITCHES || "",
  dmDid: process.env.ELSEWHERE_BUILT_DM_DID || "",
  version: process.env.ELSEWHERE_BUILT_VERSION || "dev",
};
