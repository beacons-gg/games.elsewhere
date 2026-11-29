/**
 * Elsewhere on your own terminal: no SSH, no host between you and the world. The player's file
 * holds their account and settings; the world's servers and its dungeon master are baked into the
 * executable (see `built.ts`), and the environment can say otherwise.
 */
import { cellOf } from "@elsewhere/game";
import {
  WorldReader,
  connectServers,
  createElsewhereClient,
  useFromLists,
} from "@elsewhere/player";
import { openPlay } from "@elsewhere/screen";
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { createElement } from "react";
import { BUILT } from "./built.js";
import { loadConfig } from "./config.js";
import { Play } from "./Play.js";
import { openProfile, profilePath, saveProfile } from "./profile.js";

const USAGE = `elsewhere ${BUILT.version}: a co-op text adventure laid over the real world.

  elsewhere            play
  elsewhere --where    print where your player's file is, and stop
  elsewhere --help     this

Your account and settings are in that file, yours alone; its recovery phrase is the account.
ELSEWHERE_HOME names another directory for it, ELSEWHERE_PHRASE a phrase to play as on the first
run, ELSEWHERE_BEACON_SERVERS other servers to play on.`;

async function main(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) return say(USAGE);
  if (argv.includes("--version")) return say(BUILT.version);
  const config = loadConfig();
  const path = profilePath(config.ELSEWHERE_HOME);
  if (argv.includes("--where")) return say(path);
  if (argv.length > 0) {
    console.error(`elsewhere: unknown argument ${argv[0]}\n\n${USAGE}`);
    return 2;
  }

  const client = createElsewhereClient();
  const [{ profile, wallet }, worldServers] = await Promise.all([
    openProfile(path, config.ELSEWHERE_PHRASE),
    connectServers(client, config.ELSEWHERE_BEACON_SERVERS).catch((err: unknown) => {
      const at = config.ELSEWHERE_BEACON_SERVERS.join(", ");
      throw new Error(`the world at ${at} does not answer: ${messageOf(err)}`);
    }),
  ]);
  const play = await openPlay({
    client,
    worldServers,
    worldUse: useFromLists(
      worldServers,
      config.ELSEWHERE_ROOMS_ON,
      config.ELSEWHERE_SEEN_ON,
      config.ELSEWHERE_LOCKED_SWITCHES,
    ),
    readerFor: (servers) => new WorldReader(client, servers),
    wallet,
    // The file is the settings; a patch changes it in place and writes it whole.
    store: {
      settings: profile,
      save: (patch) => saveProfile(path, Object.assign(profile, patch)),
      revealPhrase: async () => profile.phrase,
    },
    spawnCell: cellOf(config.ELSEWHERE_SPAWN),
    dmDid: config.ELSEWHERE_DM_DID,
  });

  // Every way out ends the renderer: the screen's quit here, a signal through OpenTUI's own
  // handlers. The terminal is given back first, then the world is told.
  const renderer = await createCliRenderer({ exitOnCtrlC: false });
  const root = createRoot(renderer);
  root.render(createElement(Play, { ...play.props, onQuit: () => renderer.destroy() }));
  await renderer.closed;
  root.unmount();
  await play.close();
  return 0;
}

function say(text: string): number {
  console.log(text);
  return 0;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  console.error(`elsewhere: ${messageOf(err)}`);
  process.exitCode = 1;
}
