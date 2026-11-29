/**
 * The SSH server: a public key is the login, the renderer is the player's screen, and everything
 * the session does goes through @elsewhere/player.
 */
import { createServer, logging } from "@opentui/ssh";
import { createRoot } from "@opentui/react";
import { cellOf } from "@elsewhere/game";
import {
  WorldReader,
  connectServers,
  useFromLists,
  createElsewhereClient,
  type ServerRef,
} from "@elsewhere/player";
import { App, isPictureStyle, isUnits, openPlay, type PlayerStore } from "@elsewhere/screen";
import { createElement } from "react";
import type { HostConfig } from "./config.js";
import { PhraseCipher } from "./crypto.js";
import { HostDb } from "./db.js";
import { Players, type Player } from "./players.js";

export interface RunningHost {
  host: string;
  port: number;
  fingerprints: string[];
  close(): Promise<void>;
}

export async function startHost(config: HostConfig): Promise<RunningHost> {
  const db = await HostDb.connect(config.ELSEWHERE_DATABASE_URL);
  const players = new Players(db, await PhraseCipher.fromHex(config.ELSEWHERE_SECRET));
  const client = createElsewhereClient();

  const hostServers = await connectServers(client, config.ELSEWHERE_BEACON_SERVERS);
  // What the host's servers are for, unless a player says otherwise; a bad list stops the host here.
  const worldUse = useFromLists(
    hostServers,
    config.ELSEWHERE_ROOMS_ON,
    config.ELSEWHERE_SEEN_ON,
    config.ELSEWHERE_LOCKED_SWITCHES,
  );
  // One reader for everyone on the host's own list: a host reads from one address, so the
  // caches are shared, and most players play on that list. A player with servers of their own
  // gets a reader of their own, which goes with their session.
  const shared = new WorldReader(client, hostServers);
  const readerFor = (servers: readonly ServerRef[]) =>
    servers === hostServers ? shared : new WorldReader(client, servers);
  const spawnCell = cellOf(config.ELSEWHERE_SPAWN);
  /** A player's row, as the screen reads and writes it. */
  const storeFor = (player: Player): PlayerStore => ({
    // Read through to the row, which the writes below change.
    settings: {
      get displayName() {
        return player.row.display_name;
      },
      get units() {
        return isUnits(player.row.units) ? player.row.units : "km";
      },
      get hints() {
        return player.row.hints;
      },
      get picture() {
        return isPictureStyle(player.row.picture) ? player.row.picture : "color";
      },
      get servers() {
        return players.serversOf(player);
      },
      get serverUse() {
        return players.serverUseOf(player);
      },
      get serverOrder() {
        return players.serverOrderOf(player);
      },
      get homeCell() {
        return player.row.home_cell;
      },
      get recipes() {
        return players.recipesOf(player);
      },
      get tally() {
        return players.tallyOf(player);
      },
      get history() {
        return players.historyOf(player);
      },
    },
    save: (patch) => players.update(player, patch),
    revealPhrase: () => players.revealPhrase(player),
  });

  const server = createServer({
    auth: { publicKey: "any" },
    hostKey: config.ELSEWHERE_HOST_KEY_PEM
      ? { pem: config.ELSEWHERE_HOST_KEY_PEM }
      : { path: config.ELSEWHERE_HOST_KEY_PATH },
    idleTimeout: config.ELSEWHERE_IDLE_TIMEOUT,
    limits: { session: { perConnection: 1, global: config.ELSEWHERE_MAX_SESSIONS } },
    startupBanner: false,
  })
    .use(logging())
    .serve(async (session) => {
      const player = await players.login(session.identity.fingerprint);
      const play = await openPlay({
        client,
        worldServers: hostServers,
        worldUse,
        readerFor,
        wallet: player.wallet,
        store: storeFor(player),
        spawnCell,
        dmDid: config.ELSEWHERE_DM_DID,
      });

      const root = createRoot(session.renderer);
      const render = () =>
        root.render(
          createElement(App, {
            ...play.props,
            size: { cols: session.cols, rows: session.rows },
            onQuit: () => session.end(),
          }),
        );
      render();
      session.onResize(render);
      session.onClose(() => {
        root.unmount();
        void play.close();
      });
    });

  const listening = await server.listen(config.ELSEWHERE_SSH_PORT, config.ELSEWHERE_SSH_HOST);
  return {
    host: listening.host,
    port: listening.port,
    fingerprints: listening.fingerprints,
    close: async () => {
      await server.close();
      await db.close();
    },
  };
}
