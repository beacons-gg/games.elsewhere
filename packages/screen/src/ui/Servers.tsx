/**
 * The servers screen, reached from settings: the servers the world comes from, the host's own
 * first and then the player's in their order, and below them the servers the beacons.gg
 * directory knows. Each row says whether the server may take the player's new rooms and whether
 * others there see them; a line under the list says what that means for the chosen one, and
 * warns when a switch is off everywhere. The arrows choose; Enter adds a known one, `a` adds an address, `d`
 * removes one of the player's, shift with the arrows moves one up or down (the host's too, which
 * cannot be removed), `r` and `s` turn rooms and seen on and off where the host has not locked them, `j` asks to join a members-only one. What the last key did shows above
 * the keys.
 */
import { useKeyboard } from "@opentui/react";
import {
  accessLabel,
  coverageLabel,
  levelLabel,
  serverLabel,
  type DirectoryServer,
  type ServerStanding,
  SWITCHES,
  type ServerUse,
  type Switch,
  type Unreachable,
} from "@elsewhere/player";
import { useState } from "react";
import { type HistoryLine, Note } from "./History.js";
import { clampRow, isEnter, isEscape, Keys, Pointer } from "./Keys.js";
import { ABOVE_HOST_TEXT, aboveHost } from "../order.js";

/** The directory's answer: nothing yet while it is asked, a list, or why there is none. */
export interface KnownServers {
  list?: DirectoryServer[];
  error?: string;
}

export interface ServersProps {
  standings: readonly ServerStanding[];
  /** Origins of the host's own servers, which every player has and none can remove. */
  host: readonly string[];
  /** Addresses the player added that did not answer or verify, with why. */
  failed: readonly Unreachable[];
  known: KnownServers;
  /** What the last key did, from the history. */
  note: HistoryLine | undefined;
  onAdd: (address: string) => void;
  onRemove: (address: string) => void;
  onJoin: (address: string, note: string) => void;
  /** Move a server up or down the player's order. */
  onMove: (address: string, dir: "up" | "down") => void;
  /** Turn rooms or seen on or off for a server. */
  onUse: (address: string, which: keyof ServerUse, on: boolean) => void;
  onBack: () => void;
}

/** A line of the screen, whichever list it came from. */
interface Line {
  address: string;
  mark: { glyph: string; fg: string };
  label: string;
  host: string;
  coverage: string;
  access: string;
  tail: string;
  /** From the directory: Enter adds it. */
  known: boolean;
  /** The player's use of it; none for a server that is not theirs yet or did not answer. */
  use?: ServerUse;
  /** The player's own: `d` removes it. */
  removable: boolean;
  /** A members-only server that takes requests, where the player is not in yet: `j` asks. */
  joinable: boolean;
}

const MARK = {
  play: { glyph: "● ", fg: "#f5c542" },
  look: { glyph: "○ ", fg: "#7a7a7a" },
  down: { glyph: "✕ ", fg: "#e55" },
  none: { glyph: "  ", fg: "#7a7a7a" },
};

/** "✓ rooms ✓ seen": what the player uses a server for, dim where they do not, blue where the host keeps it. */
function Use({ use }: { use: ServerUse }) {
  const mark = (which: Switch) => (
    <span fg={use.locked?.includes(which) ? "#9ad" : use[which] ? "#8c8" : "#555"}>
      {`${use[which] ? "✓" : "·"} ${which} `}
    </span>
  );
  return (
    <>
      {mark("rooms")}
      {mark("seen")}
    </>
  );
}

/** What the switches mean for one server, in a sentence or two. */
function meaningOf(label: string, use: ServerUse): string {
  const rooms = use.rooms
    ? "New places you open may be saved here."
    : "New places you open are saved on another server.";
  const seen = use.seen
    ? "Players here see you and can whisper to you."
    : "Players here do not see you.";
  const kept = use.locked?.length ? ` The host sets ${use.locked.join(" and ")} here.` : "";
  return `${label}: ${rooms} ${seen}${kept}`;
}

/** What goes missing when a switch is off on every server. */
export function offEverywhere(uses: readonly ServerUse[]): string {
  if (uses.length === 0) return "";
  const noRooms = !uses.some((u) => u.rooms);
  const noSeen = !uses.some((u) => u.seen);
  if (noRooms && noSeen)
    return "Rooms and seen are off on every server, so you cannot open new places, and no one sees you or can whisper to you.";
  if (noRooms) return "Rooms is off on every server, so you cannot open new places.";
  if (noSeen) return "Seen is off on every server, so no one sees you or can whisper to you.";
  return "";
}

export function Servers(p: ServersProps) {
  const [chosen, setChosen] = useState(0);
  const [prompt, setPrompt] = useState<"add" | "join" | null>(null);
  const yours = new Set([
    ...p.standings.map((s) => s.server.origin),
    ...p.failed.map((f) => f.address),
  ]);
  const mine: Line[] = [
    ...p.standings.map(({ server, access, playable, use }) => ({
      address: server.origin,
      mark: playable ? MARK.play : MARK.look,
      label: serverLabel(server),
      host: server.host,
      coverage: coverageLabel(server),
      access: accessLabel(server, access),
      tail: p.host.includes(server.origin) ? "the host's" : "",
      use,
      known: false,
      removable: !p.host.includes(server.origin),
      joinable: server.accessLevel === "request" && access !== "member",
    })),
    ...p.failed.map((f) => ({
      address: f.address,
      mark: MARK.down,
      label: f.address,
      host: "",
      coverage: "",
      access: f.reason,
      tail: "",
      known: false,
      removable: true,
      joinable: false,
    })),
  ];
  const found = (p.known.list ?? []).filter((s) => !yours.has(s.origin));
  const knownLines: Line[] = found.map((s) => ({
    address: s.origin,
    mark: MARK.none,
    label: serverLabel(s),
    host: s.host,
    coverage: coverageLabel(s),
    access: levelLabel(s.accessLevel),
    tail: s.online ? "" : "offline",
    known: true,
    removable: false,
    joinable: false,
  }));
  const lines = [...mine, ...knownLines];
  const at = clampRow(chosen, lines.length);
  const line = lines[at];
  const width = Math.max(12, ...lines.map((l) => l.label.length));
  const meaning = line?.use ? meaningOf(line.label, line.use) : "";
  const warning = offEverywhere(p.standings.map((s) => s.use));
  const above = aboveHost(
    p.standings.map((s) => s.server.origin),
    p.host,
  );
  /** A server that answered: it can be moved past another that did. */
  const movable = line?.use !== undefined && p.standings.length > 1;
  /** The switches the player may turn on the chosen row. */
  const turnable = line?.use ? SWITCHES.filter((w) => !line.use?.locked?.includes(w)) : [];

  useKeyboard((key) => {
    if (prompt) {
      if (isEscape(key)) setPrompt(null);
      return; // the rest is typing; Enter submits through the input
    }
    if (isEscape(key) || key.sequence === "q") return p.onBack();
    if (key.name === "up" || key.name === "down") {
      const next = clampRow(at + (key.name === "up" ? -1 : 1), lines.length);
      if (!key.shift) return setChosen(next);
      // moving a server past the next row that answered: the pointer follows it
      const neighbor = lines[next];
      if (movable && neighbor?.use && next !== at) {
        p.onMove(line.address, key.name);
        setChosen(next);
      }
      return;
    }
    const which = key.sequence === "r" ? "rooms" : key.sequence === "s" ? "seen" : undefined;
    if (which && line?.use && turnable.includes(which)) {
      return p.onUse(line.address, which, !line.use[which]);
    }
    if (isEnter(key)) {
      if (line?.known) p.onAdd(line.address);
      return;
    }
    // The key is handed to the focused input after this handler runs, so switch inputs only
    // once it has landed in the old one (the inputs are keyed apart).
    if (key.sequence === "a") return queueMicrotask(() => setPrompt("add"));
    if (key.sequence === "j" && line?.joinable) return queueMicrotask(() => setPrompt("join"));
    if (key.sequence === "d" && line?.removable) p.onRemove(line.address);
  });

  const row = (l: Line, i: number) => (
    <text key={l.address} wrapMode="none">
      <Pointer on={i === at} />
      <span fg={l.mark.fg}>{l.mark.glyph}</span>
      <span fg={i === at ? "#fff" : "#9ad"}>{l.label.padEnd(width + 2)}</span>
      <span fg="#ddd">{l.host.padEnd(20)}</span>
      <span fg="#7a7a7a">{l.coverage.padEnd(11)}</span>
      <span fg="#ddd">{l.access.padEnd(13)}</span>
      {l.use ? <Use use={l.use} /> : null}
      <span fg="#7a7a7a">{l.tail ? `  ${l.tail}` : ""}</span>
    </text>
  );
  /** The keys that do something on the chosen row, and the ones that always do. */
  const keys: [string, string][] = [["↑↓", "choose"]];
  if (line?.known) keys.push(["enter", "add it"]);
  keys.push(["a", "add an address"]);
  if (line?.removable) keys.push(["d", "remove"]);
  if (movable) keys.push(["⇧↑↓", "move"]);
  if (turnable.includes("rooms")) keys.push(["r", "rooms"]);
  if (turnable.includes("seen")) keys.push(["s", "seen"]);
  if (line?.joinable) keys.push(["j", "ask to join"]);
  keys.push(["esc", "back"]);
  const status = p.known.error
    ? `The directory did not answer: ${p.known.error}`
    : !p.known.list
      ? "Asking the directory…"
      : knownLines.length === 0
        ? "Nothing you do not have already."
        : "";
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor="#f5c542"
      padding={1}
    >
      <text fg="#f5c542">
        <b>SERVERS</b>
      </text>
      <text fg="#ddd" wrapMode="word">
        The world comes from these servers, in your order: shift with the arrows moves one. ● you
        can play there. ○ you can only look, until its operator lets you in.
      </text>
      <text fg="#ddd" wrapMode="word">
        <span fg="#8c8">rooms </span> When you walk where no one has been, the new place is saved on
        the first server with rooms on that covers it. Your pack is saved the same way.
      </text>
      <text fg="#ddd" wrapMode="word">
        <span fg="#8c8">seen </span> Players on a server with seen on see you on the map and can
        whisper to you.
      </text>
      <text fg="#7a7a7a" wrapMode="word">
        With both off you still see everything on a server, and can use it.
      </text>
      <box marginTop={1} flexDirection="column">
        {mine.map(row)}
      </box>
      <text marginTop={1} fg="#9ad">
        Known servers, from beacons.gg
      </text>
      {status ? <text fg="#7a7a7a">{status}</text> : null}
      <box flexDirection="column">{knownLines.map((l, i) => row(l, i + mine.length))}</box>
      <box flexGrow={1} />
      {meaning ? (
        <text fg="#ddd" wrapMode="word">
          {meaning}
        </text>
      ) : null}
      {above ? (
        <text fg="#f5c542" wrapMode="word">
          {ABOVE_HOST_TEXT}
        </text>
      ) : null}
      {warning ? (
        <text fg="#e55" wrapMode="word">
          {warning}
        </text>
      ) : null}
      <Note line={p.note} />
      {prompt ? (
        <box key={prompt} flexDirection="row" height={1}>
          <text fg="#f5c542">{prompt === "add" ? "address> " : "a note for its operator> "}</text>
          <input
            focused
            flexGrow={1}
            onSubmit={(v) => {
              setPrompt(null);
              if (prompt === "add") {
                if (v.trim()) p.onAdd(v.trim());
              } else if (line) p.onJoin(line.address, v.trim());
            }}
          />
        </box>
      ) : (
        <box key="menu" flexDirection="row" height={1}>
          <Keys keys={keys} />
          {/* Keys reach the screen only through a focused input; this one is out of the way. */}
          <input focused width={1} />
        </box>
      )}
    </box>
  );
}
