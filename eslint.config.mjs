// Beacon's base preset: the recommended sets, no `any`, no unused names, Prettier last. The tier
// gate (`repoConfig`) is for repositories laid out in Beacon's tiers; this one is a single game.
import { base } from "@beaconsgg/eslint-config";

export default base({
  ignores: ["**/node_modules/**", "**/dist/**", "dev/**"],
});
