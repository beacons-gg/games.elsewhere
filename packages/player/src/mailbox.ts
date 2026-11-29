/**
 * The player's mailbox: where whispers arrive. It lives on the first of their servers that keeps
 * one and takes their writes, and their signed profile names it (with their display name) so
 * anyone can find it. Opened on arrival: the live channel first, then the profile is published
 * and what waited since the last session is read. Every whisper is said once, whichever way it
 * came, and taken off the server once said. Everything here is best effort: a server without a
 * mailbox, or one that will not answer, leaves whispers off.
 */
import { authorizationFromProfileEntry, buildProfile, type Wallet } from "@beaconsgg/identity";
import { mailboxEndpoint } from "@beaconsgg/client-sdk";
import type { MailboxMessage, ProfileDoc } from "@beaconsgg/protocol-types";
import { plainText } from "@elsewhere/game";
import type { BeaconClient, LiveHandle, ServerRef } from "./beacon.js";
import { RefusedError } from "./objects.js";
import { decodeWhisper, encodeWhisper, mailboxEntryFor, mailboxOriginOf } from "./whispers.js";

/** A whisper that arrived: live, or `waiting` in the box since the last session. */
export interface Whisper {
  from: string;
  /** The sender's name from their profile, if they have one. */
  name: string | null;
  text: string;
  waiting: boolean;
}

export interface MailboxOptions {
  /** The player's servers, in their order of trust, for reads. */
  servers: () => readonly ServerRef[];
  /** The servers the player may write to. */
  writable: () => readonly ServerRef[];
  displayName: () => string | undefined;
  onWhisper: (whisper: Whisper) => void;
  /** A sender's name known without their profile (one met, or the DM), if any. */
  nameOf?: (did: string) => string | undefined;
  onError: (err: unknown) => void;
}

/** How long a profile read is trusted before it is read again. */
const PROFILE_TTL_MS = 10 * 60_000;

export class Mailbox {
  private live: LiveHandle | undefined;
  /** Profiles by account, once found, for names and mailbox hosts, each for a while. */
  private readonly profiles = new Map<
    string,
    { at: number; profile: Promise<ProfileDoc | null> }
  >();
  /** Whispers said, by message id: live and caught up are the same whisper. */
  private readonly said = new Set<string>();
  /** The profile publishes, one after another, so a rename is not overtaken by the first. */
  private publishing: Promise<void> = Promise.resolve();

  constructor(
    private readonly client: BeaconClient,
    private readonly wallet: Wallet,
    private readonly options: MailboxOptions,
  ) {}

  private get did(): string {
    return this.wallet.account.did;
  }

  /** The player's mailbox host: the first of their servers with a mailbox that takes their writes. */
  host(): ServerRef | undefined {
    return this.options.writable().find((s) => s.mailbox);
  }

  /** Open the mailbox, once; nothing where the player has no host for one. */
  open(): void {
    const host = this.host();
    if (this.live || !host) return;
    const { client, wallet } = this;
    const catchUp = () =>
      client
        .fetchMail(host.origin, wallet)
        .then((reply) => (reply.ok ? this.say(reply.messages ?? [], true) : []))
        .then((ids) => this.ack(host, ids))
        .catch(this.options.onError);
    this.live = client.subscribeMailbox(
      host.origin,
      () => client.buildMailboxSubscribe(wallet),
      (m) => void this.say([m], false).then((ids) => this.ack(host, ids)),
      () => void catchUp(),
    );
    void this.publishProfile().catch(this.options.onError);
    void catchUp();
  }

  close(): void {
    this.live?.disconnect();
    this.live = undefined;
  }

  /** Say the whispers among some messages, once each; returns the ids said, to be taken off. */
  private async say(messages: readonly MailboxMessage[], waiting: boolean): Promise<string[]> {
    const said: string[] = [];
    for (const m of messages) {
      const text = decodeWhisper(m.body);
      if (text === null || this.said.has(m.id)) continue;
      this.said.add(m.id);
      const name =
        this.options.nameOf?.(m.from) ??
        (plainText((await this.profileOf(m.from))?.displayName ?? "") || null);
      this.options.onWhisper({ from: m.from, name, text, waiting });
      said.push(m.id);
    }
    return said;
  }

  private async ack(host: ServerRef, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.client.ackMail(host.origin, this.wallet, ids).catch(() => undefined);
  }

  /**
   * An account's best profile from the player's servers, read again once it is a while old, so a
   * rename or a move of mailbox is seen; an account with none yet is asked for again next time.
   */
  profileOf(did: string): Promise<ProfileDoc | null> {
    const now = Date.now();
    const cached = this.profiles.get(did);
    if (cached && now - cached.at < PROFILE_TTL_MS) return cached.profile;
    for (const [d, c] of this.profiles) if (now - c.at >= PROFILE_TTL_MS) this.profiles.delete(d);
    const fetched = this.client
      .fetchBestProfile(
        this.options.servers().map((s) => s.origin),
        did,
      )
      .catch(() => null)
      .then((p) => {
        if (!p) this.profiles.delete(did);
        return p;
      });
    this.profiles.set(did, { at: now, profile: fetched });
    return fetched;
  }

  /**
   * Publish the player's profile: their display name, and the mailbox host whispers go to.
   * Published to every server that takes their writes, superseding whatever they published
   * before, with what else it held carried forward; nothing when nothing changed.
   */
  publishProfile(): Promise<void> {
    return (this.publishing = this.publishing.then(() => this.publishNow()));
  }

  private async publishNow(): Promise<void> {
    const host = this.host();
    this.profiles.delete(this.did);
    const current = await this.profileOf(this.did);
    // An encryption key is another app's to manage; a profile that holds one is left alone.
    if (current?.keyAgreement) return;
    const displayName = this.options.displayName()?.trim() || undefined;
    const endpoint = host ? mailboxEndpoint(host.origin) : undefined;
    const same =
      current &&
      (current.displayName?.trim() || undefined) === displayName &&
      current.services?.find((s) => s.type === "mailbox")?.endpoint === endpoint;
    if (same) return;
    const devices = current
      ? current.devices.map((d) => ({
          did: d.key,
          auth: authorizationFromProfileEntry(current.id, d),
        }))
      : [];
    if (!devices.some((d) => d.did === this.wallet.device.did)) {
      devices.push({ did: this.wallet.device.did, auth: this.wallet.auth });
    }
    const profile = buildProfile(this.wallet.account, {
      version: (current?.version ?? 0) + 1,
      devices,
      ...(displayName ? { displayName } : {}),
      ...(current?.revoked ? { revoked: current.revoked } : {}),
      ...(current?.handles ? { handles: current.handles } : {}),
      ...(current?.avatar ? { avatar: current.avatar } : {}),
      services: [
        ...(current?.services?.filter((s) => s.type !== "mailbox") ?? []),
        ...(host ? [mailboxEntryFor(host)] : []),
      ],
      supersedes: current,
    });
    this.profiles.set(this.did, { at: Date.now(), profile: Promise.resolve(profile) });
    await Promise.all(
      this.options
        .writable()
        .map((s) => this.client.publishProfile(s.origin, profile).catch(() => undefined)),
    );
  }

  /**
   * Send a whisper to an account, to the mailbox its profile names on whichever server that is.
   * Throws `RefusedError` when that server says no.
   */
  async send(
    did: string,
    text: string,
  ): Promise<"tooLong" | "noMailbox" | { name: string | null }> {
    const body = encodeWhisper(text);
    if (!body) return "tooLong";
    const profile = await this.profileOf(did);
    const origin = mailboxOriginOf(profile);
    if (!origin) return "noMailbox";
    const result = await this.client.sendMail(origin, this.wallet, did, body);
    if (!result.ok) throw new RefusedError(result.error ?? "refused", result.message);
    return { name: profile?.displayName?.trim() || null };
  }
}
