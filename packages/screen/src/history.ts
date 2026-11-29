/**
 * The commands a player has typed, newest first, each once: to pick from (Ctrl+R or `history`),
 * to step back through with the arrows while a line is being typed, and to repeat (`!!`, or
 * `!cook` for the last line that began "cook"). It is kept with the player's settings, so a
 * whisper is never kept: what is said in private stays out of the host's records.
 */

import { parseCommand, type Command } from "./commands.js";

/** How many lines are kept. */
export const HISTORY_KEPT = 100;

/**
 * Whether a line is kept: not empty, not a repeat, and not a command that should never be run
 * again from it: a whisper (private), leaving (`!!` must not quit), or the history itself. The
 * parser says which command a line is, so a new word for one of them is never kept either.
 */
function kept(line: string): boolean {
  return line !== "" && !UNKEPT.has(parseCommand(line).kind);
}
const UNKEPT: ReadonlySet<Command["kind"]> = new Set(["whisper", "quit", "history"]);

/** The history with a line just run at its head, and not again below it; the same list when unchanged. */
export function remembered(history: readonly string[], typed: string): readonly string[] {
  const line = typed.trim();
  if (!kept(line) || history[0] === line) return history;
  return [line, ...history.filter((l) => l !== line)].slice(0, HISTORY_KEPT);
}

/** A saved history as it is used: each line once, newest first, so many at most. */
export function loaded(history: readonly string[]): readonly string[] {
  return [...new Set(history)].slice(0, HISTORY_KEPT);
}

/**
 * What a typed line runs: itself, or for `!!` the last line, or for `!<start>` the last line
 * that began with it; undefined when there is nothing to repeat.
 */
export function recalled(typed: string, history: readonly string[]): string | undefined {
  const line = typed.trim();
  if (!line.startsWith("!")) return line;
  const start = line.slice(1).trimStart().toLowerCase();
  if (start === "!" || start === "") return history[0];
  return history.find((l) => l.toLowerCase().startsWith(start));
}

/**
 * The next line, older (`step` 1) or newer (-1) than the one at `from`, that begins with what was
 * typed before stepping began, and is not just that. `from` is -1 before the first step; a step
 * newer than the newest match is -1 again, back at what was typed.
 */
export function stepped(
  history: readonly string[],
  typed: string,
  from: number,
  step: 1 | -1,
): number {
  const begins = (l: string) => l.toLowerCase().startsWith(typed.toLowerCase()) && l !== typed;
  for (let i = from + step; i >= 0 && i < history.length; i += step) {
    if (begins(history[i] ?? "")) return i;
  }
  return step === -1 ? -1 : from;
}

/** The lines that hold some text, as the picker shows them. */
export function matching(history: readonly string[], text: string): readonly string[] {
  const want = text.trim().toLowerCase();
  return want ? history.filter((l) => l.toLowerCase().includes(want)) : history;
}

/** Where stepping with the arrows stands: what was typed first, where in the history, what shows. */
export interface Browsing {
  typed: string;
  at: number;
  shown: string;
}

/**
 * One step of the arrows on a typed line, older (`back`) or newer. A line the player has changed
 * since the last step starts afresh from what it now says.
 */
export function browse(
  history: readonly string[],
  was: Browsing | undefined,
  line: string,
  back: boolean,
): Browsing {
  const from = was?.shown === line ? was : { typed: line, at: -1 };
  const at = stepped(history, from.typed, from.at, back ? 1 : -1);
  return { typed: from.typed, at, shown: at === -1 ? from.typed : (history[at] ?? from.typed) };
}

/**
 * The history as the play keeps it: handed over after each command, saved at most once in a
 * while, and again when the play closes. A save is a file written or a row updated, and typing
 * must not wait on one.
 */
export function historyKeeper(
  saved: readonly string[],
  save: (history: readonly string[]) => Promise<void>,
  everyMs: number,
) {
  let now = loaded(saved);
  let last = saved;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (now === last) return;
    const writing = now;
    await save(writing).then(
      () => void (last = writing),
      () => undefined, // tried again with the next
    );
  };
  return {
    get history(): readonly string[] {
      return now;
    },
    set(next: readonly string[]): void {
      if (next === now) return;
      now = next;
      timer ??= setTimeout(() => void flush(), everyMs);
    },
    flush,
  };
}
