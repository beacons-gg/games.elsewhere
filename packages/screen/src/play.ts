/**
 * One player's play, wherever the screen is drawn: their session on the world's servers and
 * their own, and the screen's props over a store of their settings. The SSH host keeps the
 * store in Postgres and the local client in a file; both compose the play this way.
 */
import { historyKeeper } from "./history.js";
import {
  PlayerSession,
  connectEach,
  type Connected,
  type createElsewhereClient,
  type PlayerSessionOptions,
  type ServerRef,
  type WorldReader,
  normalizeServerUrl,
  useOf,
  SWITCHES,
  type ServerUse,
  type UseChoice,
} from "@elsewhere/player";
import type { Tally, Recipe } from "@elsewhere/game";
import type { PictureStyle } from "./picture.js";
import type { AppProps } from "./ui/App.js";
import type { Units } from "./units.js";
import { moved, orderOf, ordered } from "./order.js";

/** What a player keeps between sessions, besides their account. */
export interface Settings {
  displayName: string | null;
  units: Units;
  hints: boolean;
  picture: PictureStyle;
  /** The player's own Beacon servers, as they added them. */
  servers: readonly string[];
  /** The order of every server, the world's too, as origins, once the player has moved one. */
  serverOrder: readonly string[];
  /** The player's choices on their servers, by origin: only the switches they set. */
  serverUse: Readonly<Record<string, UseChoice>>;
  /** Where the player was last, to start there next time. */
  homeCell: string | null;
  /** The cookbook: a page per bowl ladled, newest first. */
  recipes: readonly Recipe[];
  /** What the player has done, which the pack grows by. */
  tally: Tally;
  /** The commands the player has typed, newest first. */
  history: readonly string[];
}

/** The player's settings, read live, and written through by patch. */
/** How often the command history is saved at most, while commands are typed. */
const HISTORY_SAVE_MS = 30_000;

export interface PlayerStore {
  readonly settings: Readonly<Settings>;
  save(patch: Partial<Settings>): Promise<void>;
  /** The recovery phrase, for taking the account elsewhere. */
  revealPhrase(): Promise<string>;
}

export interface PlayOptions {
  client: ReturnType<typeof createElsewhereClient>;
  /** The world's servers, which every player plays on. */
  worldServers: readonly ServerRef[];
  readerFor: (servers: readonly ServerRef[]) => WorldReader;
  /** The host's defaults for its servers, by origin: what each is used for unless the player says. */
  worldUse?: Readonly<Record<string, ServerUse>> | undefined;
  wallet: PlayerSessionOptions["wallet"];
  store: PlayerStore;
  spawnCell: string;
  /** The dungeon master followed, if any. */
  dmDid?: string | undefined;
}

export interface Play {
  /** Everything the screen needs but its size and what quitting does. */
  props: Omit<AppProps, "size" | "onQuit">;
  /** Leave: remember where the player stands, and close the session. */
  close(): Promise<void>;
}

/** Connect the player's own servers and compose their play. */
export async function openPlay(o: PlayOptions): Promise<Play> {
  /** The world's servers, then the player's own that answer; and the player's that did not. */
  const worldOrigins = o.worldServers.map((s) => s.origin);
  const serversFor = async (list: readonly string[]): Promise<Connected> => {
    // one the host has already, or one written twice, is not had again
    const { servers, failed } = await connectEach(o.client, list, worldOrigins);
    return { servers: ordered([...o.worldServers, ...servers], orderNow()), failed };
  };
  /** Every server in the player's order, those that did not answer in their places too. */
  const orderNow = () => orderOf(worldOrigins, settings.servers, settings.serverOrder);
  const { store } = o;
  const { settings } = store;
  let connected = await serversFor(settings.servers);
  const session = new PlayerSession({
    client: o.client,
    servers: own(connected),
    use: (s) => useOf(o.worldUse?.[s.origin], settings.serverUse[s.origin]),
    readerFor: o.readerFor,
    wallet: o.wallet,
    displayName: () => settings.displayName ?? undefined,
    tally: settings.tally,
    ...(o.dmDid ? { dm: { did: o.dmDid, boardCell: o.spawnCell } } : {}),
  });
  const startCell = settings.homeCell ?? o.spawnCell;
  if (!settings.homeCell) await store.save({ homeCell: startCell });
  // The commands typed, as the screen hands them over: saved now and then, and on closing.
  const history = historyKeeper(
    settings.history,
    (h) => store.save({ history: h }),
    HISTORY_SAVE_MS,
  );
  return {
    props: {
      session,
      startCell,
      displayName: settings.displayName,
      units: settings.units,
      hints: settings.hints,
      picture: settings.picture,
      recipes: settings.recipes,
      onRecipes: (recipes) => store.save({ recipes }),
      history: history.history,
      onHistory: (next) => history.set(next),
      onTally: (tally) => store.save({ tally }),
      onRename: async (displayName) => {
        await store.save({ displayName });
        await session.renamed().catch(() => undefined);
      },
      onUnits: (units) => store.save({ units }),
      onHints: (hints) => store.save({ hints }),
      onPicture: (picture) => store.save({ picture }),
      onRevealPhrase: () => store.revealPhrase(),
      hostServers: worldOrigins,
      ownServers: settings.servers,
      unreachable: connected.failed,
      onServers: async (servers) => {
        // A server removed takes its choices with it: added again, it starts afresh.
        const kept = new Set([...worldOrigins, ...servers.map((a) => normalizeServerUrl(a) ?? a)]);
        const serverUse = Object.fromEntries(
          Object.entries(settings.serverUse).filter(([origin]) => kept.has(origin)),
        );
        await store.save({ servers, serverUse });
        connected = await serversFor(servers);
        await session.useServers(own(connected));
        return connected.failed;
      },
      onServerMove: async (origin, dir) => {
        const live = new Set(session.serverList.map((s) => s.origin));
        const next = moved(orderNow(), live, origin, dir);
        if (typeof next === "string") return next;
        await store.save({ serverOrder: next });
        // back in the host's own order, the host's own list, so a reader shared on it is shared
        await session.useServers(own({ servers: ordered(session.serverList, next), failed: [] }));
        return next;
      },
      onServerUse: async (origin, choice) => {
        // A switch the host keeps is refused, not saved: it would wake if the lock were lifted.
        const kept = o.worldUse?.[origin]?.locked ?? [];
        if (SWITCHES.some((w) => choice[w] !== undefined && kept.includes(w))) return "locked";
        const serverUse = {
          ...settings.serverUse,
          [origin]: { ...settings.serverUse[origin], ...choice },
        };
        await store.save({ serverUse });
        await session.useServers(session.serverList); // the same list, read with the new choice
      },
    },
    close: async () => {
      const homeCell = session.location?.cell;
      await Promise.all([
        session.close().catch(() => undefined),
        homeCell ? store.save({ homeCell }).catch(() => undefined) : undefined,
        history.flush(),
      ]);
    },
  };

  /** The world's own list when that is all, in its order, so a reader shared on it stays shared. */
  function own(c: Connected): readonly ServerRef[] {
    const same =
      c.servers.length === o.worldServers.length &&
      c.servers.every((s, i) => s === o.worldServers[i]);
    return same ? o.worldServers : c.servers;
  }
}
