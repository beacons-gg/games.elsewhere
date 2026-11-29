/**
 * An in-memory Beacon for tests: one server, rooms keyed by id, places by query cell, scouts by
 * id. It models exactly the server behavior the player package relies on: resolve by id,
 * placement that refuses a different account's repeat with `conflict`, discovery by cell, a
 * members list, and live subscriptions that can be fed by the test. `FakeFederation` puts
 * several behind one client, each answering for its own origin.
 */
import type { Wallet } from "@beaconsgg/identity";
import type {
  DiscoveryResponse,
  GeocodeResult,
  LiveEvent,
  MapDelta,
  OpaqueItem,
  OpResult,
  PlaceDetail,
  PlaceParams,
  PlaceSummary,
  PlacesQueryResult,
  Room,
  RoomSummary,
  ScoutSummary,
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
import type {
  AccessStatus,
  MailboxMessage,
  OpEnvelope,
  ProfileDoc,
} from "@beaconsgg/protocol-types";
import { mailboxBodyBytes } from "@beaconsgg/protocol-types";
import { acceptProfile, bestVerifiedProfile, signOpWithWallet } from "@beaconsgg/identity";
import { createWallet, signScoutProvenance, walletMinter } from "@beaconsgg/identity";
import {
  cellCenter,
  cellOf,
  deterministicUlid,
  GAME_SLUG,
  grantRules,
  NPCS,
  npcScoutConfig,
  npcUnique,
  rulePays,
  type CharacterName,
} from "@elsewhere/game";
import type { BeaconClient, MapHandle, ServerRef } from "../src/beacon.js";
import { liveCellsFor } from "../src/client.js";
import { ulid } from "ulid";
import { scoutCell } from "../src/presence.js";
import { roomId } from "../src/rooms.js";
import { keepsMembers } from "../src/servers.js";

export const SERVER: ServerRef = { origin: "http://fake", host: "fake", mailbox: true };

/** The phase a lifecycle room is in at a moment: the last whose transition time has come. */
function phaseOf(room: Room, nowMs: number): string | undefined {
  const lifecycle = room.policy.lifecycle;
  if (!lifecycle) return undefined;
  let phase = lifecycle.phases[0];
  for (const next of lifecycle.phases.slice(1)) {
    const at = room.state[lifecycle.transitions[next] ?? ""];
    if (typeof at === "number" && at * 1000 <= nowMs) phase = next;
  }
  return phase;
}

export class FakeBeacon implements BeaconClient {
  /** The clock rooms are stamped by. */
  now: () => number = Date.now;
  /** Where each account stands when the server keeps a members list (`ref.enforcesAccess`). */
  readonly members = new Map<string, AccessStatus>();
  /** Published profiles, by account; the newest version wins, as on a server. */
  readonly profiles = new Map<string, ProfileDoc>();
  /** Each account's waiting mail. */
  readonly mail = new Map<string, MailboxMessage[]>();
  private mailListeners: { did: string; fn: (m: MailboxMessage) => void }[] = [];
  /** The server's body limit, as `BEACON_MAILBOX_MAX_BODY` sets it. */
  mailBodyMax = 256;

  constructor(readonly ref: ServerRef = SERVER) {}
  readonly rooms = new Map<string, Room>();
  readonly places = new Map<string, PlaceSummary[]>();
  readonly details = new Map<string, PlaceDetail>();
  /** Geocode answers by geohash prefix; the longest matching prefix wins. */
  readonly geocodes = new Map<string, Partial<GeocodeResult>>();
  readonly scouts = new Map<string, ScoutSummary>();
  readonly calls: string[] = [];
  /** Cells the map socket was asked to watch, most recent last. */
  readonly pushed: string[][] = [];
  mapListeners: ((delta: MapDelta) => void)[] = [];
  roomListeners: { roomId: string; fn: (event: LiveEvent) => void }[] = [];

  async discoverCells(
    _server: string,
    cells: readonly string[],
    options: DiscoverOptions,
  ): Promise<DiscoveryResponse> {
    this.calls.push(`discover:${cells.length}`);
    // A coarse cell matches every finer one under it, as the server's prefix match does.
    const inQuery = (cell: string) => cells.some((c) => cell.startsWith(c));
    // Rooms of this game unless other games are asked for, as the server filters.
    const games = options.games === undefined ? [GAME_SLUG] : options.games;
    const rooms: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      if (options.rooms !== null && !options.rooms.includes(r.type)) continue;
      const game = r.game ?? GAME_SLUG;
      if (games !== null && !games.includes(game)) continue;
      if (inQuery(cellOf(r.location))) {
        // The room's provenance, as a summary carries it: here, its placer's.
        const mintedBy = { id: r.placedBy, sig: "" };
        rooms.push({ id: r.id, type: r.type, location: r.location, game, mintedBy });
      }
    }
    return {
      coveredBy: this.ref.host,
      rooms,
      // scouts where they are now, in the cells asked for, as the server finds them
      scouts: options.scouts ? [...this.scouts.values()].filter((s) => inQuery(scoutCell(s))) : [],
    };
  }

  async resolveRoom(
    _server: string,
    id: string,
    _games?: readonly string[] | null,
  ): Promise<Room | null> {
    this.calls.push(`resolve:${id}`);
    const room = this.rooms.get(id);
    // A copy, as a server would hand out: `version` is replaced in place by ops, `state` is
    // copy-on-write, so a shallow copy is a snapshot.
    return room ? { ...room } : null;
  }

  async placeRoom(_server: string, wallet: Wallet, params: PlaceParams): Promise<PlaceResult> {
    this.calls.push(`place:${params.unique}`);
    if (!this.member(wallet)) return { ok: false, error: "notMember" };
    const id = roomId(this.ref, params.unique);
    const existing = this.rooms.get(id);
    if (existing) {
      if (existing.placedBy === wallet.account.did) {
        return { ok: true, id, room: { ...existing } };
      }
      return { ok: false, error: "conflict" };
    }
    // Placement stamps the clock; derived values of the one shape the game writes
    // (`placedAt + seconds`) are computed as the server would, and the first phase is set.
    const placedAt = Math.floor(this.now() / 1000);
    const derived: Record<string, number> = {};
    for (const [key, formula] of Object.entries(params.policy.derived ?? {})) {
      const plus = (formula as { "+"?: unknown[] })["+"];
      if (Array.isArray(plus) && typeof plus[1] === "number") derived[key] = placedAt + plus[1];
    }
    const first = params.policy.lifecycle?.phases[0];
    const room: Room = {
      id,
      type: params.type,
      version: 1,
      location: params.location,
      state: {
        contents: (params.initialContents ?? []).map((i) => ({ ...i, owner: null })),
        rewards: params.initialRewards ?? [],
        ...params.initialPools,
        granted: {},
        placedAt,
        ...derived,
        ...(first ? { phase: first } : {}),
      },
      policy: params.policy,
      placedBy: wallet.account.did,
      ...(params.name ? { name: params.name } : {}),
    };
    this.rooms.set(id, room);
    this.map({
      kind: "room",
      cell: cellOf(room.location),
      room: { id, type: room.type, location: room.location, game: GAME_SLUG },
    });
    return { ok: true, id, room: { ...room } };
  }

  /** The ops the game uses, with the policy's roles and capacity, and a live event per change. */
  async sendOp(
    _server: string,
    wallet: Wallet,
    roomId: string,
    op: string,
    params: Record<string, unknown>,
  ): Promise<OpResult> {
    this.calls.push(`op:${op}`);
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: "unknownRoom" };
    if (!this.member(wallet)) return { ok: false, error: "notMember" };
    const rule = room.policy.ops[op];
    const did = wallet.account.did;
    // Contributors as the server keeps them: `{ [did]: [uniques] }`.
    const contributors = (room.state.contributors ?? {}) as Record<string, string[]>;
    const allowed =
      rule &&
      (rule.role === "public" ||
        (rule.role === "contributor" && did in contributors) ||
        (Array.isArray(rule.role) && rule.role.includes(did)));
    if (!allowed) return { ok: false, error: "denied" };
    if (rule.phase !== undefined && phaseOf(room, this.now()) !== rule.phase) {
      return { ok: false, error: "phase" };
    }
    const contents = (room.state.contents ?? []) as OpaqueItem[];
    const bump = (change: LiveEvent["change"], result: unknown): OpResult => {
      room.version += 1;
      for (const l of this.roomListeners) {
        if (l.roomId === roomId) l.fn({ room: roomId, version: room.version, change });
      }
      return { ok: true, version: room.version, result };
    };
    switch (op) {
      case "add":
      case "contribute": {
        const item = params.item as OpaqueItem;
        const accept = room.policy.accept;
        if (accept?.class && !accept.class.includes(item.match?.class ?? "")) {
          return { ok: false, error: "denied", message: "rejected by accept predicate" };
        }
        for (const [tag, wanted] of Object.entries(accept?.tags ?? {})) {
          const has = item.match?.tags?.[tag] ?? [];
          if (!wanted.some((w) => has.includes(w))) {
            return { ok: false, error: "denied", message: "rejected by accept predicate" };
          }
        }
        const capacity = accept?.capacity;
        if (capacity !== undefined && contents.length >= capacity) {
          return { ok: false, error: "full" };
        }
        const cap = room.policy.maxContributors;
        const newGiver = op === "contribute" && !(did in contributors);
        if (newGiver && cap !== undefined && Object.keys(contributors).length >= cap) {
          return { ok: false, error: "full" };
        }
        const stored = { ...item, owner: op === "add" ? null : did };
        const state: Record<string, unknown> = { ...room.state, contents: [...contents, stored] };
        if (op === "contribute") {
          state.contributors = {
            ...contributors,
            [did]: [...(contributors[did] ?? []), item.unique],
          };
        }
        room.state = state;
        return bump(
          { type: "itemAdded", item: stored, by: did },
          { [op === "add" ? "added" : "contributed"]: item.unique },
        );
      }
      case "take": {
        const unique = params.item as string;
        const item = contents.find((i) => i.unique === unique);
        if (!item) return { ok: false, error: "gone" };
        room.state = { ...room.state, contents: contents.filter((i) => i !== item) };
        const taken = { ...item, owner: did };
        return bump({ type: "itemRemoved", item: unique, by: did }, { item: taken });
      }
      case "collect": {
        // Every grant rule, each paying from its pool once per account while its `when` holds.
        // A grant is announced as `itemGranted` by the actor; a collect that pays nothing still
        // bumps.
        const paid: OpaqueItem[] = [];
        for (const rule of grantRules(room.policy)) {
          // The pool keeps every item; the ledger `{ did: { pool: [uniques] } }` says which are
          // spoken for, as the server's does.
          const poolName = rule.from;
          const pool = (room.state[poolName] ?? []) as OpaqueItem[];
          const granted = (room.state.granted ?? {}) as Record<string, Record<string, string[]>>;
          const drawn = new Set(Object.values(granted).flatMap((p) => p[poolName] ?? []));
          const left = pool.filter((i) => !drawn.has(i.unique));
          if (!rulePays(rule.when, room.state) || left.length === 0 || granted[did]?.[poolName]) {
            continue;
          }
          const mine = left.slice(0, rule.count).map((i) => ({ ...i, owner: did }));
          const uniques = new Set(mine.map((i) => i.unique));
          room.state = {
            ...room.state,
            [poolName]: pool.map((i) => (uniques.has(i.unique) ? { ...i, owner: did } : i)),
            granted: { ...granted, [did]: { ...granted[did], [poolName]: [...uniques] } },
          };
          paid.push(...mine);
        }
        const change: LiveEvent["change"] = paid[0]
          ? { type: "itemGranted", item: paid[0].unique, by: did }
          : { type: "derivedUpdated", derived: {} };
        return bump(change, paid.length ? { granted: paid } : {});
      }
      case "react": {
        // One reaction per account per target, on something the room holds, as the server rules.
        const target = params.target as string;
        const kind = params.kind as string;
        const pools = Object.values(room.state).filter(Array.isArray) as OpaqueItem[][];
        if (!pools.some((list) => list.some((i) => i?.unique === target))) {
          return { ok: false, error: "gone" };
        }
        const reactions = (room.state.reactions ?? []) as { by: string; target: string }[];
        if (reactions.some((r) => r.by === did && r.target === target)) {
          return { ok: false, error: "full" };
        }
        const reaction = {
          unique: deterministicUlid(`reaction:${roomId}:${did}:${target}`),
          by: did,
          at: Math.floor(this.now() / 1000),
          target,
          kind,
        };
        room.state = { ...room.state, reactions: [...reactions, reaction] };
        return bump({ type: "derivedUpdated", derived: {} }, { reaction: reaction.unique });
      }
      default:
        return { ok: true, version: room.version, result: {} };
    }
  }

  async getPlaces(_server: string, cells: string[]): Promise<PlacesQueryResult | null> {
    this.calls.push(`places:${cells.join(",")}`);
    const places = cells.flatMap((c) => this.places.get(c) ?? []);
    return { places, attribution: [], truncated: false };
  }

  async getPlaceDetail(_server: string, unique: string): Promise<PlaceDetail | null> {
    this.calls.push(`detail:${unique}`);
    return this.details.get(unique) ?? null;
  }

  async getGeocode(_server: string, geohash: string): Promise<GeocodeResult | null> {
    this.calls.push(`geocode:${geohash}`);
    for (let n = geohash.length; n > 0; n--) {
      const hit = this.geocodes.get(geohash.slice(0, n));
      if (hit) {
        return {
          geohash,
          source: "fake",
          attribution: "fake",
          cachedAt: new Date().toISOString(),
          ...hit,
        };
      }
    }
    return null;
  }

  async reportScout(
    _server: string,
    wallet: Wallet,
    scout: ScoutReportInput,
  ): Promise<ScoutResult> {
    this.calls.push(`scout:${scout.unique}`);
    this.scouts.set(scout.unique, {
      id: scout.unique,
      owner: { id: wallet.account.did },
      config: scout.config,
      mintedBy: scout.mintedBy,
      ...(scout.name ? { name: scout.name } : {}),
      game: GAME_SLUG,
      movement: scout.movement,
      expiresAt: new Date(Date.now() + (scout.ttlSec ?? 300) * 1000).toISOString(),
    });
    return { ok: true };
  }

  async cancelScout(_server: string, _wallet: Wallet, unique: string): Promise<ScoutResult> {
    this.calls.push(`cancel:${unique}`);
    this.scouts.delete(unique);
    return { ok: true };
  }

  /** Records what the channel would be sent: the view's cells, coarsened as the real client does. */
  subscribeMap(_origin: string, cells: string[], onMap: (delta: MapDelta) => void): MapHandle {
    this.calls.push("subscribeMap");
    this.pushed.push(liveCellsFor(cells));
    this.mapListeners.push(onMap);
    return {
      disconnect: () => void (this.mapListeners = this.mapListeners.filter((l) => l !== onMap)),
      setCells: (next) => void this.pushed.push(liveCellsFor(next)),
    };
  }

  subscribeRoom(_origin: string, roomId: string, onDelta: (event: LiveEvent) => void) {
    this.calls.push("subscribeRoom");
    const entry = { roomId, fn: onDelta };
    this.roomListeners.push(entry);
    return {
      disconnect: () => void (this.roomListeners = this.roomListeners.filter((l) => l !== entry)),
    };
  }

  /** Send a map delta to every open map socket. */
  map(delta: MapDelta): void {
    for (const l of this.mapListeners) l(delta);
  }

  /** Test helper: another game's room, as its own client would have placed it. */
  foreignRoom(game: string, type: string, cell: string, state: Record<string, unknown>): Room {
    const id = roomId(this.ref, deterministicUlid(`${game}:${type}:${cell}:${this.rooms.size}`));
    const room: Room = {
      id,
      type,
      version: 1,
      location: cellCenter(cell),
      state,
      // As Watchfire's fire policy: one op, the reaction, open to every game.
      policy: { ops: { list: { role: "public" }, react: { role: "public", games: ["*"] } } },
      placedBy: createWallet().account.did,
      game,
    };
    this.rooms.set(id, room);
    return room;
  }

  /** Whether an account may write: everyone on an open server, members where a list is kept. */
  private member(wallet: Wallet): boolean {
    if (!keepsMembers(this.ref)) return true;
    return this.members.get(wallet.account.did) === "member";
  }

  async fetchAccess(_server: string, wallet: Wallet): Promise<AccessReply> {
    this.calls.push("access");
    return {
      ok: true,
      accessLevel: this.ref.accessLevel ?? "open",
      status: this.member(wallet) ? "member" : (this.members.get(wallet.account.did) ?? "none"),
    };
  }

  async requestAccess(_server: string, wallet: Wallet, _note?: string): Promise<AccessReply> {
    this.calls.push("access:request");
    if (this.ref.accessLevel === "private") return { ok: false, error: "denied" };
    const did = wallet.account.did;
    if (!this.members.has(did)) this.members.set(did, "pending");
    return this.fetchAccess(_server, wallet);
  }

  async publishProfile(
    _server: string,
    profile: ProfileDoc,
  ): Promise<{ ok: boolean; error?: string }> {
    this.calls.push(`profile:${profile.id}`);
    const verdict = acceptProfile(this.profiles.get(profile.id), profile);
    if (!verdict.ok) return { ok: false, error: verdict.reason };
    this.profiles.set(profile.id, profile);
    return { ok: true };
  }

  async fetchBestProfile(_origins: readonly string[], did: string): Promise<ProfileDoc | null> {
    return this.profiles.get(did) ?? null;
  }

  async sendMail(
    _server: string,
    wallet: Wallet,
    to: string,
    body: string,
  ): Promise<MailboxSendResult> {
    this.calls.push(`mail:${to}`);
    if (!this.ref.mailbox) return { ok: false, error: "unknownRoute" };
    if (mailboxBodyBytes(body) > this.mailBodyMax) return { ok: false, error: "tooLarge" };
    const message: MailboxMessage = {
      id: deterministicUlid(`mail:${to}:${this.calls.length}`),
      from: wallet.account.did,
      body,
      receivedAt: new Date(this.now()).toISOString(),
      expiresAt: new Date(this.now() + 7 * 86_400_000).toISOString(),
    };
    this.mail.set(to, [...(this.mail.get(to) ?? []), message]);
    for (const l of this.mailListeners) if (l.did === to) l.fn(message);
    return { ok: true, id: message.id };
  }

  async fetchMail(_server: string, wallet: Wallet): Promise<MailboxFetchResult> {
    this.calls.push("mail:fetch");
    return { ok: true, messages: [...(this.mail.get(wallet.account.did) ?? [])] };
  }

  async ackMail(_server: string, wallet: Wallet, ids: string[]): Promise<MailboxAckResult> {
    const did = wallet.account.did;
    const before = this.mail.get(did) ?? [];
    const after = before.filter((m) => !ids.includes(m.id));
    this.mail.set(did, after);
    return { ok: true, deleted: before.length - after.length };
  }

  buildMailboxSubscribe(wallet: Wallet): OpEnvelope {
    return signOpWithWallet(wallet, { op: "mailbox.subscribe", nonce: ulid(), params: {} });
  }

  subscribeMailbox(
    _host: string,
    buildSubscribe: () => OpEnvelope,
    onMail: (m: MailboxMessage) => void,
  ) {
    this.calls.push("subscribeMailbox");
    const entry = { did: buildSubscribe().actor, fn: onMail };
    this.mailListeners.push(entry);
    return {
      disconnect: () => void (this.mailListeners = this.mailListeners.filter((l) => l !== entry)),
    };
  }

  /** Test helper: a DM's character reported standing in a cell, as the DM reports it. */
  async reportNpc(dm: Wallet, npc: CharacterName, cell: string): Promise<ScoutSummary> {
    const unique = npcUnique(npc);
    const config = npcScoutConfig(npc);
    await this.reportScout("", dm, {
      unique,
      config,
      mintedBy: signScoutProvenance({ unique, config }, walletMinter(dm)),
      name: NPCS[npc].name,
      movement: {
        lastKnownLocation: cellCenter(cell),
        locationTimestamp: new Date().toISOString(),
        speedKmh: 0,
      },
    });
    const reported = this.scouts.get(unique);
    if (!reported) throw new Error("not reported");
    return reported;
  }

  /** Test helper: a place summary in a query cell. */
  addPlace(
    queryCell: string,
    place: Partial<PlaceSummary> & {
      unique: string;
      name: string;
      point: { lat: number; lng: number };
    },
  ): void {
    const list = this.places.get(queryCell) ?? [];
    list.push({
      category: "park",
      hasGeometry: false,
      hasDescription: false,
      updatedAt: new Date().toISOString(),
      ...place,
    });
    this.places.set(queryCell, list);
  }
}

/** Several fake servers behind one client: each call goes to the one whose origin it names. */
export class FakeFederation implements BeaconClient {
  private readonly byOrigin = new Map<string, FakeBeacon>();

  constructor(readonly servers: readonly FakeBeacon[]) {
    for (const s of servers) this.byOrigin.set(s.ref.origin, s);
  }

  private at(origin: string): FakeBeacon {
    const server = this.byOrigin.get(origin);
    if (!server) throw new Error(`no fake server at ${origin}`);
    return server;
  }

  discoverCells(origin: string, cells: readonly string[], options: DiscoverOptions) {
    return this.at(origin).discoverCells(origin, cells, options);
  }
  resolveRoom(origin: string, id: string, games?: readonly string[] | null) {
    return this.at(origin).resolveRoom(origin, id, games);
  }
  getPlaces(origin: string, cells: string[]) {
    return this.at(origin).getPlaces(origin, cells);
  }
  getPlaceDetail(origin: string, unique: string) {
    return this.at(origin).getPlaceDetail(origin, unique);
  }
  getGeocode(origin: string, geohash: string) {
    return this.at(origin).getGeocode(origin, geohash);
  }
  subscribeMap(origin: string, cells: string[], onMap: (delta: MapDelta) => void) {
    return this.at(origin).subscribeMap(origin, cells, onMap);
  }
  subscribeRoom(origin: string, roomId: string, onDelta: (event: LiveEvent) => void) {
    return this.at(origin).subscribeRoom(origin, roomId, onDelta);
  }
  placeRoom(origin: string, wallet: Wallet, params: PlaceParams) {
    return this.at(origin).placeRoom(origin, wallet, params);
  }
  sendOp(
    origin: string,
    wallet: Wallet,
    roomId: string,
    op: string,
    params: Record<string, unknown>,
  ) {
    return this.at(origin).sendOp(origin, wallet, roomId, op, params);
  }
  reportScout(origin: string, wallet: Wallet, scout: ScoutReportInput) {
    return this.at(origin).reportScout(origin, wallet, scout);
  }
  cancelScout(origin: string, wallet: Wallet, unique: string) {
    return this.at(origin).cancelScout(origin, wallet, unique);
  }
  fetchAccess(origin: string, wallet: Wallet) {
    return this.at(origin).fetchAccess(origin, wallet);
  }
  publishProfile(origin: string, profile: ProfileDoc) {
    return this.at(origin).publishProfile(origin, profile);
  }
  /** As the SDK: the newest copy that verifies from any of the origins. */
  async fetchBestProfile(origins: readonly string[], did: string) {
    const copies = await Promise.all(origins.map((o) => this.at(o).fetchBestProfile([o], did)));
    return bestVerifiedProfile(did, copies);
  }
  sendMail(origin: string, wallet: Wallet, to: string, body: string) {
    return this.at(origin).sendMail(origin, wallet, to, body);
  }
  fetchMail(origin: string, wallet: Wallet) {
    return this.at(origin).fetchMail(origin, wallet);
  }
  ackMail(origin: string, wallet: Wallet, ids: string[]) {
    return this.at(origin).ackMail(origin, wallet, ids);
  }
  buildMailboxSubscribe(wallet: Wallet) {
    return this.servers[0]!.buildMailboxSubscribe(wallet);
  }
  subscribeMailbox(
    host: string,
    buildSubscribe: () => OpEnvelope,
    onMail: (m: MailboxMessage) => void,
  ) {
    return this.at(host).subscribeMailbox(host, buildSubscribe, onMail);
  }
  requestAccess(origin: string, wallet: Wallet, note?: string) {
    return this.at(origin).requestAccess(origin, wallet, note);
  }
}
