/**
 * Whispers: a short message from one player to another over Beacon's mailbox, which reaches them
 * whether or not they are in the world. A player's mailbox lives on the first of their servers
 * that keeps one and takes their writes; their signed profile names it, so anyone can find it. A
 * body is the game's own: a small record the game reads back, as the mailbox spec asks, never
 * trusted beyond its shape. The server never reads a body, but its operator could: a whisper is
 * private from other players, not from the world.
 */
import { mailboxEndpoint, mailboxOrigin } from "@beaconsgg/client-sdk";
import { mailboxBodyBytes, type ProfileDoc } from "@beaconsgg/protocol-types";
import { plainText } from "@elsewhere/game";
import type { ServerRef } from "./beacon.js";

/** The most a whisper may say: short enough for a server's default 256-byte body. */
export const WHISPER_MAX = 200;
/** A server's default body limit, which `WHISPER_MAX` characters of any script must fit. */
const BODY_MAX = 256;

/** The body of a whisper, or null when the text is too long for one. */
export function encodeWhisper(text: string): string | null {
  const t = text.trim();
  if (t.length === 0 || t.length > WHISPER_MAX) return null;
  const body = JSON.stringify({ k: "whisper", t });
  return mailboxBodyBytes(body) <= BODY_MAX ? body : null;
}

/** The text of a whisper from a body, or null for anything else in the mailbox. */
export function decodeWhisper(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { k, t } = parsed as { k?: unknown; t?: unknown };
    // Shown in a terminal: whatever it carries, it is shown as plain text.
    const text =
      k === "whisper" && typeof t === "string" && t.length <= WHISPER_MAX ? plainText(t) : "";
    return text || null;
  } catch {
    return null;
  }
}

/** The origin a profile's mailbox entry names, or undefined when the player takes no mail. */
export function mailboxOriginOf(profile: Pick<ProfileDoc, "services"> | null): string | undefined {
  const entry = profile?.services?.find((s) => s.type === "mailbox");
  return entry ? mailboxOrigin(entry.endpoint) : undefined;
}

/** The endpoint a profile names for a mailbox host, as `mailboxEndpoint` formats it. */
export function mailboxEntryFor(host: ServerRef): { type: "mailbox"; endpoint: string } {
  return { type: "mailbox", endpoint: mailboxEndpoint(host.origin) };
}
