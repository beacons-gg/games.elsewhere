/**
 * The slice of the Beacon client this package uses, as an interface, so a host passes the real
 * client and tests pass a fake. The method shapes are the SDK's own, except that a map
 * subscription comes back as a handle that can be re-pointed.
 */
import type { Wallet } from "@beaconsgg/identity";
import type {
  DiscoveryResponse,
  GeocodeResult,
  LiveEvent,
  MapDelta,
  OpResult,
  PlaceCategory,
  PlaceDetail,
  PlaceParams,
  PlacesQueryResult,
  MailboxMessage,
  OpEnvelope,
  ProfileDoc,
  Room,
  ServerAccessLevel,
} from "@beaconsgg/protocol-types";
import type {
  AccessReply,
  MailboxAckResult,
  MailboxFetchResult,
  MailboxSendResult,
  PlaceResult,
  ScoutReportInput,
  ScoutResult,
  DiscoverOptions,
} from "@beaconsgg/client-sdk";

export interface LiveHandle {
  disconnect(): void;
}

export interface MapHandle extends LiveHandle {
  /** Watch different cells on the same socket. */
  setCells(cells: string[]): void;
}

export interface BeaconReads {
  discoverCells(
    server: string,
    cells: readonly string[],
    options: DiscoverOptions,
  ): Promise<DiscoveryResponse>;
  resolveRoom(server: string, id: string, games?: readonly string[] | null): Promise<Room | null>;
  getPlaces(
    server: string,
    cells: string[],
    categories?: PlaceCategory[],
  ): Promise<PlacesQueryResult | null>;
  getPlaceDetail(server: string, unique: string): Promise<PlaceDetail | null>;
  getGeocode(server: string, geohash: string): Promise<GeocodeResult | null>;
  /** Watch the map in `cells` of any precision; the channel's own granularity is the client's business. */
  subscribeMap(
    origin: string,
    cells: string[],
    onMap: (delta: MapDelta) => void,
    onReconnect?: () => void,
  ): MapHandle;
  subscribeRoom(
    origin: string,
    roomId: string,
    onDelta: (event: LiveEvent) => void,
    onReconnect?: () => void,
  ): LiveHandle;
  /** An account's newest profile that verifies, from any of the origins. */
  fetchBestProfile(origins: readonly string[], did: string): Promise<ProfileDoc | null>;
  /** The player's own mailbox, pushed as mail arrives; the subscription is signed on each connect. */
  subscribeMailbox(
    host: string,
    buildSubscribe: () => OpEnvelope,
    onMail: (message: MailboxMessage) => void,
    onReconnect?: () => void,
  ): LiveHandle;
}

export interface BeaconWrites {
  placeRoom(server: string, wallet: Wallet, params: PlaceParams): Promise<PlaceResult>;
  sendOp(
    server: string,
    wallet: Wallet,
    roomId: string,
    op: string,
    params: Record<string, unknown>,
  ): Promise<OpResult>;
  reportScout(server: string, wallet: Wallet, scout: ScoutReportInput): Promise<ScoutResult>;
  cancelScout(server: string, wallet: Wallet, unique: string): Promise<ScoutResult>;
  /** Where the account stands on a server that enforces a members list. */
  fetchAccess(server: string, wallet: Wallet): Promise<AccessReply>;
  /** Ask a `request` server's operator to let the account write there. */
  requestAccess(server: string, wallet: Wallet, note?: string): Promise<AccessReply>;
  publishProfile(server: string, profile: ProfileDoc): Promise<{ ok: boolean; error?: string }>;
  sendMail(server: string, wallet: Wallet, to: string, body: string): Promise<MailboxSendResult>;
  fetchMail(server: string, wallet: Wallet): Promise<MailboxFetchResult>;
  ackMail(server: string, wallet: Wallet, ids: string[]): Promise<MailboxAckResult>;
  buildMailboxSubscribe(wallet: Wallet): OpEnvelope;
}

export type BeaconClient = BeaconReads & BeaconWrites;

/**
 * A server the player reads from, and maybe writes to, as its signed descriptor describes it.
 * The optional facts default to the most open reading: everywhere, open, admitting the game.
 */
export interface ServerRef {
  /** The origin the client talks to, such as `https://beacon.example`. */
  origin: string;
  /** The `@host` part of room ids minted there, from the descriptor. */
  host: string;
  /** The operator's name for it. */
  name?: string;
  /** Geohash prefixes it serves; none, or `""`, is the whole world. */
  coverage?: readonly string[];
  accessLevel?: ServerAccessLevel;
  /** Whether it enforces `accessLevel` with a members list (`access:members`). */
  enforcesAccess?: boolean;
  /** Whether it admits Elsewhere's writes. */
  admits?: boolean;
  /** Whether it keeps mailboxes. */
  mailbox?: boolean;
}
